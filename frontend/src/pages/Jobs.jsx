import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Search, ExternalLink, RotateCcw, Ban, Zap, ChevronDown, Building2, MapPin, ThumbsUp, ThumbsDown, Briefcase, Filter, RefreshCw,
} from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, EmptyState, IconButton, Input, MatchScore, PageHeader, Skeleton, cx } from "../components/ui";
import { JOB_STATUS, timeAgo } from "../lib/format";

const TABS = [
  { key: "active", label: "Active", statuses: ["queued", "applying", "needs_input", "needs_review"] },
  { key: "applied", label: "Applied", statuses: ["applied"] },
  { key: "skipped", label: "Filtered out", statuses: ["skipped"] },
  { key: "failed", label: "Failed", statuses: ["failed"] },
  { key: "dismissed", label: "Dismissed", statuses: ["dismissed"] },
];

function JobRow({ job, onAction, busy }) {
  const [open, setOpen] = useState(false);
  const meta = JOB_STATUS[job.status] || { label: job.status, tone: "neutral" };
  const canRetry = ["failed", "dismissed", "skipped"].includes(job.status);

  return (
    <div className={cx("border-b border-line last:border-0 transition-colors", open && "bg-white/[0.015]")}>
      <div className="flex items-center gap-4 px-4 py-3.5 sm:px-5">
        <MatchScore score={job.match_score} />
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen((o) => !o)}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-ink">{job.title}</p>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {job.user_approved && <Badge tone="accent">Approved by you</Badge>}
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            {job.company && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="size-3" />
                {job.company}
              </span>
            )}
            {job.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" />
                {job.location}
              </span>
            )}
            {job.search_query && <span className="text-faint">via “{job.search_query}”</span>}
            <span className="text-faint">{timeAgo(job.scraped_at)}</span>
          </p>
          {job.skip_reason && job.status !== "applied" && <p className="mt-1 text-xs text-ink-2">{job.skip_reason}</p>}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {job.status === "needs_input" && (
            <Link to="/inbox">
              <Button size="xs" variant="warn">
                Answer
              </Button>
            </Link>
          )}
          {job.status === "needs_review" && (
            <Link to="/inbox">
              <Button size="xs" variant="primary">
                Review
              </Button>
            </Link>
          )}
          {job.status === "queued" && (
            <Button size="xs" icon={Zap} onClick={() => onAction("apply", job)} loading={busy === `apply:${job._id}`} className="hidden sm:inline-flex">
              Apply now
            </Button>
          )}
          {canRetry && (
            <Button size="xs" icon={RotateCcw} onClick={() => onAction("retry", job)} loading={busy === `retry:${job._id}`}>
              {job.status === "skipped" ? "Apply anyway" : "Retry"}
            </Button>
          )}
          {["queued", "needs_input", "needs_review"].includes(job.status) && (
            <IconButton icon={Ban} label="Dismiss" onClick={() => onAction("dismiss", job)} />
          )}
          <a href={job.url} target="_blank" rel="noreferrer">
            <IconButton icon={ExternalLink} label="Open on LinkedIn" />
          </a>
          <IconButton icon={ChevronDown} label="Details" onClick={() => setOpen((o) => !o)} className={cx("transition-transform", open && "rotate-180")} />
        </div>
      </div>

      {open && (
        <div className="grid gap-4 px-4 pb-4 sm:px-5 sm:pl-[76px] md:grid-cols-2 animate-fade-in">
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-faint">Why it fits</p>
            {job.match_reasons?.length ? (
              job.match_reasons.map((r) => (
                <p key={r} className="flex gap-2 text-[13px] text-ink-2">
                  <ThumbsUp className="mt-0.5 size-3.5 shrink-0 text-success" />
                  {r}
                </p>
              ))
            ) : (
              <p className="text-[13px] text-muted">{typeof job.match_score === "number" ? "No specific reasons recorded." : "Scored when the job is opened during a run."}</p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-faint">Concerns</p>
            {job.match_concerns?.length ? (
              job.match_concerns.map((r) => (
                <p key={r} className="flex gap-2 text-[13px] text-ink-2">
                  <ThumbsDown className="mt-0.5 size-3.5 shrink-0 text-warn" />
                  {r}
                </p>
              ))
            ) : (
              <p className="text-[13px] text-muted">None noted.</p>
            )}
          </div>
          {job.application?.answers_json?.length > 0 && (
            <div className="md:col-span-2">
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-faint">Answers given</p>
              <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {job.application.answers_json.map((a, i) => (
                  <p key={i} className="truncate text-[13px]">
                    <span className="text-muted">{a.question}: </span>
                    <span className="text-ink">{String(a.answer)}</span>
                  </p>
                ))}
              </div>
            </div>
          )}
          {job.application?.error_message && <p className="text-[13px] text-danger md:col-span-2">{job.application.error_message}</p>}
        </div>
      )}
    </div>
  );
}

