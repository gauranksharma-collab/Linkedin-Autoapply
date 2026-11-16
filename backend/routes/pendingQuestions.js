const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const PendingQuestion = require("../models/PendingQuestion");
const Application = require("../models/Application");
const JobListing = require("../models/JobListing");
const { saveAnswer, normalize } = require("../utils/questionMatcher");
const runner = require("../automation/runner");

const router = express.Router();
router.use(requireAuth);

// The same question usually blocks several applications at once ("Expected
// CTC?" on every job). Grouping means you answer it once and every waiting
// application resumes.
router.get("/", async (req, res, next) => {
  try {
    const open = await PendingQuestion.find({ userId: req.userId, status: "open" })
      .sort({ createdAt: -1 })
      .populate({ path: "application_id", populate: { path: "job_listing_id", select: "title company url match_score" } })
      .lean();

    const groups = new Map();
    for (const q of open) {
      const key = q.question_normalized || normalize(q.question_original);
      if (!groups.has(key)) {
        groups.set(key, {
          id: String(q._id),
          key,
          question: q.question_original,
          input_type: q.input_type,
          is_number: q.is_number,
          options: q.options_json || [],
          hint: q.hint,
          ai_suggestion: q.ai_suggestion,
          created_at: q.createdAt,
          ids: [],
          jobs: [],
        });
      }
      const group = groups.get(key);
      group.ids.push(String(q._id));
      if (!group.ai_suggestion && q.ai_suggestion) group.ai_suggestion = q.ai_suggestion;
      const job = q.application_id?.job_listing_id;
      if (job && !group.jobs.some((j) => String(j._id) === String(job._id))) group.jobs.push(job);
    }
    res.json([...groups.values()]);
  } catch (err) {
    next(err);
  }
});

router.get("/count", async (req, res, next) => {
  try {
    const keys = await PendingQuestion.distinct("question_normalized", { userId: req.userId, status: "open" });
    res.json({ count: keys.length });
  } catch (err) {
    next(err);
  }
});

async function releaseApplications(userId, applicationIds) {
  let ready = 0;
  for (const appId of new Set(applicationIds.map(String))) {
    const stillOpen = await PendingQuestion.countDocuments({ userId, application_id: appId, status: "open" });
    if (stillOpen > 0) continue;
    const app = await Application.findOneAndUpdate(
      { _id: appId, userId, status: "awaiting_answer" },
      { $set: { status: "pending" } },
      { new: true }
    );
    if (!app) continue;
    await JobListing.updateOne({ _id: app.job_listing_id, userId, status: "needs_input" }, { $set: { status: "queued" } });
    ready += 1;
  }
  return ready;
}

router.post("/:id/answer", async (req, res, next) => {
  try {
    const answer = req.body?.answer;
    if (answer === undefined || answer === null || String(answer).trim() === "") {
      return res.status(400).json({ error: "answer is required" });
    }
    const pending = await PendingQuestion.findOne({ _id: req.params.id, userId: req.userId });
    if (!pending) return res.status(404).json({ error: "Pending question not found" });

    const value = String(answer).trim();
    await saveAnswer(req.userId, pending.question_original, value, pending.input_type, "user");

    const key = pending.question_normalized || normalize(pending.question_original);
    const group = await PendingQuestion.find({
      userId: req.userId,
      status: "open",
      $or: [{ _id: pending._id }, { question_normalized: key }],
    });
    await PendingQuestion.updateMany(
      { _id: { $in: group.map((g) => g._id) } },
      { $set: { status: "answered", answer: value, resolved_at: new Date() } }
    );

    const ready = await releaseApplications(req.userId, group.map((g) => g.application_id));
    const resume = req.body?.resume !== false;
    const resumed = ready > 0 && resume ? runner.kick(req.userId, { mode: "apply", trigger: "answered" }) : false;

    res.json({ answered: group.length, applicationsReady: ready, resumed, runnerBusy: runner.isRunning(req.userId) && !resumed });
  } catch (err) {
    next(err);
  }
});

// "Don't apply to this one": closes every open question for the affected
// applications and takes those jobs out of the queue.
router.post("/:id/dismiss", async (req, res, next) => {
  try {
    const pending = await PendingQuestion.findOne({ _id: req.params.id, userId: req.userId });
    if (!pending) return res.status(404).json({ error: "Pending question not found" });
    const key = pending.question_normalized || normalize(pending.question_original);
    const group = await PendingQuestion.find({ userId: req.userId, status: "open", question_normalized: key });
    const appIds = [...new Set([pending, ...group].map((g) => String(g.application_id)))];

    await PendingQuestion.updateMany(
      { userId: req.userId, application_id: { $in: appIds }, status: "open" },
      { $set: { status: "dismissed", resolved_at: new Date() } }
    );
    const apps = await Application.find({ _id: { $in: appIds }, userId: req.userId });
    await Application.updateMany({ _id: { $in: appIds }, userId: req.userId }, { $set: { status: "skipped" } });
    await JobListing.updateMany(
      { _id: { $in: apps.map((a) => a.job_listing_id) }, userId: req.userId },
      { $set: { status: "dismissed", skip_reason: "Skipped by you" } }
    );
    res.json({ dismissed: appIds.length });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
