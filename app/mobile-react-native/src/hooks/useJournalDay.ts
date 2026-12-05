import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { getDailyJournalDay } from "../api/journalDayApi";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";
import type { JournalDay, JournalChapter, JournalEntry } from "../types/journalDay";
import { dayHasEntries, dreamEntriesFromDay } from "../types/journalDay";

export type UseJournalDayOptions = {
  /** 포커스 시 조용한 refresh (스피너 없음). 기본 true */
  refreshOnFocus?: boolean;
};

export type UseJournalDayResult = {
  day: JournalDay | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  chapters: JournalChapter[];
  topDreams: JournalEntry[];
  hasAny: boolean;
  hasUnconfirmedRefresh: boolean;
  /** 현재 선택 날짜의 조회 성공으로 일자 부재가 확인된 경우에만 true. */
  canRegister: boolean;
  load: (isRefresh?: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
};

/**
 * 단일 일자(DAILY) 저널 데이터 로드·refresh 훅.
 * TodayScreen 공통 축.
 */
export function useJournalDay(
  dateStr: string,
  options: UseJournalDayOptions = {}
): UseJournalDayResult {
  const { refreshOnFocus = true } = options;
  const navigation = useNavigation();
  /** 성공 payload의 날짜는 마지막 시도 및 등록용 부재 확인과 별도로 유지한다. */
  const [snapshot, setSnapshot] = useState<{ date: string; day: JournalDay | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfirmedDate, setUnconfirmedDate] = useState<string | null>(null);

  const [queriedDate, setQueriedDate] = useState<string | null>(null);
  const [resolvedDate, setResolvedDate] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const currentDate = useRef(dateStr);
  currentDate.current = dateStr;

  const load = useCallback(async (isRefresh = false) => {
    const sequence = ++requestSequence.current;
    const isCurrent = () => sequence === requestSequence.current && currentDate.current === dateStr;
    setResolvedDate(null);
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const res = await getDailyJournalDay(dateStr);
      if (!isCurrent()) {
        console.info("[useJournalDay] stale response discarded");
        return;
      }
      if (res.rslt !== true) throw new Error(res.message || "일자를 불러오지 못했습니다.");
      setSnapshot({ date: dateStr, day: res.rsltList?.[0] ?? null });
      setResolvedDate(dateStr);
      setUnconfirmedDate(null);
      setQueriedDate(dateStr);
    } catch (e) {
      if (!isCurrent()) {
        console.info("[useJournalDay] stale error discarded");
        return;
      }
      if (isUnauthorizedError(e)) {
        setSnapshot(null);
      } else {
        console.error("[useJournalDay] daily journal load failed", httpLogContext(e));
      }
      setUnconfirmedDate(dateStr);
      setQueriedDate(dateStr);
      setError(e instanceof Error ? e.message : "불러오는 중 오류가 발생했습니다.");
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [dateStr]);

  /** 날짜 조회와 포커스 복귀를 구분하는 마지막 날짜 조회 소유자. */
  const dateLoad = useRef<{ date: string; load: typeof load } | null>(null);
  useEffect(() => {
    dateLoad.current = { date: dateStr, load };
    void load();
    return () => { requestSequence.current += 1; };
  }, [dateStr, load]);

  useEffect(() => {
    if (!refreshOnFocus) return;
    let blurredLoad: typeof dateLoad.current = null;
    const offBlur = navigation.addListener("blur", () => {
      blurredLoad = dateLoad.current;
    });
    const offFocus = navigation.addListener("focus", () => {
      const previous = blurredLoad;
      blurredLoad = null;
      if (previous && previous === dateLoad.current && previous.date === currentDate.current) {
        void previous.load(true);
      }
    });
    return () => { offBlur(); offFocus(); };
  }, [navigation, refreshOnFocus]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    return load(true);
  }, [load]);

  const hasSnapshot = snapshot?.date === dateStr;
  const day = hasSnapshot ? snapshot.day : null;
  const currentError = queriedDate === dateStr ? error : null;
  const chapters = day?.journalChapterList ?? [];
  const topDreams = dreamEntriesFromDay(day);
  const hasAny = day != null && dayHasEntries(day);

  return {
    day,
    loading: loading || queriedDate !== dateStr || (!hasSnapshot && currentError == null),
    refreshing,
    error: currentError,
    chapters,
    topDreams,
    hasAny,
    hasUnconfirmedRefresh: unconfirmedDate === dateStr,
    canRegister: resolvedDate === dateStr && !loading && !refreshing && error == null && day == null,
    load,
    onRefresh
  };
}
