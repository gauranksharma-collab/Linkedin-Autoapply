import { useEffect, useRef, useState } from "react";
import { api, wsBase } from "../api/client";

const VIEWPORT = { width: 1280, height: 800 };
const MOUSEMOVE_THROTTLE_MS = 30;
const MAX_RETRIES = 4;

export default function RemoteBrowserView({ onStatus }) {
  const imgRef = useRef(null);
  const wsRef = useRef(null);
  const lastMoveSentRef = useRef(0);
  const keyboardInputRef = useRef(null);
  const [frameUrl, setFrameUrl] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(null); // { xPct, yPct } in display space
  const [pressed, setPressed] = useState(false);
  const [isTouch] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
  );
  const [attempt, setAttempt] = useState(0);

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

        ws.onopen = () => {
          if (wsRef.current !== ws) return;
          retryDelayMs = 2000;
          retriesLeft = MAX_RETRIES;
          setStatus("connected");
        };
        ws.onclose = () => {
          if (wsRef.current !== ws) return;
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
          const msg = JSON.parse(event.data);
          if (msg.type === "frame") {
            setFrameUrl(`data:image/jpeg;base64,${msg.data}`);
          } else if (msg.type === "status") {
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

  function handleKeyDown(e) {
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return;
    e.preventDefault();
    send({ type: "keydown", key: e.key });
    send({ type: "keyup", key: e.key });
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm text-white/60">
        <span>Status: {status}</span>
        {focused && <span className="text-blue-400">Live — typed keys go to LinkedIn</span>}
      </div>

      <div className="rounded-lg bg-yellow-500/10 text-yellow-400 text-xs px-3 py-2">
        Use your LinkedIn email + password below — the "Continue with Google" / "Sign in with
        Apple" buttons won't work here. Google and Apple block OAuth sign-in from automated or
        embedded browser sessions as a security measure, regardless of who's actually typing.
      </div>

      <div className="relative w-full aspect-[16/10] bg-black rounded-xl overflow-hidden border border-white/10">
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
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />

        {frameUrl ? (
          <img
            ref={imgRef}
            src={frameUrl}
            alt="LinkedIn live view"
            className="w-full h-full select-none cursor-none touch-none"
            draggable={false}
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setCursor(null)}
            onWheel={handleWheel}
          />
        ) : (
          <div className="w-full h-full flex flex-col gap-3 items-center justify-center text-white/40 text-sm text-center px-6">
            {status === "failed" ? (
              <>
                <span>
                  Couldn't keep a browser session open. The server may be out of memory or
                  restarting — wait a moment, then try again.
                </span>
                <button
                  onClick={() => setAttempt((n) => n + 1)}
                  className="rounded-lg bg-white/10 hover:bg-white/20 transition-colors px-4 py-2 text-sm font-medium text-white"
                >
                  Retry
                </button>
              </>
            ) : status === "reconnecting" ? (
              <span>Connection dropped — reconnecting... (the server may be waking up, this can take a bit)</span>
            ) : (
              <span>Connecting to your browser session...</span>
            )}
          </div>
        )}

        {cursor && (
          <div
            className="pointer-events-none absolute -translate-x-0.5 -translate-y-0.5"
            style={{ left: `${cursor.xPct}%`, top: `${cursor.yPct}%` }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 22 22"
              className={`drop-shadow transition-transform ${pressed ? "scale-90" : ""}`}
            >
              <path
                d="M2 1 L2 18 L6.5 14.5 L9.5 20.5 L12 19.3 L9 13.3 L15 13 Z"
                fill={pressed ? "#3b82f6" : "white"}
                stroke="black"
                strokeWidth="1"
              />
            </svg>
          </div>
        )}
      </div>
      <p className="text-xs text-white/40">
        This is your own isolated browser running on the server. Log in exactly as you normally
        would — your password goes straight into LinkedIn's page, never through this app.
      </p>
    </div>
  );
}
