import { useRef, useState } from "react";
import { FileText, UploadCloud, CircleCheck } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { ChipsInput, Field, Input, PillGroup, Segmented, Select, Textarea, cx, Spinner } from "./ui";
import { EXPERIENCE_LEVELS, WORK_TYPES, DATE_POSTED } from "../lib/format";

const EXCLUDE_SUGGESTIONS = ["Intern", "Internship", "Senior", "Lead", "Principal", "Manager", "Director", "Sales", "Unpaid", "Commission"];

export function SectionTitle({ title, description }) {
  return (
    <div className="mb-4">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
    </div>
  );
}

// ─── Job targeting ──────────────────────────────────────────────────────────

export function TargetingForm({ settings, onChange, profile }) {
  const roleSuggestions = [
    ...new Set(
      [profile?.headline, ...(profile?.experience_json || []).slice(0, 3).map((e) => e.title)]
        .filter(Boolean)
        .map((s) => s.split(/[|,·•]/)[0].trim())
        .filter((s) => s.length > 2 && s.length < 50)
    ),
  ];

  return (
    <div className="space-y-6">
      <Field
        label="Target roles"
        hint="Each role is searched separately on LinkedIn, and jobs outside these roles are filtered out. Use real job titles, not skills."
      >
        <ChipsInput
          value={settings.target_roles || []}
          onChange={(v) => onChange({ target_roles: v })}
          placeholder="e.g. Frontend Engineer, React Developer"
          suggestions={roleSuggestions}
          max={8}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Location" hint="City, country, or leave empty for anywhere.">
          <Input value={settings.search_location || ""} onChange={(e) => onChange({ search_location: e.target.value })} placeholder="e.g. Bengaluru, India" />
        </Field>
        <Field label="Posted within">
          <Segmented size="sm" value={settings.date_posted || "week"} onChange={(v) => onChange({ date_posted: v })} options={DATE_POSTED} />
        </Field>
      </div>

      <Field label="Work type" hint="Leave all off to include every type.">
        <PillGroup value={settings.work_types || []} onChange={(v) => onChange({ work_types: v })} options={WORK_TYPES} />
      </Field>

      <Field label="Experience level" hint="Matches LinkedIn's own seniority filter. Pick the levels you're qualified for.">
        <PillGroup value={settings.experience_levels || []} onChange={(v) => onChange({ experience_levels: v })} options={EXPERIENCE_LEVELS} />
      </Field>

      <Field label="Never apply if the title contains" hint="Hard filter. These jobs are recorded as filtered out, never applied to.">
        <ChipsInput
          tone="danger"
          value={settings.exclude_keywords || []}
          onChange={(v) => onChange({ exclude_keywords: v })}
          placeholder="e.g. Senior, Intern, Sales"
          suggestions={EXCLUDE_SUGGESTIONS}
          max={40}
        />
      </Field>

      <Field label="Never apply to these companies" optional>
        <ChipsInput
          tone="danger"
          value={settings.exclude_companies || []}
          onChange={(v) => onChange({ exclude_companies: v })}
          placeholder="e.g. your current employer"
          max={60}
        />
      </Field>

      <Field
        label={
          <span className="flex items-center gap-2">
            Minimum match score <span className="rounded bg-panel-3 px-1.5 py-0.5 text-xs text-ink tabular">{settings.min_match_score ?? 60}</span>
          </span>
        }
        hint="Before applying, AI reads the full job description and scores how well it fits your résumé and seniority. Jobs below this are skipped."
      >
        <input
          type="range"
          min={0}
          max={95}
          step={5}
          value={settings.min_match_score ?? 60}
          onChange={(e) => onChange({ min_match_score: Number(e.target.value) })}
          className="w-full accent-[var(--color-accent)]"
        />
        <div className="flex justify-between text-[11px] text-faint">
          <span>Apply to anything</span>
          <span>Balanced (60)</span>
          <span>Only strong fits</span>
        </div>
      </Field>
    </div>
  );
}

// ─── Screening answers ──────────────────────────────────────────────────────

