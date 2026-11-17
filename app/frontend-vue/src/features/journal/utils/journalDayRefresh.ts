/**
 * 저널 일자 목록 갱신 — 현재 라우트·보기 타입에 맞는 fetchDays 파라미터를 구성한다.
 * 일간 조회는 현재 라우트의 stdrdDt와 파생 연월을 함께 반영하여
 * 사용자가 보던 날짜를 유지한다.
 */

import { applyJournalPeriod, dailyPeriod, resolveJournalPeriod, type JournalPeriodState } from "./journalPeriod";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import type { JournalViewType } from "@/features/journal/stores/journal";

/** fetchDays 에 전달할 일간(DAILY) 조회 파라미터 */
export type JournalDayFetchParams = {
  viewType?: JournalViewType;
  stdrdDt?: string;
  yy?: number;
  mnth?: number;
};

/**
 * stdrdDt 에서 yy·mnth 를 추출한 DAILY 조회 파라미터.
 * JournalDayDaily.load 와 동일한 규칙.
 */
export function buildDailyFetchParams(stdrdDt: string): JournalDayFetchParams {
  return dailyPeriod(stdrdDt);
}

type JournalStoreRefreshTarget = JournalPeriodState & {
  setViewType: (vt: JournalViewType) => void;
  fetchDays: (params?: JournalDayFetchParams) => Promise<void>;
};

/**
 * 저장·삭제·상태 변경 후 현재 화면(라우트)에 맞게 일자 목록을 재조회한다.
 *
 * @param store journal 스토어
 * @param route 현재 라우트 (name·query)
 * @param fallbackStdrdDt journal-daily 에서 query.stdrdDt 가 없을 때 사용할 기준일
 */
export async function refreshJournalDaysForRoute(
  store: JournalStoreRefreshTarget,
  route: Pick<RouteLocationNormalizedLoaded, "name" | "query">,
  fallbackStdrdDt?: string,
): Promise<void> {
  const period = resolveJournalPeriod(route, store, fallbackStdrdDt);
  if (!period) {
    await store.fetchDays();
    return;
  }
  applyJournalPeriod(store, period);
  await store.fetchDays(period);
}