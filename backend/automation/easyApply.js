const fs = require("fs");
const os = require("os");
const path = require("path");
const axios = require("axios");
const browserPool = require("./browserPool");
const { assertNoCheckpoint } = require("./checkpointDetector");
const selectors = require("./selectors");
const { findAnswer, normalize } = require("../utils/questionMatcher");
const { deterministicAnswer, aiAnswer } = require("../utils/aiAnswerer");
const { scoreJobFit } = require("../utils/jobMatcher");
const { matchOption, realOptions } = require("../utils/optionMatcher");
const { dedupeRepeatedText } = require("../utils/textDedupe");
const Application = require("../models/Application");
const PendingQuestion = require("../models/PendingQuestion");
const JobListing = require("../models/JobListing");
const Profile = require("../models/Profile");
const settingsRepo = require("../models/settingsRepo");

const MAX_STEPS = 15;
const AFFIRMATIVE = /^(yes|true|on|check|checked|agree|i agree|accept)$/i;

// ─── Reading the form ──────────────────────────────────────────────────────
//
// LinkedIn's Easy Apply modal uses hashed CSS class names, but it does follow
// standard HTML labelling: <label for> → control, <fieldset><legend> for radio
// groups, role="dialog" for the modal itself. One in-page pass collects every
// field with its options, current value and any validation error — far faster
// and more consistent than dozens of separate locator round trips.
function readFormInPage(rootSelector) {
  const root = document.querySelector(rootSelector) || document.body;
  const visible = (el) => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
  const stripStar = (t) => clean(t).replace(/\s*\*\s*$/, "").replace(/\s*\(required\)\s*$/i, "");
  const labelFor = (id) => (id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null);

  const errorNear = (el) => {
    const ids = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    for (const id of ids) {
      const e = document.getElementById(id);
      if (e && visible(e) && /error|invalid|required|enter|must|please/i.test(e.innerText || "")) return clean(e.innerText);
    }
    // Climb to this field's own wrapper, but never into a container that also
    // holds another field's control — otherwise one field's error gets
    // attributed to every field in the section.
    const own = new Set(el.tagName === "FIELDSET" ? el.querySelectorAll("input, select, textarea") : [el]);
    let node = el;
    for (let i = 0; i < 5 && node?.parentElement; i += 1) {
      const parent = node.parentElement;
      const foreign = [...parent.querySelectorAll("input, select, textarea")].some((c) => !own.has(c));
      const scopeEl = foreign ? node : parent;
      const err = [...scopeEl.querySelectorAll('.artdeco-inline-feedback--error, [data-test-form-element-error-messages], [role="alert"]')]
        .find((e) => visible(e) && clean(e.innerText));
      if (err) return clean(err.innerText);
      if (foreign) break;
      node = parent;
    }
    return null;
  };

  const fields = [];
  const seen = new Set();

  for (const fs of root.querySelectorAll("fieldset")) {
    if (!visible(fs) || fs.closest("footer, nav")) continue;
    const legend = fs.querySelector("legend");
    const question = stripStar(legend?.innerText || fs.getAttribute("aria-label"));
    const radios = [...fs.querySelectorAll('input[type="radio"]')];
    const boxes = [...fs.querySelectorAll('input[type="checkbox"]')];
    const group = radios.length ? radios : boxes.length > 1 ? boxes : null;
    if (!group || !question) continue;
    group.forEach((r) => seen.add(r.id));
    fields.push({
      kind: radios.length ? "radio" : "checkbox-group",
      label: question,
      required: Boolean(fs.querySelector("[required], [aria-required='true']")) || /\*\s*$/.test(clean(legend?.innerText)),
      options: group.map((r) => ({
        id: r.id,
        label: clean(labelFor(r.id)?.innerText) || r.value || "",
        checked: r.checked,
      })),
      error: errorNear(fs),
    });
  }

  for (const label of root.querySelectorAll("label[for]")) {
    if (!visible(label) || label.closest("footer, nav")) continue;
    const id = label.getAttribute("for");
    if (!id || seen.has(id)) continue;
    const el = document.getElementById(id);
    if (!el || !root.contains(el)) continue;
    seen.add(id);

    const tag = el.tagName;
    const type = (el.getAttribute("type") || "").toLowerCase();
    const rawLabel = clean(label.innerText);
    const base = {
      id,
      label: stripStar(rawLabel),
      required: el.required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(rawLabel),
      error: errorNear(el),
    };

    if (tag === "SELECT") {
      const options = [...el.options].map((o) => clean(o.textContent));
      const selected = el.selectedIndex >= 0 ? clean(el.options[el.selectedIndex]?.textContent) : "";
      fields.push({ ...base, kind: "select", options, value: selected });
    } else if (type === "checkbox") {
      fields.push({ ...base, kind: "checkbox", checked: el.checked });
    } else if (type === "radio") {
      fields.push({ ...base, kind: "checkbox", checked: el.checked });
    } else if (type === "file") {
      fields.push({ ...base, kind: "file", accept: el.getAttribute("accept") || "" });
    } else if (tag === "TEXTAREA" || tag === "INPUT") {
      fields.push({
        ...base,
        kind: tag === "TEXTAREA" ? "textarea" : "text",
        value: el.value || "",
        isNumber: type === "number" || el.getAttribute("inputmode") === "numeric" || /numeric/.test(el.id),
        typeahead: el.getAttribute("role") === "combobox" || Boolean(el.getAttribute("aria-autocomplete")),
      });
    }
  }

  const progress = root.querySelector('[role="progressbar"]');
  const resumeAttached = Boolean(
    root.querySelector(
      '[aria-label^="Deselect resume" i]:checked, .jobs-document-upload-redesign-card__container--selected, [class*="resume"][class*="selected"], input[type="radio"][id*="resume" i]:checked'
    )
  );
  const formErrors = [...root.querySelectorAll('.artdeco-inline-feedback--error, [data-test-form-element-error-messages]')]
    .filter(visible)
    .map((e) => clean(e.innerText))
    .filter(Boolean);

  return {
    fields,
    resumeAttached,
    formErrors,
    progress: progress ? progress.getAttribute("aria-valuenow") || clean(progress.innerText) : null,
    heading: clean(root.querySelector("h3, h2")?.innerText),
  };
}

