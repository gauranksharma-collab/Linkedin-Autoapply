const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const settingsRepo = require("../models/settingsRepo");

const router = express.Router();
router.use(requireAuth);

const bool = (v) => v === true || v === "true";
const num = (min, max) => (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
};
const list = (max) => (v) =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))].slice(0, max) : undefined;
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const oneOf = (...allowed) => (v) => (allowed.includes(v) ? v : undefined);
const codes = (allowed) => (v) => (Array.isArray(v) ? v.map(String).filter((c) => allowed.includes(c)) : undefined);

// Only these keys can be written from the client, each coerced to its type.
const FIELDS = {
  auto_apply_enabled: bool,
  review_before_submit: bool,
  daily_action_cap: num(1, 150),
  min_delay_ms: num(1000, 120000),
  max_delay_ms: num(1000, 300000),
  target_roles: list(8),
  search_keywords: str,
  search_location: str,
  exclude_keywords: list(40),
  exclude_companies: list(60),
  experience_levels: codes(["1", "2", "3", "4", "5", "6"]),
  work_types: codes(["1", "2", "3"]),
  date_posted: oneOf("any", "day", "week", "month"),
  easy_apply_only: bool,
  ai_match_enabled: bool,
  min_match_score: num(0, 100),
  ai_answers_enabled: bool,
  ai_min_confidence: num(0, 1),
  onboarding_completed: bool,
};

router.get("/", async (req, res, next) => {
  try {
    res.json(await settingsRepo.getAll(req.userId));
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req, res, next) => {
  try {
    const updates = {};
    for (const [key, coerce] of Object.entries(FIELDS)) {
      if (!(key in (req.body || {}))) continue;
      const value = coerce(req.body[key]);
      if (value !== undefined) updates[key] = value;
    }
    const current = await settingsRepo.getAll(req.userId);
    const min = updates.min_delay_ms ?? current.min_delay_ms;
    const max = updates.max_delay_ms ?? current.max_delay_ms;
    if (max < min) updates.max_delay_ms = min;
    res.json(await settingsRepo.setMany(req.userId, updates));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