function YesNo({ value, onChange }) {
  return (
    <Segmented
      size="sm"
      value={value || ""}
      onChange={onChange}
      options={[
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ]}
    />
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const DECLINE = "Prefer not to say";

export function ScreeningForm({ profile, onChange, sections = ["pay", "eligibility", "links", "identity", "ai"] }) {
  const s = profile.screening || {};
  const set = (patch) => onChange(patch);
  const setS = (patch) => onChange({ screening: { ...s, ...patch } });

  return (
    <div className="space-y-8">
      {sections.includes("pay") && (
        <section>
          <SectionTitle title="Pay & availability" description="The AI never guesses these. Answer once and every application uses them." />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Current CTC / salary" hint="e.g. 12 LPA, $95,000. Converted for numeric fields automatically.">
              <Input value={profile.current_ctc || ""} onChange={(e) => set({ current_ctc: e.target.value })} placeholder="12 LPA" />
            </Field>
            <Field label="Expected CTC / salary">
              <Input value={profile.expected_ctc || ""} onChange={(e) => set({ expected_ctc: e.target.value })} placeholder="18 LPA" />
            </Field>
            <Field label="Notice period" hint='e.g. "30 days", "2 months", "Immediate"'>
              <Input value={profile.notice_period || ""} onChange={(e) => set({ notice_period: e.target.value })} placeholder="30 days" />
            </Field>
            <Field label="Available to start" optional>
              <Input value={s.available_from || ""} onChange={(e) => setS({ available_from: e.target.value })} placeholder="Immediately / 1 Dec 2026" />
            </Field>
          </div>
        </section>
      )}

      {sections.includes("eligibility") && (
        <section>
          <SectionTitle title="Work eligibility" description="Legal-status questions get answered only from what you set here." />
          <div className="divide-y divide-line rounded-xl border border-line bg-panel-2/50 px-4">
            <Row label="Legally authorized to work where you're applying?">
              <YesNo value={s.work_authorized} onChange={(v) => setS({ work_authorized: v })} />
            </Row>
            {s.work_authorized === "yes" && (
              <div className="py-3">
                <Input value={s.authorized_countries || ""} onChange={(e) => setS({ authorized_countries: e.target.value })} placeholder="Countries, e.g. India, UAE" />
              </div>
            )}
            <Row label="Need visa sponsorship now or in future?">
              <YesNo value={s.requires_sponsorship} onChange={(v) => setS({ requires_sponsorship: v })} />
            </Row>
            <Row label="Willing to relocate?">
              <YesNo value={s.willing_to_relocate} onChange={(v) => setS({ willing_to_relocate: v })} />
            </Row>
            <Row label="Comfortable commuting to the office?">
              <YesNo value={s.comfortable_commuting} onChange={(v) => setS({ comfortable_commuting: v })} />
            </Row>
            <Row label="Preferred work mode">
              <Segmented
                size="sm"
                value={s.preferred_work_mode || ""}
                onChange={(v) => setS({ preferred_work_mode: v })}
                options={[
                  { value: "remote", label: "Remote" },
                  { value: "hybrid", label: "Hybrid" },
                  { value: "onsite", label: "On-site" },
                  { value: "any", label: "Any" },
                ]}
              />
            </Row>
            <Row label="Valid driver's license?" hint="Optional">
              <YesNo value={s.has_drivers_license} onChange={(v) => setS({ has_drivers_license: v })} />
            </Row>
            <Row label="OK with a background check?">
              <YesNo value={s.willing_background_check} onChange={(v) => setS({ willing_background_check: v })} />
            </Row>
          </div>
        </section>
      )}

      {sections.includes("links") && (
        <section>
          <SectionTitle title="Links" />
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="LinkedIn URL">
              <Input value={profile.linkedin_url || ""} onChange={(e) => set({ linkedin_url: e.target.value })} placeholder="linkedin.com/in/…" />
            </Field>
            <Field label="GitHub" optional>
              <Input value={profile.github_url || ""} onChange={(e) => set({ github_url: e.target.value })} placeholder="github.com/…" />
            </Field>
            <Field label="Portfolio / website" optional>
              <Input value={profile.portfolio_url || ""} onChange={(e) => set({ portfolio_url: e.target.value })} placeholder="https://…" />
            </Field>
          </div>
        </section>
      )}

      {sections.includes("identity") && (
        <section>
          <SectionTitle title="Voluntary self-identification" description={`Used for EEO questions. Defaults to "${DECLINE}".`} />
          <div className="grid gap-5 sm:grid-cols-2">
            {[
              ["gender", "Gender", [DECLINE, "Male", "Female", "Non-binary"]],
              ["ethnicity", "Race / ethnicity", [DECLINE, "Asian", "Black or African American", "Hispanic or Latino", "White", "Two or more races"]],
              ["veteran_status", "Veteran status", [DECLINE, "I am not a protected veteran", "I am a protected veteran"]],
              ["disability_status", "Disability", [DECLINE, "No, I don't have a disability", "Yes, I have a disability"]],
            ].map(([key, label, opts]) => (
              <Field key={key} label={label}>
                <Select value={s[key] || DECLINE} onChange={(e) => setS({ [key]: e.target.value })}>
                  {opts.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </section>
      )}

      {sections.includes("ai") && (
        <section>
          <SectionTitle title="Help the AI answer better" description="Used for open-ended questions like 'Why this role?' or 'Rate your English'." />
          <div className="space-y-5">
            <Field label="Languages you speak" hint="e.g. English (professional), Hindi (native)">
              <Input value={s.languages || ""} onChange={(e) => setS({ languages: e.target.value })} />
            </Field>
            <Field label="Default cover letter" optional hint="Pasted into cover-letter fields. Leave empty and the AI writes one per job.">
              <Textarea rows={4} value={s.cover_letter || ""} onChange={(e) => setS({ cover_letter: e.target.value })} />
            </Field>
            <Field label="Anything else the AI should know" optional hint="e.g. 'Open to night shifts', 'Have a 2-wheeler', 'Completed AWS SA cert in 2025'.">
              <Textarea rows={3} value={s.additional_context || ""} onChange={(e) => setS({ additional_context: e.target.value })} />
            </Field>
          </div>
        </section>
      )}
    </div>
  );
}

// ─── Résumé upload ──────────────────────────────────────────────────────────

export function ResumeDropzone({ profile, onUploaded }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function upload(file) {
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setError("Please upload a PDF or DOCX file");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("resume", file);
      const { data } = await api.post("/profile/import-resume", form);
      onUploaded?.(data);
    } catch (err) {
      setError(errorMessage(err, "Upload failed"));
    } finally {
      setBusy(false);
    }
  }

  const hasResume = Boolean(profile?.raw_resume_text);

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          upload(e.dataTransfer.files?.[0]);
        }}
        disabled={busy}
        className={cx(
          "group flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
          drag ? "border-accent bg-accent-soft" : "border-line-strong bg-panel-2/40 hover:border-accent/50 hover:bg-accent-soft/40"
        )}
      >
        {busy ? (
          <>
            <Spinner className="size-6 text-accent" />
            <div>
              <p className="text-sm font-medium text-ink">Reading your résumé…</p>
              <p className="text-xs text-muted">Extracting experience, skills and suggested roles. Usually about 10 seconds.</p>
            </div>
          </>
        ) : hasResume ? (
          <>
            <div className="flex size-11 items-center justify-center rounded-xl bg-success-soft text-success">
              <CircleCheck className="size-5" />
            </div>
            <div>
              <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-ink">
                <FileText className="size-4 text-muted" />
                {profile.resume_file_name || "Résumé uploaded"}
              </p>
              <p className="text-xs text-muted">Drop a new file or click to replace it</p>
            </div>
          </>
        ) : (
          <>
            <div className="flex size-11 items-center justify-center rounded-xl bg-accent-soft text-accent transition-transform group-hover:-translate-y-0.5">
              <UploadCloud className="size-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-ink">Drop your résumé here, or click to browse</p>
              <p className="text-xs text-muted">PDF or DOCX, up to 5 MB. Scanned PDFs are read with OCR.</p>
            </div>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx"
        className="hidden"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
