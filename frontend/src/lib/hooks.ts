import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";

export type Paged<T> = { results: T[]; next?: string | null; previous?: string | null };

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    fnRef.current()
      .then((d) => {
        if (id === seq.current) setData(d);
      })
      .catch((e) => {
        if (id === seq.current) setError(errorMessage(e));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const mutate = useCallback((updater: (prev: T | null) => T | null) => setData((p) => updater(p)), []);
  return { data, loading, error, reload, setData, mutate };
}

/** Cursor-paginated list (DRF CursorPagination: {next, previous, results}). */
export function usePaged<T>(path: string, params: Record<string, string | undefined> = {}, deps: unknown[] = []) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  const buildUrl = useCallback(() => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== "all") q.set(k, v);
    const qs = q.toString();
    return `${path}${qs ? (path.includes("?") ? "&" : "?") + qs : ""}`;
  }, [path, JSON.stringify(params)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    api<Paged<T> | T[]>(buildUrl())
      .then((d) => {
        if (id !== seq.current) return;
        const list = Array.isArray(d) ? d : d.results ?? [];
        setItems(list);
        setNext(Array.isArray(d) ? null : d.next ?? null);
      })
      .catch((e) => {
        if (id === seq.current) setError(errorMessage(e));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildUrl, tick, ...deps]);

  const loadMore = useCallback(async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const d = await api<Paged<T>>(next);
      setItems((p) => [...p, ...(d.results ?? [])]);
      setNext(d.next ?? null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }, [next, loadingMore]);

  return { items, next, loading, loadingMore, error, reload: () => setTick((t) => t + 1), loadMore, setItems };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}
