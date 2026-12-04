import { useEffect, useRef, useState } from "react";
import { RefreshCw, Keyboard, ShieldCheck } from "lucide-react";
import { api, wsBase } from "../api/client";
import { Button, Spinner, cx } from "./ui";

const VIEWPORT = { width: 1280, height: 800 };
const MOUSEMOVE_THROTTLE_MS = 30;
const MAX_RETRIES = 4;

export default function RemoteBrowserView({ onStatus, compact = false }) {
  const imgRef = useRef(null);
  const wsRef = useRef(null);
  const lastMoveSentRef = useRef(0);
  const keyboardInputRef = useRef(null);
  const lastFrameUrlRef = useRef(null);
  const [frameUrl, setFrameUrl] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(null); // { xPct, yPct } in display space
  const [pressed, setPressed] = useState(false);
  const [isTouch] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
  );
  const [attempt, setAttempt] = useState(0);
  const [currentUrl, setCurrentUrl] = useState("");

  useEffect(() => {
    let closed = false;
    let retryTimer = null;

    // The backend can drop the connection out from under us, so a stale "closed"
    // state would otherwise look identical to the UI just being broken. Retry with
    // backoff rather than leaving the user on a frozen last frame — but give up
    // after a few tries: every reconnect relaunches a browser server-side, so
    // retrying forever against a backend that dies on launch just keeps it down.
    let retryDelayMs = 2000;
    let retriesLeft = MAX_RETRIES;
    let activeWs = null;

    function scheduleRetry() {
      if (closed) return;
      if (retriesLeft <= 0) {
        setStatus("failed");
        return;
      }
      retriesLeft -= 1;
      setStatus("reconnecting");
      retryTimer = setTimeout(connect, retryDelayMs);
      retryDelayMs = Math.min(retryDelayMs * 2, 15000);
    }

    async function connect() {
      if (closed) return;
      setStatus((s) => (s === "connected" ? s : "connecting"));
      try {
        const { data } = await api.post("/browser/session");
        if (closed) return;
        const ws = new WebSocket(`${wsBase}${data.wsPath}`);
        // Two connects can be in flight at once (a retry, or StrictMode mounting
        // twice). Every handler below therefore ignores anything from a socket
        // that is no longer the current one, so a superseded connection can't
        // clobber the live one's state — or leave input being sent into it.
        activeWs = ws;
        wsRef.current = ws;
        ws.binaryType = "arraybuffer"; // frames arrive as raw JPEG bytes

        ws.onopen = () => {
          if (wsRef.current !== ws) return;
          retryDelayMs = 2000;
          retriesLeft = MAX_RETRIES;
          setStatus("connected");
        };
        ws.onclose = () => {
          if (wsRef.current !== ws) return;
          if (lastFrameUrlRef.current) {
            URL.revokeObjectURL(lastFrameUrlRef.current);
            lastFrameUrlRef.current = null;
          }
          setFrameUrl(null);
          setFocused(false);
          scheduleRetry();
        };
        ws.onerror = () => {
          if (wsRef.current !== ws) return;
          setStatus("error");
        };
        ws.onmessage = (event) => {
          if (wsRef.current !== ws) return;
          // Binary message = a screen frame (raw JPEG). Render it via an object
          // URL and revoke the previous one so these don't leak over a session.
          if (typeof event.data !== "string") {
            const url = URL.createObjectURL(new Blob([event.data], { type: "image/jpeg" }));
            const prev = lastFrameUrlRef.current;
            lastFrameUrlRef.current = url;
            setFrameUrl(url);
            if (prev) URL.revokeObjectURL(prev);
            return;
          }
          const msg = JSON.parse(event.data);
          if (msg.type === "frame") {
            // Legacy frame format: base64 JPEG inside JSON. Supported so the UI
            // still renders against an older backend that hasn't shipped binary
            // frames yet (e.g. mid-deploy). Newer backends send raw binary above.
            setFrameUrl(`data:image/jpeg;base64,${msg.data}`);
          } else if (msg.type === "status") {
            if (msg.url) setCurrentUrl(msg.url);
            onStatus?.(msg.loggedIn);
          } else if (msg.type === "error") {
            setStatus(`error: ${msg.message}`);
          }
        };
      } catch {
        scheduleRetry();
      }
    }

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      // Close the socket this run opened — not whatever wsRef happens to point at,
      // which may belong to a newer connection that is still in use.
      activeWs?.close();
      if (wsRef.current === activeWs) wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function send(payload) {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }

  function toViewportCoords(e) {
    const rect = imgRef.current.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * VIEWPORT.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * VIEWPORT.height),
    };
  }

  function handlePointerMove(e) {
    const rect = imgRef.current.getBoundingClientRect();
    // Update the local cursor overlay on every event — instant, no network round trip.
    // Skipped on touch devices: a tap still reports a position, which would otherwise
    // leave a stray cursor icon on screen with no real mouse to move it away.
    if (!isTouch) {
      setCursor({
        xPct: ((e.clientX - rect.left) / rect.width) * 100,
        yPct: ((e.clientY - rect.top) / rect.height) * 100,
      });
    }

    // Throttle what actually goes over the wire so a flood of mousemove events
    // can't back up behind mousedown/mouseup/keys on the server.
    const now = performance.now();
    if (now - lastMoveSentRef.current < MOUSEMOVE_THROTTLE_MS) return;
    lastMoveSentRef.current = now;
    send({ type: "mousemove", ...toViewportCoords(e) });
  }

  function handlePointerDown(e) {
    // Suppress the compatibility mouse events this would otherwise generate: their
    // default action moves focus to the <img>, which isn't focusable, so focus
    // lands on the body and the keyboard input we focus just below loses it again.
    e.preventDefault();
    send({ type: "mousedown", ...toViewportCoords(e), button: "left" });
    setPressed(true);
    // Focusing a real input is what makes typing work at all: a touch device only
    // raises its on-screen keyboard for a genuinely focusable field, and there is
    // otherwise nothing here but an <img>. It has to happen inside the gesture
    // handler — iOS ignores focus() called later.
    keyboardInputRef.current?.focus();
  }

  function handlePointerUp(e) {
    send({ type: "mouseup", ...toViewportCoords(e), button: "left" });
    setPressed(false);
  }

  function handleWheel(e) {
    send({ type: "wheel", deltaX: e.deltaX, deltaY: e.deltaY });
  }

  // Typed characters go over as text rather than as synthesised key presses, so
  // that on-screen keyboards, autocomplete and pasting all arrive intact. Keys
  // that don't produce text (Enter, Backspace, arrows...) still go as key events,
  // since the remote page needs those as real keystrokes.
  function handleInput(e) {
    const text = e.target.value;
    e.target.value = "";
    if (text) send({ type: "insertText", text });
  }

  // Paste the whole clipboard string in one go. Without this, Cmd/Ctrl+V was
  // caught by handleKeyDown, prevented, and forwarded as a bare "v" — so paste
  // never happened. This bypasses all of that and sends the text directly.
  function handlePaste(e) {
    const text = e.clipboardData?.getData("text");
    if (text) {
      e.preventDefault();
      send({ type: "insertText", text });
    }
  }

  function handleKeyDown(e) {
    // Let the browser's own copy/paste/cut/select-all happen locally (paste is
    // delivered by handlePaste). Forwarding these to the remote and preventing
    // their default is what blocked pasting.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && ["v", "c", "x", "a"].includes(e.key.toLowerCase())) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return;
    e.preventDefault();
    send({ type: "keydown", key: e.key });
    send({ type: "keyup", key: e.key });
  }

  const live = status === "connected" && frameUrl;
  const statusLabel =
    status === "connected" ? "Live" : status === "reconnecting" ? "Reconnecting…" : status === "failed" ? "Disconnected" : status.startsWith("error") ? "Error" : "Connecting…";

  return (
    <div className="space-y-3">
      {!compact && (
        <div className="rounded-xl border border-warn/20 bg-warn-soft px-4 py-3 text-[13px] text-ink-2">
          Use your LinkedIn <b className="text-ink">email + password</b>. &quot;Continue with Google/Apple&quot; won&apos;t work here, because those
          providers block sign-in from automated browsers.
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-line-strong bg-panel-2 shadow-2xl">
        {/* browser chrome */}
        <div className="flex items-center gap-3 border-b border-line px-3 py-2">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-white/10" />
            <span className="size-2.5 rounded-full bg-white/10" />
            <span className="size-2.5 rounded-full bg-white/10" />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-panel px-2.5 py-1 text-xs text-muted">
            <ShieldCheck className="size-3.5 shrink-0 text-success" />
            <span className="truncate">{currentUrl || "linkedin.com"}</span>
          </div>
          <span
            className={cx(
              "inline-flex items-center gap-1.5 text-xs font-medium",
              live ? "text-success" : status === "failed" || status.startsWith("error") ? "text-danger" : "text-muted"
            )}
          >
            <span className={cx("size-1.5 rounded-full bg-current", live && "animate-pulse")} />
            {statusLabel}
          </span>
          {focused && (
            <span className="hidden items-center gap-1 text-xs text-accent sm:inline-flex">
              <Keyboard className="size-3.5" /> Typing goes to LinkedIn
            </span>
          )}
        </div>

        <div className="relative w-full aspect-[16/10] bg-black">
          <input
            ref={keyboardInputRef}
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Keyboard input for the live LinkedIn view"
            className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
            onInput={handleInput}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />

          {frameUrl ? (
            <img
              ref={imgRef}
              src={frameUrl}
              alt="LinkedIn live view"
              className={cx("w-full h-full select-none cursor-none touch-none", focused && "ring-2 ring-inset ring-accent/50")}
              draggable={false}
              onPointerMove={handlePointerMove}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => setCursor(null)}
              onWheel={handleWheel}
            />
          ) : (
            <div className="w-full h-full flex flex-col gap-3 items-center justify-center text-muted text-sm text-center px-6">
              {status === "failed" ? (
                <>
                  <span className="max-w-sm">
                    Couldn&apos;t keep a browser session open. The server may be out of memory or restarting. Wait a moment, then try again.
                  </span>
                  <Button size="sm" icon={RefreshCw} onClick={() => setAttempt((n) => n + 1)}>
                    Retry
                  </Button>
                </>
              ) : (
                <>
                  <Spinner className="size-6" />
                  <span>
                    {status === "reconnecting"
                      ? "Connection dropped, reconnecting… (the server may be waking up)"
                      : "Starting your private browser… this can take ~15s the first time"}
                  </span>
                </>
              )}
            </div>
          )}

          {cursor && (
            <div
              className="pointer-events-none absolute -translate-x-0.5 -translate-y-0.5"
              style={{ left: `${cursor.xPct}%`, top: `${cursor.yPct}%` }}
            >
              <svg width="22" height="22" viewBox="0 0 22 22" className={`drop-shadow transition-transform ${pressed ? "scale-90" : ""}`}>
                <path
                  d="M2 1 L2 18 L6.5 14.5 L9.5 20.5 L12 19.3 L9 13.3 L15 13 Z"
                  fill={pressed ? "#4f8cff" : "white"}
                  stroke="black"
                  strokeWidth="1"
                />
              </svg>
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-faint">
        This is your own isolated browser on the server. Your password goes straight into LinkedIn&apos;s page, never through this app.
      </p>
    </div>
  );
}
