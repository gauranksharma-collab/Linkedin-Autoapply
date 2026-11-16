const browserPool = require("./browserPool");
const { CheckpointDetectedError } = require("./checkpointDetector");
const { scrapeNewJobs, ensureLoggedIn } = require("./jobScraper");
const { applyToJob } = require("./easyApply");
const { waitBetweenActions, applyCapReached } = require("./rateLimiter");
const JobListing = require("../models/JobListing");
const settingsRepo = require("../models/settingsRepo");

const MAX_LOG = 400;

// Errors that mean the browser itself is unusable, not that one job is bad.
// Blaming each queued job for these would mark the whole queue "failed".
const BROWSER_LEVEL = /Executable doesn't exist|browserType\.launch|Target (page, context or browser )?(has been )?closed|Browser has been closed|Another browser session|ECONNREFUSED|net::ERR_INTERNET_DISCONNECTED|Not logged into LinkedIn/i;

// userId -> run state (kept after the run ends so the dashboard can show it)
const activeRuns = new Map();

function newRun(trigger, mode) {
  return {
    status: "running",
    trigger,
    mode,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    log: [],
    cancelled: false,
    current: null,
    stats: { found: 0, queued: 0, filtered: 0, attempted: 0, submitted: 0, needsReview: 0, needsInput: 0, skipped: 0, failed: 0 },
  };
}

function log(userId, message, level = "info") {
  const run = activeRuns.get(userId);
  if (run) {
    run.log.push({ message, level, at: new Date().toISOString() });
    if (run.log.length > MAX_LOG) run.log.splice(0, run.log.length - MAX_LOG);
  }
  console.log(`[runner:${userId}] ${message}`);
}

function isRunning(userId) {
  return activeRuns.get(userId)?.status === "running";
}

function requestStop(userId) {
  const run = activeRuns.get(userId);
  if (run && run.status === "running") {
    run.cancelled = true;
    log(userId, "Stop requested — finishing the current step…", "warn");
  }
}

function getStatus(userId) {
  return activeRuns.get(userId) || { status: "idle", log: [], stats: null, current: null };
}

function finish(run, status) {
  run.status = status;
  run.finishedAt = new Date().toISOString();
  run.current = null;
}

/**
 * mode "full": search LinkedIn, then apply to the queue.
 * mode "apply": only work through what's already queued (e.g. after you
 * answered a pending question).
 */
async function runCycle(userId, { mode = "full", trigger = "manual" } = {}) {
  if (isRunning(userId)) throw Object.assign(new Error("A run is already in progress"), { status: 409 });

  const run = newRun(trigger, mode);
  activeRuns.set(userId, run);
  browserPool.setRunnerActive(userId, true);

  try {
    // Recover jobs left mid-flight by a crash/restart.
    await JobListing.updateMany({ userId, status: "applying" }, { $set: { status: "queued" } });

    // Preflight: confirm the browser launches and LinkedIn is logged in before
    // touching any job.
    await browserPool.withLock(userId, async () => ensureLoggedIn(await browserPool.getPage(userId)));

    if (mode === "full") {
      log(userId, "Searching for new jobs that match your target roles…");
      const { stats } = await browserPool.withLock(userId, () =>
        scrapeNewJobs(userId, {}, (m) => log(userId, m))
      );
      run.stats.found = stats.found;
      run.stats.queued = stats.queued;
      run.stats.filtered = stats.filtered;
      await settingsRepo.setMany(userId, { linkedin_logged_in_at: new Date() });
    }

    const queued = await JobListing.find({ userId, status: "queued", easy_apply: true }).sort({ scraped_at: -1 });
    if (queued.length === 0) {
      log(userId, "Nothing queued to apply to right now.");
    } else {
      log(userId, `${queued.length} job(s) in the queue`);
    }

    for (const [index, job] of queued.entries()) {
      if (run.cancelled) {
        log(userId, "Stopped by you", "warn");
        finish(run, "stopped");
        return;
      }
      if (await applyCapReached(userId)) {
        log(userId, "Daily application limit reached — stopping for today", "warn");
        break;
      }

      if (index > 0) await waitBetweenActions(userId);
      run.current = { jobId: String(job._id), title: job.title, company: job.company, index: index + 1, total: queued.length };
      log(userId, `Opening "${job.title}" at ${job.company || "?"}`);
      run.stats.attempted += 1;

      try {
        const res = await browserPool.withLock(userId, () =>
          applyToJob(userId, job, { onLog: (m) => log(userId, `  ${m}`) })
        );
        switch (res.outcome) {
          case "submitted":
            run.stats.submitted += 1;
            log(userId, `✓ Applied to "${job.title}"`, "success");
            break;
          case "needs_review":
            run.stats.needsReview += 1;
            log(userId, "Filled out — waiting for your review before submitting", "attention");
            break;
          case "needs_input":
            run.stats.needsInput += 1;
            log(userId, res.message, "attention");
            break;
          case "skipped":
          case "already_applied":
            run.stats.skipped += 1;
            log(userId, `Skipped: ${res.message}`);
            break;
          default:
            run.stats.failed += 1;
            log(userId, `Failed: ${res.message}`, "error");
        }
      } catch (err) {
        if (err instanceof CheckpointDetectedError) {
          log(userId, "LinkedIn security check detected — stopped. Resolve it on the LinkedIn page, then run again.", "error");
          await JobListing.updateOne({ _id: job._id }, { $set: { status: "queued" } });
          finish(run, "checkpoint_blocked");
          return;
        }
        if (BROWSER_LEVEL.test(err.message)) {
          await JobListing.updateOne({ _id: job._id }, { $set: { status: "queued" } });
          log(userId, `Browser problem — stopping without touching the rest of the queue: ${err.message.split("\n")[0]}`, "error");
          finish(run, "error");
          return;
        }
        run.stats.failed += 1;
        await JobListing.updateOne(
          { _id: job._id },
          { $set: { status: "failed", skip_reason: err.message.slice(0, 300) } }
        );
        log(userId, `Error on "${job.title}": ${err.message}`, "error");
      }
    }

    const s = run.stats;
    log(
      userId,
      `Done — ${s.submitted} submitted, ${s.needsReview} to review, ${s.needsInput} need answers, ${s.skipped} skipped, ${s.failed} failed`,
      "success"
    );
    finish(run, "done");
  } catch (err) {
    log(userId, `Run failed: ${String(err.message).split("\n")[0]}`, "error");
    finish(run, "error");
  } finally {
    browserPool.setRunnerActive(userId, false);
  }
}

// Fire-and-forget start used by routes and the scheduler.
function kick(userId, opts) {
  if (isRunning(userId)) return false;
  runCycle(userId, opts).catch((err) => console.error(`[runner:${userId}] crashed:`, err));
  return true;
}

module.exports = { runCycle, kick, getStatus, isRunning, requestStop };
