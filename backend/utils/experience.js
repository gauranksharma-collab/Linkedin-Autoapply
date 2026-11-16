// Turns the free-form experience entries the résumé parser produces into real
// numbers. "Years of experience" is the single most common screening question,
// and answering it from the résumé (rather than from a fuzzy-matched answer
// typed for some other job) is what keeps it accurate.

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

const PRESENT = /^(present|current|now|till date|to date|ongoing|today)$/i;

// Returns a month index (year * 12 + month) or null when unparseable.
function parseMonth(value, { isEnd = false, now = new Date() } = {}) {
  if (value === null || value === undefined || value === "") {
    return isEnd ? now.getFullYear() * 12 + now.getMonth() : null;
  }
  const s = String(value).trim().toLowerCase().replace(/[,.']/g, " ").replace(/\s+/g, " ").trim();
  if (PRESENT.test(s)) return now.getFullYear() * 12 + now.getMonth();

  // 2020-03 / 2020/03
  let m = s.match(/^(\d{4})[-/](\d{1,2})/);
  if (m) return Number(m[1]) * 12 + Math.min(11, Math.max(0, Number(m[2]) - 1));

  // 03/2020 / 3-2020
  m = s.match(/^(\d{1,2})[-/](\d{4})$/);
  if (m) return Number(m[2]) * 12 + Math.min(11, Math.max(0, Number(m[1]) - 1));

  // Mar 2020 / March 2020
  m = s.match(/^([a-z]+)\s+(\d{4})$/);
  if (m && MONTHS[m[1]] !== undefined) return Number(m[2]) * 12 + MONTHS[m[1]];

  // 2020 alone: start of year for a start date, end of year for an end date
  m = s.match(/^(\d{4})$/);
  if (m) return Number(m[1]) * 12 + (isEnd ? 11 : 0);

  // Anything containing a 4-digit year as a last resort
  m = s.match(/(\d{4})/);
  if (m) return Number(m[1]) * 12 + (isEnd ? 11 : 0);

  return null;
}

function toIntervals(entries, now = new Date()) {
  const intervals = [];
  for (const entry of entries || []) {
    if (!entry) continue;
    const start = parseMonth(entry.start, { now });
    const end = parseMonth(entry.end, { isEnd: true, now });
    if (start === null || end === null || end < start) continue;
    intervals.push([start, end + 1]); // end month is inclusive
  }
  return intervals;
}

// Overlapping roles (a side gig during a full-time job) must not double count.
function mergedMonths(intervals) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let current = null;
  for (const [s, e] of sorted) {
    if (!current || s > current[1]) {
      if (current) total += current[1] - current[0];
      current = [s, e];
    } else {
      current[1] = Math.max(current[1], e);
    }
  }
  if (current) total += current[1] - current[0];
  return total;
}

function roundYears(months) {
  return Math.round((months / 12) * 10) / 10;
}

function totalExperienceYears(experience, now = new Date()) {
  return roundYears(mergedMonths(toIntervals(experience, now)));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsSkill(text, skill) {
  if (!text || !skill) return false;
  const needle = escapeRegExp(skill.toLowerCase().trim());
  // Word-ish boundaries that still work for things like "C++", "Node.js", ".NET"
  return new RegExp(`(^|[^a-z0-9])${needle}($|[^a-z0-9])`, "i").test(text.toLowerCase());
}

// Years spent in roles whose title/description mention the skill. Returns null
// when the résumé never ties the skill to any role — that is "unknown", not 0.
function skillExperienceYears(experience, skill, now = new Date()) {
  const relevant = (experience || []).filter((e) =>
    mentionsSkill(`${e?.title || ""} ${e?.description || ""}`, skill)
  );
  if (relevant.length === 0) return null;
  return roundYears(mergedMonths(toIntervals(relevant, now)));
}

// Screening forms usually want a whole number of years.
function yearsForForm(years) {
  if (years === null || years === undefined || Number.isNaN(years)) return null;
  if (years > 0 && years < 1) return 1;
  return Math.floor(years + 0.25); // 2.8 → 3, 2.6 → 2
}

module.exports = {
  parseMonth,
  totalExperienceYears,
  skillExperienceYears,
  yearsForForm,
  mentionsSkill,
};
