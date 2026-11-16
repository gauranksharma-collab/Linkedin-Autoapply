import { useEffect, useMemo, useState } from "react";
import { BookOpen, Plus, Search, Trash2, Check } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, EmptyState, IconButton, Input, PageHeader, Skeleton } from "../components/ui";
import { timeAgo } from "../lib/format";

function EntryRow({ entry, onSaved, onDelete }) {
  const [value, setValue] = useState(entry.answer);
  const [saving, setSaving] = useState(false);
  const changed = value !== entry.answer;

  async function save() {
    if (!changed || !value.trim()) return;
    setSaving(true);
    try {
      await onSaved(entry._id, value);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3 border-b border-line px-5 py-3.5 last:border-0 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] md:items-center">
      <div className="min-w-0">
        <p className="text-sm text-ink">{entry.question_original}</p>
        <p className="mt-0.5 text-xs text-faint">
          used {entry.times_used}× · updated {timeAgo(entry.updatedAt)}
          {entry.input_type && entry.input_type !== "text" && <> · {entry.input_type}</>}
        </p>
      </div>
      <Input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} onBlur={save} />
      <div className="flex items-center gap-1">
        {changed ? (
          <Button size="xs" variant="primary" icon={Check} onClick={save} loading={saving}>
            Save
          </Button>
        ) : (
          <Badge tone={entry.source === "ai" ? "violet" : "accent"}>{entry.source === "ai" ? "AI" : "Yours"}</Badge>
        )}
        <IconButton icon={Trash2} label="Delete" onClick={() => onDelete(entry._id)} className="hover:text-danger" />
      </div>
    </div>
  );
}

export default function Answers() {
  const toast = useToast();
  const [entries, setEntries] = useState(null);
  const [q, setQ] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [adding, setAdding] = useState(false);

  const load = () =>
    api
      .get("/question-bank")
      .then((res) => setEntries(res.data))
      .catch(() => setEntries([]));
  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (!entries) return null;
    const needle = q.toLowerCase();
    return needle ? entries.filter((e) => `${e.question_original} ${e.answer}`.toLowerCase().includes(needle)) : entries;
  }, [entries, q]);

  async function add(e) {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    setAdding(true);
    try {
      await api.post("/question-bank", { question, answer, inputType: "text" });
      setQuestion("");
      setAnswer("");
      toast.success("Answer saved");
      load();
    } catch (err) {
      toast.error("Couldn't save", errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  async function saveEntry(id, value) {
    try {
      await api.put(`/question-bank/${id}`, { answer: value });
      toast.success("Answer updated");
      load();
    } catch (err) {
      toast.error("Couldn't update", errorMessage(err));
    }
  }

  async function remove(id) {
    await api.delete(`/question-bank/${id}`);
    setEntries((list) => list.filter((e) => e._id !== id));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saved answers"
        description="Answers you've given to specific questions. They take priority over the AI. Matching is strict, so “years with React” is never reused for “years with Angular”."
      />

      <Card className="p-5">
        <form onSubmit={add} className="grid gap-3 md:grid-cols-[1.2fr_1fr_auto]">
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Question, e.g. Are you open to night shifts?" />
          <Input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Answer" />
          <Button type="submit" variant="primary" icon={Plus} loading={adding}>
            Add
          </Button>
        </form>
      </Card>

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search answers" className="pl-9" />
      </div>

      <Card className="overflow-hidden">
        {!filtered ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={q ? "No matching answers" : "No saved answers yet"}
            description="When you answer a question in the Inbox, it's saved here and reused on every future form that asks the same thing."
          />
        ) : (
          filtered.map((e) => <EntryRow key={e._id} entry={e} onSaved={saveEntry} onDelete={remove} />)
        )}
      </Card>
    </div>
  );
}
