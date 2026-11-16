import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  LayoutDashboard, Briefcase, Inbox, UserRound, Target, BookOpen, History, Settings, LogOut, Menu, X, Rocket,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useStats } from "../context/StatsContext";
import { cx, LinkedInIcon, ProgressBar } from "./ui";

const NAV = [
  {
    group: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/jobs", label: "Jobs", icon: Briefcase },
      { to: "/inbox", label: "Inbox", icon: Inbox, badge: "inbox" },
      { to: "/history", label: "History", icon: History },
    ],
  },
  {
    group: "Your profile",
    items: [
      { to: "/profile", label: "Résumé & profile", icon: UserRound },
      { to: "/preferences", label: "Preferences", icon: Target },
      { to: "/answers", label: "Saved answers", icon: BookOpen },
    ],
  },
  {
    group: "System",
    items: [
      { to: "/linkedin", label: "LinkedIn", icon: LinkedInIcon, status: "linkedin" },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-accent shadow-[0_6px_20px_-6px_rgb(79_140_255/0.8)]">
        <svg viewBox="0 0 32 32" className="size-5" aria-hidden="true">
          <path d="M9 17l5 5 9-12" stroke="white" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="leading-tight">
        <p className="text-[15px] font-semibold text-ink">Autoapply</p>
        <p className="text-[11px] text-muted">AI job applications</p>
      </div>
    </div>
  );
}

function Sidebar({ onNavigate }) {
  const { user, logout } = useAuth();
  const { stats, runner } = useStats();
  const inboxCount = (stats?.pendingQuestions || 0) + (stats?.awaitingReview || 0);
  const setupSteps = stats ? Object.values(stats.setup) : [];
  const setupDone = setupSteps.filter(Boolean).length;

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <Logo />
      </div>

      {runner.status === "running" && (
        <NavLink to="/" onClick={onNavigate} className="mx-3 mb-2 flex items-center gap-2.5 rounded-lg border border-accent/20 bg-accent-soft px-3 py-2">
          <span className="relative flex size-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-accent" />
          </span>
          <span className="min-w-0 truncate text-xs font-medium text-accent">
            {runner.current ? `Applying ${runner.current.index}/${runner.current.total}` : "Searching LinkedIn…"}
          </span>
        </NavLink>
      )}

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {NAV.map((section) => (
          <div key={section.group}>
            <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">{section.group}</p>
            <div className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon, end, badge, status }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cx(
                      "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors",
                      isActive ? "bg-white/[0.07] text-ink" : "text-ink-2 hover:bg-white/[0.04] hover:text-ink"
                    )
                  }
                >
                  <Icon className="size-4 shrink-0 opacity-80" />
                  <span className="flex-1 truncate">{label}</span>
                  {badge === "inbox" && inboxCount > 0 && (
                    <span className="rounded-full bg-warn px-1.5 py-px text-[10px] font-bold text-black tabular">{inboxCount}</span>
                  )}
                  {status === "linkedin" && stats && (
                    <span className={cx("size-1.5 rounded-full", stats.setup.linkedin ? "bg-success" : "bg-warn")} />
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {stats && !stats.setupComplete && (
        <NavLink to="/setup" onClick={onNavigate} className="mx-3 mb-3 block rounded-xl border border-line bg-panel-2 p-3 hover:border-line-strong transition-colors">
          <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
            <Rocket className="size-4 text-accent" />
            Finish setup
            <span className="ml-auto text-xs text-muted tabular">
              {setupDone}/{setupSteps.length}
            </span>
          </div>
          <ProgressBar value={setupDone} max={setupSteps.length} className="mt-2" />
        </NavLink>
      )}

      <div className="flex items-center gap-2 border-t border-line px-4 py-3">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-panel-3 text-xs font-semibold uppercase text-ink-2">
          {user?.email?.[0] || "?"}
        </div>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">{user?.email}</span>
        <button onClick={logout} className="rounded-md p-1.5 text-faint hover:bg-white/5 hover:text-ink" aria-label="Log out" title="Log out">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}

export default function Layout({ children }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen bg-bg">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-panel/60 backdrop-blur lg:block">
        <Sidebar />
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/80 px-4 backdrop-blur lg:hidden">
        <Logo />
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink-2 hover:bg-white/5" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60 animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-line bg-panel animate-slide-up">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-lg p-2 text-muted hover:text-ink" aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <main className="lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10 animate-fade-in">{children}</div>
      </main>
    </div>
  );
}
