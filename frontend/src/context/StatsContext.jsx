import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "../api/client";

const StatsContext = createContext(null);

// One shared poll for the numbers that show up everywhere (sidebar badges,
// dashboard tiles, setup checklist) instead of every page polling its own.
export function StatsProvider({ children }) {
  const [stats, setStats] = useState(null);
  const [runner, setRunner] = useState({ status: "idle", log: [] });
  const timer = useRef(null);
  const runnerRef = useRef(runner.status);
  runnerRef.current = runner.status;

  const refresh = useCallback(async () => {
    const [s, r] = await Promise.allSettled([api.get("/stats"), api.get("/runner/status")]);
    if (s.status === "fulfilled") setStats(s.value.data);
    if (r.status === "fulfilled") setRunner(r.value.data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      await refresh();
      if (cancelled) return;
      // Poll fast while a run is live so the log feels real-time.
      timer.current = setTimeout(tick, document.hidden ? 30000 : runnerRef.current === "running" ? 2500 : 10000);
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer.current);
    };
  }, [refresh]);

  return <StatsContext.Provider value={{ stats, runner, refresh }}>{children}</StatsContext.Provider>;
}

export function useStats() {
  const ctx = useContext(StatsContext);
  if (!ctx) throw new Error("useStats must be used within StatsProvider");
  return ctx;
}
