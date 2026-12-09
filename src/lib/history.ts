import { useCallback, useRef, useState } from "react";

interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export interface SetOptions {
  /** Consecutive sets with the same key merge into one undo step ("g:" keys = whole gesture, others = 1s window). */
  coalesce?: string;
}

const LIMIT = 150;

export function useHistory<T>(initial: T) {
  const [state, setState] = useState<HistoryState<T>>({ past: [], present: initial, future: [] });
  const last = useRef<{ key: string; t: number } | null>(null);

  const set = useCallback((updater: T | ((prev: T) => T), opts?: SetOptions) => {
    const now = Date.now();
    const key = opts?.coalesce;
    const merge = !!key && last.current?.key === key && (key.startsWith("g:") || now - last.current.t < 1000);
    last.current = key ? { key, t: now } : null;
    setState((s) => {
      const next = typeof updater === "function" ? (updater as (p: T) => T)(s.present) : updater;
      if (Object.is(next, s.present)) return s;
      if (merge) return { past: s.past, present: next, future: [] };
      return { past: [...s.past.slice(-LIMIT), s.present], present: next, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    last.current = null;
    setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s));
  }, []);

  const redo = useCallback(() => {
    last.current = null;
    setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s));
  }, []);

  return { value: state.present, set, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
