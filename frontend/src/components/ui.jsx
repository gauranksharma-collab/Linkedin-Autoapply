import { forwardRef, useState } from "react";
import { LoaderCircle, X, Plus } from "lucide-react";

export function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

// ─── Buttons ────────────────────────────────────────────────────────────────

const BUTTON_VARIANTS = {
  primary:
    "bg-accent text-white hover:bg-accent-strong shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_6px_16px_-6px_rgb(79_140_255/0.6)]",
  secondary: "bg-panel-3 text-ink hover:bg-white/10 border border-line",
  ghost: "text-ink-2 hover:text-ink hover:bg-white/5",
  danger: "bg-danger-soft text-danger hover:bg-danger/20 border border-danger/20",
  success: "bg-success text-black hover:bg-success/90",
  warn: "bg-warn text-black hover:bg-warn/90",
};
const BUTTON_SIZES = {
  xs: "h-7 px-2.5 text-xs gap-1.5 rounded-md",
  sm: "h-8 px-3 text-sm gap-1.5 rounded-lg",
  md: "h-9 px-4 text-sm gap-2 rounded-lg",
  lg: "h-11 px-5 text-[15px] gap-2 rounded-xl",
};

export const Button = forwardRef(function Button(
  { variant = "secondary", size = "md", loading = false, icon: Icon, iconRight: IconRight, className, children, disabled, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 select-none",
        "disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98]",
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" /> : Icon ? <Icon className="size-4 shrink-0" /> : null}
      {children}
      {IconRight && !loading ? <IconRight className="size-4 shrink-0" /> : null}
    </button>
  );
});

export function IconButton({ icon: Icon, label, className, ...props }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-8 items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-white/5 transition-colors disabled:opacity-40",
        className
      )}
      {...props}
    >
      <Icon className="size-4" />
    </button>
  );
}

// ─── Surfaces ───────────────────────────────────────────────────────────────

