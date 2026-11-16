const path = require("path");
const { chromium } = require("playwright");
const { BROWSER_PROFILES_DIR } = require("../config/paths");

// A resident Chromium is the single largest thing in this process, so it is
// released quickly once nobody is watching and no run is in flight, rather than
// idling for tens of minutes and leaving nothing for the next launch.
const IDLE_TIMEOUT_MS = 3 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 1000;

// One browser at a time, process-wide. Each context costs several hundred MB, so
// a second concurrent launch is what pushes a small instance into an OOM kill —
// and that kills the API along with it, not just the run that asked for it.
const MAX_CONCURRENT_CONTEXTS = 1;

// userId -> { context, page, viewerCount, lastActivity, runnerActive }
const pool = new Map();

// Chromium's defaults assume a desktop: it maps /dev/shm for shared memory (only
// ~64MB in a container, so it crashes once that fills), keeps a GPU process and
// background services alive, and lets each renderer grow a large V8 heap. On a
// small instance that adds up to an OOM kill of the whole container the moment a
// heavy page like LinkedIn loads, which takes the API down with it.
const CONTAINER_CHROMIUM_ARGS = [
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-sync",
  "--mute-audio",
  "--no-first-run",
];

async function launchContext(userId) {
  const profileDir = path.join(BROWSER_PROFILES_DIR, userId);
  return chromium.launchPersistentContext(profileDir, {
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: CONTAINER_CHROMIUM_ARGS,
  });
}

async function getOrLaunchContext(userId) {
  let entry = pool.get(userId);
  if (entry) return entry;

  while (pool.size >= MAX_CONCURRENT_CONTEXTS) {
    const idleUserId = [...pool].find(([, e]) => e.viewerCount === 0 && !e.runnerActive)?.[0];
    if (!idleUserId) {
      throw new Error("Another browser session is currently active — try again in a moment");
    }
    await closeContext(idleUserId);
  }

  const context = await launchContext(userId);
  entry = { context, page: null, viewerCount: 0, lastActivity: Date.now(), runnerActive: false };
  pool.set(userId, entry);
  return entry;
}

async function getPage(userId) {
  const entry = await getOrLaunchContext(userId);
  if (!entry.page || entry.page.isClosed()) {
    entry.page = entry.context.pages()[0] || (await entry.context.newPage());
  }
  touch(userId);
  return entry.page;
}

function touch(userId) {
  const entry = pool.get(userId);
  if (entry) entry.lastActivity = Date.now();
}

function attachViewer(userId) {
  const entry = pool.get(userId);
  if (entry) {
    entry.viewerCount += 1;
    touch(userId);
  }
}

function detachViewer(userId) {
  const entry = pool.get(userId);
  if (entry) {
    entry.viewerCount = Math.max(0, entry.viewerCount - 1);
    touch(userId);
  }
}

function setRunnerActive(userId, active) {
  const entry = pool.get(userId);
  if (entry) entry.runnerActive = active;
}

async function closeContext(userId) {
  const entry = pool.get(userId);
  if (!entry) return;
  pool.delete(userId);
  try {
    await entry.context.close();
  } catch {
    // already closed
  }
}

function isActive(userId) {
  return pool.has(userId);
}

// Every piece of automation for a user drives the same single page, so two of
// them at once (the runner plus a "Confirm & submit" click) would trample each
// other's navigation. This serialises them per user.
const locks = new Map(); // userId -> Promise tail

async function withLock(userId, fn) {
  const previous = locks.get(userId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  locks.set(userId, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(userId) === tail) locks.delete(userId);
  }
}

function isLocked(userId) {
  return locks.has(userId);
}

setInterval(() => {
  const now = Date.now();
  for (const [userId, entry] of pool) {
    if (entry.viewerCount > 0 || entry.runnerActive) continue;
    if (now - entry.lastActivity > IDLE_TIMEOUT_MS) closeContext(userId);
  }
}, SWEEP_INTERVAL_MS).unref();

module.exports = {
  getOrLaunchContext,
  getPage,
  touch,
  attachViewer,
  detachViewer,
  setRunnerActive,
  closeContext,
  isActive,
  withLock,
  isLocked,
};
