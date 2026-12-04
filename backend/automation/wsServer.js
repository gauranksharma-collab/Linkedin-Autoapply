const { WebSocketServer } = require("ws");
const { parse } = require("url");
const { consumeTicket } = require("../utils/wsTickets");
const browserPool = require("./browserPool");
const { startScreencast, stopScreencast, applyInput } = require("./remoteView");
const { isLinkedInLoggedInUrl } = require("./linkedinStatus");
const settingsRepo = require("../models/settingsRepo");

function attachWsServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    const { pathname, query } = parse(req.url, true);
    if (pathname !== "/ws/browser") {
      socket.destroy();
      return;
    }

    const userId = consumeTicket(query.ticket);
    if (!userId) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, userId);
    });
  });

  wss.on("connection", async (ws, userId) => {
    browserPool.attachViewer(userId);
    let cdp = null;
    let onNavigate = null;
    let watchedPage = null;
    let closed = false;

    // Registered up front: setup below can take seconds (launching Chromium),
    // and a close during — or a failure of — that setup must still release
    // the viewer, or the browser is never considered idle again.
    const cleanup = async () => {
      if (watchedPage && onNavigate) watchedPage.off("framenavigated", onNavigate);
      onNavigate = null;
      if (cdp) await stopScreencast(cdp);
      cdp = null;
    };
    ws.on("close", async () => {
      closed = true;
      browserPool.detachViewer(userId);
      await cleanup();
    });

    const send = (payload) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
    };

    // Screen frames go as raw binary (control messages stay JSON text, so the
    // client tells them apart by message type). We only let the next frame
    // through once the socket has drained below this threshold, and drop
    // whatever arrives while it's still backed up — this is what stops the
    // stream from lagging further and further behind on a slow link.
    const FRAME_BUFFER_LIMIT = 192 * 1024;
    const sendFrame = (buf) =>
      new Promise((resolve) => {
        if (ws.readyState !== ws.OPEN) return resolve();
        if (ws.bufferedAmount > FRAME_BUFFER_LIMIT) {
          // congested: drop this frame, wait for drain before acking the next
          const start = Date.now();
          const poll = setInterval(() => {
            if (ws.readyState !== ws.OPEN || ws.bufferedAmount <= FRAME_BUFFER_LIMIT || Date.now() - start > 1000) {
              clearInterval(poll);
              resolve();
            }
          }, 20);
          return;
        }
        ws.send(buf, resolve);
      });

    try {
      const page = await browserPool.getPage(userId);

      if (!page.url().startsWith("https://www.linkedin.com")) {
        await page
          .goto("https://www.linkedin.com/login", { waitUntil: "domcontentloaded", timeout: 45000 })
          .catch((err) => send({ type: "error", message: `Navigation failed: ${err.message}` }));
      }

      cdp = await startScreencast(page, sendFrame);

      // Report login state on every navigation, so the UI flips to
      // "connected" the moment the user finishes logging in.
      let lastLoggedIn = null;
      const reportStatus = () => {
        const loggedIn = isLinkedInLoggedInUrl(page.url());
        send({ type: "status", loggedIn, url: page.url() });
        if (loggedIn && lastLoggedIn !== true) {
          settingsRepo.setMany(userId, { linkedin_logged_in_at: new Date() }).catch(() => {});
        }
        lastLoggedIn = loggedIn;
      };
      reportStatus();
      onNavigate = (frame) => {
        if (frame === page.mainFrame()) reportStatus();
      };
      page.on("framenavigated", onNavigate);
      watchedPage = page;

      // Input is processed as a strict FIFO queue so concurrent async handlers
      // never race on the same Playwright page (which caused clicks to land
      // out of order relative to the mousemove that preceded them). A flood of
      // mousemove events would otherwise back up behind that queue, so any
      // not-yet-processed mousemove is replaced in place rather than piling up
      // — mousedown/mouseup/keys always keep their own queue slot.
      const queue = [];
      let pendingMoveIndex = -1;
      let processing = false;

      async function processQueue() {
        if (processing) return;
        processing = true;
        while (queue.length) {
          const msg = queue.shift();
          if (pendingMoveIndex === 0) pendingMoveIndex = -1;
          else if (pendingMoveIndex > 0) pendingMoveIndex -= 1;
          try {
            await applyInput(page, msg);
          } catch (err) {
            send({ type: "error", message: err.message });
          }
        }
        processing = false;
      }

      ws.on("message", (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.type === "ping") {
          send({ type: "pong" });
          return;
        }
        browserPool.touch(userId);

        if (msg.type === "mousemove") {
          if (pendingMoveIndex !== -1) {
            queue[pendingMoveIndex] = msg;
            return;
          }
          pendingMoveIndex = queue.length;
        }
        queue.push(msg);
        processQueue();
      });
      if (closed) await cleanup();
    } catch (err) {
      send({ type: "error", message: err.message });
      ws.close();
    }
  });

  return wss;
}

module.exports = { attachWsServer };
