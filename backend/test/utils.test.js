import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { totalExperienceYears, skillExperienceYears, yearsForForm, parseMonth } = require("../utils/experience");
const { matchOption } = require("../utils/optionMatcher");
const { isSameQuestion } = require("../utils/questionMatcher");
const { deterministicAnswer, noticeFor, compensationFor, skillFromLabel } = require("../utils/aiAnswerer");
const { titleGate } = require("../utils/jobMatcher");

const NOW = new Date("2026-11-01");

describe("experience", () => {
  it("parses common date formats", () => {
    expect(parseMonth("Mar 2021")).toBe(2021 * 12 + 2);
    expect(parseMonth("2021-03")).toBe(2021 * 12 + 2);
    expect(parseMonth("03/2021")).toBe(2021 * 12 + 2);
    expect(parseMonth("Present", { isEnd: true, now: NOW })).toBe(2026 * 12 + 10);
  });

  it("merges overlapping roles instead of double counting", () => {
    const exp = [
      { title: "Engineer", start: "Jan 2020", end: "Dec 2022" },
      { title: "Freelance", start: "Jun 2021", end: "Jun 2022" }, // overlaps
      { title: "Senior", start: "Jan 2023", end: "Dec 2024" },
    ];
    expect(totalExperienceYears(exp, NOW)).toBe(5);
  });

  it("counts skill years only for roles that mention the skill", () => {
    const exp = [
      { title: "Frontend Dev", description: "Built UIs in React and TypeScript", start: "Jan 2022", end: "Dec 2023" },
      { title: "Backend Dev", description: "Java Spring services", start: "Jan 2019", end: "Dec 2021" },
    ];
    expect(skillExperienceYears(exp, "react", NOW)).toBe(2);
    expect(skillExperienceYears(exp, "java", NOW)).toBe(3);
    expect(skillExperienceYears(exp, "kubernetes", NOW)).toBeNull();
  });

  it("rounds years for forms", () => {
    expect(yearsForForm(2.8)).toBe(3);
    expect(yearsForForm(2.6)).toBe(2);
    expect(yearsForForm(0.4)).toBe(1);
  });
});

describe("option matching", () => {
  it("maps yes/no and ranges", () => {
    expect(matchOption("yes", ["Select an option", "Yes", "No"])).toBe("Yes");
    expect(matchOption("No", ["Yes", "No"])).toBe("No");
    expect(matchOption("4", ["0-2 years", "3-5 years", "6+ years"])).toBe("3-5 years");
    expect(matchOption("8", ["0-2 years", "3-5 years", "6+ years"])).toBe("6+ years");
    expect(matchOption("Prefer not to say", ["Male", "Female", "I prefer not to say"])).toBe("I prefer not to say");
  });
  it("returns null instead of guessing", () => {
    expect(matchOption("Purple", ["Yes", "No"])).toBeNull();
  });
});

describe("question matching is strict", () => {
  it("matches rephrasings", () => {
    expect(isSameQuestion("What is your current CTC?", "Current CTC (in INR)")).toBe(true);
    expect(isSameQuestion("How many years of experience do you have?", "Years of experience")).toBe(true);
    expect(isSameQuestion("What is your notice period?", "Notice period")).toBe(true);
  });
  it("does not confuse different questions", () => {
    expect(isSameQuestion("What is your current CTC?", "What is your expected CTC?")).toBe(false);
    expect(isSameQuestion("Years of experience with React?", "Years of experience with Angular?")).toBe(false);
    expect(isSameQuestion("Years of experience with React?", "Years of experience")).toBe(false);
    expect(isSameQuestion("How many years of Java experience?", "How many years of Python experience?")).toBe(false);
    expect(
      isSameQuestion("Are you comfortable working from our Pune office?", "Are you comfortable working from our Bangalore office?")
    ).toBe(false);
  });
});

describe("deterministic answers", () => {
  const profile = {
    full_name: "Asha Verma",
    email: "asha@example.com",
    phone: "+91 98765 43210",
    location: "Pune, India",
    total_experience_years: 4.2,
    skills_json: ["React", "TypeScript", "Node.js"],
    experience_json: [
      { title: "Frontend Engineer", description: "React, TypeScript", start: "Jan 2023", end: "Present" },
      { title: "Web Developer", description: "jQuery and PHP", start: "Sep 2021", end: "Dec 2022" },
    ],
    raw_resume_text: "React TypeScript Node.js PHP jQuery",
    current_ctc: "12 LPA",
    expected_ctc: "",
    notice_period: "30 days",
    screening: { work_authorized: "yes", requires_sponsorship: "no" },
  };

  it("uses résumé total for generic experience", () => {
    expect(deterministicAnswer({ label: "How many years of experience do you have?", isNumber: true }, profile).answer).toBe("4");
  });
  it("uses skill-specific years, and 0 for unseen skills", () => {
    const r = deterministicAnswer({ label: "How many years of experience do you have with React?", isNumber: true }, profile);
    expect(Number(r.answer)).toBeGreaterThanOrEqual(3);
    expect(deterministicAnswer({ label: "How many years of experience do you have with Golang?" }, profile).answer).toBe("0");
  });
  it("never invents expected CTC", () => {
    expect(deterministicAnswer({ label: "What is your expected CTC?" }, profile).needsUser).toBe(true);
  });
  it("converts CTC and notice for numeric fields", () => {
    expect(compensationFor("Current CTC in INR", "12 LPA", true)).toBe("1200000");
    expect(noticeFor("Notice period in days", "1 month", true)).toBe("30");
    expect(deterministicAnswer({ label: "Notice period (in days)", isNumber: true }, profile).answer).toBe("30");
  });
  it("maps legal status to options", () => {
    expect(deterministicAnswer({ label: "Will you now or in the future require sponsorship?", options: ["Yes", "No"] }, profile).answer).toBe("No");
  });
  it("extracts skill from different phrasings", () => {
    expect(skillFromLabel("How many years of Java experience do you have?")).toBe("java");
    expect(skillFromLabel("How many years of work experience do you have?")).toBeNull();
  });
});

describe("title gate", () => {
  const settings = { target_roles: ["Frontend Engineer"], exclude_keywords: ["intern", "sales"] };
  const profile = { skills_json: ["React"] };
  it("rejects excluded keywords", () => {
    expect(titleGate({ title: "Frontend Intern" }, settings, profile).pass).toBe(false);
  });
  it("accepts synonyms and skill titles", () => {
    expect(titleGate({ title: "Senior Front-End Developer" }, settings, profile).pass).toBe(true);
    expect(titleGate({ title: "React Developer" }, settings, profile).pass).toBe(true);
  });
  it("does not treat a different domain as a match", () => {
    expect(titleGate({ title: "Backend Engineer" }, settings, profile).pass).not.toBe(true);
  });
});