export default function Jobs() {
  const toast = useToast();
  const { refresh: refreshStats, runner } = useStats();
  const [tab, setTab] = useState("active");
  const [q, setQ] = useState("");
  const [jobs, setJobs] = useState(null);
  const [counts, setCounts] = useState({});
  const [busy, setBusy] = useState(null);
  const [searching, setSearching] = useState(false);

  const statuses = TABS.find((t) => t.key === tab).statuses;

  const load = useCallback(async () => {
    const [list, c] = await Promise.all([
      api.get("/jobs", { params: { status: statuses.join(","), q: q || undefined } }),
      api.get("/jobs/counts"),
    ]);
    setJobs(list.data);
    setCounts(c.data);
  }, [statuses.join(","), q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => setJobs([])), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  // keep fresh while a run is changing things
  useEffect(() => {
    if (runner.status !== "running") return undefined;
    const i = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(i);
  }, [runner.status, load]);

  async function onAction(kind, job) {
    setBusy(`${kind}:${job._id}`);
    try {
      if (kind === "dismiss") await api.post(`/jobs/${job._id}/dismiss`);
      if (kind === "retry") {
        await api.post(`/jobs/${job._id}/retry`);
        toast.success("Back in the queue", job.status === "skipped" ? "It will be applied to without the match filter." : undefined);
      }
      if (kind === "apply") {
        toast.info("Applying…", "This opens the job in your LinkedIn browser. It can take a minute.");
        const { data } = await api.post(`/applications/${job._id}/apply`);
        const labels = { submitted: "Submitted", needs_review: "Ready for your review", needs_input: "Needs an answer from you", skipped: "Skipped" };
        (data.outcome === "failed" ? toast.error : toast.success)(labels[data.outcome] || data.outcome, data.message);
      }
      await load();
      refreshStats();
    } catch (err) {
      toast.error("Action failed", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function searchNow() {
    setSearching(true);
    try {
      const { data } = await api.post("/jobs/scrape");
      toast.success(`${data.stats.new} new jobs found`, `${data.stats.queued} queued · ${data.stats.filtered} filtered out as off-target`);
      await load();
      refreshStats();
    } catch (err) {
      toast.error("Search failed", errorMessage(err));
    } finally {
      setSearching(false);
    }
  }

  async function retryAllFailed() {
    const { data } = await api.post("/jobs/retry-failed");
    toast.success(`${data.retried} job(s) back in the queue`);
    load();
  }

  const tabCount = (t) => t.statuses.reduce((sum, s) => sum + (counts[s] || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Every listing found for your target roles, with its AI match score and why it was queued or filtered out."
        actions={
          <>
            <Link to="/preferences">
              <Button variant="ghost" icon={Filter}>
                Targeting
              </Button>
            </Link>
            <Button icon={Search} onClick={searchNow} loading={searching} disabled={runner.status === "running"}>
              Search LinkedIn
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-panel p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key);
                setJobs(null);
              }}
              className={cx(
                "flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                tab === t.key ? "bg-panel-3 text-ink" : "text-muted hover:text-ink"
              )}
            >
              {t.label}
              <span className="rounded bg-white/5 px-1.5 text-[11px] tabular text-ink-2">{tabCount(t)}</span>
            </button>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, company, location" className="pl-9" />
        </div>
      </div>

      {tab === "failed" && (counts.failed || 0) > 0 && (
        <div className="flex justify-end">
          <Button size="sm" icon={RefreshCw} onClick={retryAllFailed}>
            Retry all failed
          </Button>
        </div>
      )}

      <Card className="overflow-hidden">
        {!jobs ? (
          <div className="space-y-px p-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title={q ? "No jobs match your search" : tab === "active" ? "Nothing in the queue" : "Nothing here yet"}
            description={tab === "active" ? "Run a search to find new listings for your target roles." : undefined}
            action={
              tab === "active" && (
                <Button variant="primary" icon={Search} onClick={searchNow} loading={searching}>
                  Search LinkedIn
                </Button>
              )
            }
          />
        ) : (
          jobs.map((job) => <JobRow key={job._id} job={job} onAction={onAction} busy={busy} />)
        )}
      </Card>
    </div>
  );
}
