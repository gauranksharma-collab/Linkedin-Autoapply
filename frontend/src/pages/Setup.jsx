import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, FileText, Target, ClipboardCheck, Rocket, Sparkles } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useEditable } from "../lib/useEditable";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, Callout, Skeleton, cx, LinkedInIcon } from "../components/ui";
import { ResumeDropzone, ScreeningForm, TargetingForm } from "../components/forms";
import RemoteBrowserView from "../components/RemoteBrowserView";

const STEPS = [
  { key: "resume", title: "Résumé", icon: FileText, blurb: "We read your experience so answers are accurate." },
  { key: "targeting", title: "Target roles", icon: Target, blurb: "Keeps every application inside your domain." },
  { key: "screening", title: "Key answers", icon: ClipboardCheck, blurb: "The few things only you can answer." },
  { key: "linkedin", title: "Connect LinkedIn", icon: LinkedInIcon, blurb: "Log in once inside a private browser." },
  { key: "done", title: "Launch", icon: Rocket, blurb: "Start your first run." },
];

function Stepper({ index, setup }) {
  return (
    <ol className="flex items-center gap-2 overflow-x-auto pb-1">
      {STEPS.map((s, i) => {
        const done = i < index || (s.key !== "done" && setup?.[s.key]);
        const active = i === index;
        return (
          <li key={s.key} className="flex shrink-0 items-center gap-2">
            <div
              className={cx(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                active ? "border-accent/40 bg-accent-soft text-accent" : done ? "border-success/20 bg-success-soft text-success" : "border-line text-muted"
              )}
            >
              {done && !active ? <Check className="size-3.5" /> : <s.icon className="size-3.5" />}
              {s.title}
            </div>
            {i < STEPS.length - 1 && <div className="h-px w-4 bg-line-strong" />}
          </li>
        );
      })}
    </ol>
  );
}

