const { askGroqForJson, isAiConfigured } = require("./groqClient");
const { mentionsSkill } = require("./experience");

// Words that say nothing about a job's domain — "Backend Developer" and
// "Frontend Developer" share "developer" but are different jobs.
const GENERIC_TITLE_WORDS = new Set([
  "senior", "sr", "junior", "jr", "lead", "principal", "staff", "head", "chief", "associate",
  "assistant", "intern", "internship", "trainee", "fresher", "graduate", "entry", "level",
  "mid", "i", "ii", "iii", "iv", "1", "2", "3", "engineer", "engineering", "developer",
  "development", "specialist", "executive", "manager", "management", "officer", "analyst",
  "consultant", "expert", "professional", "member", "team", "technical", "tech", "remote",
  "hybrid", "onsite", "contract", "full", "time", "part", "and", "of", "the", "for", "with",
  "in", "at", "to", "a", "an", "&", "-", "/", "role", "position", "job", "hiring", "urgent",
  "immediate", "joiner", "joiners", "wfh", "work", "from", "home",
]);

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/front[\s-]?end/g, "frontend")
    .replace(/back[\s-]?end/g, "backend")
    .replace(/full[\s-]?stack/g, "fullstack")
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function coreTokens(text) {
  return tokens(text).filter((t) => !GENERIC_TITLE_WORDS.has(t) && t.length > 1);
}

function containsPhrase(haystack, phrase) {
  const p = String(phrase || "").trim().toLowerCase();
  if (!p) return false;
  return mentionsSkill(String(haystack || "").toLowerCase(), p);
}

// Cheap, deterministic gate applied at scrape time. It only rejects jobs that
// are clearly out of scope; borderline ones go on to the description-based
// AI score before anything is submitted.
function titleGate(job, settings, profile) {
  const title = job.title || "";
  for (const kw of settings.exclude_keywords || []) {
    if (containsPhrase(title, kw)) return { pass: false, reason: `Title contains excluded keyword "${kw}"` };
  }
  for (const company of settings.exclude_companies || []) {
    if (company && containsPhrase(job.company, company)) {
      return { pass: false, reason: `Company "${job.company}" is on your exclude list` };
    }
  }

  const roles = (settings.target_roles || []).filter(Boolean);
  if (roles.length === 0) return { pass: true, score: null };

  const titleCore = new Set(coreTokens(title));
  let best = null;
  for (const role of roles) {
    const roleCore = coreTokens(role);
    if (roleCore.length === 0) {
      // e.g. "Software Engineer" — all generic; require the full generic phrase
      if (tokens(role).every((t) => tokens(title).includes(t))) return { pass: true, role, score: 1 };
      continue;
    }
    const overlap = roleCore.filter((t) => titleCore.has(t)).length / roleCore.length;
    if (!best || overlap > best.overlap) best = { role, overlap };
  }
  if (best && best.overlap > 0) return { pass: true, role: best.role, score: best.overlap };

  // The title may use a technology name instead of the role name
  // ("React Developer" for a "Frontend Engineer" search).
  const skillHit = (profile?.skills_json || []).find((s) => s.length > 1 && containsPhrase(title, s));
  if (skillHit) return { pass: true, role: null, score: 0.5, viaSkill: skillHit };

  return { pass: "uncertain", reason: "Title doesn't obviously match any of your target roles" };
}

function profileSnapshot(profile, years) {
  const exp = (profile.experience_json || [])
    .slice(0, 6)
    .map((e) => `- ${e.title || "?"} at ${e.company || "?"} (${e.start || "?"} – ${e.end || "?"})`)
    .join("\n");
  return `Headline: ${profile.headline || "n/a"}
Total professional experience: ${years ?? "unknown"} years
Skills: ${(profile.skills_json || []).slice(0, 30).join(", ") || "n/a"}
Recent roles:
${exp || "n/a"}
Education: ${(profile.education_json || []).map((e) => `${e.degree || ""} ${e.field || ""}`.trim()).filter(Boolean).join("; ") || "n/a"}`;
}

function heuristicScore(job, settings, profile, years) {
  const gate = titleGate(job, settings, profile);
  if (gate.pass === false) return { score: 0, reasons: [], concerns: [gate.reason], method: "heuristic" };

  const text = `${job.title} ${job.description || ""}`;
  const skills = profile.skills_json || [];
  const hits = skills.filter((s) => s.length > 1 && containsPhrase(text, s));
  const skillScore = skills.length ? Math.min(1, hits.length / Math.min(8, skills.length)) : 0.5;
  const titleScore = gate.pass === true ? gate.score ?? 0.6 : 0.2;

  let expPenalty = 0;
  const concerns = [];
  const reqMatch = (job.description || "").match(/(\d{1,2})\s*\+?\s*(?:-|to)?\s*(\d{1,2})?\s*\+?\s*years?/i);
  if (reqMatch && typeof years === "number") {
    const minReq = Number(reqMatch[1]);
    if (years + 1 < minReq) {
      expPenalty = 0.25;
      concerns.push(`Asks for ${minReq}+ years, you have ~${years}`);
    }
  }

  const score = Math.round(Math.max(0, titleScore * 55 + skillScore * 45 - expPenalty * 100));
  return {
    score,
    reasons: hits.length ? [`Matches your skills: ${hits.slice(0, 6).join(", ")}`] : [],
    concerns,
    role: gate.role || null,
    method: "heuristic",
  };
}

async function scoreJobFit({ job, settings, profile }) {
  const years = profile?.experienceYears ? profile.experienceYears() : profile?.total_experience_years;
  if (!profile) return { score: null, reasons: [], concerns: ["No profile yet"], method: "none" };
  if (!settings.ai_match_enabled || !isAiConfigured()) return heuristicScore(job, settings, profile, years);

  const prompt = `Decide how well this job fits the candidate. Be strict about DOMAIN and
SENIORITY: a job in a different function (e.g. sales vs engineering, backend vs data
science, marketing vs design) must score below 30 even if a few keywords overlap. A job
requiring far more experience than the candidate has must score below 45.

Candidate's target roles: ${(settings.target_roles || []).join(", ") || settings.search_keywords || "not specified"}
Candidate profile:
${profileSnapshot(profile, years)}

Job:
Title: ${job.title}
Company: ${job.company || "n/a"}
Location: ${job.location || "n/a"}
Description:
"""
${String(job.description || "(description unavailable — judge from the title)").slice(0, 6000)}
"""

Respond ONLY with JSON:
{
  "score": 0-100 integer,
  "same_domain": true|false,
  "required_years": number or null,
  "reasons": ["short reason it fits", "..."],
  "concerns": ["short reason it may not fit", "..."]
}`;

  try {
    const out = await askGroqForJson(prompt, {
      system: "You are a precise technical recruiter screening job fit. Output strict JSON only.",
    });
    let score = Math.max(0, Math.min(100, Math.round(Number(out.score) || 0)));
    if (out.same_domain === false) score = Math.min(score, 30);
    return {
      score,
      reasons: (out.reasons || []).slice(0, 4).map(String),
      concerns: (out.concerns || []).slice(0, 4).map(String),
      required_years: out.required_years ?? null,
      method: "ai",
    };
  } catch (err) {
    console.error("jobMatcher: AI scoring failed, using heuristic:", err.message);
    return heuristicScore(job, settings, profile, years);
  }
}

module.exports = { titleGate, scoreJobFit, heuristicScore, coreTokens };
