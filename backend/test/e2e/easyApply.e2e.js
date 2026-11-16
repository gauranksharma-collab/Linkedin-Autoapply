/*
 * End-to-end check of the Easy Apply engine against a fake LinkedIn page
 * (test/e2e/easyApplyFixture.html) on an in-memory MongoDB. Exercises the real
 * applyToJob / confirmSubmit code: form reading, answer resolution, validation
 * retries, pausing for input, review edits and submission.
 *
 *   npm run test:e2e            # both scenarios
 *   node test/e2e/easyApply.e2e.js ai
 *
 * Set CHROME_PATH to use a specific Chromium binary.
 */
const path = require("path");
const fs = require("fs");
const BACKEND = path.resolve(__dirname, "../..");
const SCENARIO = process.argv[2] || "no-ai";
const breq = (p) => require(path.join(BACKEND, p));

process.env.JWT_SECRET = "test";
if (SCENARIO === "ai") process.env.GROQ_API_KEY = "stub";
else delete process.env.GROQ_API_KEY;

// Stub the LLM before anything destructures it.
const groq = breq("utils/groqClient");
const aiCalls = [];
groq.askGroqForJson = async (prompt) => {
  aiCalls.push(prompt.slice(0, 80));
  if (/Decide how well this job fits/.test(prompt)) {
    return { score: 82, same_domain: true, reasons: ["React + TypeScript match"], concerns: [] };
  }
  const lines = [...prompt.matchAll(/^(\d+)\. "(.+?)"/gm)];
  return {
    answers: lines.map(([, i, q]) => {
      if (/english/i.test(q)) return { index: Number(i), answer: "Professional", confidence: 0.9, reason: "résumé in English" };
      if (/why/i.test(q)) return { index: Number(i), answer: "I build design systems in React and want to do that at Acme.", confidence: 0.85 };
      return { index: Number(i), answer: "", needs_user: true };
    }),
  };
};