export function Card({ className, children, ...props }) {
  return (
    <div className={cx("card", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ title, description, action, icon: Icon, className }) {
  return (
    <div className={cx("flex items-start justify-between gap-4 px-5 pt-5", className)}>
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-panel-3 border border-line text-ink-2">
            <Icon className="size-4" />
          </div>
        )}
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium uppercase tracking-wider text-accent">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ─── Status ─────────────────────────────────────────────────────────────────

const BADGE_TONES = {
  neutral: "bg-white/5 text-ink-2 border-line",
  accent: "bg-accent-soft text-accent border-accent/20",
  success: "bg-success-soft text-success border-success/20",
  warn: "bg-warn-soft text-warn border-warn/20",
  danger: "bg-danger-soft text-danger border-danger/20",
  violet: "bg-violet-soft text-violet border-violet/20",
};

export function Badge({ tone = "neutral", icon: Icon, className, children, dot, title }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        BADGE_TONES[tone],
        className
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {Icon && <Icon className="size-3" />}
      {children}
    </span>
  );
}

export function Spinner({ className }) {
  return <LoaderCircle className={cx("size-4 animate-spin text-muted", className)} />;
}

export function Skeleton({ className }) {
  return <div className={cx("animate-pulse rounded-lg bg-white/[0.04]", className)} />;
}

export function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cx("flex flex-col items-center justify-center text-center px-6 py-14", className)}>
      {Icon && (
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-panel-3 border border-line text-muted">
          <Icon className="size-5" />
        </div>
      )}
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Callout({ tone = "accent", icon: Icon, title, children, action, className }) {
  const tones = {
    accent: "border-accent/20 bg-accent-soft",
    warn: "border-warn/20 bg-warn-soft",
    danger: "border-danger/20 bg-danger-soft",
    success: "border-success/20 bg-success-soft",
    neutral: "border-line bg-panel-2",
  };
  const iconTone = { accent: "text-accent", warn: "text-warn", danger: "text-danger", success: "text-success", neutral: "text-muted" };
  return (
    <div className={cx("flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center", tones[tone], className)}>
      <div className="flex min-w-0 flex-1 gap-3">
        {Icon && <Icon className={cx("mt-0.5 size-4 shrink-0", iconTone[tone])} />}
        <div className="min-w-0 text-sm">
          {title && <p className="font-medium text-ink">{title}</p>}
          {children && <div className="text-ink-2">{children}</div>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

// ─── Form controls ──────────────────────────────────────────────────────────

const CONTROL =
  "w-full rounded-lg bg-panel-2 border border-line px-3 text-sm text-ink placeholder:text-faint outline-none transition-colors hover:border-line-strong focus:border-accent/60 focus:ring-4 focus:ring-accent/10 disabled:opacity-60";

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cx(CONTROL, "h-9", className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ className, rows = 4, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cx(CONTROL, "py-2 leading-relaxed resize-y", className)} {...props} />;
});

export function Select({ className, children, ...props }) {
  return (
    <select
      className={cx(
        CONTROL,
        "h-9 appearance-none pr-8 bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%237d8494' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-no-repeat bg-[right_10px_center]",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className, optional, htmlFor }) {
  return (
    <div className={cx("space-y-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="flex items-baseline justify-between gap-2 text-[13px] font-medium text-ink-2">
          <span>{label}</span>
          {optional && <span className="text-[11px] font-normal text-faint">Optional</span>}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label, description, className }) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-accent" : "bg-white/15"
      )}
    >
      <span
        className={cx(
          "inline-block size-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        )}
      />
    </button>
  );
  if (!label) return control;
  return (
    <div className={cx("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {control}
    </div>
  );
}

export function Segmented({ value, onChange, options, className, size = "md" }) {
  return (
    <div className={cx("inline-flex flex-wrap gap-1 rounded-lg bg-panel-2 border border-line p-1", className)}>
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cx(
              "rounded-md font-medium transition-colors",
              size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[13px]",
              active ? "bg-panel-3 text-ink shadow-sm border border-line-strong" : "text-muted hover:text-ink border border-transparent"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// Multi-select pill group
export function PillGroup({ value = [], onChange, options }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(active ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cx(
              "rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors",
              active ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-panel-2 text-ink-2 hover:border-line-strong"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// Free-text tag entry: Enter or comma adds, Backspace on empty removes.
export function ChipsInput({ value = [], onChange, placeholder, suggestions = [], tone = "accent", max = 20 }) {
  const [draft, setDraft] = useState("");
  const add = (raw) => {
    const parts = String(raw).split(",").map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (!next.some((v) => v.toLowerCase() === p.toLowerCase()) && next.length < max) next.push(p);
    onChange(next);
    setDraft("");
  };
  const chipTone = tone === "danger" ? "bg-danger-soft text-danger border-danger/20" : "bg-accent-soft text-accent border-accent/20";
  const remaining = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()));

  return (
    <div className="space-y-2">
      <div
        className={cx(
          "flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg bg-panel-2 border border-line px-2 py-1.5",
          "focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10 transition-colors"
        )}
      >
        {value.map((v) => (
          <span key={v} className={cx("inline-flex items-center gap-1 rounded-md border pl-2 pr-1 py-0.5 text-[13px]", chipTone)}>
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="rounded p-0.5 hover:bg-white/10" aria-label={`Remove ${v}`}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === ",") && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={value.length ? "" : placeholder}
          className="min-w-[8rem] flex-1 bg-transparent px-1 text-sm text-ink placeholder:text-faint outline-none"
        />
      </div>
      {remaining.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-faint">Suggestions:</span>
          {remaining.slice(0, 8).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-2 py-0.5 text-xs text-ink-2 hover:border-accent/50 hover:text-accent"
            >
              <Plus className="size-3" />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Kbd({ children }) {
  return <kbd className="rounded border border-line-strong bg-panel-3 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">{children}</kbd>;
}

// ─── Data display ───────────────────────────────────────────────────────────

export function MatchScore({ score, size = 40 }) {
  if (typeof score !== "number") {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-[10px] text-faint"
        style={{ width: size, height: size }}
        title="Scored when the job is opened"
      >
        —
      </div>
    );
  }
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  const color = score >= 75 ? "var(--color-success)" : score >= 55 ? "var(--color-accent)" : score >= 40 ? "var(--color-warn)" : "var(--color-danger)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Match score ${score}/100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / 0.07)" strokeWidth="3" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular" style={{ color }}>
        {score}
      </span>
    </div>
  );
}

export function ProgressBar({ value, max, tone = "accent", className }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const tones = { accent: "bg-accent", success: "bg-success", warn: "bg-warn" };
  return (
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]", className)}>
      <div className={cx("h-full rounded-full transition-all duration-500", tones[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function LinkedInIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}

// Sticky bar that appears when a form has unsaved changes.
export function SaveBar({ dirty, saving, onSave, onReset }) {
  if (!dirty) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 lg:pl-64 animate-slide-up">
      <div className="mx-auto max-w-6xl px-4 pb-4 sm:px-6 lg:px-10">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line-strong bg-panel-3/95 px-4 py-3 shadow-2xl backdrop-blur">
          <p className="text-sm text-ink-2">You have unsaved changes</p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={onReset}>
              Discard
            </Button>
            <Button size="sm" variant="primary" onClick={onSave} loading={saving}>
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