export default function Setup() {
  const navigate = useNavigate();
  const toast = useToast();
  const { stats, refresh } = useStats();
  const profile = useEditable("/profile");
  const settings = useEditable("/settings");
  const [index, setIndex] = useState(null);
  const [busy, setBusy] = useState(false);
  const [parsedInfo, setParsedInfo] = useState(null);
  const [loggedIn, setLoggedIn] = useState(false);

  // Jump to the first incomplete step on arrival.
  useEffect(() => {
    if (index !== null || !stats) return;
    const first = STEPS.findIndex((s) => s.key !== "done" && !stats.setup[s.key]);
    setIndex(first === -1 ? STEPS.length - 1 : first);
  }, [stats, index]);

  useEffect(() => {
    if (stats?.setup?.linkedin) setLoggedIn(true);
  }, [stats]);

  if (index === null || profile.loading || settings.loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const step = STEPS[index];
  const p = profile.data || {};
  const s = settings.data || {};

  async function next() {
    setBusy(true);
    try {
      if (step.key === "targeting") {
        if (!s.target_roles?.length) {
          toast.error("Add at least one target role", "This is what keeps applications inside your domain.");
          return;
        }
        await settings.save();
      }
      if (step.key === "screening") await profile.save();
      if (step.key === "done") {
        await api.put("/settings", { onboarding_completed: true });
        await refresh();
        navigate("/");
        return;
      }
      await refresh();
      setIndex((i) => Math.min(STEPS.length - 1, i + 1));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function launch() {
    setBusy(true);
    try {
      await api.put("/settings", { onboarding_completed: true });
      await api.post("/runner/start", { mode: "full" });
      await refresh();
      toast.success("First run started", "Watch it live on the dashboard.");
      navigate("/");
    } catch (err) {
      toast.error("Couldn't start", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const canContinue =
    (step.key === "resume" && p.raw_resume_text) ||
    (step.key === "targeting" && s.target_roles?.length) ||
    step.key === "screening" ||
    step.key === "linkedin" ||
    step.key === "done";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="mb-1 text-xs font-medium uppercase tracking-wider text-accent">
          Setup · step {index + 1} of {STEPS.length}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{step.title}</h1>
        <p className="mt-1 text-sm text-muted">{step.blurb}</p>
      </div>
      <Stepper index={index} setup={stats?.setup} />

      <Card className="p-5 sm:p-7">
        {step.key === "resume" && (
          <div className="space-y-5">
            <ResumeDropzone
              profile={p}
              onUploaded={(data) => {
                profile.replace(data.profile);
                setParsedInfo(data);
                settings.reload();
                if (data.warning) toast.error("Partially read", data.warning);
                else toast.success("Résumé read successfully");
              }}
            />
            {p.raw_resume_text && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-line bg-panel-2 p-4">
                  <p className="text-xs text-muted">Name</p>
                  <p className="mt-1 truncate font-medium">{p.full_name || "—"}</p>
                </div>
                <div className="rounded-xl border border-line bg-panel-2 p-4">
                  <p className="text-xs text-muted">Experience (calculated)</p>
                  <p className="mt-1 font-medium tabular">{p.experience_years ?? "—"} years</p>
                </div>
                <div className="rounded-xl border border-line bg-panel-2 p-4">
                  <p className="text-xs text-muted">Skills found</p>
                  <p className="mt-1 font-medium tabular">{p.skills_json?.length || 0}</p>
                </div>
              </div>
            )}
            {parsedInfo?.suggestedRoles?.length > 0 && (
              <Callout tone="accent" icon={Sparkles} title="Suggested target roles">
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {parsedInfo.suggestedRoles.map((r) => (
                    <Badge key={r} tone="accent">
                      {r}
                    </Badge>
                  ))}
                </div>
              </Callout>
            )}
            <p className="text-xs text-muted">You can correct anything the parser got wrong later under Résumé &amp; profile.</p>
          </div>
        )}

        {step.key === "targeting" && <TargetingForm settings={s} onChange={settings.update} profile={p} />}

        {step.key === "screening" && (
          <div className="space-y-6">
            <Callout tone="neutral" icon={Sparkles}>
              Everything else (years of experience, skills, &quot;why this company&quot;, English level…) is answered by AI from your
              résumé. These are the only questions it won&apos;t guess.
            </Callout>
            <ScreeningForm profile={p} onChange={profile.update} sections={["pay", "eligibility", "links"]} />
          </div>
        )}

        {step.key === "linkedin" && (
          <div className="space-y-4">
            {loggedIn ? (
              <Callout tone="success" icon={Check} title="LinkedIn is connected">
                Your session is saved in your private browser profile.
              </Callout>
            ) : (
              <Callout tone="accent" icon={LinkedInIcon} title="Log in to LinkedIn below">
                Click into the view and type normally. Use email + password, because Google/Apple sign-in is blocked in automated browsers.
              </Callout>
            )}
            <RemoteBrowserView
              compact
              onStatus={(v) => {
                if (v && !loggedIn) {
                  setLoggedIn(true);
                  refresh();
                  toast.success("LinkedIn connected");
                }
              }}
            />
          </div>
        )}

        {step.key === "done" && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                ["Résumé", stats?.setup.resume, `${p.experience_years ?? "?"} yrs · ${p.skills_json?.length || 0} skills`],
                ["Target roles", stats?.setup.targeting, (s.target_roles || []).join(", ") || "None"],
                ["Key answers", stats?.setup.screening, stats?.setup.screening ? "All set" : "Some missing. You'll be asked when needed"],
                ["LinkedIn", stats?.setup.linkedin, stats?.setup.linkedin ? "Connected" : "Not connected"],
              ].map(([label, ok, detail]) => (
                <div key={label} className="flex items-start gap-3 rounded-xl border border-line bg-panel-2 p-4">
                  <div className={cx("mt-0.5 flex size-5 items-center justify-center rounded-full", ok ? "bg-success text-black" : "bg-warn-soft text-warn")}>
                    {ok ? <Check className="size-3" /> : <span className="text-xs font-bold">!</span>}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{label}</p>
                    <p className="truncate text-xs text-muted">{detail}</p>
                  </div>
                </div>
              ))}
            </div>
            <Callout tone="neutral" icon={ClipboardCheck}>
              <b className="text-ink">Review before submit</b> is on. Every filled application waits in your Inbox for a one-click confirm. You can turn this
              off once you trust it.
            </Callout>
          </div>
        )}
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="ghost" icon={ArrowLeft} onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
          Back
        </Button>
        <div className="flex gap-2">
          {step.key !== "done" && step.key !== "resume" && step.key !== "targeting" && (
            <Button variant="ghost" onClick={() => setIndex((i) => i + 1)}>
              Skip for now
            </Button>
          )}
          {step.key === "done" ? (
            <>
              <Button onClick={next} loading={busy}>
                Go to dashboard
              </Button>
              <Button variant="primary" icon={Rocket} onClick={launch} loading={busy} disabled={!stats?.setup.linkedin || !stats?.setup.targeting}>
                Start first run
              </Button>
            </>
          ) : (
            <Button variant="primary" iconRight={ArrowRight} onClick={next} loading={busy} disabled={!canContinue}>
              Continue
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
