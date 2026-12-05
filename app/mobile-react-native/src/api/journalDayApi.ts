import { ApiError, request } from "./client";
import type { AjaxResponse } from "../types/auth";
import type { JournalDay, JournalEntry } from "../types/journalDay";
import { normalizeDateStr } from "../utils/date";

// ─── 저널 일자 ─────────────────────────────────────────

/**
 * 선택 날짜의 저널일자를 등록한다. 소유자와 기본 요약 챕터는 서버가 확정한다.
 * Spring MVC DTO 바인딩에 맞춰 multipart로 전송하며, HTTP 200의 업무 실패도 오류로 반환한다.
 * @param dateStr 등록 대상 날짜 (YYYY-MM-DD)
 * @param weather 선택 날씨 입력 (최대 100자)
 */
export async function registerJournalDay(dateStr: string, weather: string) {
  const journalDate = normalizeDateStr(dateStr);
  if (!journalDate) throw new Error("유효하지 않은 날짜 형식입니다.");
  if (weather.length > 100) throw new Error("날씨는 100자 이내로 입력해 주세요.");
  const body = new FormData();
  body.append("journalDate", journalDate);
  body.append("journalDatePrecision", "EXACT");
  body.append("weather", weather);
  const response = await request<AjaxResponse<JournalDay>>("/api/journal/days", {
    method: "POST",
    body
  });
  if (response.rslt !== true) {
    throw new ApiError(response.message || "저널일자를 등록하지 못했습니다.", 200, response);
  }
  return response;
}

interface DailyListResponse {
  rslt: boolean;
  rsltList?: JournalDay[];
  message?: string;
}

/**
 * 일자 조회 공통 표시 플래그. 웹(journal 스토어 fetchDays)과 같이 일기·꿈을 모두 켠다.
 * 서버 기본값은 false이며, false면 챕터 요약 태그·엔트리 state 병합 등 일부 보강을 건너뛴다.
 */
const JOURNAL_DAY_SHOW_FLAGS = { showDiaries: true, showDreams: true } as const;

/**
 * 특정 날짜의 저널 일자 조회.
 * GET /api/journal/days?viewType=DAILY&stdrdDt=YYYY-MM-DD
 */
export function getDailyJournalDay(dateStr: string) {
  const safeDate = normalizeDateStr(dateStr);
  if (!safeDate) throw new Error("유효하지 않은 날짜 형식입니다.");
  return request<DailyListResponse>("/api/journal/days", {
    query: { viewType: "DAILY", stdrdDt: safeDate, ...JOURNAL_DAY_SHOW_FLAGS }
  });
}

/**
 * 월별 저널 일자 목록 조회 (달력 도트 표시용).
 * GET /api/journal/days?viewType=LIST&yy=YYYY&mnth=M
 * (서버 JournalDayViewType에 MONTHLY가 없으므로 웹 월간 화면과 동일하게 LIST + yy/mnth 사용)
 * @param yearMonth "YYYY-MM" 형식
 */
export function getMonthlyJournalDays(yearMonth: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    throw new Error("유효하지 않은 연월 형식입니다.");
  }
  const yy = Number(match[1]);
  const mnth = Number(match[2]);
  if (mnth < 1 || mnth > 12) throw new Error("유효하지 않은 연월 형식입니다.");
  return request<DailyListResponse>("/api/journal/days", {
    query: { viewType: "LIST", yy, mnth, ...JOURNAL_DAY_SHOW_FLAGS }
  });
}

/**
 * 주별 저널 일자 목록 조회.
 * GET /api/journal/days?viewType=WEEKLY&weekStartDt=YYYY-MM-DD
 * @param weekStartDt 주 시작일(월요일) YYYY-MM-DD
 */
export function getWeeklyJournalDays(weekStartDt: string) {
  const safeWeekStart = normalizeDateStr(weekStartDt);
  if (!safeWeekStart) throw new Error("유효하지 않은 주 시작일 형식입니다.");
  return request<DailyListResponse>("/api/journal/days", {
    query: { viewType: "WEEKLY", weekStartDt: safeWeekStart, ...JOURNAL_DAY_SHOW_FLAGS }
  });
}

/**
 * 일자 태그로 저널 일자 검색.
 * GET /api/journal/days?viewType=SEARCH&tagId=&yy=
 * (웹 openDayFilterModal 과 같이 yy 를 생략하면 전체 연도)
 */
export function searchJournalDaysByTag(tagId: number, yy?: number | null) {
  if (!Number.isFinite(tagId) || (yy != null && !Number.isFinite(yy))) {
    throw new Error("유효하지 않은 태그 또는 연도입니다.");
  }
  return request<DailyListResponse>("/api/journal/days", {
    query: { viewType: "SEARCH", tagId, ...(yy != null ? { yy } : {}) }
  });
}

/**
 * 일자 태그가 붙은 연도 목록.
 * GET /api/journal/day/tag/{tagId}/years
 */
export function getJournalDayTagYears(tagId: number) {
  if (!Number.isFinite(tagId)) {
    throw new Error("유효하지 않은 태그 ID입니다.");
  }
  return request<{ rslt?: boolean; rsltList?: Array<number | string> }>(`/api/journal/day/tag/${tagId}/years`);
}

// ─── 저널 엔트리 검색 ──────────────────────────────────

interface EntrySearchResponse {
  rslt: boolean;
  rsltList?: JournalEntry[];
}

export interface EntrySearchParams {
  keyword?: string;
  type?: "DREAM" | "DIARY";
  tagIds?: number[];
}

/**
 * 저널 엔트리 검색 (키워드 또는 tagIds, 둘 중 하나 이상 필요).
 * GET /api/journal/entries
 */
export function searchEntries(params: EntrySearchParams) {
  const keyword = params.keyword?.trim();
  const tagIds = params.tagIds?.filter((id) => Number.isFinite(id));
  if (!keyword && (!tagIds || tagIds.length === 0)) {
    throw new Error("검색 조건이 없습니다.");
  }
  return request<EntrySearchResponse>("/api/journal/entries", {
    query: {
      ...(keyword ? { searchKeywords: [keyword] } : {}),
      ...(tagIds && tagIds.length > 0 ? { tagIds } : {}),
      ...(params.type ? { type: params.type } : {})
    }
  });
}
