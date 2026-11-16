import { Plus, Trash2, Briefcase, GraduationCap, UserRound, Calculator, FileText, Sparkles } from "lucide-react";
import { useEditable } from "../lib/useEditable";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { errorMessage } from "../api/client";
import { Badge, Button, Card, CardHeader, Callout, ChipsInput, Field, IconButton, Input, PageHeader, SaveBar, Select, Skeleton, Textarea } from "../components/ui";
import { ResumeDropzone } from "../components/forms";

const TYPES = ["full-time", "contract", "freelance", "internship"];

export default function Profile() {
  const toast = useToast();
  const { refresh } = useStats();
  const profile = useEditable("/profile");
  const p = profile.data;

  if (profile.loading || !p) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const experience = p.experience_json || [];
  const setExp = (i, patch) => profile.update({ experience_json: experience.map((e, j) => (j === i ? { ...e, ...patch } : e)) });

  async function save() {
    try {
      await profile.save({
        full_name: p.full_name,
        email: p.email,
        phone: p.phone,
        location: p.location,
        headline: p.headline,
        summary: p.summary,
        skills_json: p.skills_json,
        experience_json: p.experience_json,
        experience_years_override: p.experience_years_override ?? null,
      });
      toast.success("Profile saved");
      refresh();
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    }
  }

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="Résumé & profile"
        description="This is what the AI answers from. Fix anything the parser got wrong: dates matter, because years of experience are calculated from them."
      />

      <Card className="p-5">
        <ResumeDropzone
          profile={p}
          onUploaded={(data) => {
            profile.replace(data.profile);
            refresh();
            if (data.warning) toast.error("Partially read", data.warning);
            else toast.success("Résumé imported", data.suggestedRoles?.length ? `Suggested roles: ${data.suggestedRoles.join(", ")}` : undefined);
          }}
        />
        {p.ocr_used && (
          <Callout tone="warn" icon={FileText} className="mt-4">
            This résumé was read with OCR (it was a scanned PDF). Please double-check names and dates below.
          </Callout>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="Personal details" icon={UserRound} />
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            {[
              ["full_name", "Full name"],
              ["email", "Email"],
              ["phone", "Phone"],
              ["location", "Location"],
            ].map(([key, label]) => (
              <Field key={key} label={label}>
                <Input value={p[key] || ""} onChange={(e) => profile.update({ [key]: e.target.value })} />
              </Field>
            ))}
            <Field label="Headline" className="sm:col-span-2">
              <Input value={p.headline || ""} onChange={(e) => profile.update({ headline: e.target.value })} />
            </Field>
            <Field label="Summary" className="sm:col-span-2" hint="Used for 'tell us about yourself' style questions.">
              <Textarea rows={3} value={p.summary || ""} onChange={(e) => profile.update({ summary: e.target.value })} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Years of experience" icon={Calculator} description="Answers every “how many years…” question." />
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-line bg-panel-2 p-4 text-center">
              <p className="text-4xl font-semibold tracking-tight tabular">{typeof p.experience_years_override === "number" ? p.experience_years_override : p.total_experience_years ?? "—"}</p>
              <p className="mt-1 text-xs text-muted">
                {typeof p.experience_years_override === "number" ? "Your override" : `Calculated from ${experience.length} role${experience.length === 1 ? "" : "s"}, overlaps merged, internships excluded`}
              </p>
            </div>
            <Field label="Override" optional hint={`Calculated: ${p.total_experience_years ?? "—"} years. Leave empty to use it.`}>
              <Input
                type="number"
                min={0}
                step={0.5}
                value={p.experience_years_override ?? ""}
                onChange={(e) =>
                  profile.update({ experience_years_override: e.target.value === "" ? null : Number(e.target.value) })
                }
                placeholder="e.g. 4"
              />
            </Field>
            <p className="text-xs text-muted">
              Per-skill questions (&quot;years with React?&quot;) count only the roles whose description mentions that skill.
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Experience"
          icon={Briefcase}
          description='Dates as "Mar 2021" or "2021"; use "Present" for your current role.'
          action={
            <Button size="sm" icon={Plus} onClick={() => profile.update({ experience_json: [{ title: "", company: "", start: "", end: "Present", type: "full-time", description: "" }, ...experience] })}>
              Add role
            </Button>
          }
        />
        <div className="space-y-3 p-5">
          {experience.length === 0 && <p className="text-sm text-muted">No roles yet. Upload your résumé or add one.</p>}
          {experience.map((e, i) => (
            <div key={i} className="rounded-xl border border-line bg-panel-2/50 p-4">
              <div className="grid gap-3 sm:grid-cols-[1.4fr_1.2fr_0.8fr_0.8fr_0.9fr_auto]">
                <Input value={e.title || ""} onChange={(ev) => setExp(i, { title: ev.target.value })} placeholder="Title" />
                <Input value={e.company || ""} onChange={(ev) => setExp(i, { company: ev.target.value })} placeholder="Company" />
                <Input value={e.start || ""} onChange={(ev) => setExp(i, { start: ev.target.value })} placeholder="Start" />
                <Input value={e.end || ""} onChange={(ev) => setExp(i, { end: ev.target.value })} placeholder="End" />
                <Select value={e.type || "full-time"} onChange={(ev) => setExp(i, { type: ev.target.value })}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
                <IconButton icon={Trash2} label="Remove role" onClick={() => profile.update({ experience_json: experience.filter((_, j) => j !== i) })} className="hover:text-danger" />
              </div>
              <Textarea
                rows={2}
                className="mt-3"
                value={e.description || ""}
                onChange={(ev) => setExp(i, { description: ev.target.value })}
                placeholder="What you did, and the technologies you used. Skills mentioned here count toward per-skill years."
              />
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Skills" icon={Sparkles} description="Used for matching jobs and answering “do you have experience with…”." />
          <div className="p-5">
            <ChipsInput value={p.skills_json || []} onChange={(v) => profile.update({ skills_json: v })} placeholder="Add a skill and press Enter" max={60} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Education" icon={GraduationCap} />
          <div className="space-y-2 p-5">
            {(p.education_json || []).length === 0 && <p className="text-sm text-muted">None found on your résumé.</p>}
            {(p.education_json || []).map((e, i) => (
              <div key={i} className="flex items-start justify-between gap-3 rounded-lg border border-line bg-panel-2/50 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{[e.degree, e.field].filter(Boolean).join(" in ") || "Degree"}</p>
                  <p className="text-xs text-muted">{e.institution}</p>
                </div>
                {e.year && <Badge>{e.year}</Badge>}
              </div>
            ))}
          </div>
        </Card>
      </div>

      <SaveBar dirty={profile.dirty} saving={profile.saving} onSave={save} onReset={profile.reset} />
    </div>
  );
}
