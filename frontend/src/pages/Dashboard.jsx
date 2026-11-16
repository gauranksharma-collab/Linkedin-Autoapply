import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Play, Square, Send, Inbox, ListChecks, Gauge, Rocket, ArrowRight, Terminal, Search, Zap, ShieldCheck, Bot, CircleAlert,
  ChevronDown, Clock,
} from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, Callout, PageHeader, ProgressBar, Skeleton, Toggle, cx, MatchScore, EmptyState } from "../components/ui";
import { clockTime, timeAgo, plural } from "../lib/format";

function StatTile({ label, value, sub, icon: Icon, to, tone = "neutral", children }) {
  const body = (
    <Card className={cx("p-4 h-full transition-colors", to && "hover:border-line-strong")}>
      <div className="flex items-center justify-between text-muted">
        <span className="text-[13px]">{label}</span>
        <Icon className={cx("size-4", tone === "warn" && value > 0 && "text-warn", tone === "success" && "text-success")} />
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular">{value ?? "—"}</p>
      {sub && <p className="mt-1.5 text-xs text-muted">{sub}</p>}
      {children}
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function ActivityChart({ days }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...days.map((d) => d.submitted));
  const total = days.reduce((a, d) => a + d.submitted, 0);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-xs text-muted">Applications submitted · last 14 days</p>
        <p className="text-xs text-ink-2 tabular">{total} total</p>
      </div>
      <div className="relative mt-3 flex h-24 items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={d.date} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
            <div
              className={cx("w-full rounded-t-[4px] transition-opacity", hover !== null && hover !== i && "opacity-40")}
              style={{
                height: d.submitted ? `${Math.max(6, (d.submitted / max) * 100)}%` : "2px",
                background: d.submitted ? "var(--color-accent)" : "var(--color-line-strong)",
              }}
            />
          </div>
        ))}
        {hover !== null && (
          <div
            className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-line-strong bg-panel-3 px-2 py-1 text-xs shadow-lg"
            style={{ left: `${((hover + 0.5) / days.length) * 100}%` }}
          >
            <span className="text-muted">
              {new Date(days[hover].date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}:
            </span>{" "}
            <span className="font-medium text-ink tabular">{days[hover].submitted}</span>
          </div>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-faint">
        <span>{new Date(days[0].date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Applications submitted per day</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{d.submitted}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LOG_TONE = {
  success: "text-success",
  error: "text-danger",
  warn: "text-warn",
  attention: "text-violet",
  info: "text-ink-2",
};

function RunConsole({ runner, onStart, onStop, starting }) {
  const scroller = useRef(null);
  const [stick, setStick] = useState(true);
  const [menu, setMenu] = useState(false);
  const running = runner.status === "running";

  useEffect(() => {
    if (stick && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [runner.log?.length, stick]);

  const stats = runner.stats;
  const statusMeta = {
    idle: ["Idle", "neutral"],
    running: ["Running", "accent"],
    done: ["Finished", "success"],
    stopped: ["Stopped", "neutral"],
    error: ["Error", "danger"],
    checkpoint_blocked: ["Security check", "danger"],
  }[runner.status] || [runner.status, "neutral"];

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-lg border border-line bg-panel-3">
            <Terminal className="size-4 text-ink-2" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold">Automation</h3>
              <Badge tone={statusMeta[1]} dot>
                {statusMeta[0]}
              </Badge>
            </div>
            <p className="text-xs text-muted">
              {running && runner.current
                ? `${runner.current.index}/${runner.current.total} · ${runner.current.title}${runner.current.company ? ` at ${runner.current.company}` : ""}`
                : runner.finishedAt
                ? `Last run ${timeAgo(runner.finishedAt)}${runner.trigger === "scheduled" ? " (scheduled)" : ""}`
                : "Search → score fit → fill → review → submit"}
            </p>
          </div>
        </div>
        {running ? (
          <Button variant="danger" icon={Square} onClick={onStop}>
            Stop
          </Button>
        ) : (
          <div className="relative flex">
            <Button variant="primary" icon={Play} onClick={() => onStart("full")} loading={starting} className="rounded-r-none">
              Run now
            </Button>
            <Button variant="primary" className="rounded-l-none border-l border-white/20 px-2" onClick={() => setMenu((m) => !m)} aria-label="More run options">
              <ChevronDown className="size-4" />
            </Button>
            {menu && (
              <div className="absolute right-0 top-10 z-20 w-64 rounded-xl border border-line-strong bg-panel-3 p-1.5 shadow-2xl animate-fade-in" onMouseLeave={() => setMenu(false)}>
                <button
                  className="flex w-full gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/5"
                  onClick={() => {
                    setMenu(false);
                    onStart("full");
                  }}
                >
                  <Search className="mt-0.5 size-4 text-accent" />
                  <span>
                    <span className="block text-sm font-medium">Search &amp; apply</span>
                    <span className="block text-xs text-muted">Find new matching jobs, then apply</span>
                  </span>
                </button>
                <button
                  className="flex w-full gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/5"
                  onClick={() => {
                    setMenu(false);
                    onStart("apply");
                  }}
                >
                  <Zap className="mt-0.5 size-4 text-accent" />
                  <span>
                    <span className="block text-sm font-medium">Apply to queue only</span>
                    <span className="block text-xs text-muted">Skip the search, work through queued jobs</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {running && runner.current && <ProgressBar value={runner.current.index - 1} max={runner.current.total} className="rounded-none h-0.5" />}

      {stats && (
        <div className="grid grid-cols-3 sm:grid-cols-6 border-b border-line text-center">
          {[
            ["Found", stats.found],
            ["Queued", stats.queued],
            ["Submitted", stats.submitted, "text-success"],
            ["To review", stats.needsReview, "text-violet"],
            ["Need answer", stats.needsInput, "text-warn"],
            ["Skipped", stats.skipped + stats.failed],
          ].map(([label, n, tone]) => (
            <div key={label} className="border-line px-2 py-2.5 [&:not(:last-child)]:border-r">
              <p className={cx("text-lg font-semibold tabular", n > 0 && tone)}>{n}</p>
              <p className="text-[11px] text-muted">{label}</p>
            </div>
          ))}
        </div>
      )}

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
        className="min-h-72 max-h-[32rem] flex-1 overflow-y-auto bg-[#07080b] px-4 py-3 font-mono text-[12px] leading-relaxed"
      >
        {runner.log?.length ? (
          runner.log.map((entry, i) => (
            <div key={i} className="flex gap-3">
              <span className="shrink-0 text-faint tabular">{clockTime(entry.at)}</span>
              <span className={cx("min-w-0 break-words", LOG_TONE[entry.level] || LOG_TONE.info)}>{entry.message}</span>
            </div>
          ))
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center font-sans text-sm text-muted">
            <Terminal className="size-5 text-faint" />
            The live log appears here when a run starts.
          </div>
        )}
        {running && <div className="mt-1 h-3 w-1.5 animate-pulse bg-accent" />}
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const { stats, runner, refresh } = useStats();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const [attention, setAttention] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get("/applications", { params: { status: "awaiting_review,submitted", limit: 8 } }), api.get("/pending-questions")])
      .then(([apps, pending]) => alive && setAttention({ apps: apps.data, pending: pending.data }))
      .catch(() => alive && setAttention({ apps: [], pending: [] }));
    return () => {
      alive = false;
    };
  }, [stats?.awaitingReview, stats?.pendingQuestions, stats?.totalSubmitted]);

  async function start(mode) {
    setStarting(true);
    try {
      await api.post("/runner/start", { mode });
      await refresh();
    } catch (err) {
      toast.error("Couldn't start the run", errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  async function stop() {
    await api.post("/runner/stop").catch(() => {});
    refresh();
  }

  async function setSetting(patch, message) {
    try {
      await api.put("/settings", patch);
      await refresh();
      if (message) toast.success(message);
    } catch (err) {
      toast.error("Couldn't update", errorMessage(err));
    }
  }

  if (!stats) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const inbox = stats.pendingQuestions + stats.awaitingReview;
  const recent = (attention?.apps || []).filter((a) => a.status === "submitted").slice(0, 5);
  const reviews = (attention?.apps || []).filter((a) => a.status === "awaiting_review").slice(0, 3);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={
          stats.autoApplyEnabled
            ? "Auto-apply is on. A run starts in the background about every 15 minutes."
            : "Auto-apply is off. Runs only happen when you click Run now."
        }
      />

      {!stats.setupComplete && (
        <Callout
          tone="accent"
          icon={Rocket}
          title="Finish setting up to get accurate, in-domain applications"
          action={
            <Link to="/setup">
              <Button variant="primary" size="sm" iconRight={ArrowRight}>
                Continue setup
              </Button>
            </Link>
          }
        >
          {[
            !stats.setup.resume && "upload your résumé",
            !stats.setup.targeting && "choose target roles",
            !stats.setup.screening && "answer the key screening questions",
            !stats.setup.linkedin && "connect LinkedIn",
          ]
            .filter(Boolean)
            .join(" · ")}
        </Callout>
      )}
      {!stats.aiConfigured && (
        <Callout tone="warn" icon={CircleAlert} title="AI isn't configured on the server">
          Set <code className="font-mono text-xs">GROQ_API_KEY</code> in the backend environment. Without it, jobs are matched by keywords and every unknown question is sent to your Inbox.
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Applied today" value={stats.appliedToday} icon={Send} sub={`of ${stats.dailyCap} daily limit`}>
          <ProgressBar value={stats.appliedToday} max={stats.dailyCap} tone="success" className="mt-3" />
        </StatTile>
        <StatTile label="Needs you" value={inbox} icon={Inbox} tone="warn" to="/inbox" sub={inbox ? `${plural(stats.pendingQuestions, "question")} · ${plural(stats.awaitingReview, "review")}` : "All clear"} />
        <StatTile label="In queue" value={stats.queued} icon={ListChecks} to="/jobs" sub={`${stats.jobs.skipped || 0} filtered out as off-target`} />
        <StatTile label="Total submitted" value={stats.totalSubmitted} icon={Gauge} tone="success" to="/history" sub={stats.avgMatchScore ? `Avg. match score ${stats.avgMatchScore}` : "Across all time"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <RunConsole runner={runner} onStart={start} onStop={stop} starting={starting} />

        <div className="space-y-6">
          <Card className="p-5 space-y-5">
            <Toggle
              label="Auto-apply in background"
              description="Runs every ~15 min while LinkedIn is connected, up to your daily limit."
              checked={stats.autoApplyEnabled}
              onChange={(v) => setSetting({ auto_apply_enabled: v }, v ? "Auto-apply turned on" : "Auto-apply turned off")}
            />
            <div className="h-px bg-line" />
            <Toggle
              label="Review before submitting"
              description={stats.reviewBeforeSubmit ? "Filled applications wait in your Inbox." : "Applications submit as soon as they're filled."}
              checked={stats.reviewBeforeSubmit}
              onChange={(v) => setSetting({ review_before_submit: v })}
            />
            <div className="h-px bg-line" />
            <div className="flex items-start gap-3 text-[13px]">
              <Bot className="mt-0.5 size-4 shrink-0 text-violet" />
              <p className="text-muted">
                AI answers questions from your résumé and scores every job before applying.{" "}
                <Link to="/preferences" className="text-accent hover:underline">
                  Tune targeting
                </Link>
              </p>
            </div>
          </Card>

          <Card className="p-5">
            <ActivityChart days={stats.daily} />
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader
            title="Needs your attention"
            icon={Inbox}
            action={
              <Link to="/inbox" className="text-xs font-medium text-accent hover:underline">
                Open inbox
              </Link>
            }
          />
          <div className="p-2 pt-3">
            {!attention ? (
              <Skeleton className="m-3 h-24" />
            ) : attention.pending.length === 0 && reviews.length === 0 ? (
              <EmptyState icon={ShieldCheck} title="Nothing waiting on you" description="New questions and filled applications ready to review will show up here." className="py-8" />
            ) : (
              <div className="space-y-1">
                {reviews.map((a) => (
                  <Link key={a._id} to="/inbox" className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/[0.03]">
                    <MatchScore score={a.job_listing_id?.match_score} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.job_listing_id?.title}</p>
                      <p className="truncate text-xs text-muted">{a.job_listing_id?.company}</p>
                    </div>
                    <Badge tone="violet">Review</Badge>
                  </Link>
                ))}
                {attention.pending.slice(0, 4).map((q) => (
                  <Link key={q.id} to="/inbox" className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/[0.03]">
                    <div className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
                      <CircleAlert className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{q.question}</p>
                      <p className="truncate text-xs text-muted">Blocking {q.jobs.length} application{q.jobs.length === 1 ? "" : "s"}</p>
                    </div>
                    <Badge tone="warn">Answer</Badge>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Recently submitted"
            icon={Send}
            action={
              <Link to="/history" className="text-xs font-medium text-accent hover:underline">
                View all
              </Link>
            }
          />
          <div className="p-2 pt-3">
            {!attention ? (
              <Skeleton className="m-3 h-24" />
            ) : recent.length === 0 ? (
              <EmptyState icon={Clock} title="No applications yet" description="Your submitted applications will be listed here." className="py-8" />
            ) : (
              <div className="space-y-1">
                {recent.map((a) => (
                  <a key={a._id} href={a.job_listing_id?.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/[0.03]">
                    <MatchScore score={a.job_listing_id?.match_score} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.job_listing_id?.title || "Job removed"}</p>
                      <p className="truncate text-xs text-muted">{a.job_listing_id?.company}</p>
                    </div>
                    <span className="shrink-0 text-xs text-faint">{timeAgo(a.submitted_at)}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

