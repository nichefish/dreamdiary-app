import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

export type JournalSectionRefresh = () => Promise<void>;

/** 한 기간의 당겨서 새로고침은 본문·태그·스레드가 모두 끝날 때 닫는다. */
export function useJournalPeriodRefresh(periodKey: string, refreshBody: JournalSectionRefresh) {
  const selection = useMemo(() => ({ periodKey }), [periodKey]);
  const active = useRef<typeof selection | null>(null);
  const ownerRef = useRef<{ selection: typeof selection } | null>(null);
  const tags = useRef<JournalSectionRefresh>(null);
  const threads = useRef<JournalSectionRefresh>(null);
  const [pending, setPending] = useState<typeof selection | null>(null);

  useLayoutEffect(() => {
    active.current = selection;
    return () => {
      active.current = null;
      ownerRef.current = null;
    };
  }, [selection]);

  const onRefresh = useCallback(() => {
    if (active.current !== selection || ownerRef.current?.selection === selection) return;
    const owner = { selection };
    ownerRef.current = owner;
    setPending(selection);
    const actions = [refreshBody, tags.current, threads.current];
    void Promise.allSettled(actions.map(async (refresh) => { await refresh?.(); })).then(() => {
      if (ownerRef.current !== owner) return;
      ownerRef.current = null;
      setPending(null);
    });
  }, [refreshBody, selection]);

  return { tags, threads, onRefresh, refreshing: pending === selection };
}
