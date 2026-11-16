const mongoose = require("mongoose");

// Answers to the questions an AI must never guess (pay, notice, legal status,
// demographics). Asked once up front during setup, then reused everywhere.
const screeningSchema = new mongoose.Schema(
  {
    work_authorized: { type: String, default: "" }, // "yes" | "no" | ""
    authorized_countries: { type: String, default: "" }, // free text, e.g. "India"
    requires_sponsorship: { type: String, default: "" }, // "yes" | "no" | ""
    willing_to_relocate: { type: String, default: "" }, // "yes" | "no" | ""
    preferred_work_mode: { type: String, default: "" }, // remote | hybrid | onsite | any
    comfortable_commuting: { type: String, default: "" }, // "yes" | "no" | ""
    available_from: { type: String, default: "" }, // e.g. "Immediately", "2026-12-01"
    has_drivers_license: { type: String, default: "" },
    willing_background_check: { type: String, default: "yes" },
    languages: { type: String, default: "" },
    gender: { type: String, default: "Prefer not to say" },
    ethnicity: { type: String, default: "Prefer not to say" },
    veteran_status: { type: String, default: "Prefer not to say" },
    disability_status: { type: String, default: "Prefer not to say" },
    cover_letter: { type: String, default: "" },
    additional_context: { type: String, default: "" }, // anything else the AI should know
  },
  { _id: false }
);

const profileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    full_name: String,
    email: String,
    phone: String,
    location: String,
    headline: String,
    summary: String,
    linkedin_url: String,
    portfolio_url: String,
    github_url: String,
    raw_resume_text: String,
    skills_json: { type: [String], default: [] },
    experience_json: { type: [mongoose.Schema.Types.Mixed], default: [] },
    education_json: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // Computed from experience_json on import; user can override.
    total_experience_years: Number,
    experience_years_override: Number,
    current_ctc: String,
    expected_ctc: String,
    notice_period: String,
    screening: { type: screeningSchema, default: () => ({}) },
    resume_file_path: String,
    resume_file_name: String,
    ocr_used: { type: Boolean, default: false },
  },
  { timestamps: true }
);

profileSchema.methods.experienceYears = function experienceYears() {
  if (typeof this.experience_years_override === "number") return this.experience_years_override;
  return typeof this.total_experience_years === "number" ? this.total_experience_years : null;
};

module.exports = mongoose.model("Profile", profileSchema);
