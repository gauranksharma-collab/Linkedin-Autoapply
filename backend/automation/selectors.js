const DATE_POSTED = { day: "r86400", week: "r604800", month: "r2592000" };

function jobSearchUrl({ keywords, location, easyApplyOnly, experienceLevels, workTypes, datePosted, start = 0 }) {
  const params = new URLSearchParams();
  if (keywords) params.set("keywords", keywords);
  if (location) params.set("location", location);
  if (easyApplyOnly) params.set("f_AL", "true");
  if (experienceLevels?.length) params.set("f_E", experienceLevels.join(","));
  if (workTypes?.length) params.set("f_WT", workTypes.join(","));
  if (DATE_POSTED[datePosted]) params.set("f_TPR", DATE_POSTED[datePosted]);
  params.set("sortBy", "DD"); // most recent first — fresh postings get read
  if (start) params.set("start", String(start));
  return `https://www.linkedin.com/jobs/search/?${params.toString()}`;
}

module.exports = {
  jobSearchUrl,
  RESULTS_PER_PAGE: 25,
  jobCard: "li[data-occludable-job-id], div.job-card-container, li.jobs-search-results__list-item, div.base-card",
  jobCardLinkHref: "a[href*='/jobs/view/']",
  jobTitle:
    ".job-card-list__title--link strong, .job-card-list__title, .base-search-card__title, .artdeco-entity-lockup__title",
  jobCompany:
    ".artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .base-search-card__subtitle",
  jobLocation:
    ".artdeco-entity-lockup__caption, .job-card-container__metadata-wrapper, .job-search-card__location",
  // Verified against real LinkedIn markup: Easy Apply cards carry LinkedIn's
  // own "bug" icon next to the footer "Apply" text.
  easyApplyBadge: 'svg[data-test-icon="linkedin-bug-color-small"]',

  // Job page
  jobDescription:
    "#job-details, .jobs-description__content, .jobs-description-content__text, .jobs-box__html-content, [class*='jobs-description']",
  // The apply control has been both an <a> and a <button> across LinkedIn
  // redesigns; aria-labels are the only stable hook.
  easyApplyButton:
    'button.jobs-apply-button[aria-label*="Easy Apply" i], a[aria-label*="LinkedIn Apply" i], button[aria-label^="Easy Apply to" i], a[aria-label^="Easy Apply to" i]',
  alreadyAppliedText: /\bApplied\s+\d+\s+(second|minute|hour|day|week|month)s?\s+ago\b|\bApplication submitted\b/i,
  noLongerAcceptingText: /no longer accepting applications/i,

  // Easy Apply modal
  modal: 'div[role="dialog"]',
  nextButton: 'button[aria-label="Continue to next step"], button:has-text("Next"), button:has-text("Continue")',
  reviewButton: 'button[aria-label="Review your application"], button:has-text("Review")',
  submitButton: 'button[aria-label="Submit application"], button:has-text("Submit application")',
  dismissButton: 'button[aria-label="Dismiss"]',
  discardButton: 'button[data-control-name="discard_application_confirm_btn"], button:has-text("Discard")',
  typeaheadOption: '[role="listbox"] [role="option"], .basic-typeahead__selectable',
  submittedText: /application (was )?sent|your application was sent|application submitted/i,

  checkpoint: {
    urlPatterns: [/\/checkpoint\//, /\/authwall/, /\/uas\/login/],
    textPatterns: [
      /unusual activity/i,
      /security check/i,
      /verify your identity/i,
      /let'?s do a quick security check/i,
      /confirm you'?re a human/i,
    ],
  },
};
