# Linkedin-Autoapply

Applies to LinkedIn Easy Apply jobs **inside your domain**, answering screening
questions from your résumé, and asking you only for what can't be inferred.

## How it works

1. **Setup** (`/setup`): upload résumé → pick target roles → answer the few
   questions the AI never guesses (current/expected CTC, notice period, work
   authorization, sponsorship, relocation…) → log in to LinkedIn.
2. **Search**: one LinkedIn search per *target role* (not per skill), with
   LinkedIn's own experience-level / work-type / date filters. Titles matching
   your exclude list are recorded as "filtered out", never applied to.
3. **Fit check**: before applying, AI reads the full job description and scores
   domain + seniority fit. Jobs below your minimum match score are skipped.
4. **Fill**: each field is resolved in this order:
   LinkedIn prefill → your saved answers → facts from profile/screening answers
   (name, contact, years of experience calculated from your résumé, CTC, notice…)
   → AI (one call per form step, with the job description) → your Inbox.
   Required fields only; LinkedIn validation errors get one AI retry with the
   error message before falling back to you.
5. **Review**: with "review before submit" on, filled applications wait in the
   Inbox. Edit any answer; edits are saved for future applications.

Years of experience come from the résumé's dates (overlaps merged, internships
excluded); "years with React" counts only roles whose description mentions React.

## Running

```bash
cd backend && cp .env.example .env   # fill MONGODB_URI, JWT_SECRET, GROQ_API_KEY
npm install && npm run dev
cd frontend && npm install && npm run dev
```

## Tests

```bash
cd backend
npm test           # unit tests: experience maths, option/question matching, rules
npm run test:e2e   # real Easy Apply engine against a fake LinkedIn page + in-memory MongoDB
```
