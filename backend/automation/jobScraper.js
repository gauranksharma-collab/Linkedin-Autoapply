const browserPool = require("./browserPool");
const { assertNoCheckpoint } = require("./checkpointDetector");
const { isLinkedInLoggedInUrl } = require("./linkedinStatus");
const { waitBetweenActions, scrapeCapRemaining } = require("./rateLimiter");
const selectors = require("./selectors");
const JobListing = require("../models/JobListing");
const Profile = require("../models/Profile");
const settingsRepo = require("../models/settingsRepo");
const { dedupeRepeatedText } = require("../utils/textDedupe");
const { titleGate } = require("../utils/jobMatcher");

const MAX_PAGES_PER_QUERY = 3;
const MAX_NEW_PER_RUN = 60;

function extractJobId(href) {
  const match = href && href.match(/\/jobs\/view\/(\d+)/);
  return match ? match[1] : null;
}

function searchQueries(settings) {
  const roles = (settings.target_roles || []).map((r) => r.trim()).filter(Boolean);
  if (roles.length) return roles;
  return settings.search_keywords ? [settings.search_keywords.trim()] : [];
}

async function scrapeCard(card, searchWasEasyApplyOnly) {
  // Cards outside the viewport are rendered as empty placeholders until
  // scrolled to, so bring each one into view before reading it.
  await card.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});

  const occludableId = await card.getAttribute("data-occludable-job-id").catch(() => null);
  const linkEl = card.locator(selectors.jobCardLinkHref).first();
  const href = await linkEl.evaluate((el) => el.href).catch(() => null);
  const linkedinJobId = occludableId || extractJobId(href);
  if (!linkedinJobId) return null;

  const read = async (sel) => (await card.locator(sel).first().innerText({ timeout: 1500 }).catch(() => "")).trim();
  let rawTitle = await read(selectors.jobTitle);
  if (!rawTitle) rawTitle = ((await linkEl.getAttribute("aria-label").catch(() => "")) || "").trim();
  const rawCompany = await read(selectors.jobCompany);
  const rawLocation = await read(selectors.jobLocation);

  const easyApply =
    searchWasEasyApplyOnly || (await card.locator(selectors.easyApplyBadge).count().catch(() => 0)) > 0;

  return {
    linkedin_job_id: linkedinJobId,
    title: rawTitle ? dedupeRepeatedText(rawTitle.split("\n")[0]) : "Untitled",
    company: rawCompany ? dedupeRepeatedText(rawCompany.split("\n")[0]) : "",
    location: rawLocation ? dedupeRepeatedText(rawLocation.split("\n")[0]) : "",
    url: `https://www.linkedin.com/jobs/view/${linkedinJobId}/`,
    easy_apply: easyApply,
  };
}

async function ensureLoggedIn(page) {
  if (!isLinkedInLoggedInUrl(page.url())) {
    await page.goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded", timeout: 45000 });
  }
  if (!isLinkedInLoggedInUrl(page.url())) {
    throw Object.assign(new Error("Not logged into LinkedIn — connect via the LinkedIn page first"), { status: 409 });
  }
  await assertNoCheckpoint(page);
}

/**
 * Searches LinkedIn once per target role and stores new listings. Listings
 * that are clearly out of scope are stored as "skipped" with the reason so
 * they're visible (and never re-scraped) rather than silently applied to.
 * Must be called inside browserPool.withLock(userId).
 */
async function scrapeNewJobs(userId, overrides = {}, onLog = () => {}) {
  const settings = { ...(await settingsRepo.getAll(userId)), ...overrides };
  const profile = await Profile.findOne({ userId }).lean();
  const queries = overrides.keywords ? [overrides.keywords] : searchQueries(settings);

  if (queries.length === 0) {
    throw Object.assign(new Error("Add at least one target role in Preferences before searching"), { status: 400 });
  }

  const page = await browserPool.getPage(userId);
  await ensureLoggedIn(page);

  const budget = Math.min(MAX_NEW_PER_RUN, await scrapeCapRemaining(userId));
  if (budget <= 0) {
    onLog("Daily search limit reached — skipping search, applying to what's already queued");
    return { saved: [], stats: { found: 0, new: 0, queued: 0, filtered: 0 } };
  }

  const known = new Set(
    (await JobListing.find({ userId }, "linkedin_job_id").lean()).map((j) => j.linkedin_job_id)
  );
  const perQuery = Math.max(5, Math.ceil(budget / queries.length));
  const stats = { found: 0, new: 0, queued: 0, filtered: 0 };
  const saved = [];
  const scrapedDate = new Date().toISOString().slice(0, 10);

  for (const query of queries) {
    if (saved.length >= budget) break;
    let fromThisQuery = 0;
    onLog(`Searching LinkedIn for "${query}"${settings.search_location ? ` in ${settings.search_location}` : ""}`);

    for (let pageIndex = 0; pageIndex < MAX_PAGES_PER_QUERY; pageIndex += 1) {
      if (fromThisQuery >= perQuery || saved.length >= budget) break;

      const url = selectors.jobSearchUrl({
        keywords: query,
        location: settings.search_location,
        easyApplyOnly: settings.easy_apply_only,
        experienceLevels: settings.experience_levels,
        workTypes: settings.work_types,
        datePosted: settings.date_posted,
        start: pageIndex * selectors.RESULTS_PER_PAGE,
      });
      if (pageIndex > 0) await waitBetweenActions(userId);
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await assertNoCheckpoint(page);
      await page.waitForSelector(selectors.jobCard, { timeout: 10000 }).catch(() => {});

      const cards = await page.locator(selectors.jobCard).all();
      if (cards.length === 0) {
        if (pageIndex === 0) onLog(`No results for "${query}" (page: "${await page.title().catch(() => "?")}")`);
        break;
      }

      let newOnPage = 0;
      for (const card of cards) {
        if (fromThisQuery >= perQuery || saved.length >= budget) break;
        const job = await scrapeCard(card, settings.easy_apply_only);
        if (!job) continue;
        stats.found += 1;
        if (known.has(job.linkedin_job_id)) continue;
        known.add(job.linkedin_job_id);

        const gate = titleGate(job, settings, profile);
        let status = "queued";
        let skip_reason = null;
        if (gate.pass === false) {
          status = "skipped";
          skip_reason = gate.reason;
        } else if (gate.pass === "uncertain" && !settings.ai_match_enabled) {
          status = "skipped";
          skip_reason = gate.reason;
        } else if (!job.easy_apply) {
          status = "skipped";
          skip_reason = "Not an Easy Apply job";
        }

        const doc = await JobListing.findOneAndUpdate(
          { userId, linkedin_job_id: job.linkedin_job_id },
          {
            $setOnInsert: {
              ...job,
              userId,
              status,
              skip_reason,
              search_query: query,
              matched_role: gate.role || null,
              scraped_date: scrapedDate,
              scraped_at: new Date(),
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        saved.push(doc);
        newOnPage += 1;
        fromThisQuery += 1;
        stats.new += 1;
        if (status === "queued") stats.queued += 1;
        else stats.filtered += 1;
      }

      if (cards.length < selectors.RESULTS_PER_PAGE / 2 || newOnPage === 0) break;
    }
  }

  onLog(`Found ${stats.found} listings · ${stats.new} new · ${stats.queued} queued · ${stats.filtered} filtered out`);
  return { saved, stats };
}

module.exports = { scrapeNewJobs, searchQueries, ensureLoggedIn, dedupeRepeatedText };