async function readForm(page) {
  const hasModal = (await page.locator(selectors.modal).count().catch(() => 0)) > 0;
  const snapshot = await page.evaluate(readFormInPage, hasModal ? selectors.modal : "body");
  snapshot.fields = snapshot.fields
    .map((f) => ({
      ...f,
      label: dedupeRepeatedText(f.label || ""),
      inputType: f.kind === "textarea" ? "text" : f.kind === "checkbox-group" ? "checkbox" : f.kind,
      optionLabels: f.kind === "select" ? f.options : Array.isArray(f.options) ? f.options.map((o) => dedupeRepeatedText(o.label)) : [],
    }))
    .filter((f) => f.label);
  snapshot.signature = `${snapshot.progress}|${snapshot.heading}|${snapshot.fields.map((f) => f.label).join("||")}`;
  return snapshot;
}

function scope(page) {
  return page.locator(selectors.modal).first();
}

// ─── Filling ───────────────────────────────────────────────────────────────

async function clickLabelOrCheck(page, id, check = true) {
  const input = page.locator(`[id="${id}"]`).first();
  try {
    if (check) await input.check({ force: true, timeout: 3000 });
    else await input.uncheck({ force: true, timeout: 3000 });
    return;
  } catch {
    // fall through to clicking the label, which is what a person does
  }
  const isChecked = await input.isChecked().catch(() => null);
  if (isChecked !== check) await page.locator(`label[for="${id}"]`).first().click({ timeout: 3000 });
}

async function fillField(page, field, answer) {
  const value = String(answer);

  if (field.kind === "select") {
    const target = matchOption(value, field.options) || value;
    const select = page.locator(`[id="${field.id}"]`).first();
    await select.selectOption({ label: target }).catch(() => select.selectOption(target));
    return;
  }

  if (field.kind === "radio") {
    const target = matchOption(value, field.optionLabels);
    const option = field.options.find((o) => dedupeRepeatedText(o.label) === target);
    if (!option) throw new Error(`No option "${value}" for "${field.label}"`);
    await clickLabelOrCheck(page, option.id, true);
    return;
  }

  if (field.kind === "checkbox-group") {
    const wanted = value.split(/\s*[,;|]\s*/).map((v) => matchOption(v, field.optionLabels)).filter(Boolean);
    for (const option of field.options) {
      const should = wanted.includes(dedupeRepeatedText(option.label));
      if (should !== option.checked) await clickLabelOrCheck(page, option.id, should);
    }
    return;
  }

  if (field.kind === "checkbox") {
    await clickLabelOrCheck(page, field.id, AFFIRMATIVE.test(value.trim()));
    return;
  }

  const input = page.locator(`[id="${field.id}"]`).first();
  await input.fill("");
  if (field.typeahead) {
    // Typeaheads (city, school…) only accept a value picked from their list.
    await input.pressSequentially(value, { delay: 40 });
    const option = page.locator(selectors.typeaheadOption).first();
    if (await option.waitFor({ state: "visible", timeout: 2500 }).then(() => true).catch(() => false)) {
      await option.click().catch(() => {});
    }
    return;
  }
  await input.fill(value);
}

