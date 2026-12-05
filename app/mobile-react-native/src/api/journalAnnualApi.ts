import { ApiError, request } from "./client";
import type { AjaxResponse } from "../types/auth";
import type { JournalAnnual } from "../types/journalAnnual";

// ─── 저널 결산 (읽기 전용) ─────────────────────────────

/**
 * 연간 결산 목록 — 웹 결산 목록(journalAnnual.fetchList)과 같은 요청.
 * GET /api/journal/annuals → rsltList: JournalAnnualDto[]
 */
export async function getJournalAnnualList(): Promise<JournalAnnual[]> {
  const res = await request<{ rslt: boolean; rsltList?: Array<JournalAnnual | null> }>("/api/journal/annuals");
  return Array.isArray(res.rsltList) ? res.rsltList.filter((a): a is JournalAnnual => a != null) : [];
}

/**
 * 전체 기간 꿈 기록 집계 (결산 목록 상단 카드).
 * GET /api/journal/annual/total → rsltObj: JournalAnnualDto (dreamDayCnt·dreamCnt)
 */
export async function getJournalAnnualTotal(): Promise<JournalAnnual | null> {
  const res = await request<AjaxResponse<JournalAnnual | null>>("/api/journal/annual/total");
  return res.rsltObj ?? null;
}

/**
 * 연간 결산 상세 (요약·리뷰).
 * GET /api/journal/annual/{yy} → rsltObj: JournalAnnualDto (journalAnnualReviewList 포함)
 */
export async function getJournalAnnual(yy: number): Promise<JournalAnnual | null> {
  if (!Number.isFinite(yy)) throw new Error("유효하지 않은 연도입니다.");
  const res = await request<AjaxResponse<JournalAnnual | null>>(`/api/journal/annual/${yy}`);
  if (res?.rslt !== true) throw new ApiError("결산 데이터를 불러올 수 없습니다.", 200);
  return res.rsltObj ?? null;
}

