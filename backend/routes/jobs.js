const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const JobListing = require("../models/JobListing");
const Application = require("../models/Application");
const browserPool = require("../automation/browserPool");
const runner = require("../automation/runner");
const { scrapeNewJobs } = require("../automation/jobScraper");

const router = express.Router();
router.use(requireAuth);

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

router.get("/", async (req, res, next) => {
  try {
    const filter = { userId: req.userId };
    if (req.query.status) filter.status = { $in: String(req.query.status).split(",") };
    if (req.query.q) {
      const rx = new RegExp(escapeRegExp(String(req.query.q).slice(0, 80)), "i");
      filter.$or = [{ title: rx }, { company: rx }, { location: rx }];
    }
    const limit = Math.min(500, Number(req.query.limit) || 200);
    const jobs = await JobListing.find(filter).select("-description").sort({ scraped_at: -1 }).limit(limit).lean();

    const applications = await Application.find({
      userId: req.userId,
      job_listing_id: { $in: jobs.map((j) => j._id) },
    })
      .sort({ updatedAt: -1 })
      .lean();
    const latestByJob = new Map();
    for (const app of applications) {
      const key = String(app.job_listing_id);
      if (!latestByJob.has(key)) latestByJob.set(key, app);
    }

    res.json(
      jobs.map((job) => {
        const app = latestByJob.get(String(job._id));
        return {
          ...job,
          application: app
            ? {
                id: app._id,
                status: app.status,
                answers_json: app.answers_json,
                error_message: app.error_message,
                submitted_at: app.submitted_at,
              }
            : null,
        };
      })
    );
  } catch (err) {
    next(err);
  }
});

router.get("/counts", async (req, res, next) => {
  try {
    const rows = await JobListing.aggregate([
      { $match: { userId: new (require("mongoose").Types.ObjectId)(req.userId) } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]);
    res.json(Object.fromEntries(rows.map((r) => [r._id, r.n])));
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const job = await JobListing.findOne({ _id: req.params.id, userId: req.userId }).lean();
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json(job);
  } catch (err) {
    next(err);
  }
});

router.post("/scrape", async (req, res, next) => {
  try {
    if (runner.isRunning(req.userId)) {
      return res.status(409).json({ error: "A run is in progress — it already includes a search" });
    }
    const { saved, stats } = await browserPool.withLock(req.userId, () => scrapeNewJobs(req.userId, req.body || {}));
    res.json({ scraped: saved.length, stats });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/dismiss", async (req, res, next) => {
  try {
    const job = await JobListing.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { status: "dismissed", skip_reason: "Dismissed by you" },
      { new: true }
    );
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json(job);
  } catch (err) {
    next(err);
  }
});

// Put a job back in the queue. For jobs filtered out by the matcher this
// also marks it as approved by you, so it won't be filtered again.
router.post("/:id/retry", async (req, res, next) => {
  try {
    const job = await JobListing.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId, status: { $in: ["failed", "dismissed", "skipped"] } },
      { $set: { status: "queued", skip_reason: null, user_approved: true } },
      { new: true }
    );
    if (!job) return res.status(404).json({ error: "No failed, skipped or dismissed job with that id" });
    await Application.updateMany(
      { userId: req.userId, job_listing_id: job._id, status: { $in: ["error", "skipped"] } },
      { $set: { status: "pending", error_message: null, answers_json: [] } }
    );
    res.json(job);
  } catch (err) {
    next(err);
  }
});

router.post("/retry-failed", async (req, res, next) => {
  try {
    const failed = await JobListing.find({ userId: req.userId, status: "failed" }, "_id").lean();
    await JobListing.updateMany({ _id: { $in: failed.map((j) => j._id) } }, { $set: { status: "queued", skip_reason: null } });
    await Application.updateMany(
      { userId: req.userId, job_listing_id: { $in: failed.map((j) => j._id) }, status: "error" },
      { $set: { status: "pending", error_message: null, answers_json: [] } }
    );
    res.json({ retried: failed.length });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