const { chromium } = require("playwright");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const fixture = fs.readFileSync(path.join(__dirname, "easyApplyFixture.html"), "utf8");
let failures = 0;
function check(name, cond, extra) {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${!cond && extra !== undefined ? ` — got ${JSON.stringify(extra)}` : ""}`);
  if (!cond) failures += 1;
}

(async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  const browserPool = breq("automation/browserPool");
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.route("https://www.linkedin.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: fixture })
  );
  browserPool.getPage = async () => page;

  const User = breq("models/User");
  const Profile = breq("models/Profile");
  const JobListing = breq("models/JobListing");
  const PendingQuestion = breq("models/PendingQuestion");
  const Application = breq("models/Application");
  const settingsRepo = breq("models/settingsRepo");
  const { applyToJob, confirmSubmit } = breq("automation/easyApply");
  const { saveAnswer } = breq("utils/questionMatcher");

  const user = await User.create({ email: "e2e@example.com", password: "password1" });
  const userId = String(user._id);
  await Profile.create({
    userId,
    full_name: "Asha Verma",
    phone: "9876543210",
    email: "asha@example.com",
    skills_json: ["React", "TypeScript", "Node.js"],
    experience_json: [
      { title: "Frontend Engineer", company: "Foo", description: "React and TypeScript dashboards", start: "Jan 2023", end: "Present" },
      { title: "Web Developer", company: "Bar", description: "PHP and jQuery", start: "Jan 2021", end: "Dec 2022" },
    ],
    total_experience_years: 5.8,
    raw_resume_text: "React TypeScript Node.js PHP",
    notice_period: "1 month",
    expected_ctc: SCENARIO === "ai" ? "18 LPA" : "",
    screening: { requires_sponsorship: "no", work_authorized: "yes" },
  });
  await settingsRepo.setMany(userId, {
    review_before_submit: true,
    target_roles: ["Frontend Engineer"],
    ai_match_enabled: SCENARIO === "ai",
    min_match_score: 50,
  });
  const job = await JobListing.create({
    userId, linkedin_job_id: "123", title: "Frontend Engineer", company: "Acme",
    url: "https://www.linkedin.com/jobs/view/123/", easy_apply: true, scraped_date: "2026-11-16",
  });

  const logs = [];
  const onLog = (m) => logs.push(m);

  if (SCENARIO === "no-ai") {
    let r = await applyToJob(userId, job, { onLog });
    check("pauses for questions only you can answer", r.outcome === "needs_input", r.outcome);
    let open = await PendingQuestion.find({ userId, status: "open" }).lean();
    const qs = open.map((q) => q.question_original);
    check("asks expected CTC", qs.some((q) => /expected ctc/i.test(q)), qs);
    check("asks English (no AI available)", qs.some((q) => /english/i.test(q)), qs);
    check("does NOT ask phone/years/sponsorship", !qs.some((q) => /phone|years|sponsorship/i.test(q)), qs);
    const eng = open.find((q) => /english/i.test(q.question_original));
    check("captures dropdown options", eng?.options_json?.includes("Professional") && !eng.options_json.includes("Select an option"), eng?.options_json);
    const jobAfter = await JobListing.findById(job._id);
    check("job marked needs_input (not re-queued)", jobAfter.status === "needs_input", jobAfter.status);

    // Second attempt without answering must not duplicate questions
    await applyToJob(userId, job, { onLog });
    const again = await PendingQuestion.countDocuments({ userId, status: "open" });
    check("no duplicate pending questions on rerun", again === open.length, { again, before: open.length });

    // Answer them like the UI would
    for (const q of open) {
      const ans = /english/i.test(q.question_original) ? "Professional" : "1800000";
      await saveAnswer(userId, q.question_original, ans, q.input_type);
      await PendingQuestion.updateOne({ _id: q._id }, { status: "answered", answer: ans });
    }
    r = await applyToJob(userId, job, { onLog });
    check("then pauses on LinkedIn's validation error for the optional-looking field", r.outcome === "needs_input", r.outcome);
    open = await PendingQuestion.find({ userId, status: "open" }).lean();
    check("the new question is the 'why' textarea with LinkedIn's hint", open.length === 1 && /why/i.test(open[0].question_original) && /valid answer/i.test(open[0].hint || ""), open.map((o) => [o.question_original, o.hint]));
    await saveAnswer(userId, open[0].question_original, "Because I love building UIs.", "text");
    await PendingQuestion.updateOne({ _id: open[0]._id }, { status: "answered" });

    r = await applyToJob(userId, job, { onLog });
    check("reaches review", r.outcome === "needs_review", r.outcome);
  } else {
    const r = await applyToJob(userId, job, { onLog });
    check("AI fills everything and reaches review", r.outcome === "needs_review", { outcome: r.outcome, msg: r.message });
    const j = await JobListing.findById(job._id);
    check("job got an AI match score", j.match_score === 82, j.match_score);
    check("description captured", /design system/.test(j.description || ""), (j.description || "").slice(0, 60));
  }

  const app = await Application.findOne({ userId });
  const answers = Object.fromEntries(app.answers_json.map((a) => [a.question, a]));
  const find = (rx) => Object.entries(answers).find(([q]) => rx.test(q))?.[1];
  check("phone from profile", find(/phone number/i)?.answer === "9876543210", find(/phone number/i));
  check("React years from résumé roles (not the LinkedIn default 0)", find(/react/i)?.answer === "4", find(/react/i));
  check("total years from résumé", find(/work experience/i)?.answer === "6", find(/work experience/i));
  check("sponsorship from screening answers", find(/sponsorship/i)?.answer === "No", find(/sponsorship/i));
  check("notice converted to days", find(/notice/i)?.answer === "30", find(/notice/i));
  check("'Follow company' left alone", !find(/^follow/i));

  // Edit an answer during review, then confirm
  const result = await confirmSubmit(userId, app._id, [{ question: find(/english/i).question, answer: "Native or bilingual" }]);
  check("submitted", result.outcome === "submitted", { outcome: result.outcome, msg: result.message });
  const submitted = await page.evaluate(() => window.__submitted);
  check("LinkedIn received the review edit", submitted?.english === "Native or bilingual", submitted);
  check("LinkedIn received correct years", submitted?.react === "4" && submitted?.total === "6", submitted);
  check("LinkedIn received sponsorship=No", submitted?.sponsorship === "No", submitted);
  const finalJob = await JobListing.findById(job._id);
  check("job marked applied", finalJob.status === "applied", finalJob.status);
  if (SCENARIO === "ai") check("AI was called (fit + answers)", aiCalls.length >= 2, aiCalls);

  if (failures) console.log("\nlog:\n" + logs.join("\n"));
  console.log(`\n${SCENARIO}: ${failures ? `${failures} FAILED` : "ALL PASSED"}`);
  await browser.close();
  await mongoose.disconnect();
  await mongo.stop();
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
