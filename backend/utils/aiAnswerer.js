const { askGroqForJson, isAiConfigured } = require("./groqClient");
const { matchOption, realOptions } = require("./optionMatcher");
const { skillExperienceYears, yearsForForm, mentionsSkill } = require("./experience");
const { extractSkillToken, normalize } = require("./questionMatcher");

// Resolution order for every Easy Apply field (see easyApply.js):
//   1. LinkedIn's own prefill        2. your saved answers (question bank)
//   3. facts from profile/screening  4. AI, using résumé + job context
//   5. ask you (only for things nobody but you can know)
//
// Category 3 is deterministic on purpose: name, contact details, total years
// of experience, pay, notice period, work authorization… have exactly one
// correct answer and an LLM adds nothing but risk there.

const NEEDS_USER = Symbol("needs_user");

function yn(value) {
  const v = String(value || "").toLowerCase().trim();
  if (["yes", "y", "true"].includes(v)) return "Yes";
  if (["no", "n", "false"].includes(v)) return "No";
  return null;
}

function firstNumber(text) {
  const m = String(text || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : null;
}

// "30 days" → 30, "1 month" → 30 (when the question wants days), etc.
function noticeFor(question, notice, isNumber) {
  if (!notice) return null;
  const q = question.toLowerCase();
  const n = String(notice).toLowerCase();
  if (/immediate|serving|0 days|none/.test(n) && !/\d/.test(n.replace("0 days", ""))) {
    return isNumber ? "0" : notice;
  }
  const num = Number(firstNumber(n));
  if (!isNumber && !/\b(in )?(days|weeks|months)\b/.test(q)) return notice;
  if (Number.isNaN(num)) return isNumber ? null : notice;
  const unitIn = /month/.test(n) ? "months" : /week/.test(n) ? "weeks" : "days";
  const days = unitIn === "months" ? num * 30 : unitIn === "weeks" ? num * 7 : num;
  if (/month/.test(q)) return String(Math.round(days / 30));
  if (/week/.test(q)) return String(Math.round(days / 7));
  return String(days);
}

function compensationFor(question, value, isNumber) {
  if (!value) return null;
  if (!isNumber) return value;
  const q = question.toLowerCase();
  const s = String(value).toLowerCase().replace(/,/g, "");
  const num = Number(firstNumber(s));
  if (Number.isNaN(num)) return null;
  // "12 LPA" asked "in INR" / "annual" as a plain number → 1200000
  if (/lpa|lakh|\bl\b/.test(s) && !/lakh|lpa/.test(q)) return String(Math.round(num * 100000));
  if (/\bcr|crore/.test(s) && !/crore/.test(q)) return String(Math.round(num * 10000000));
  if (/\bk\b|\d+k/.test(s) && !/\bk\b|thousand/.test(q)) return String(Math.round(num * 1000));
  return String(num);
}

function demographic(value, options) {
  const opts = realOptions(options);
  const v = value || "Prefer not to say";
  if (opts.length === 0) return v;
  const direct = matchOption(v, opts);
  if (direct) return direct;
  // fall back to whichever "decline" option the form offers
  return (
    opts.find((o) => /prefer not|decline|don.?t wish|do not wish|not to (say|disclose|answer)|rather not/i.test(o)) ||
    null
  );
}

// Each rule: [pattern on the question, (ctx) => answer | null | NEEDS_USER, label]
const RULES = [
  [/\bfirst name\b|\bgiven name\b/i, ({ profile }) => (profile.full_name || "").split(/\s+/)[0] || null, "first name"],
  [/\b(last name|surname|family name)\b/i, ({ profile }) => (profile.full_name || "").split(/\s+/).slice(1).join(" ") || null, "last name"],
  [/^(full )?name$|\byour (full )?name\b|\blegal name\b/i, ({ profile }) => profile.full_name || null, "name"],
  [/\be-?mail\b/i, ({ profile }) => profile.email || null, "email"],
  [/\b(country code)\b/i, () => null, "country code"], // leave to LinkedIn prefill/AI
  [/\b(mobile|phone|contact) (number|no)\b|^phone$|^mobile$/i, ({ profile }) => profile.phone || null, "phone"],
  [/\blinkedin\b.*\b(profile|url|link)\b|^linkedin( profile)?$/i, ({ profile }) => profile.linkedin_url || null, "LinkedIn URL"],
  [/github/i, ({ profile }) => profile.github_url || null, "GitHub URL"],
  [/portfolio|personal website|website url|^website$/i, ({ profile }) => profile.portfolio_url || profile.github_url || null, "portfolio"],
  [/\b(current|present) (city|location)\b|^(city|location)( \(city\))?$|where are you (currently )?(located|based)/i, ({ profile }) => profile.location || null, "location"],

  // Pay — never invented.
  [/\b(current|present|last drawn|existing)\b.*\b(ctc|salary|compensation|package|pay)\b|\b(ctc|salary|compensation)\b.*\bcurrent\b/i,
    ({ profile, label, isNumber }) => compensationFor(label, profile.current_ctc, isNumber) ?? NEEDS_USER, "current CTC"],
  [/\b(expected|desired|expectation|asking)\b.*\b(ctc|salary|compensation|package|pay)\b|\b(ctc|salary|compensation)\b.*\b(expect|expectation)/i,
    ({ profile, label, isNumber }) => compensationFor(label, profile.expected_ctc, isNumber) ?? NEEDS_USER, "expected CTC"],
  [/^(?!(are|do|would|will|is|can|have|does)\b).*\b(salary|ctc|compensation)\b/i,
    ({ profile, label, isNumber }) => compensationFor(label, profile.expected_ctc, isNumber) ?? NEEDS_USER, "salary"],

  [/notice period|how soon can you (join|start)|serving notice/i,
    ({ profile, label, isNumber }) => noticeFor(label, profile.notice_period, isNumber) ?? NEEDS_USER, "notice period"],
  [/(earliest|when can you) (start|join)|start date|date of joining|available to start/i,
    ({ profile, label, isNumber }) => profile.screening?.available_from || noticeFor(label, profile.notice_period, isNumber) || NEEDS_USER, "start date"],

  // Legal status — never invented.
  [/sponsor/i, ({ profile }) => yn(profile.screening?.requires_sponsorship) || NEEDS_USER, "sponsorship"],
  [/(legally )?(authori[sz]ed|eligible|permit(ted)?) to work|work (authori[sz]ation|permit|visa)|right to work/i,
    ({ profile }) => yn(profile.screening?.work_authorized) || NEEDS_USER, "work authorization"],
  [/relocat/i, ({ profile }) => yn(profile.screening?.willing_to_relocate) || NEEDS_USER, "relocation"],
  [/commut/i, ({ profile }) => yn(profile.screening?.comfortable_commuting) || null, "commute"],
  [/driver.?s licen[cs]e|driving licen[cs]e/i, ({ profile }) => yn(profile.screening?.has_drivers_license) || null, "driver's license"],
  [/background (check|verification)/i, ({ profile }) => yn(profile.screening?.willing_background_check) || null, "background check"],

  // Voluntary self-identification — default to "prefer not to say".
  [/\bgender\b|\bsex\b/i, ({ profile, options }) => demographic(profile.screening?.gender, options), "gender"],
  [/\b(race|ethnicity|ethnic)\b/i, ({ profile, options }) => demographic(profile.screening?.ethnicity, options), "ethnicity"],
  [/veteran/i, ({ profile, options }) => demographic(profile.screening?.veteran_status, options), "veteran status"],
  [/disabilit/i, ({ profile, options }) => demographic(profile.screening?.disability_status, options), "disability"],

  [/cover letter/i, ({ profile }) => profile.screening?.cover_letter || null, "cover letter"],
];

const EXPERIENCE_Q = /\b(years?|yrs?)\b.*\b(experience|exp)\b|\b(experience|exp)\b.*\b(years?|yrs?)\b|how (long|many years) have you (worked|been)/i;

const NOT_A_SKILL = /^(work|professional|total|relevant|industry|overall|full time|full-time|hands on|hands-on|prior|previous|practical|paid)$/i;

function skillFromLabel(label) {
  const normalized = normalize(label);
  const suffix = extractSkillToken(normalized);
  if (suffix) return suffix;
  // "How many years of Java experience do you have?"
  const m = normalized.match(/\b(?:years?|yrs?) of ([a-z0-9+#.][\w+#. -]{0,30}?) (?:work |professional )?experience\b/);
  if (m && !NOT_A_SKILL.test(m[1].trim())) return m[1].trim();
  return null;
}

function experienceAnswer({ label, profile }) {
  if (!EXPERIENCE_Q.test(label)) return undefined;
  // "Do you have 3+ years of experience…?" is a yes/no — leave to the AI
  if (/^(do|are|have|is)\b/i.test(label.trim())) return undefined;
  const skill = skillFromLabel(label);
  const total = profile.experienceYears ? profile.experienceYears() : profile.total_experience_years;

  if (!skill) {
    // "relevant experience" depends on the job — let the AI weigh it
    if (/relevant|similar role|this (role|field|domain)/i.test(label)) return undefined;
    const y = yearsForForm(total);
    return y === null ? undefined : { answer: String(y), reason: `Total experience from résumé (${total} yrs)` };
  }

  const years = skillExperienceYears(profile.experience_json, skill);
  if (years !== null) {
    const y = Math.min(yearsForForm(years), yearsForForm(total) ?? Infinity);
    return { answer: String(y), reason: `Years in roles that used ${skill} (${years} yrs)` };
  }
  // Skill isn't tied to any role in the résumé. If it's not even a listed
  // skill, the honest answer is 0; otherwise the AI estimates from context.
  const listed = (profile.skills_json || []).some((s) => s.toLowerCase() === skill || mentionsSkill(skill, s));
  if (!listed && !mentionsSkill(profile.raw_resume_text || "", skill)) {
    return { answer: "0", reason: `${skill} doesn't appear anywhere in your résumé` };
  }
  return undefined;
}

// Returns { answer, reason } | { needsUser: true, reason } | null (unknown here)
function deterministicAnswer(field, profile) {
  const label = field.label || "";
  const ctx = { label, profile, options: field.options || [], isNumber: Boolean(field.isNumber) };

  const exp = experienceAnswer(ctx);
  if (exp) return finalize(exp.answer, exp.reason, field);

  for (const [pattern, resolve, name] of RULES) {
    if (!pattern.test(label)) continue;
    const value = resolve(ctx);
    if (value === NEEDS_USER) {
      return { needsUser: true, reason: `Add your ${name} in Preferences → Screening answers to skip this next time` };
    }
    if (value === null || value === undefined || value === "") return null;
    return finalize(value, `From your ${name}`, field);
  }
  return null;
}

function finalize(answer, reason, field) {
  const options = realOptions(field.options);
  if (options.length > 0) {
    const matched = matchOption(answer, options);
    if (!matched) return null; // let the AI map it with full context
    return { answer: matched, reason };
  }
  if (field.isNumber) {
    const n = firstNumber(answer);
    if (n === null) return null;
    return { answer: n, reason };
  }
  return { answer: String(answer), reason };
}

function facts(profile) {
  const s = profile.screening || {};
  const years = profile.experienceYears ? profile.experienceYears() : profile.total_experience_years;
  const exp = (profile.experience_json || [])
    .slice(0, 8)
    .map(
      (e) =>
        `- ${e.title || "?"} at ${e.company || "?"} (${e.start || "?"} – ${e.end || "Present"})${e.type ? ` [${e.type}]` : ""}: ${String(e.description || "").slice(0, 400)}`
    )
    .join("\n");
  const edu = (profile.education_json || [])
    .map((e) => `- ${[e.degree, e.field].filter(Boolean).join(" in ")} — ${e.institution || "?"} ${e.year || ""}`)
    .join("\n");

  return `Name: ${profile.full_name || "?"}
Location: ${profile.location || "?"}
Headline: ${profile.headline || "?"}
Summary: ${profile.summary || "?"}
Total professional experience: ${years ?? "unknown"} years
Skills: ${(profile.skills_json || []).join(", ") || "?"}
Experience:
${exp || "none listed"}
Education:
${edu || "none listed"}
Languages: ${s.languages || "not specified"}
Preferred work mode: ${s.preferred_work_mode || "not specified"}
Willing to relocate: ${s.willing_to_relocate || "not specified"}
Comfortable commuting: ${s.comfortable_commuting || "not specified"}
Work authorized: ${s.work_authorized || "not specified"} ${s.authorized_countries ? `(${s.authorized_countries})` : ""}
Needs sponsorship: ${s.requires_sponsorship || "not specified"}
Notice period: ${profile.notice_period || "not specified"}
Available from: ${s.available_from || "not specified"}
Extra context from candidate: ${s.additional_context || "none"}`;
}

async function aiAnswer(fields, { profile, job, minConfidence = 0.7 }) {
  if (fields.length === 0) return [];
  if (!isAiConfigured()) {
    return fields.map(() => ({ needsUser: true, reason: "AI isn't configured (GROQ_API_KEY missing)" }));
  }

  const list = fields
    .map((f, i) => {
      const opts = realOptions(f.options);
      return `${i}. "${f.label}" — type: ${f.isNumber ? "number" : f.inputType}${
        opts.length ? `, options: ${JSON.stringify(opts)}` : ""
      }${f.hint ? `, note: ${f.hint}` : ""}`;
    })
    .join("\n");

  const prompt = `You are filling out a LinkedIn Easy Apply form ON BEHALF of the candidate below.
Answer each question truthfully using ONLY the candidate's facts. Your answers will be
submitted to a real employer, so accuracy matters more than completeness.

HARD RULES
- Never invent salary/CTC, notice period, visa/sponsorship/work-authorization status,
  criminal history, personal IDs, or any personal fact not given. For those set
  "needs_user": true.
- "Do you have experience with X?" → "Yes" only if X (or a clear equivalent) appears in the
  skills or experience; otherwise "No".
- Years of experience with a skill: count only the roles where it was plausibly used,
  never more than total experience. Be conservative. Return digits only.
- type "number": answer with digits only (no units).
- If options are given, the answer MUST be copied exactly from the options.
- checkbox: answer "Yes" to check or "No" to leave unchecked. Agree to standard terms/
  privacy/consent checkboxes ("Yes").
- Free-text "why"/"tell us"/summary questions: 2–4 sentences, first person, specific to
  this job, no fluff, no placeholders.
- Proficiency/rating scales (1–10 etc.): base it on years and depth in the résumé.
- Highest education, degree, graduation year: from Education only.
- confidence: 0.0–1.0. Below 0.6 if you are essentially guessing.

CANDIDATE
${facts(profile)}

JOB
Title: ${job?.title || "?"}
Company: ${job?.company || "?"}
Description excerpt: ${String(job?.description || "").slice(0, 2500) || "n/a"}

QUESTIONS
${list}

Respond ONLY with JSON:
{ "answers": [ { "index": 0, "answer": "string", "confidence": 0.0, "needs_user": false, "reason": "short why" } ] }`;

  let out;
  try {
    out = await askGroqForJson(prompt, {
      system: "You complete job applications truthfully and precisely. Output strict JSON only.",
    });
  } catch (err) {
    console.error("aiAnswerer: Groq call failed:", err.message);
    return fields.map(() => ({ needsUser: true, reason: "AI request failed — please answer manually" }));
  }

  const byIndex = new Map((out.answers || []).map((a) => [Number(a.index), a]));
  return fields.map((field, i) => {
    const a = byIndex.get(i);
    if (!a || a.answer === undefined || a.answer === null || String(a.answer).trim() === "") {
      return { needsUser: true, reason: a?.reason || "AI couldn't answer this" };
    }
    const suggestion = String(a.answer).trim();
    const confidence = Number(a.confidence);
    if (a.needs_user) {
      return { needsUser: true, suggestion, reason: a.reason || "Only you can answer this" };
    }
    if (Number.isFinite(confidence) && confidence < minConfidence) {
      return { needsUser: true, suggestion, reason: `AI wasn't confident (${Math.round(confidence * 100)}%): ${a.reason || ""}`.trim() };
    }

    const final = finalize(suggestion, a.reason || "AI, from your résumé", field);
    if (!final) return { needsUser: true, suggestion, reason: "AI answer didn't fit the allowed options" };
    return { ...final, confidence: Number.isFinite(confidence) ? confidence : null };
  });
}

module.exports = { deterministicAnswer, aiAnswer, noticeFor, compensationFor, skillFromLabel };
