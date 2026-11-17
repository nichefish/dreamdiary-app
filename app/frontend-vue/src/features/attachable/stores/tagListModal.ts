import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { isAuthExpiredError } from "@/shared/utils/authError";

/** 태그 목록 항목 */
export interface TagListItem {
  id: number | string;
  name: string;
  ctgr: string;
  contentSize: number;
  textClass?: string;
  tagClass?: string;
}

/** 태그 목록 조회 파라미터 */
export interface TagListParams {
  yy?: number;
  mnth?: number;
  weekStartDt?: string;
}

// ---- 스토어 ----

export const useTagListModalStore = defineStore("tagListModal", () => {
  // ---- 태그 목록 모달 ----

  /** 태그 목록 모달 오픈 여부 */
  const tagListOpen = ref(false);
  /** 태그 목록 로딩 여부 */
  const tagListLoading = ref(false);
  /** 태그 목록 카테고리 그룹 */
  const tagGroupMap = ref<Record<string, TagListItem[]>>({});

  /** 태그 목록 모달을 연다. */
  async function openTagList(params: TagListParams = {}): Promise<void> {
    if (!await assertAuthenticatedBeforeModal()) return;
    tagListOpen.value = true;
    await loadTagList(params);
  }

  /** 태그 목록 모달을 닫는다. */
  function closeTagList(): void {
    tagListOpen.value = false;
  }

  /** 태그 목록을 조회한다. */
  async function loadTagList(params: TagListParams = {}): Promise<void> {
    tagListLoading.value = true;
    try {
      const query = Object.fromEntries(
        Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "")
      );
      const res = await axios.get("/api/journal/day/tag/group-list", { params: query });
      if (!res.data?.rslt) {
        tagGroupMap.value = {};
        return;
      }
      tagGroupMap.value = normalizeTagGroupMap(res.data.rsltMap ?? {});
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      tagGroupMap.value = {};
    } finally {
      tagListLoading.value = false;
    }
  }

  /** 백엔드 태그 그룹 응답을 화면 모델로 정규화한다. */
  function normalizeTagGroupMap(rawMap: Record<string, unknown>): Record<string, TagListItem[]> {
    return Object.entries(rawMap).reduce<Record<string, TagListItem[]>>((acc, [category, rawList]) => {
      const list = Array.isArray(rawList) ? rawList : [];
      acc[category] = list
        .map((raw) => {
          const item = raw as Record<string, unknown>;
          return {
            id: (item.id as number | string | undefined) ?? "",
            name: String(item.name ?? ""),
            ctgr: String(item.ctgr ?? category ?? ""),
            contentSize: Number(item.contentSize ?? 0),
            textClass: String(item.textClass ?? ""),
            tagClass: String(item.tagClass ?? ""),
          };
        })
        .filter((item) => item.id !== "" && item.name !== "");
      return acc;
    }, {});
  }

  return {
    // 태그 목록 모달
    tagListOpen,
    tagListLoading,
    tagGroupMap,
    openTagList,
    closeTagList,
    loadTagList,
  };
});
