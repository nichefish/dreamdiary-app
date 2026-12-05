import { request } from "./client";
import type { AjaxResponse } from "../types/auth";
import type { JournalEntry, JournalThread, JournalThreadEntry, JournalThreadPeriodSummary } from "../types/journalDay";

// ─── 저널 스레드 (읽기 전용) ─────────────────────────────

/**
 * 기간 스레드 요약 조회 조건 (웹 JournalPeriodThreadSummary.vue periodQuery 와 동일).
 * 일: DAILY + stdrdDt, 주: WEEKLY + weekStartDt, 월: LIST + yy + mnth
 */
export type ThreadPeriodQuery =
  | { viewType: "DAILY"; stdrdDt: string }
  | { viewType: "WEEKLY"; weekStartDt: string }
  | { viewType: "LIST"; yy: number; mnth: number };

/**
 * 기간에 엔트리가 등장한 스레드 요약.
 * GET /api/journal/threads/period-summary?viewType=…
 */
export async function getJournalPeriodThreadSummary(query: ThreadPeriodQuery) {
  const res = await request<{ rslt: boolean; rsltList?: JournalThreadPeriodSummary[] }>(
    "/api/journal/threads/period-summary",
    { query: { ...query } }
  );
  return Array.isArray(res.rsltList) ? res.rsltList : [];
}

/**
 * 스레드 상세 (웹 journalThreadDetail 스토어와 같은 요청). 화면은 읽기 필드만 쓴다.
 * GET /api/journal/threads/{id} → rsltObj: JournalThreadDto
 */
export async function getJournalThread(threadId: number) {
  if (!Number.isFinite(threadId)) throw new Error("유효하지 않은 스레드 ID입니다.");
  const res = await request<AjaxResponse<JournalThread | null>>(`/api/journal/threads/${threadId}`);
  return res.rsltObj ?? null;
}

/**
 * 스레드 소속 엔트리 — full JournalEntryDto 목록 (웹 스레드 상세의 소속 엔트리 목록과 같은 요청).
 * 서버 정렬: 일자 → 챕터 sortOrder → 엔트리 sortOrder → ID 오름차순. 연관 스레드 합성(relatedThreadIds)은 쓰지 않는다.
 * 응답 엔트리에는 threadList 가 채워지지 않는다(빈 목록).
 * GET /api/journal/threads/{id}/entries → rsltList: JournalEntryDto[]
 */
export async function getJournalThreadEntries(threadId: number) {
  if (!Number.isFinite(threadId)) throw new Error("유효하지 않은 스레드 ID입니다.");
  const res = await request<{ rslt: boolean; rsltList?: JournalEntry[] }>(
    `/api/journal/threads/${threadId}/entries`
  );
  return Array.isArray(res.rsltList) ? res.rsltList.filter((e) => e != null) : [];
}

/**
 * 엔트리가 속한 스레드 목록 (등록 순).
 * GET /api/journal/entries/{entryId}/threads → rsltList: JournalThreadEntryDto[]
 */
export async function getJournalEntryThreads(entryId: number) {
  if (!Number.isFinite(entryId)) throw new Error("유효하지 않은 엔트리 ID입니다.");
  const res = await request<{ rslt: boolean; rsltList?: JournalThreadEntry[] }>(
    `/api/journal/entries/${entryId}/threads`
  );
  return Array.isArray(res.rsltList) ? res.rsltList.filter((t) => t != null && t.threadId != null) : [];
}

/** Spring Page 직렬화 (웹 journalThreadList 가 읽는 content·totalElements·totalPages·number). VIA_DTO 모양(page{})도 받아 준다 */
interface SpringPage<T> {
  content?: T[] | null;
  totalElements?: number | null;
  totalPages?: number | null;
  number?: number | null;
  page?: { totalElements?: number | null; totalPages?: number | null; number?: number | null } | null;
}

export interface JournalThreadPage {
  content: JournalThread[];
  totalElements: number;
  totalPages: number;
  /** 0-based 페이지 번호 */
  page: number;
}

/**
 * 스레드 목록 (페이지) — 웹 스레드 목록(journalThreadList.fetchList)과 같은 요청. 정렬은 서버(소속 엔트리 최신 날짜 기준).
 * keyword 가 있으면 제목 검색(searchType=title).
 * GET /api/journal/threads?page=&size=(&searchType=title&searchKeyword=) → rsltObj: Page<JournalThreadDto>
 */
export async function getJournalThreadPage(params: { page: number; size: number; keyword?: string }): Promise<JournalThreadPage> {
  const keyword = params.keyword?.trim();
  const res = await request<AjaxResponse<SpringPage<JournalThread>>>("/api/journal/threads", {
    query: {
      page: params.page,
      size: params.size,
      ...(keyword ? { searchType: "title", searchKeyword: keyword } : {})
    }
  });
  const p = res.rsltObj ?? {};
  return {
    content: (p.content ?? []).filter((t): t is JournalThread => t != null && Number.isFinite(Number(t.id))),
    totalElements: p.totalElements ?? p.page?.totalElements ?? 0,
    totalPages: p.totalPages ?? p.page?.totalPages ?? 0,
    page: p.number ?? p.page?.number ?? params.page
  };
}

