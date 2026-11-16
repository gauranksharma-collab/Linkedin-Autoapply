import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CircleHelp, Send, Sparkles, ExternalLink, Info, PartyPopper, Pencil, X, Ban } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, EmptyState, Input, MatchScore, PageHeader, Select, Skeleton, Textarea, cx } from "../components/ui";
import { ANSWER_SOURCE, plural, timeAgo } from "../lib/format";

const LONG_TEXT = /why|describe|tell us|explain|summary|cover letter|about yourself|motivat/i;

function QuestionCard({ group, onDone }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(null);
  const options = group.options || [];
  const isYesNo = options.length === 2 && options.every((o) => /^(yes|no)$/i.test(o));

  async function submit(answer = value) {
    if (!String(answer).trim()) return;
    setBusy("answer");
    try {
      const { data } = await api.post(`/pending-questions/${group.id}/answer`, { answer });
      toast.success(
        "Saved and remembered",
        data.applicationsReady
          ? data.resumed
            ? `Resuming ${plural(data.applicationsReady, "application")} now.`
            : `${plural(data.applicationsReady, "application")} back in the queue; picked up after the current run.`
          : "Used automatically next time this is asked."
      );
      onDone();
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function dismiss() {
    setBusy("dismiss");
    try {
      await api.post(`/pending-questions/${group.id}/dismiss`);
      toast.info(`Skipped ${plural(group.jobs.length, "job")}`);
      onDone();
    } catch (err) {
      toast.error("Couldn't skip", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-5 animate-slide-up">
      <div className="flex items-start gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warn-soft text-warn">
          <CircleHelp className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug text-ink">{group.question}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">Blocking</span>
            {group.jobs.slice(0, 3).map((j) => (
              <a key={j._id} href={j.url} target="_blank" rel="noreferrer">
                <Badge className="hover:border-line-strong">
                  {j.title}
                  {j.company ? ` · ${j.company}` : ""}
                </Badge>
              </a>
            ))}
            {group.jobs.length > 3 && <span className="text-xs text-muted">+{group.jobs.length - 3} more</span>}
          </div>
          {group.hint && (
            <p className="mt-2 flex gap-1.5 text-xs text-ink-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-muted" />
              {group.hint}
            </p>
          )}
        </div>
        <span className="shrink-0 text-xs text-faint">{timeAgo(group.created_at)}</span>
      </div>

      <div className="mt-4 space-y-3 sm:pl-11">
        {group.ai_suggestion && (
          <button
            onClick={() => setValue(group.ai_suggestion)}
            className="flex w-full items-start gap-2 rounded-lg border border-violet/20 bg-violet-soft px-3 py-2 text-left text-[13px] hover:border-violet/40"
          >
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-violet" />
            <span className="min-w-0">
              <span className="text-violet">AI suggestion (it wasn&apos;t sure):</span> <span className="text-ink">{group.ai_suggestion}</span>
              <span className="ml-1 text-muted">· click to use</span>
            </span>
          </button>
        )}

        {options.length > 0 && options.length <= 6 ? (
          <div className="flex flex-wrap gap-2">
            {options.map((o) => (
              <Button key={o} size="sm" variant={value === o ? "primary" : "secondary"} onClick={() => (isYesNo ? submit(o) : setValue(o))} loading={busy === "answer" && value === o}>
                {o}
              </Button>
            ))}
          </div>
        ) : options.length > 6 ? (
          <Select value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">Choose an option…</option>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </Select>
        ) : LONG_TEXT.test(group.question) ? (
          <Textarea rows={3} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Your answer" />
        ) : (
          <Input
            value={value}
            type={group.is_number ? "number" : "text"}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder={group.is_number ? "Number only" : "Your answer"}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="ghost" icon={Ban} onClick={dismiss} loading={busy === "dismiss"}>
            Skip {group.jobs.length > 1 ? "these jobs" : "this job"}
          </Button>
          {!isYesNo && (
            <Button size="sm" variant="primary" onClick={() => submit()} loading={busy === "answer"} disabled={!String(value).trim()}>
              Save &amp; resume
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function ReviewCard({ application, onDone }) {
  const toast = useToast();
  const job = application.job_listing_id || {};
  const [edits, setEdits] = useState({});
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);
  const answers = (application.answers_json || []).filter((a) => a.source !== "resume_upload");
  const aiCount = answers.filter((a) => a.source === "ai").length;

  async function submit() {
    setBusy("submit");
    try {
      const overrides = Object.entries(edits).map(([question, answer]) => ({ question, answer }));
      const { data } = await api.post(`/applications/${application._id}/confirm-submit`, { overrides });
      if (data.outcome === "submitted") toast.success("Application submitted", `${job.title} at ${job.company}`);
      else if (data.outcome === "needs_input") toast.info("One more question", data.message);
      else toast.error("Didn't submit", data.message);
      onDone();
    } catch (err) {
      toast.error("Couldn't submit", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function skip() {
    setBusy("skip");
    try {
      await api.post(`/applications/${application._id}/skip`);
      onDone();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="overflow-hidden animate-slide-up">
      <div className="flex items-start gap-4 border-b border-line p-5">
        <MatchScore score={job.match_score} size={44} />
        <div className="min-w-0 flex-1">
          <a href={job.url} target="_blank" rel="noreferrer" className="group inline-flex items-center gap-1.5 font-medium text-ink hover:underline">
            {job.title}
            <ExternalLink className="size-3.5 text-faint group-hover:text-ink" />
          </a>
          <p className="text-sm text-muted">{[job.company, job.location].filter(Boolean).join(" · ")}</p>
          {job.match_reasons?.[0] && <p className="mt-1 text-xs text-ink-2">{job.match_reasons[0]}</p>}
        </div>
        {aiCount > 0 && (
          <Badge tone="violet" icon={Sparkles}>
            {aiCount} by AI
          </Badge>
        )}
      </div>

      <div className="divide-y divide-line">
        {answers.length === 0 && <p className="px-5 py-4 text-sm text-muted">No questions on this form beyond what LinkedIn prefilled.</p>}
        {answers.map((a) => {
          const src = ANSWER_SOURCE[edits[a.question] !== undefined ? "you" : a.source] || ANSWER_SOURCE.prefilled;
          const shown = edits[a.question] ?? a.answer;
          const isEditing = editing === a.question;
          return (
            <div key={a.question} className="group grid gap-1 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-6">
              <p className="text-[13px] text-muted">{a.question}</p>
              <div className="flex min-w-0 items-start gap-2">
                {isEditing ? (
                  <div className="flex w-full gap-2">
                    {String(shown).length > 60 ? (
                      <Textarea autoFocus rows={3} defaultValue={String(shown)} id={`edit-${a.question}`} />
                    ) : (
                      <Input autoFocus defaultValue={String(shown)} id={`edit-${a.question}`} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
                    )}
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        const el = document.getElementById(`edit-${a.question}`);
                        setEdits((x) => ({ ...x, [a.question]: el.value }));
                        setEditing(null);
                      }}
                    >
                      Save
                    </Button>
                    <IconBtn onClick={() => setEditing(null)} />
                  </div>
                ) : (
                  <>
                    <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] text-ink">{typeof shown === "boolean" ? (shown ? "Checked" : "Unchecked") : String(shown)}</p>
                    <Badge tone={src.tone} className="mt-px" title={a.reason || src.hint}>
                      {src.label}
                    </Badge>
                    {a.source !== "prefilled" && (
                      <button onClick={() => setEditing(a.question)} className="rounded p-1 text-faint opacity-0 hover:bg-white/5 hover:text-ink group-hover:opacity-100 focus:opacity-100" aria-label="Edit answer">
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
              {a.reason && a.source === "ai" && !isEditing && <p className="text-[11px] text-faint sm:col-start-2">{a.reason}</p>}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-panel-2/40 px-5 py-3">
        <p className="text-xs text-muted">
          {Object.keys(edits).length ? `${plural(Object.keys(edits).length, "edit")} will be saved for future applications too.` : "Hover an answer to edit it."}
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={skip} loading={busy === "skip"}>
            Skip
          </Button>
          <Button size="sm" variant="primary" icon={Send} onClick={submit} loading={busy === "submit"}>
            Submit application
          </Button>
        </div>
      </div>
    </Card>
  );
}

function IconBtn({ onClick }) {
  return (
    <button onClick={onClick} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Cancel">
      <X className="size-4" />
    </button>
  );
}

export default function Inbox() {
  const { refresh, runner } = useStats();
  const [questions, setQuestions] = useState(null);
  const [reviews, setReviews] = useState(null);
  const [tab, setTab] = useState("questions");

  const load = useCallback(async () => {
    const [q, r] = await Promise.all([api.get("/pending-questions"), api.get("/applications", { params: { status: "awaiting_review" } })]);
    setQuestions(q.data);
    setReviews(r.data);
  }, []);

  useEffect(() => {
    load().catch(() => {
      setQuestions([]);
      setReviews([]);
    });
  }, [load]);

  useEffect(() => {
    if (questions && reviews && questions.length === 0 && reviews.length > 0) setTab("reviews");
  }, [questions, reviews]);

  useEffect(() => {
    if (runner.status !== "running") return undefined;
    const i = setInterval(() => load().catch(() => {}), 6000);
    return () => clearInterval(i);
  }, [runner.status, load]);

  const done = () => {
    load();
    refresh();
  };

  const loading = !questions || !reviews;

  return (
    <div className="space-y-6">
      <PageHeader title="Inbox" description="The only things that need you: questions the AI won't guess, and filled applications waiting for your OK." />

      <div className="flex gap-1 rounded-xl border border-line bg-panel p-1 w-fit">
        {[
          ["questions", "Questions", questions?.length],
          ["reviews", "Ready to submit", reviews?.length],
        ].map(([key, label, n]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cx("flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium", tab === key ? "bg-panel-3 text-ink" : "text-muted hover:text-ink")}
          >
            {label}
            {n > 0 && <span className={cx("rounded px-1.5 text-[11px] font-bold tabular", key === "questions" ? "bg-warn text-black" : "bg-violet text-black")}>{n}</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : tab === "questions" ? (
        questions.length === 0 ? (
          <Card>
            <EmptyState
              icon={PartyPopper}
              title="No open questions"
              description="Answers you give are saved and reused, so this list shrinks over time."
              action={
                <Link to="/answers">
                  <Button size="sm">View saved answers</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {questions.map((g) => (
              <QuestionCard key={g.key} group={g} onDone={done} />
            ))}
          </div>
        )
      ) : reviews.length === 0 ? (
        <Card>
          <EmptyState icon={Send} title="Nothing to review" description="With review-before-submit on, filled applications wait here for one click." />
        </Card>
      ) : (
        <div className="space-y-4">
          {reviews.map((a) => (
            <ReviewCard key={a._id} application={a} onDone={done} />
          ))}
        </div>
      )}
    </div>
  );
}
