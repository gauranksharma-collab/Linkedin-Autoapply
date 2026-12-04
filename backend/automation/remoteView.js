// Streams the headless browser's screen to the client over the WebSocket.
//
// Two things keep it responsive on a slow/remote link:
//  1. Frames are raw JPEG bytes (binary WS messages), not base64 inside JSON —
//     ~33% less to send and no JSON parse per frame.
//  2. Backpressure: we only acknowledge a CDP frame once the socket has drained,
//     and we *drop* frames that arrive while it's still congested. CDP won't
//     produce the next frame until we ack, so the stream self-throttles to
//     whatever the connection can actually carry instead of piling up lag.

const JPEG_QUALITY = 55;
const MAX_WIDTH = 1024;
const MAX_HEIGHT = 640;
// 1 = every frame. 2 roughly halves server encode cost at a tiny smoothness cost.
const EVERY_NTH_FRAME = 2;

async function startScreencast(page, onFrame) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: JPEG_QUALITY,
    maxWidth: MAX_WIDTH,
    maxHeight: MAX_HEIGHT,
    everyNthFrame: EVERY_NTH_FRAME,
  });

  cdp.on("Page.screencastFrame", async (frame) => {
    // onFrame resolves only when it's OK to request the next frame (socket
    // drained). Acking after that is what paces CDP to the link speed.
    try {
      await onFrame(Buffer.from(frame.data, "base64"));
    } catch {
      // client gone / send failed — still ack so the session can continue
    }
    try {
      await cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId });
    } catch {
      // session may already be gone (page navigated/closed)
    }
  });

  return cdp;
}

async function stopScreencast(cdp) {
  try {
    await cdp.send("Page.stopScreencast");
  } catch {
    // ignore
  }
  try {
    await cdp.detach();
  } catch {
    // ignore
  }
}

async function applyInput(page, msg) {
  switch (msg.type) {
    case "mousemove":
      await page.mouse.move(msg.x, msg.y);
      break;
    case "mousedown":
      await page.mouse.move(msg.x, msg.y);
      await page.mouse.down({ button: msg.button || "left" });
      break;
    case "mouseup":
      await page.mouse.move(msg.x, msg.y);
      await page.mouse.up({ button: msg.button || "left" });
      break;
    case "wheel":
      await page.mouse.wheel(msg.deltaX || 0, msg.deltaY || 0);
      break;
    case "keydown":
      await page.keyboard.down(msg.key);
      break;
    case "keyup":
      await page.keyboard.up(msg.key);
      break;
    case "insertText":
      await page.keyboard.insertText(msg.text);
      break;
    default:
      break;
  }
}

module.exports = { startScreencast, stopScreencast, applyInput };
