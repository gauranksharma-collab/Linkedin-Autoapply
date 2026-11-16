const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const Application = require("../models/Application");
const JobListing = require("../models/JobListing");
const PendingQuestion = require("../models/PendingQuestion");
const browserPool = require("../automation/browserPool");
const { applyToJob, confirmSubmit } = require("../automation/easyApply");

const router = express.Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const filter = { userId: req.userId };
    if (req.query.status) filter.status = { $in: String(req.query.status).split(",") };
    const applications = await Application.find(filter)
      .populate("job_listing_id")
      .sort({ updatedAt: -1 })
      .limit(Math.min(500, Number(req.query.limit) || 300));
    res.json(applications);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const application = await Application.findOne({ _id: req.params.id, userId: req.userId }).populate("job_listing_id");
    if (!application) return res.status(404).json({ error: "Application not found" });
    res.json(application);
  } catch (err) {
    next(err);
  }
});

// Apply to a single job right now (skips the queue).
router.post("/:jobListingId/apply", async (req, res, next) => {
  try {
    const jobListing = await JobListing.findOne({ _id: req.params.jobListingId, userId: req.userId });
    if (!jobListing) return res.status(404).json({ error: "Job listing not found" });
    const result = await browserPool.withLock(req.userId, () => applyToJob(req.userId, jobListing));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// body: { overrides?: [{ question, answer, inputType }] } — your edits to the
// reviewed answers; they're also saved for future applications.
router.post("/:id/confirm-submit", async (req, res, next) => {
  try {
    const overrides = Array.isArray(req.body?.overrides) ? req.body.overrides : [];
    const result = await confirmSubmit(req.userId, req.params.id, overrides);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/skip", async (req, res, next) => {
  try {
    const application = await Application.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { status: "skipped" },
      { new: true }
    );
    if (!application) return res.status(404).json({ error: "Application not found" });
    await PendingQuestion.updateMany(
      { userId: req.userId, application_id: application._id, status: "open" },
      { $set: { status: "dismissed", resolved_at: new Date() } }
    );
    await JobListing.updateOne(
      { _id: application.job_listing_id, userId: req.userId },
      { $set: { status: "dismissed", skip_reason: "Skipped by you" } }
    );
    res.json(application);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/retry", async (req, res, next) => {
  try {
    const application = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
      status: { $in: ["skipped", "error"] },
    });
    if (!application) return res.status(404).json({ error: "No skipped or failed application with that id" });

    application.status = "pending";
    application.error_message = null;
    application.answers_json = [];
    await application.save();
    await JobListing.updateOne(
      { _id: application.job_listing_id, userId: req.userId },
      { $set: { status: "queued", skip_reason: null } }
    );
    res.json(application);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
