const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const runner = require("../automation/runner");

const router = express.Router();
router.use(requireAuth);

// body: { mode: "full" | "apply" } — "apply" skips the LinkedIn search and only
// works through jobs already in the queue.
router.post("/start", (req, res) => {
  if (runner.isRunning(req.userId)) return res.status(409).json({ error: "A run is already in progress" });
  const mode = req.body?.mode === "apply" ? "apply" : "full";
  runner.kick(req.userId, { mode, trigger: "manual" });
  res.json({ started: true, mode });
});

router.post("/stop", (req, res) => {
  runner.requestStop(req.userId);
  res.json({ stopping: true });
});

router.get("/status", (req, res) => {
  res.json(runner.getStatus(req.userId));
});

module.exports = router;
