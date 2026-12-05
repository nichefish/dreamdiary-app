import { ref } from "vue";
import { defineStore } from "pinia";
import { apiGet, apiPost, apiPut, apiPatch, assertOk } from "@/shared/api/client";
import { usePersonalPrefixOptionsStore } from "@/features/attachable/stores/personalPrefixOptions";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

export interface UserPrefix {
  id?: number;
  name: string;
  /** 색 의미 코드 (TEXT_CLASS_CD 어휘). 태그 프로필과 같은 값 집합. */
  textClassCd?: string | null;
  /** 렌더용 CSS 클래스 (서버 해석). 미지정이면 빈 문자열. */
  textClass?: string | null;
  sortOrder: number;
  activeYn?: "Y" | "N";
}

/**
 * 내 설정의 사용자 소유 말머리 관리 상태.
 * 평면 Prefix 목록의 서버 응답을 화면 SSOT로 사용한다.
 */
export const useUserPrefixesStore = defineStore("userPrefixes", () => {
  const { t } = useLocaleStore();
  const personalPrefixOptionsStore = usePersonalPrefixOptionsStore();
  const prefixes = ref<UserPrefix[]>([]);
  const loading = ref(false);
  const saving = ref(false);
  let fetchSequence = 0;
  let viewSequence = 0;
  let visibleContentType: string | null = null;

  /**
   * 현재 표시 목록을 비우고 진행 중인 이전 대상 조회를 무효화한다.
   * 대상 상세에서 상위 목록으로 돌아갈 때 다른 content_type의 항목이 남지 않게 한다.
   */
  function clearPrefixes() {
    fetchSequence += 1;
    viewSequence += 1;
    visibleContentType = null;
    prefixes.value = [];
    loading.value = false;
  }

  async function fetchPrefixes(contentType: string) {
    if (visibleContentType !== contentType) {
      visibleContentType = contentType;
      viewSequence += 1;
    }
    const requestSequence = ++fetchSequence;
    loading.value = true;
    try {
      const response = await apiGet<UserPrefix>("/api/my/prefixes", { params: { contentType } });
      if (requestSequence !== fetchSequence) {
        console.debug("[userPrefixes] stale list response ignored", {
          contentType,
          requestSequence,
          activeRequestSequence: fetchSequence,
        });
        return;
      }
      if (!response.rslt) {
        throw new Error(response.message ?? t("common.result.failure"));
      }
      prefixes.value = response.rsltList ?? [];
    } catch (error) {
      if (requestSequence !== fetchSequence) {
        console.debug("[userPrefixes] stale list failure ignored", {
          contentType,
          requestSequence,
          activeRequestSequence: fetchSequence,
        });
        return;
      }
      throw error;
    } finally {
      if (requestSequence === fetchSequence) loading.value = false;
    }
  }

  async function savePrefix(contentType: string, payload: UserPrefix) {
    saving.value = true;
    try {
      const response = payload.id
        ? await apiPut(`/api/my/prefixes/${payload.id}`, payload, { params: { contentType } })
        : await apiPost("/api/my/prefixes", payload, { params: { contentType } });
      assertOk(response, t("common.result.failure"));
      personalPrefixOptionsStore.invalidate(contentType);
    } finally {
      saving.value = false;
    }
  }

  async function setPrefixActive(contentType: string, prefixId: number, active: boolean): Promise<boolean> {
    const owner = viewSequence;
    await apiPatch(`/api/my/prefixes/${prefixId}/active`, null, { params: { contentType, active } });
    personalPrefixOptionsStore.invalidate(contentType);
    if (owner !== viewSequence || (visibleContentType != null && visibleContentType !== contentType)) return false;
    const reload = fetchPrefixes(contentType);
    const reloadOwner = viewSequence;
    await reload;
    return viewSequence === reloadOwner;
  }

  return { prefixes, loading, saving, clearPrefixes, fetchPrefixes, savePrefix, setPrefixActive };
});