// ─── Answer resolution ─────────────────────────────────────────────────────

function isAlreadyAnswered(field) {
  if (field.kind === "checkbox") return field.checked;
  if (field.kind === "radio" || field.kind === "checkbox-group") return field.options.some((o) => o.checked);
  if (field.kind === "select") return Boolean(field.value) && realOptions([field.value]).length > 0;
  if (field.kind === "file") return false;
  const v = String(field.value || "").trim();
  // A bare "0" on a years/rating question is almost always LinkedIn's untouched
  // default, not something the applicant confirmed.
  if (v === "0" && /how many|years?\b|rate|scale|proficiency/i.test(field.label)) return false;
  return Boolean(v);
}

function currentValue(field) {
  if (field.kind === "checkbox") return field.checked;
  if (field.kind === "radio" || field.kind === "checkbox-group") {
    return field.options.filter((o) => o.checked).map((o) => dedupeRepeatedText(o.label)).join(", ");
  }
  return field.value;
}

function fitsField(field, answer) {
  if (answer === null || answer === undefined || String(answer).trim() === "") return false;
  if (field.optionLabels?.length && field.kind !== "checkbox") return Boolean(matchOption(answer, field.optionLabels));
  if (field.isNumber) return /\d/.test(String(answer));
  return true;
}

async function resolveStep({ userId, page, snapshot, profile, job, settings, presets, collected, aiHints = {} }) {
  const unresolved = [];
  const forAi = [];

  for (const field of snapshot.fields) {
    // Résumé picker checkboxes are LinkedIn's own UI, not questions.
    if (/^(select|deselect) r[ée]sum[ée]/i.test(field.label)) continue;
    if (field.kind === "file") continue;
    if (/^follow\b/i.test(field.label)) continue; // "Follow <company>" checkbox

    const hinted = aiHints[field.label];
    if (!hinted && isAlreadyAnswered(field)) {
      collected.set(field.label, { question: field.label, answer: currentValue(field), source: "prefilled" });
      continue;
    }

    const preset = presets.get(normalize(field.label));
    if (!hinted && preset && fitsField(field, preset.answer)) {
      collected.set(field.label, { ...preset, question: field.label });
      await fillField(page, field, preset.answer);
      continue;
    }

    const bank = await findAnswer(userId, field.label, field.inputType);
    if (!hinted && bank.answer !== null && fitsField(field, bank.answer)) {
      collected.set(field.label, { question: field.label, answer: bank.answer, source: "saved_answer", reason: "From your saved answers" });
      await fillField(page, field, bank.answer);
      continue;
    }

    const det = profile && !hinted ? deterministicAnswer({ ...field, options: field.optionLabels }, profile) : null;
    if (det?.answer !== undefined && det?.answer !== null) {
      collected.set(field.label, { question: field.label, answer: det.answer, source: "profile", reason: det.reason });
      await fillField(page, field, det.answer);
      continue;
    }
    if (det?.needsUser) {
      if (field.required || field.error) unresolved.push({ field, reason: det.reason });
      continue;
    }

    forAi.push({ ...field, options: field.optionLabels, hint: hinted || field.error || undefined });
  }

  if (forAi.length && settings.ai_answers_enabled && profile) {
    const results = await aiAnswer(forAi, { profile, job, minConfidence: settings.ai_min_confidence ?? 0.7 });
    for (let i = 0; i < forAi.length; i += 1) {
      const field = forAi[i];
      const r = results[i];
      if (r.answer !== undefined && !r.needsUser) {
        try {
          await fillField(page, field, r.answer);
          collected.set(field.label, {
            question: field.label,
            answer: r.answer,
            source: "ai",
            reason: r.reason,
            confidence: r.confidence,
          });
          continue;
        } catch (err) {
          r.reason = `Couldn't fill the AI answer: ${err.message}`;
        }
      }
      if (field.required || field.error) unresolved.push({ field, reason: r.reason, suggestion: r.suggestion });
    }
  } else {
    for (const field of forAi) {
      if (field.required || field.error) {
        unresolved.push({
          field,
          reason: !profile ? "Upload your résumé so answers can be filled in" : "AI answering is turned off in Settings",
        });
      }
    }
  }

  return unresolved;
}

