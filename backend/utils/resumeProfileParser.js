const { askGroqForJson } = require("./groqClient");
const { totalExperienceYears } = require("./experience");

function buildPrompt(rawText) {
  return `Extract structured profile data from the résumé text below. If a field is not
present, use null (or an empty array for list fields). Never guess or invent anything that
isn't in the text.

Rules:
- experience: one entry per role, most recent first. "start" and "end" MUST be formatted
  "Mon YYYY" (e.g. "Mar 2021") or "YYYY" if only a year is given; use "Present" for a
  current role. Do not include education, projects or certifications as experience.
  Internships count as experience entries but mark "type": "internship".
- skills: concise, search-friendly skill names ("React", "PostgreSQL"), max 40.
- suggested_roles: 3 to 5 job titles this person would realistically search for on
  LinkedIn given their most recent experience and seniority (e.g. "Frontend Engineer",
  "React Developer"). Plain titles only, no seniority words unless clearly warranted.
- summary: 2-3 sentence professional summary in first person, based only on the résumé.

Résumé text:
"""
${rawText.slice(0, 12000)}
"""

Respond ONLY with a single JSON object in this exact shape:
{
  "full_name": "string or null",
  "email": "string or null",
  "phone": "string or null",
  "location": "string or null",
  "headline": "string or null",
  "summary": "string or null",
  "linkedin_url": "string or null",
  "github_url": "string or null",
  "portfolio_url": "string or null",
  "skills": ["string"],
  "suggested_roles": ["string"],
  "experience": [{ "title": "string", "company": "string", "start": "string", "end": "string", "type": "full-time|internship|contract|freelance", "description": "string" }],
  "education": [{ "degree": "string", "field": "string", "institution": "string", "year": "string" }],
  "current_ctc": "string or null",
  "expected_ctc": "string or null",
  "notice_period": "string or null"
}`;
}

function arr(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

async function parseResumeProfile(rawText) {
  try {
    const parsed = await askGroqForJson(buildPrompt(rawText), {
      system: "You are a meticulous résumé parser. You output strict JSON and never fabricate data.",
    });
    const experience = arr(parsed.experience);
    // Internships are reported, but most screening questions about "years of
    // experience" mean professional experience — keep them out of the total.
    const professional = experience.filter((e) => !/intern/i.test(`${e.type || ""} ${e.title || ""}`));
    return {
      full_name: parsed.full_name ?? null,
      email: parsed.email ?? null,
      phone: parsed.phone ?? null,
      location: parsed.location ?? null,
      headline: parsed.headline ?? null,
      summary: parsed.summary ?? null,
      linkedin_url: parsed.linkedin_url ?? null,
      github_url: parsed.github_url ?? null,
      portfolio_url: parsed.portfolio_url ?? null,
      skills_json: [...new Set(arr(parsed.skills).map((s) => String(s).trim()))].slice(0, 40),
      suggested_roles: arr(parsed.suggested_roles).map((r) => String(r).trim()).slice(0, 5),
      experience_json: experience,
      education_json: arr(parsed.education),
      total_experience_years: totalExperienceYears(professional.length ? professional : experience),
      current_ctc: parsed.current_ctc ?? null,
      expected_ctc: parsed.expected_ctc ?? null,
      notice_period: parsed.notice_period ?? null,
    };
  } catch (err) {
    console.error("resumeProfileParser: Groq parse failed, returning null", err.message);
    return null;
  }
}

module.exports = { parseResumeProfile };
