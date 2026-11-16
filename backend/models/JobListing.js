const mongoose = require("mongoose");

const jobListingSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    linkedin_job_id: { type: String, required: true },
    title: { type: String, required: true },
    company: String,
    location: String,
    url: { type: String, required: true },
    description: String,
    easy_apply: { type: Boolean, default: false },
    description_fetched: { type: Boolean, default: false },
    match_score: Number,
    match_reasons: { type: [String], default: [] },
    match_concerns: { type: [String], default: [] },
    matched_role: String,
    search_query: String,
    status: {
      type: String,
      enum: [
        "queued",
        "applying",
        "needs_input", // paused on a question only the user can answer
        "needs_review", // filled out, waiting for the user's submit confirmation
        "applied",
        "skipped", // filtered out (excluded keyword, low match, external apply...)
        "failed",
        "dismissed", // removed by the user
      ],
      default: "queued",
    },
    skip_reason: String,
    user_approved: { type: Boolean, default: false }, // you chose to apply despite a low match
    scraped_at: { type: Date, default: Date.now },
    scraped_date: { type: String, required: true },
  },
  { timestamps: true }
);

jobListingSchema.index({ userId: 1, linkedin_job_id: 1 }, { unique: true });
jobListingSchema.index({ userId: 1, status: 1 });
jobListingSchema.index({ userId: 1, scraped_date: 1 });

module.exports = mongoose.model("JobListing", jobListingSchema);
