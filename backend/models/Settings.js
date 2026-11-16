const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },

    // Automation
    auto_apply_enabled: { type: Boolean, default: false }, // background scheduler only
    review_before_submit: { type: Boolean, default: true },
    daily_action_cap: { type: Number, default: 30 },
    min_delay_ms: { type: Number, default: 4000 },
    max_delay_ms: { type: Number, default: 12000 },

    // Job targeting — the thing that keeps applications inside your domain
    target_roles: { type: [String], default: [] }, // each one is its own LinkedIn search
    search_keywords: { type: String, default: "" }, // legacy single query, used if no roles
    search_location: { type: String, default: "" },
    exclude_keywords: { type: [String], default: [] }, // title words that disqualify a job
    exclude_companies: { type: [String], default: [] },
    experience_levels: { type: [String], default: [] }, // LinkedIn f_E codes "1".."6"
    work_types: { type: [String], default: [] }, // LinkedIn f_WT codes "1" onsite, "2" remote, "3" hybrid
    date_posted: { type: String, enum: ["any", "day", "week", "month"], default: "week" },
    easy_apply_only: { type: Boolean, default: true },

    // AI
    ai_match_enabled: { type: Boolean, default: true },
    min_match_score: { type: Number, default: 60, min: 0, max: 100 },
    ai_answers_enabled: { type: Boolean, default: true },
    ai_min_confidence: { type: Number, default: 0.7, min: 0, max: 1 },

    // Bookkeeping
    linkedin_logged_in_at: Date,
    onboarding_completed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Settings", settingsSchema);
