const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const { issueTicket } = require("../utils/wsTickets");
const browserPool = require("../automation/browserPool");
const runner = require("../automation/runner");
const { isLinkedInLoggedInUrl } = require("../automation/linkedinStatus");
const settingsRepo = require("../models/settingsRepo");

const router = express.Router();
router.use(requireAuth);

router.post("/session", (req, res) => {
  const ticket = issueTicket(req.userId);
  res.json({ ticket, wsPath: `/ws/browser?ticket=${ticket}` });
});

router.get("/status", async (req, res, next) => {
  try {
    // Never yank the page out from under a run that's mid-application.
    if (runner.isRunning(req.userId) || browserPool.isLocked(req.userId)) {
      const settings = await settingsRepo.getAll(req.userId);
      return res.json({ loggedIn: Boolean(settings.linkedin_logged_in_at), busy: true });
    }
    const result = await browserPool.withLock(req.userId, async () => {
      const page = await browserPool.getPage(req.userId);
      if (!isLinkedInLoggedInUrl(page.url())) {
        await page.goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded", timeout: 45000 });
      }
      return { loggedIn: isLinkedInLoggedInUrl(page.url()), url: page.url() };
    });
    await settingsRepo.setMany(req.userId, { linkedin_logged_in_at: result.loggedIn ? new Date() : null });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
