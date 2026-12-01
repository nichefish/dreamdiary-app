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
  content?: string | null;
  markdownContent?: string;
}

export const useHistoryModalStore = defineStore("historyModal", () => {
  // ---- 이력 모달 ----

  /** 이력 모달 오픈 여부 */
  const historyOpen = ref(false);
  /** 이력 로딩 여부 */
  const historyLoading = ref(false);
  /** 현재 이력 조회 실패는 정상 빈 목록과 구별한다. */
  const historyLoadFailed = ref(false);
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
  let historySequence = 0;
  let loadedSequence = 0;
  let visibleSequence = 0;

  /** 열린 이력과 선택한 행이 여전히 현재 확인 대상인지 판정한다. */
  function currentHistoryAction(historyId?: number | string): number | null {
    if (!historyOpen.value || historyWriteLocked.value || historyLoading.value || loadedSequence !== historySequence) return null;
    if (!historyList.value.length || (historyId != null && !historyList.value.some((row) => row.id === historyId))) return null;
    return historySequence;
  }

  /**
   * 이력 모달을 연다. API에서 이력 목록을 조회한다.
   * @param contentType - 콘텐츠 타입
   * @param id - 게시물 번호
   */
  async function openHistory(contentType: string, id: number | string, options?: { writeLocked?: boolean }): Promise<void> {
    const sequence = ++historySequence;
    if (!await assertAuthenticatedBeforeModal() || sequence !== historySequence) return;
    historyWriteLocked.value = options?.writeLocked ?? false;
    historyContentType.value = contentType;
    historyPostId.value = id;
    historyOpen.value = true;
    await loadHistory(contentType, id, sequence);
  }

  /** 현재 대상의 조회만 다시 보낸다. 대상·읽기 전용 상태를 유지한다. */
  async function retryHistory(): Promise<void> {
    if (!historyOpen.value || historyLoading.value || !historyLoadFailed.value || visibleSequence !== historySequence) return;
    await loadHistory(historyContentType.value, historyPostId.value, ++historySequence);
  }

  async function loadHistory(contentType: string, id: number | string, sequence: number): Promise<void> {
    visibleSequence = sequence;
    historyLoading.value = true;
    historyLoadFailed.value = false;
    historyList.value = [];
    historyTriggeredAt.value = "";
    try {
      const res = await axios.get(`/api/history/${contentType}/${id}`);
      if (sequence !== historySequence) return;
      if (res.data?.rslt !== true) {
        historyLoadFailed.value = true;
        return;
      }
      const rsltObj: Record<string, unknown> = res.data.rsltObj ?? {};
      loadedSequence = sequence;
      historyTriggeredAt.value = String(
        (rsltObj.historyTriggeredAt as string)
        ?? ((rsltObj.history as Record<string, unknown>)?.historyTriggeredAt as string)
        ?? ""
      );
      historyList.value = Array.isArray(rsltObj.historyList)
        ? (rsltObj.historyList as HistoryItem[])
        : [];
    } catch (e: unknown) {
      if (sequence !== historySequence) return;
      if (isAuthExpiredError(e)) throw e;
      historyLoadFailed.value = true;
    } finally {
      if (sequence === historySequence) historyLoading.value = false;
    }
  }

  /** 이력 모달을 닫는다. */
  function closeHistory(): void {
    ++historySequence;
    historyOpen.value = false;
    historyLoading.value = false;
    historyLoadFailed.value = false;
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
    const sequence = historySequence;
    try {
      const res = await axios.delete(
        `/api/history/${historyContentType.value}/${historyPostId.value}/${historyId}`
      );
      const ok = res.data?.rslt === true;
      if (ok && sequence === historySequence) historyList.value = historyList.value.filter((item) => item.id !== historyId);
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
    historyLoadFailed,
    historyContentType,
    historyPostId,
    historyTriggeredAt,
    historyList,
    historyWriteLocked,
    openHistory,
    retryHistory,
    closeHistory,
    currentHistoryAction,
    restoreHistory,
    deleteHistory,
    clearHistory,
  };
});
