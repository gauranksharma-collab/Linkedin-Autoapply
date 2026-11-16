import { useEffect, useState } from "react";
import { ChevronDown, ExternalLink, History as HistoryIcon, RotateCcw } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, IconButton, MatchScore, PageHeader, Segmented, Skeleton, cx } from "../components/ui";
import { APP_STATUS, ANSWER_SOURCE, timeAgo } from "../lib/format";

const FILTERS = [
  { value: "", label: "All" },
  { value: "submitted", label: "Submitted" },
  { value: "awaiting_review,awaiting_answer", label: "Waiting" },
  { value: "error", label: "Failed" },
  { value: "skipped", label: "Skipped" },
];

function Row({ app, onRetry }) {
  const [open, setOpen] = useState(false);
  const job = app.job_listing_id || {};
  const meta = APP_STATUS[app.status] || { label: app.status, tone: "neutral" };
  const answers = (app.answers_json || []).filter((a) => a.source !== "prefilled" && a.source !== "resume_upload");

  return (
    <div className="border-b border-line last:border-0">
      <div className="flex items-center gap-4 px-5 py-3.5">
        <MatchScore score={job.match_score} size={36} />
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen((o) => !o)}>
          <p className="truncate text-sm font-medium">{job.title || "Job removed"}</p>
          <p className="truncate text-xs text-muted">{[job.company, job.location].filter(Boolean).join(" · ")}</p>
        </button>
        <span className="hidden text-xs text-faint sm:block">{timeAgo(app.submitted_at || app.updatedAt)}</span>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <div className="flex items-center">
          {["error", "skipped"].includes(app.status) && <IconButton icon={RotateCcw} label="Retry" onClick={() => onRetry(app._id)} />}
          {job.url && (
            <a href={job.url} target="_blank" rel="noreferrer">
              <IconButton icon={ExternalLink} label="Open on LinkedIn" />
            </a>
          )}
          <IconButton icon={ChevronDown} label="Details" onClick={() => setOpen((o) => !o)} className={cx("transition-transform", open && "rotate-180")} />
        </div>
      </div>
      {open && (
        <div className="space-y-2 px-5 pb-4 sm:pl-[76px] animate-fade-in">
          {app.error_message && <p className="text-[13px] text-danger">{app.error_message}</p>}
          {answers.length === 0 ? (
            <p className="text-[13px] text-muted">No custom answers on this form.</p>
          ) : (
            answers.map((a, i) => {
              const src = ANSWER_SOURCE[a.source] || ANSWER_SOURCE.prefilled;
              return (
                <div key={i} className="grid gap-1 text-[13px] sm:grid-cols-[1fr_1.2fr_auto] sm:gap-4">
                  <span className="text-muted">{a.question}</span>
                  <span className="break-words text-ink">{String(a.answer)}</span>
                  <Badge tone={src.tone} title={a.reason}>
                    {src.label}
                  </Badge>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export default function ApplicationHistory() {
  const toast = useToast();
  const [filter, setFilter] = useState("");
  const [apps, setApps] = useState(null);

  const load = () =>
    api
      .get("/applications", { params: { status: filter || undefined } })
      .then((res) => setApps(res.data))
      .catch(() => setApps([]));

  useEffect(() => {
    setApps(null);
    load();
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function retry(id) {
    try {
      await api.post(`/applications/${id}/retry`);
      toast.success("Back in the queue");
      load();
    } catch (err) {
      toast.error("Couldn't retry", errorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="History" description="Every application attempt, with exactly what was answered and where each answer came from." />
      <Segmented value={filter} onChange={setFilter} options={FILTERS} />
      <Card className="overflow-hidden">
        {!apps ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : apps.length === 0 ? (
          <EmptyState icon={HistoryIcon} title="No applications here" description="Applications appear once a run opens a job's Easy Apply form." />
        ) : (
          apps.map((a) => <Row key={a._id} app={a} onRetry={retry} />)
        )}
      </Card>
      {apps?.length > 0 && (
        <p className="text-xs text-faint">
          Showing {apps.length}. Retry puts a failed or skipped job back in the queue.
        </p>
      )}
    </div>
  );
}

