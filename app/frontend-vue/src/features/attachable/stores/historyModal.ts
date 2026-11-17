import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { isAuthExpiredError } from "@/shared/utils/authError";

/** 이력 항목 */
export interface HistoryItem {
  id: number | string;
  historyType: string;
  fromHistoryId?: number | string;
  createdAt: string;
  createdByNm: string;
  previewContent: string;
  markdownContent?: string;
}

export const useHistoryModalStore = defineStore("historyModal", () => {
  // ---- 이력 모달 ----

  /** 이력 모달 오픈 여부 */
  const historyOpen = ref(false);
  /** 이력 로딩 여부 */
  const historyLoading = ref(false);
  /** 이력 콘텐츠 타입 */
  const historyContentType = ref<string>("");
  /** 이력 대상 게시물 번호 */
  const historyPostId = ref<number | string>(0);
  /** 이력 최종 수정일자 */
  const historyTriggeredAt = ref<string>("");
  /** 이력 목록 */
  const historyList = ref<HistoryItem[]>([]);
  /** 이력 모달 쓰기 잠금 — 복원·삭제 UI 숨김 (읽기·복사·상세는 허용) */
  const historyWriteLocked = ref(false);

  /**
   * 이력 모달을 연다. API에서 이력 목록을 조회한다.
   * @param contentType - 콘텐츠 타입
   * @param id - 게시물 번호
   */
  async function openHistory(contentType: string, id: number | string, options?: { writeLocked?: boolean }): Promise<void> {
    if (!await assertAuthenticatedBeforeModal()) return;
    historyWriteLocked.value = options?.writeLocked ?? false;
    historyOpen.value = true;
    historyLoading.value = true;
    historyList.value = [];
    historyTriggeredAt.value = "";
    try {
      const res = await axios.get(`/api/history/${contentType}/${id}`);
      if (!res.data?.rslt) return;
      const rsltObj: Record<string, unknown> = res.data.rsltObj ?? {};
      historyContentType.value = contentType;
      historyPostId.value = (rsltObj.id as number | string) ?? id;
      historyTriggeredAt.value = String(
        (rsltObj.historyTriggeredAt as string)
        ?? ((rsltObj.history as Record<string, unknown>)?.historyTriggeredAt as string)
        ?? ""
      );
      historyList.value = Array.isArray(rsltObj.historyList)
        ? (rsltObj.historyList as HistoryItem[])
        : [];
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      historyList.value = [];
    } finally {
      historyLoading.value = false;
    }
  }

  /** 이력 모달을 닫는다. */
  function closeHistory(): void {
    historyOpen.value = false;
    historyWriteLocked.value = false;
  }

  /**
   * 이력 복원. 성공 여부를 반환한다.
   * @param historyId - 복원할 이력 번호
   */
  async function restoreHistory(historyId: number | string): Promise<boolean> {
    try {
      const res = await axios.post(
        `/api/history/${historyContentType.value}/${historyPostId.value}/${historyId}/restore`
      );
      return res.data?.rslt === true;
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return false;
    }
  }

  /**
   * 이력 단건 삭제. 성공 여부를 반환한다.
   * @param historyId - 삭제할 이력 번호
   */
  async function deleteHistory(historyId: number | string): Promise<boolean> {
    try {
      const res = await axios.delete(
        `/api/history/${historyContentType.value}/${historyPostId.value}/${historyId}`
      );
      const ok = res.data?.rslt === true;
      if (ok) historyList.value = historyList.value.filter((item) => item.id !== historyId);
      return ok;
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return false;
    }
  }

  /**
   * 이력 전체 삭제. 성공 여부를 반환한다.
   */
  async function clearHistory(): Promise<boolean> {
    try {
      const res = await axios.delete(
        `/api/history/${historyContentType.value}/${historyPostId.value}/clear`
      );
      return res.data?.rslt === true;
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return false;
    }
  }

  return {
    // 이력
    historyOpen,
    historyLoading,
    historyContentType,
    historyPostId,
    historyTriggeredAt,
    historyList,
    historyWriteLocked,
    openHistory,
    closeHistory,
    restoreHistory,
    deleteHistory,
    clearHistory,
  };
});
