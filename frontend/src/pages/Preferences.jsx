import { useState } from "react";
import { Target, ClipboardCheck } from "lucide-react";
import { useEditable } from "../lib/useEditable";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { errorMessage } from "../api/client";
import { Card, PageHeader, SaveBar, Skeleton, cx } from "../components/ui";
import { ScreeningForm, TargetingForm } from "../components/forms";

const TABS = [
  { key: "targeting", label: "Job targeting", icon: Target },
  { key: "screening", label: "Screening answers", icon: ClipboardCheck },
];

export default function Preferences() {
  const toast = useToast();
  const { refresh } = useStats();
  const settings = useEditable("/settings");
  const profile = useEditable("/profile");
  const [tab, setTab] = useState("targeting");

  if (settings.loading || profile.loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-[600px]" />
      </div>
    );
  }

  const dirty = settings.dirty || profile.dirty;

  async function save() {
    try {
      if (settings.dirty) await settings.save();
      if (profile.dirty) await profile.save();
      toast.success("Preferences saved", tab === "targeting" ? "Applies from the next search." : "Used on every application from now on.");
      refresh();
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    }
  }

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="Preferences"
        description="What to apply to, and the answers the AI should never guess. Everything else is answered from your résumé."
      />

      <div className="flex w-fit gap-1 rounded-xl border border-line bg-panel p-1">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cx("flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium", tab === key ? "bg-panel-3 text-ink" : "text-muted hover:text-ink")}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>

      <Card className="p-5 sm:p-7">
        {tab === "targeting" ? (
          <TargetingForm settings={settings.data} onChange={settings.update} profile={profile.data} />
        ) : (
          <ScreeningForm profile={profile.data} onChange={profile.update} />
        )}
      </Card>

      <SaveBar
        dirty={dirty}
        saving={settings.saving || profile.saving}
        onSave={save}
        onReset={() => {
          settings.reset();
          profile.reset();
        }}
      />
    </div>
  );
}
