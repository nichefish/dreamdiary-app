import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { getWeeklyJournalDays } from "../api/journalDayApi";
import type { JournalDay } from "../types/journalDay";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";

export type UseJournalWeekResult = {
  /** 주 시작일이 속한 주의 저널 일자 목록 (날짜 내림차순(웹 기본값 DESC와 동일)) */
  days: JournalDay[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  hasAny: boolean;
  load: (isRefresh?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
};

/**
 * 주간(WEEKLY) 저널 일자 목록 로드·refresh 훅.
 * 서버가 반환한 일자를 날짜 내림차순(웹 기본값 DESC와 동일)으로 정렬해 그대로 노출한다(클라이언트 보정 없음).
 * @param weekStartDt 주 시작일(월요일) YYYY-MM-DD
 */
export function useJournalWeek(weekStartDt: string): UseJournalWeekResult {
  /** 같은 기간 문자열로 돌아와도 전환마다 새로운 조회 소유권을 갖는다. */
  const selection = useMemo(() => ({ period: weekStartDt }), [weekStartDt]);
  const activeSelection = useRef<typeof selection | null>(null);
  const loadVersion = useRef(0);
  const navigation = useNavigation();
  const [view, setView] = useState({
    selection,
    days: [] as JournalDay[],
    loading: true,
    refreshing: false,
    error: null as string | null,
  });

  useLayoutEffect(() => {
    activeSelection.current = selection;
    return () => {
      activeSelection.current = null;
      loadVersion.current += 1;
    };
  }, [selection]);

  const load = useCallback(async (isRefresh = false, pullToRefresh = false) => {
    const version = activeSelection.current === selection ? ++loadVersion.current : -1;
    const isCurrent = () => activeSelection.current === selection && version === loadVersion.current;
    if (isCurrent()) {
      setView((before) => {
        const samePeriod = before.selection === selection;
        return {
          selection,
          days: samePeriod ? before.days : [],
          loading: !isRefresh || !samePeriod || before.loading,
          refreshing: pullToRefresh || (samePeriod && before.refreshing),
          error: null,
        };
      });
    }
    try {
      const res = await getWeeklyJournalDays(selection.period);
      if (!isCurrent()) return;
      const days = (res.rsltList ?? []).slice().sort((a, b) => b.stdrdDt.localeCompare(a.stdrdDt));
      setView({ selection, days, loading: false, refreshing: false, error: null });
    } catch (e) {
      if (!isCurrent()) return;
      if (!isUnauthorizedError(e)) console.error("[useJournalWeek] weekly journal load failed", httpLogContext(e));
      const error = e instanceof Error ? e.message : "불러오는 중 오류가 발생했습니다.";
      setView((before) => ({
        ...before,
        days: isUnauthorizedError(e) ? [] : before.days,
        loading: false,
        refreshing: false,
        error,
      }));
    }
  }, [selection]);

  useEffect(() => {
    // 포커스 중인 진입과 기간 변경은 아래 포커스 효과가 한 번만 조회한다.
    if (!navigation.isFocused()) void load();
  }, [load, navigation]);

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load])
  );

  const onRefresh = useCallback(() => load(true, true), [load]);

  const current = view.selection === selection;
  const days = current ? view.days : [];

  return {
    days,
    loading: !current || view.loading,
    refreshing: current && view.refreshing,
    error: current ? view.error : null,
    hasAny: days.length > 0,
    load,
    onRefresh,
  };
}