// ─── Résumé upload ─────────────────────────────────────────────────────────

async function downloadResume(profile) {
  const src = profile?.resume_file_path;
  if (!src) return null;
  if (!/^https?:\/\//.test(src)) return fs.existsSync(src) ? src : null;
  const ext = path.extname(new URL(src).pathname) || ".pdf";
  const name = (profile.resume_file_name || `resume${ext}`).replace(/[^\w.\- ]/g, "_");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resume-"));
  const dest = path.join(dir, name.endsWith(ext) ? name : `${name}${ext}`);
  const res = await axios.get(src, { responseType: "arraybuffer", timeout: 20000 });
  fs.writeFileSync(dest, res.data);
  return dest;
}

async function uploadResumeIfNeeded(page, snapshot, profile, collected) {
  const fileField = snapshot.fields.find((f) => f.kind === "file" && /r[ée]sum[ée]|\bcv\b/i.test(f.label));
  if (!fileField || snapshot.resumeAttached) return;
  if (!fileField.required && !fileField.error && !snapshot.formErrors.length) return;
  const filePath = await downloadResume(profile).catch(() => null);
  if (!filePath) return;
  await page.locator(`[id="${fileField.id}"]`).first().setInputFiles(filePath);
  await page.waitForTimeout(2500);
  collected.set(fileField.label, { question: fileField.label, answer: path.basename(filePath), source: "resume_upload" });
}

// ─── Navigation helpers ────────────────────────────────────────────────────

async function firstVisible(page, selector) {
  const loc = scope(page).locator(selector);
  const count = await loc.count().catch(() => 0);
  for (let i = 0; i < count; i += 1) {
    const el = loc.nth(i);
    if (await el.isVisible().catch(() => false)) return el;
  }
  return null;
}

async function waitForAdvance(page, previousSignature) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(500);
    const text = await scope(page).innerText().catch(() => "");
    if (selectors.submittedText.test(text)) return { advanced: true };
    const snap = await readForm(page).catch(() => null);
    if (!snap) return { advanced: true };
    if (snap.signature !== previousSignature) return { advanced: true, snapshot: snap };
    if (snap.formErrors.length) return { advanced: false, snapshot: snap };
  }
  return { advanced: false, snapshot: await readForm(page).catch(() => null) };
}

async function closeModal(page) {
  const dismiss = await firstVisible(page, selectors.dismissButton);
  if (dismiss) {
    await dismiss.click().catch(() => {});
    const discard = page.locator(selectors.discardButton).first();
    if (await discard.isVisible().catch(() => false)) await discard.click().catch(() => {});
  }
}

async function extractDescription(page) {
  const loc = page.locator(selectors.jobDescription).first();
  let text = (await loc.innerText({ timeout: 3000 }).catch(() => "")).trim();
  if (text.length < 200) text = (await page.locator("main").innerText({ timeout: 3000 }).catch(() => "")).trim();
  return text.replace(/\n{3,}/g, "\n\n").slice(0, 12000);
}

// ─── Persistence helpers ───────────────────────────────────────────────────

async function getOrCreateApplication(userId, jobListing) {
  let application = await Application.findOne({ userId, job_listing_id: jobListing._id });
  if (!application) {
    application = await Application.create({ userId, job_listing_id: jobListing._id, status: "pending" });
  }
  return application;
}

function presetsFrom(application, overrides = []) {
  const map = new Map();
  for (const a of application.answers_json || []) {
    if (!a || a.source === "prefilled" || a.source === "resume_upload") continue;
    if (a.answer === null || a.answer === undefined) continue;
    map.set(normalize(a.question), a);
  }
  for (const o of overrides) {
    if (o?.question && o.answer !== undefined) {
      map.set(normalize(o.question), { question: o.question, answer: o.answer, source: "you", reason: "Edited by you" });
    }
  }
  return map;
}

