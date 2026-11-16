const natural = require("natural");
const QuestionBankEntry = require("../models/QuestionBankEntry");

// Matching is deliberately strict. Reusing a saved answer for a question that
// only *looks* similar ("...work from our Pune office?" vs "...Bangalore
// office?", "years with React" vs "years with Angular") silently submits a
// wrong answer to a real employer — far worse than asking, or letting the AI
// answer it fresh from the résumé. So two questions only match when their
// meaningful words are the same, up to stemming and a few filler words.

const BOILERPLATE = /\b(please|kindly)\s+(enter|provide|specify|select|mention|share)\b/g;
const STOPWORDS = new Set([
  "what", "is", "your", "you", "do", "does", "did", "have", "has", "the", "a", "an",
  "in", "of", "for", "to", "are", "this", "that", "i", "my", "and", "or", "on",
  "please", "enter", "provide", "specify", "select", "kindly", "would", "like",
  "can", "will", "how", "many", "much", "be", "with", "at", "as", "if", "any",
  "our", "we", "from", "us", "it", "its", "currently", "mention", "share", "give",
  "number", "here", "below", "following", "which", "there", "been", "by", "about",
  "yr", "yrs", "year", "years", // normalised to the "year" token below
]);

// Words whose presence/absence doesn't change what's being asked.
const FILLER = new Set([
  "inr", "usd", "lpa", "lakh", "lakhs", "per", "annum", "annual", "total", "overall",
  "approximately", "approx", "exact", "rupees", "salary", "compensation", "ctc",
  "package", "value", "amount", "numeric", "only", "digits",
]);

const COMPENSATION_DISTINGUISHERS = ["current", "expected", "desired", "last", "present"];

function normalize(question) {
  return String(question || "")
    .toLowerCase()
    .replace(BOILERPLATE, "")
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .replace(/\.(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stem(word) {
  if (/[+#.]/.test(word)) return word; // c++, c#, node.js
  return natural.PorterStemmer.stem(word);
}

function keywordsOf(normalized) {
  const words = normalized.split(" ").filter(Boolean);
  const out = new Set();
  for (const w of words) {
    if (/^(yr|yrs|year|years)$/.test(w)) {
      out.add("year");
      continue;
    }
    if (w.length <= 1 && !/[0-9]/.test(w)) continue;
    if (STOPWORDS.has(w)) continue;
    out.add(stem(w));
  }
  return out;
}

const FILLER_STEMS = new Set([...FILLER].map(stem));

// The experience-per-skill trap: "years of experience with X" questions must
// match on X exactly.
const EXPERIENCE_CONTEXT_PATTERN = /\b(experience|experienced|proficient|proficiency|skilled|rate|rating|years?|yrs?)\b/;
const SKILL_SUFFIX_PATTERN = /\b(?:with|in|using|on|of)\s+([a-z0-9+#.][\w+#.-]*(?:\s+[a-z0-9+#.][\w+#.-]*){0,3})\s*\??$/;

function extractSkillToken(normalized) {
  if (!EXPERIENCE_CONTEXT_PATTERN.test(normalized)) return null;
  // Trailing filler ("...with React do you have?") would otherwise be read as
  // part of the skill name.
  const trimmed = normalized
    .replace(/\s*\?$/, "")
    .replace(/\s+(do you have|have you got|have you had|you have|do you possess|have you worked)$/, "")
    .trim();
  const match = trimmed.match(SKILL_SUFFIX_PATTERN);
  if (!match) return null;
  const skill = match[1].trim();
  // "years of experience in total" / "... in years" aren't skills
  if (/^(total|years?|yrs?|months?|overall|general|it|this field|the field|this role|the role|work)$/.test(skill)) return null;
  if (/\b(experience|exp)\b/.test(skill)) return null;
  return skill;
}

function isSameQuestion(a, b) {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const skillA = extractSkillToken(na);
  const skillB = extractSkillToken(nb);
  if ((skillA || skillB) && skillA !== skillB) return false;

  // current vs expected salary share every other word
  for (const w of COMPENSATION_DISTINGUISHERS) {
    if (new RegExp(`\\b${w}\\b`).test(na) !== new RegExp(`\\b${w}\\b`).test(nb)) return false;
  }

  const ka = keywordsOf(na);
  const kb = keywordsOf(nb);
  if (ka.size === 0 || kb.size === 0) return false;

  const diff = [...ka].filter((w) => !kb.has(w)).concat([...kb].filter((w) => !ka.has(w)));
  const meaningfulDiff = diff.filter((w) => !FILLER_STEMS.has(w));
  if (meaningfulDiff.length === 0) {
    // must still share at least one meaningful word
    return [...ka].some((w) => kb.has(w) && !FILLER_STEMS.has(w)) || [...ka].some((w) => kb.has(w));
  }
  return false;
}

function typeMatches(bankType, requestedType) {
  if (!bankType || !requestedType) return true;
  // radio/select both choose from a list; a text answer to a choice question is
  // still usable as long as it maps onto an option (checked by the caller).
  const family = (t) => (t === "radio" || t === "select" ? "choice" : t);
  return family(bankType) === family(requestedType) || bankType === "text";
}

async function findAnswer(userId, questionOriginal, inputType) {
  const normalized = normalize(questionOriginal);
  if (!normalized) return { answer: null, matchedEntry: null, matchType: "none" };

  const exact = await QuestionBankEntry.findOne({ userId, question_normalized: normalized });
  if (exact && typeMatches(exact.input_type, inputType)) {
    return { answer: exact.answer, matchedEntry: exact, matchType: "exact", score: 1 };
  }

  const candidates = await QuestionBankEntry.find({ userId }).sort({ updatedAt: -1 }).lean();
  for (const candidate of candidates) {
    if (!typeMatches(candidate.input_type, inputType)) continue;
    if (isSameQuestion(questionOriginal, candidate.question_original)) {
      return { answer: candidate.answer, matchedEntry: candidate, matchType: "similar", score: 0.9 };
    }
  }

  return { answer: null, matchedEntry: null, matchType: "none" };
}

async function saveAnswer(userId, questionOriginal, answer, inputType, source = "user") {
  const normalized = normalize(questionOriginal);
  if (!normalized) return null;
  return QuestionBankEntry.findOneAndUpdate(
    { userId, question_normalized: normalized },
    {
      $set: { question_original: questionOriginal, answer: String(answer), input_type: inputType, source },
      $inc: { times_used: 1 },
    },
    { upsert: true, new: true }
  );
}

module.exports = { normalize, isSameQuestion, extractSkillToken, findAnswer, saveAnswer };
