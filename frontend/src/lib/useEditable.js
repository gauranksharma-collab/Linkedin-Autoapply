import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../api/client";

// Loads a document from GET `path`, keeps a local draft, and saves with PUT.
// `dirty` compares the draft to what the server last returned.
export function useEditable(path) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get(path);
      if (!mounted.current) return;
      setSaved(data || {});
      setDraft(data || {});
      setError(null);
    } catch (err) {
      if (mounted.current) setError(errorMessage(err));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const update = useCallback((patch) => setDraft((d) => ({ ...(d || {}), ...patch })), []);

  const save = useCallback(
    async (body) => {
      setSaving(true);
      try {
        const { data } = await api.put(path, body ?? draft);
        setSaved(data);
        setDraft(data);
        return data;
      } finally {
        setSaving(false);
      }
    },
    [path, draft]
  );

  const replace = useCallback((data) => {
    setSaved(data);
    setDraft(data);
  }, []);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);

  return { data: draft, saved, loading, saving, error, dirty, update, save, reload: load, replace, reset: () => setDraft(saved) };
}
