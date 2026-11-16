import { Gauge, Bot, ShieldCheck, Timer } from "lucide-react";
import { useEditable } from "../lib/useEditable";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { errorMessage } from "../api/client";
import { Callout, Card, CardHeader, Field, Input, PageHeader, SaveBar, Skeleton, Toggle } from "../components/ui";

export default function Settings() {
  const toast = useToast();
  const { stats, refresh } = useStats();
  const settings = useEditable("/settings");
  const s = settings.data;

  if (settings.loading || !s) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  async function save() {
    try {
      await settings.save();
      toast.success("Settings saved");
      refresh();
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    }
  }

  return (
    <div className="space-y-6 pb-24">
      <PageHeader title="Settings" description="How fast and how independently the automation works." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Automation" icon={ShieldCheck} />
          <div className="space-y-5 p-5">
            <Toggle
              label="Auto-apply in background"
              description="Starts a run about every 15 minutes while LinkedIn is connected. Manual runs work either way."
              checked={s.auto_apply_enabled}
              onChange={(v) => settings.update({ auto_apply_enabled: v })}
            />
            <Toggle
              label="Review before submitting"
              description="Pause each filled application in the Inbox for your OK. Recommended until you trust the answers."
              checked={s.review_before_submit}
              onChange={(v) => settings.update({ review_before_submit: v })}
            />
            <Toggle
              label="Easy Apply jobs only"
              description="External applications on company sites can't be automated."
              checked={s.easy_apply_only}
              onChange={(v) => settings.update({ easy_apply_only: v })}
            />
          </div>
        </Card>

        <Card>
          <CardHeader title="AI" icon={Bot} />
          <div className="space-y-5 p-5">
            {stats && !stats.aiConfigured && (
              <Callout tone="warn" icon={Bot}>
                <code className="font-mono text-xs">GROQ_API_KEY</code> isn&apos;t set on the server, so these have no effect.
              </Callout>
            )}
            <Toggle
              label="AI job matching"
              description="Read each job description and skip jobs outside your domain or seniority."
              checked={s.ai_match_enabled}
              onChange={(v) => settings.update({ ai_match_enabled: v })}
            />
            <Toggle
              label="AI answers"
              description="Answer screening questions from your résumé instead of sending them to your Inbox."
              checked={s.ai_answers_enabled}
              onChange={(v) => settings.update({ ai_answers_enabled: v })}
            />
            <Field
              label={`Minimum AI confidence: ${Math.round((s.ai_min_confidence ?? 0.7) * 100)}%`}
              hint="Below this, the AI's suggestion goes to your Inbox instead of being submitted."
            >
              <input
                type="range"
                min={0.4}
                max={0.95}
                step={0.05}
                value={s.ai_min_confidence ?? 0.7}
                onChange={(e) => settings.update({ ai_min_confidence: Number(e.target.value) })}
                className="w-full accent-[var(--color-accent)]"
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Limits" icon={Gauge} description="Staying well under LinkedIn's limits keeps your account safe." />
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field label="Applications per day" hint="Recommended: 20–40">
              <Input type="number" min={1} max={150} value={s.daily_action_cap} onChange={(e) => settings.update({ daily_action_cap: Number(e.target.value) })} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Pacing" icon={Timer} description="A random pause between actions, so it behaves like a person." />
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field label="Min pause (seconds)">
              <Input type="number" min={1} value={Math.round(s.min_delay_ms / 1000)} onChange={(e) => settings.update({ min_delay_ms: Number(e.target.value) * 1000 })} />
            </Field>
            <Field label="Max pause (seconds)">
              <Input type="number" min={1} value={Math.round(s.max_delay_ms / 1000)} onChange={(e) => settings.update({ max_delay_ms: Number(e.target.value) * 1000 })} />
            </Field>
          </div>
        </Card>
      </div>

      <SaveBar dirty={settings.dirty} saving={settings.saving} onSave={save} onReset={settings.reset} />
    </div>
  );
}
