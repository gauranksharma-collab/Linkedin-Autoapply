export function timeAgo(date) {
  if (!date) return "";
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function clockTime(date) {
  return new Date(date).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

// Single source of truth for how a job's state is shown everywhere.
export const JOB_STATUS = {
  queued: { label: "Queued", tone: "neutral" },
  applying: { label: "Applying", tone: "accent" },
  needs_input: { label: "Needs answer", tone: "warn" },
  needs_review: { label: "Ready to review", tone: "violet" },
  applied: { label: "Applied", tone: "success" },
  skipped: { label: "Filtered out", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
  dismissed: { label: "Dismissed", tone: "neutral" },
};

export const APP_STATUS = {
  pending: { label: "In progress", tone: "neutral" },
  awaiting_review: { label: "Ready to review", tone: "violet" },
  awaiting_answer: { label: "Needs answer", tone: "warn" },
  submitted: { label: "Submitted", tone: "success" },
  skipped: { label: "Skipped", tone: "neutral" },
  error: { label: "Failed", tone: "danger" },
  checkpoint_blocked: { label: "Blocked", tone: "danger" },
};

export const ANSWER_SOURCE = {
  prefilled: { label: "LinkedIn", tone: "neutral", hint: "Already filled in by LinkedIn" },
  saved_answer: { label: "Saved", tone: "accent", hint: "From your saved answers" },
  profile: { label: "Profile", tone: "success", hint: "From your résumé / screening answers" },
  ai: { label: "AI", tone: "violet", hint: "Written by AI from your résumé" },
  you: { label: "You", tone: "accent", hint: "Edited by you" },
  resume_upload: { label: "Résumé", tone: "neutral", hint: "Uploaded your résumé" },
};

export const EXPERIENCE_LEVELS = [
  { value: "1", label: "Internship" },
  { value: "2", label: "Entry level" },
  { value: "3", label: "Associate" },
  { value: "4", label: "Mid-Senior" },
  { value: "5", label: "Director" },
  { value: "6", label: "Executive" },
];

export const WORK_TYPES = [
  { value: "2", label: "Remote" },
  { value: "3", label: "Hybrid" },
  { value: "1", label: "On-site" },
];

export const DATE_POSTED = [
  { value: "day", label: "24 hours" },
  { value: "week", label: "Past week" },
  { value: "month", label: "Past month" },
  { value: "any", label: "Any time" },
];

export function plural(n, word, pluralWord) {
  return `${n} ${n === 1 ? word : pluralWord || `${word}s`}`;
}