async function pauseForInput({ userId, application, job, unresolved, collected }) {
  const created = [];
  for (const { field, reason, suggestion } of unresolved) {
    const question_normalized = normalize(field.label);
    let pending = await PendingQuestion.findOne({
      userId,
      application_id: application._id,
      question_normalized,
      status: "open",
    });
    if (!pending) {
      pending = await PendingQuestion.create({
        userId,
        application_id: application._id,
        question_original: field.label,
        question_normalized,
        input_type: field.inputType,
        is_number: Boolean(field.isNumber),
        options_json: realOptions(field.optionLabels || []),
        hint: field.error ? `LinkedIn says: ${field.error}` : reason || null,
        ai_suggestion: suggestion || null,
      });
    }
    created.push(pending);
  }
  application.status = "awaiting_answer";
  application.answers_json = [...collected.values()];
  await application.save();
  job.status = "needs_input";
  await job.save();
  return created;
}

function result(outcome, application, message, extra = {}) {
  return { outcome, application, message, ...extra };
}

// ─── Main flow ─────────────────────────────────────────────────────────────

/**
 * Opens a job, scores fit, and walks the Easy Apply form.
 * outcome: submitted | needs_review | needs_input | skipped | failed | already_applied
 * Callers must hold browserPool.withLock(userId).
 */
