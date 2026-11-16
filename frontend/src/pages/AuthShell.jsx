import { Bot, Target, ShieldCheck } from "lucide-react";

const POINTS = [
  { icon: Target, title: "Only jobs in your lane", body: "Searches by your target roles, and AI reads every description before applying." },
  { icon: Bot, title: "Answers from your résumé", body: "Years of experience, skills, and why-this-role answers come from your real background." },
  { icon: ShieldCheck, title: "You stay in control", body: "Pay, notice period and visa questions are asked once. Review every application before it's sent." },
];

export default function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-line bg-grid lg:flex lg:flex-col lg:justify-between p-12">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-accent">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden="true">
              <path d="M9 17l5 5 9-12" stroke="white" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <span className="text-lg font-semibold">Autoapply</span>
        </div>

        <div className="max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">
            Apply to the right jobs,
            <br />
            <span className="text-accent">with the right answers.</span>
          </h2>
          <div className="mt-10 space-y-6">
            {POINTS.map(({ icon: Icon, title: t, body }) => (
              <div key={t} className="flex gap-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-accent">
                  <Icon className="size-5" />
                </div>
                <div>
                  <p className="font-medium text-ink">{t}</p>
                  <p className="mt-0.5 text-sm text-muted">{body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-faint">Runs in your own isolated browser. Your LinkedIn password never touches this app.</p>
      </div>

      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm animate-slide-up">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
