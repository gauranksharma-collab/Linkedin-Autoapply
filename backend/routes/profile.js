const express = require("express");
const path = require("path");
const { requireAuth } = require("../middleware/requireAuth");
const { uploadResume } = require("../middleware/upload");
const { uploadResumeToCloudinary } = require("../config/cloudinary");
const { extractText } = require("../utils/resumeTextExtractor");
const { parseResumeProfile } = require("../utils/resumeProfileParser");
const { totalExperienceYears } = require("../utils/experience");
const Profile = require("../models/Profile");
const profileRepo = require("../models/profileRepo");
const settingsRepo = require("../models/settingsRepo");

const router = express.Router();
router.use(requireAuth);

const STRING_FIELDS = [
  "full_name", "email", "phone", "location", "headline", "summary", "linkedin_url",
  "portfolio_url", "github_url", "current_ctc", "expected_ctc", "notice_period",
];
const SCREENING_FIELDS = Object.keys(Profile.schema.path("screening").schema.paths).filter((k) => k !== "_id");

function professional(experience) {
  const pro = (experience || []).filter((e) => !/intern/i.test(`${e?.type || ""} ${e?.title || ""}`));
  return pro.length ? pro : experience || [];
}

function serialize(profile) {
  if (!profile) return null;
  const obj = profile.toObject ? profile.toObject() : profile;
  return { ...obj, experience_years: profile.experienceYears ? profile.experienceYears() : obj.total_experience_years ?? null };
}

router.get("/", async (req, res, next) => {
  try {
    res.json(serialize(await profileRepo.get(req.userId)));
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req, res, next) => {
  try {
    const body = req.body || {};
    const update = {};
    for (const key of STRING_FIELDS) {
      if (key in body) update[key] = body[key] === null ? "" : String(body[key]).trim();
    }
    if (Array.isArray(body.skills_json)) {
      update.skills_json = [...new Set(body.skills_json.map((s) => String(s).trim()).filter(Boolean))].slice(0, 60);
    }
    if (Array.isArray(body.experience_json)) {
      update.experience_json = body.experience_json.filter((e) => e && (e.title || e.company));
      update.total_experience_years = totalExperienceYears(professional(update.experience_json));
    }
    if (Array.isArray(body.education_json)) update.education_json = body.education_json.filter(Boolean);
    if ("experience_years_override" in body) {
      const v = body.experience_years_override;
      update.experience_years_override = v === null || v === "" ? undefined : Math.max(0, Number(v));
      if (Number.isNaN(update.experience_years_override)) delete update.experience_years_override;
    }

    const doc = await Profile.findOne({ userId: req.userId });
    const target = doc || new Profile({ userId: req.userId });
    target.set(update);
    if ("experience_years_override" in body && update.experience_years_override === undefined) {
      target.experience_years_override = undefined;
    }
    if (body.screening && typeof body.screening === "object") {
      for (const key of SCREENING_FIELDS) {
        if (key in body.screening) target.set(`screening.${key}`, String(body.screening[key] ?? "").trim());
      }
    }
    await target.save();
    res.json(serialize(target));
  } catch (err) {
    next(err);
  }
});

router.post("/import-resume", uploadResume.single("resume"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No résumé file uploaded" });

    const ext = path.extname(req.file.originalname);
    const { text, ocrUsed } = await extractText(req.file.path, ext);
    if (!text) {
      return res.status(422).json({ error: "Could not extract any text from this résumé — please try a different file" });
    }

    let resumeUrl = null;
    try {
      const uploaded = await uploadResumeToCloudinary(req.file.path, req.userId);
      resumeUrl = uploaded.url;
    } catch (err) {
      console.error("Cloudinary upload failed, keeping local temp path:", err.message);
      resumeUrl = req.file.path;
    }

    const parsed = await parseResumeProfile(text);
    const { suggested_roles: suggestedRoles = [], ...profileFields } = parsed || {};

    // Don't let a fresh upload wipe answers the user already gave.
    const existing = await profileRepo.get(req.userId);
    const keep = {};
    for (const key of ["current_ctc", "expected_ctc", "notice_period"]) {
      if (existing?.[key] && !profileFields[key]) keep[key] = existing[key];
    }
    for (const key of Object.keys(profileFields)) {
      if (profileFields[key] === null || profileFields[key] === undefined) delete profileFields[key];
    }

    const profile = await profileRepo.upsert(req.userId, {
      raw_resume_text: text,
      resume_file_path: resumeUrl,
      resume_file_name: req.file.originalname,
      ocr_used: Boolean(ocrUsed),
      ...profileFields,
      ...keep,
    });

    // Target roles — not raw skills — drive the job search. Searching for
    // "Python Django AWS" returns every job that mentions any of them, in any
    // domain; searching for "Backend Engineer" returns backend jobs.
    const settings = await settingsRepo.getAll(req.userId);
    const settingsUpdate = {};
    if (!settings.target_roles?.length) {
      const fallbackRole = profileFields.experience_json?.[0]?.title;
      const roles = suggestedRoles.length ? suggestedRoles : fallbackRole ? [fallbackRole] : [];
      if (roles.length) settingsUpdate.target_roles = roles.slice(0, 4);
    }
    if (!settings.search_location && profileFields.location) settingsUpdate.search_location = profileFields.location;
    if (Object.keys(settingsUpdate).length) await settingsRepo.setMany(req.userId, settingsUpdate);

    res.json({
      profile: serialize(profile),
      aiParsed: Boolean(parsed),
      suggestedRoles,
      settingsUpdated: settingsUpdate,
      warning: parsed ? null : "AI structuring failed — the raw résumé text was saved; please fill in the fields manually.",
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
