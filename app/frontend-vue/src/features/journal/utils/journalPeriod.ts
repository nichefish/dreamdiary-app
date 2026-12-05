import type { RouteLocationNormalizedLoaded } from "vue-router";
import type { JournalViewType } from "@/features/journal/stores/journal";
import { resolveWeekStartDt } from "./journalDate";

/** 목록 조회와 화면 상태가 공유하는 확정 기간. 일간·주간은 각각 기준일·주 시작일을 가진다. */
export type JournalPeriod = { viewType: JournalViewType; yy?: number; mnth?: number; stdrdDt?: string; weekStartDt?: string };
/** 기간 해석에 필요한 현재 조회 상태. */
export type JournalPeriodState = { yy?: number; mnth?: number; weekStartDt?: string };

/** URL query 의 주간 기간 상태를 단일 문자열로 복원한다. */
function getQueryString(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}
/** URL query 의 월간 기간 상태를 숫자로 복원한다. */
/** URL query 의 월간 기간 상태를 숫자로 복원한다. (JournalDayMonthly 와 동일 규칙) */
function parsePositiveInt(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
/** 일간 기준일에서 조회 연월을 파생한다. */
export function dailyPeriod(stdrdDt: string): JournalPeriod {
  const trimmed = stdrdDt.trim();
  return { viewType: "DAILY", stdrdDt: trimmed, yy: parseInt(trimmed.slice(0, 4), 10), mnth: parseInt(trimmed.slice(5, 7), 10) };
}
/** URL과 현재 조회 상태로 기간을 해석한다. 라우팅·HTTP·스크롤은 호출자가 수행한다. */
export function resolveJournalPeriod(
  route: Pick<RouteLocationNormalizedLoaded, "name" | "query">,
  current: JournalPeriodState,
  fallbackStdrdDt?: string,
): JournalPeriod | null {
  if (route.name === "journal-daily" || route.name === "journal-daily-tab") {
    const raw = route.query.stdrdDt;
    const date = typeof raw === "string" && raw.trim() ? raw.trim() : fallbackStdrdDt?.trim();
    return date ? dailyPeriod(date) : { viewType: "DAILY" };
  }
  if (route.name === "journal-weekly") {
    const stdrdDt = getQueryString(route.query.stdrdDt);
    const weekStartDt = getQueryString(route.query.weekStartDt)
      || (stdrdDt ? resolveWeekStartDt({ stdrdDt }) : current.weekStartDt)
      || resolveWeekStartDt(current);
    const start = new Date(weekStartDt + "T12:00:00");
    return { viewType: "WEEKLY", weekStartDt, stdrdDt, yy: start.getFullYear(), mnth: start.getMonth() + 1 };
  }
  if (route.name === "journal-monthly" || route.name === "journal-calendar") {
    const month = parsePositiveInt(route.query.mnth);
    return {
      viewType: route.name === "journal-calendar" ? "CAL" : "LIST",
      yy: parsePositiveInt(route.query.yy) ?? current.yy,
      mnth: month && month <= 12 ? month : current.mnth,
    };
  }
  return null;
}
/** 확정 기간을 표시·재조회가 참조하는 상태에 반영한다. */
export function applyJournalPeriod(
  store: JournalPeriodState & { dailyStdrdDt?: string; setViewType: (value: JournalViewType) => void },
  period: JournalPeriod,
): void {
  store.setViewType(period.viewType);
  if (period.yy != null) store.yy = period.yy;
  if (period.mnth != null) store.mnth = period.mnth;
  if (period.weekStartDt != null) store.weekStartDt = period.weekStartDt;
  if (period.viewType === "DAILY" && period.stdrdDt) store.dailyStdrdDt = period.stdrdDt;
  console.debug("[journalPeriod] period applied", period);
}
/** 기간 이동용 route query를 확정 기간에서 생성한다. */
export function journalPeriodRoute(period: JournalPeriod) {
  if (period.viewType === "DAILY") return { name: "journal-daily-tab", query: { stdrdDt: period.stdrdDt } };
  if (period.viewType === "WEEKLY") return { name: "journal-weekly", query: { weekStartDt: period.weekStartDt } };
  return { name: "journal-monthly", query: { yy: String(period.yy), mnth: String(period.mnth) } };
}
