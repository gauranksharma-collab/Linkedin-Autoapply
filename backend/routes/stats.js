const express = require("express");
const mongoose = require("mongoose");
const { requireAuth } = require("../middleware/requireAuth");
const Application = require("../models/Application");
const JobListing = require("../models/JobListing");
const PendingQuestion = require("../models/PendingQuestion");
const Profile = require("../models/Profile");
const settingsRepo = require("../models/settingsRepo");
const { appliedTodayCount } = require("../automation/rateLimiter");
const { isAiConfigured } = require("../utils/groqClient");

const router = express.Router();
router.use(requireAuth);

// One call for everything the dashboard header, sidebar badges and setup
// checklist need.
router.get("/", async (req, res, next) => {
  try {
    const userId = req.userId;
    const oid = new mongoose.Types.ObjectId(userId);
    const since = new Date(Date.now() - 13 * 24 * 3600 * 1000);
    since.setHours(0, 0, 0, 0);

    const [settings, profile, appliedToday, jobRows, appRows, pendingKeys, daily, avgMatch] = await Promise.all([
      settingsRepo.getAll(userId),
      Profile.findOne({ userId }).lean(),
      appliedTodayCount(userId),
      JobListing.aggregate([{ $match: { userId: oid } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Application.aggregate([{ $match: { userId: oid } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      PendingQuestion.distinct("question_normalized", { userId, status: "open" }),
      Application.aggregate([
        { $match: { userId: oid, status: "submitted", submitted_at: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$submitted_at" } }, n: { $sum: 1 } } },
      ]),
      JobListing.aggregate([
        { $match: { userId: oid, status: "applied", match_score: { $type: "number" } } },
        { $group: { _id: null, avg: { $avg: "$match_score" } } },
      ]),
    ]);

    const jobs = Object.fromEntries(jobRows.map((r) => [r._id, r.n]));
    const apps = Object.fromEntries(appRows.map((r) => [r._id, r.n]));
    const s = profile?.screening || {};

    const days = [];
    const byDay = Object.fromEntries(daily.map((d) => [d._id, d.n]));
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000).toISOString().slice(0, 10);
      days.push({ date: d, submitted: byDay[d] || 0 });
    }

    const setup = {
      resume: Boolean(profile?.raw_resume_text),
      targeting: Boolean(settings.target_roles?.length),
      screening: Boolean(profile?.expected_ctc && profile?.notice_period && s.work_authorized && s.requires_sponsorship),
      linkedin: Boolean(settings.linkedin_logged_in_at),
    };

    res.json({
      appliedToday,
      dailyCap: settings.daily_action_cap,
      totalSubmitted: apps.submitted || 0,
      awaitingReview: apps.awaiting_review || 0,
      pendingQuestions: pendingKeys.length,
      jobs,
      queued: jobs.queued || 0,
      avgMatchScore: avgMatch[0] ? Math.round(avgMatch[0].avg) : null,
      daily: days,
      autoApplyEnabled: settings.auto_apply_enabled,
      reviewBeforeSubmit: settings.review_before_submit,
      aiConfigured: isAiConfigured(),
      setup,
      setupComplete: Object.values(setup).every(Boolean),
      onboardingCompleted: settings.onboarding_completed,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