async function applyToJob(userId, jobListing, options = {}) {
  const page = await browserPool.getPage(userId);
  const settings = await settingsRepo.getAll(userId);
  const profile = await Profile.findOne({ userId });
  const job = await JobListing.findById(jobListing._id);
  const log = options.onLog || (() => {});

  await page.goto(job.url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await assertNoCheckpoint(page);

  // 1. Description + fit check (once per job)
  if (!job.description_fetched) {
    job.description = await extractDescription(page);
    job.description_fetched = true;
  }
  const bodyText = await page.locator("main").innerText({ timeout: 3000 }).catch(() => "");
  if (selectors.alreadyAppliedText.test(bodyText) && !options.forceSubmit) {
    job.status = "applied";
    job.skip_reason = "LinkedIn shows you already applied to this job";
    await job.save();
    return result("already_applied", null, job.skip_reason);
  }
  if (selectors.noLongerAcceptingText.test(bodyText)) {
    job.status = "skipped";
    job.skip_reason = "No longer accepting applications";
    await job.save();
    return result("skipped", null, job.skip_reason);
  }

  const skipMatch = options.skipMatch || job.user_approved;
  if (!skipMatch && typeof job.match_score !== "number") {
    log(`Scoring fit for "${job.title}"…`);
    const fit = await scoreJobFit({ job, settings, profile });
    job.match_score = fit.score;
    job.match_reasons = fit.reasons || [];
    job.match_concerns = fit.concerns || [];
  }
  if (!skipMatch && typeof job.match_score === "number" && job.match_score < (settings.min_match_score ?? 0)) {
    job.status = "skipped";
    job.skip_reason = `Match score ${job.match_score} is below your minimum of ${settings.min_match_score}`;
    await job.save();
    return result("skipped", null, job.skip_reason);
  }
  await job.save();

  // 2. Open Easy Apply
  const easyApplyBtn = page.locator(selectors.easyApplyButton).first();
  const found = await easyApplyBtn.waitFor({ state: "visible", timeout: 8000 }).then(() => true).catch(() => false);
  if (!found) {
    job.status = "skipped";
    job.easy_apply = false;
    job.skip_reason = "No Easy Apply button — this job uses an external application";
    await job.save();
    return result("skipped", null, job.skip_reason);
  }

  const application = await getOrCreateApplication(userId, job);
  application.error_message = null;
  const presets = presetsFrom(application, options.overrides);
  const collected = new Map();

  await easyApplyBtn.click();
  await page
    .waitForSelector(`${selectors.nextButton}, ${selectors.reviewButton}, ${selectors.submitButton}`, { timeout: 12000 })
    .catch(() => {});
  job.status = "applying";
  await job.save();

  let snapshot = await readForm(page);

  for (let step = 0; step < MAX_STEPS; step += 1) {
    await assertNoCheckpoint(page);
    log(`Step ${step + 1}: ${snapshot.fields.length} field(s)${snapshot.heading ? ` — ${snapshot.heading}` : ""}`);

    await uploadResumeIfNeeded(page, snapshot, profile, collected);
    const unresolved = await resolveStep({ userId, page, snapshot, profile, job, settings, presets, collected });
    if (unresolved.length) {
      const pendingQuestions = await pauseForInput({ userId, application, job, unresolved, collected });
      return result("needs_input", application, `Needs your answer: ${unresolved.map((u) => `"${u.field.label}"`).join(", ")}`, {
        pendingQuestions,
      });
    }

    const submitBtn = await firstVisible(page, selectors.submitButton);
    if (submitBtn) {
      application.answers_json = [...collected.values()];
      if (settings.review_before_submit && !options.forceSubmit) {
        application.status = "awaiting_review";
        await application.save();
        job.status = "needs_review";
        await job.save();
        return result("needs_review", application, "Filled out — waiting for your review");
      }

      await submitBtn.click();
      const deadline = Date.now() + 8000;
      let confirmed = false;
      while (Date.now() < deadline) {
        await page.waitForTimeout(600);
        const text = await page.locator("body").innerText().catch(() => "");
        if (selectors.submittedText.test(text)) {
          confirmed = true;
          break;
        }
        if (!(await firstVisible(page, selectors.submitButton))) {
          confirmed = true;
          break;
        }
      }
      await assertNoCheckpoint(page);
      if (!confirmed) {
        application.status = "error";
        application.error_message = "Clicked submit but LinkedIn didn't confirm the application";
        await application.save();
        job.status = "failed";
        await job.save();
        return result("failed", application, application.error_message);
      }

      await closeModal(page);
      application.status = "submitted";
      application.submitted_at = new Date();
      await application.save();
      job.status = "applied";
      job.skip_reason = null;
      await job.save();
      return result("submitted", application, "Application submitted");
    }

    const advanceBtn = (await firstVisible(page, selectors.reviewButton)) || (await firstVisible(page, selectors.nextButton));
    if (!advanceBtn) break;

    const before = snapshot.signature;
    await advanceBtn.click();
    let { advanced, snapshot: after } = await waitForAdvance(page, before);

    // LinkedIn rejected something on this step. Give the AI one more pass with
    // the exact validation message, then fall back to asking the user.
    const errored = !advanced ? (after?.fields || []).filter((f) => f.error) : [];
    if (errored.length) {
      log(`LinkedIn flagged ${errored.length} field(s) — retrying with its error message`);
      const hints = Object.fromEntries(errored.map((f) => [f.label, `LinkedIn rejected the previous value: ${f.error}`]));
      for (const f of errored) presets.delete(normalize(f.label));
      const stillUnresolved = await resolveStep({
        userId, page, snapshot: { ...after, fields: errored }, profile, job, settings, presets, collected, aiHints: hints,
      });
      if (stillUnresolved.length === 0) {
        const btn = (await firstVisible(page, selectors.reviewButton)) || (await firstVisible(page, selectors.nextButton));
        if (btn) {
          await btn.click();
          ({ advanced, snapshot: after } = await waitForAdvance(page, before));
        }
      }
    }

    if (advanced) {
      snapshot = after || (await readForm(page));
      continue;
    }

    const stuck = (after?.fields || []).filter((f) => f.error);
    if (stuck.length) {
      const pendingQuestions = await pauseForInput({
        userId, application, job, collected,
        unresolved: stuck.map((field) => ({ field, reason: `LinkedIn says: ${field.error}` })),
      });
      return result("needs_input", application, "LinkedIn rejected an answer — needs your input", { pendingQuestions });
    }
    break;
  }

  application.status = "error";
  application.error_message = "Couldn't finish the Easy Apply form — it didn't advance as expected";
  application.answers_json = [...collected.values()];
  await application.save();
  job.status = "failed";
  await job.save();
  await closeModal(page);
  return result("failed", application, application.error_message);
}

async function confirmSubmit(userId, applicationId, overrides = []) {
  const application = await Application.findOne({ _id: applicationId, userId });
  if (!application || application.status !== "awaiting_review") {
    throw Object.assign(new Error("Application is not awaiting review"), { status: 409 });
  }
  const jobListing = await JobListing.findOne({ _id: application.job_listing_id, userId });
  if (!jobListing) throw Object.assign(new Error("Job listing not found"), { status: 404 });

  // Overrides become saved answers too, so future forms get them right.
  const { saveAnswer } = require("../utils/questionMatcher");
  for (const o of overrides) {
    if (o?.question && o.answer !== undefined && o.answer !== "") await saveAnswer(userId, o.question, o.answer, o.inputType);
  }

  // The page has almost certainly moved on since review; re-running re-derives
  // the form, with the reviewed answers (plus edits) taking priority.
  return browserPool.withLock(userId, () =>
    applyToJob(userId, jobListing, { forceSubmit: true, skipMatch: true, overrides })
  );
}

module.exports = { applyToJob, confirmSubmit };
