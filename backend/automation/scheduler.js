const User = require("../models/User");
const settingsRepo = require("../models/settingsRepo");
const browserPool = require("./browserPool");
const runner = require("./runner");
const { isLinkedInLoggedInUrl } = require("./linkedinStatus");

const CHECK_INTERVAL_MS = 15 * 60 * 1000;

async function tick() {
  const users = await User.find({}, "_id");

  for (const user of users) {
    const userId = String(user._id);
    try {
      const settings = await settingsRepo.getAll(userId);
      if (!settings.auto_apply_enabled) continue;
      if (runner.isRunning(userId) || browserPool.isLocked(userId)) continue;
      if (!(settings.target_roles?.length || settings.search_keywords)) continue;

      // Re-attaches to this user's persisted browser profile (restoring their
      // LinkedIn session from disk if the server restarted).
      const loggedIn = await browserPool.withLock(userId, async () => {
        const page = await browserPool.getPage(userId);
        if (!isLinkedInLoggedInUrl(page.url())) {
          await page
            .goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded", timeout: 45000 })
            .catch(() => {});
        }
        return isLinkedInLoggedInUrl(page.url());
      });
      if (!loggedIn) continue;

      console.log(`[scheduler] starting background run for user ${userId}`);
      runner.kick(userId, { mode: "full", trigger: "scheduled" });
    } catch (err) {
      console.error(`[scheduler] tick error for user ${userId}:`, err.message);
    }
  }
}

function start() {
  tick().catch((err) => console.error("[scheduler] initial tick failed:", err.message));
  setInterval(() => {
    tick().catch((err) => console.error("[scheduler] tick failed:", err.message));
  }, CHECK_INTERVAL_MS).unref();
  console.log(`[scheduler] started, checking every ${CHECK_INTERVAL_MS / 60000} minutes`);
}

module.exports = { start };
