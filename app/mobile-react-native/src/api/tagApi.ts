import { request } from "./client";
import type { AjaxResponse } from "../types/auth";

// ─── 태그 클라우드 (월간) ────────────────────────────────

export interface TagCloudItem {
  id: number | string;
  name: string;
  ctgr?: string;
  contentSize: number;
  /** 빈도 크기 클래스 (ts-1 ~ ts-9). 서버가 빈도·프로필 크기 고정으로 확정 */
  tagClass?: string;
  /** 태그 프로필 색 클래스 (text-primary, text-danger, text-noti …). 없으면 빈 문자열 */
  textClass?: string;
}

interface TagListResponse {
  rslt: boolean;
  rsltList?: TagCloudItem[];
}

function normalizeTagList(rawList: unknown): TagCloudItem[] {
  if (!Array.isArray(rawList)) return [];

  function isTagCloudItem(item: TagCloudItem | null): item is TagCloudItem {
    return item != null;
  }

  return rawList
    .map((raw): TagCloudItem | null => {
      const item = raw as Record<string, unknown>;
      const id = item.id;
      const name = String(item.name ?? "");
      if (id === undefined || id === "" || !name) return null;
      return {
        id: id as number | string,
        name,
        ctgr: item.ctgr != null ? String(item.ctgr) : undefined,
        contentSize: Number(item.contentSize ?? 0),
        tagClass: item.tagClass != null ? String(item.tagClass) : undefined,
        textClass: item.textClass != null ? String(item.textClass) : undefined
      };
    })
    .filter(isTagCloudItem);
}


/**
 * 태그 클라우드 집계 기간 (웹 journal 스토어 getTagPeriodParams 와 동일).
 * 서버 TagSearchParam 은 좁은 기간을 우선한다: stdrdDt > weekStartDt > yy+mnth.
 */
export type TagCloudPeriod =
  | { stdrdDt: string }
  | { weekStartDt: string }
  | { yy: number; mnth: number };

/**
 * 기간 일자 태그 클라우드.
 * GET /api/journal/day/tags?stdrdDt= | weekStartDt= | yy=&mnth=
 */
export async function getJournalDayTagCloud(period: TagCloudPeriod) {
  const res = await request<TagListResponse>("/api/journal/day/tags", {
    query: { ...period }
  });
  return normalizeTagList(res.rsltList);
}

/**
 * 기간 일기/꿈 엔트리 태그 클라우드.
 * GET /api/journal/entry/tags?(기간)&type=DIARY|DREAM
 */
export async function getJournalEntryTagCloud(period: TagCloudPeriod, type: "DIARY" | "DREAM") {
  const res = await request<TagListResponse>("/api/journal/entry/tags", {
    query: { ...period, type }
  });
  return normalizeTagList(res.rsltList);
}

/**
 * 일자 태그 전체 카탈로그 (기간 파라미터 없음 → 서버가 사용자 일자 태그 전체를 돌려준다).
 * 웹 JournalDayMetaModal 태그 카탈로그와 같은 요청. 서버에 이름 검색 파라미터가 없어 검색 탭이 화면에서 부분 일치로 거른다.
 * GET /api/journal/day/tags
 */
export async function getJournalDayTagCatalog() {
  const res = await request<TagListResponse>("/api/journal/day/tags");
  return normalizeTagList(res.rsltList);
}

/**
 * 일기/꿈 엔트리 태그 전체 카탈로그 (기간 파라미터 없음 → 서버 getMyTagList).
 * 웹 엔트리 검색 태그 셀렉터(useSearchTagCatalog)와 같은 요청. 이름 검색은 화면에서 한다.
 * GET /api/journal/entry/tags?type=DIARY|DREAM
 */
export async function getJournalEntryTagCatalog(type: "DIARY" | "DREAM") {
  const res = await request<TagListResponse>("/api/journal/entry/tags", {
    query: { type }
  });
  return normalizeTagList(res.rsltList);
}

/** 백엔드 TagProfileDto 중 화면에 쓰는 필드 */
export interface TagProfile {
  tagId?: number;
  ctgr?: string | null;
  contentType?: string | null;
  /** 태그 설명 */
  content?: string | null;
  textClassCd?: string | null;
}

/**
 * 태그 프로필(설명) 조회 — 읽기 전용. 웹 useTagProfileAction 과 같은 요청.
 * GET /api/tags/{tagId}/profile?contentType=JOURNAL_DAY|JOURNAL_DIARY|JOURNAL_DREAM
 */
export async function getTagProfile(tagId: number, contentType: string) {
  if (!Number.isFinite(tagId)) throw new Error("유효하지 않은 태그 ID입니다.");
  const res = await request<AjaxResponse<TagProfile | null>>(`/api/tags/${tagId}/profile`, {
    query: { contentType }
  });
  return res.rsltObj ?? null;
}

