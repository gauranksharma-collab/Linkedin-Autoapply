const mongoose = require("mongoose");

const pendingQuestionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    application_id: { type: mongoose.Schema.Types.ObjectId, ref: "Application", required: true },
    question_original: { type: String, required: true },
    question_normalized: String,
    input_type: String,
    is_number: { type: Boolean, default: false },
    hint: String, // why it was asked, or LinkedIn's validation error
    ai_suggestion: String,
    options_json: { type: [String], default: [] },
    status: { type: String, enum: ["open", "answered", "dismissed"], default: "open" },
    answer: String,
    resolved_at: Date,
  },
  { timestamps: true }
);

pendingQuestionSchema.index({ userId: 1, status: 1 });
pendingQuestionSchema.index({ userId: 1, question_normalized: 1, status: 1 });

module.exports = mongoose.model("PendingQuestion", pendingQuestionSchema);
