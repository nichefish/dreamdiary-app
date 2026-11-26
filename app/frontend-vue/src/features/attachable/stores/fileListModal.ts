import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { isAuthExpiredError } from "@/shared/utils/authError";

/** 첨부파일 레코드 */
export interface FileRecord {
  id: number;
  fileGroupId: string | number;
  orgnFileNm: string;
  fileSize: number;
}

export const useFileListModalStore = defineStore("fileListModal", () => {
  // ---- 파일 목록 모달 ----

  /** 파일 목록 모달 오픈 여부 */
  const fileListOpen = ref(false);
  /** 파일 목록 로딩 여부 */
  const fileListLoading = ref(false);
  /** 파일 목록 */
  const fileList = ref<FileRecord[]>([]);
  const fileListOutcome = ref<"idle" | "ready" | "failed">("idle");
  let intent = 0;
  let activeGroup: string | number | null = null;

  /**
   * 파일 목록 모달을 연다. API에서 파일 목록을 조회한다.
   * @param fileGroupId - 파일 그룹 번호
   */
  async function openFileList(fileGroupId: string | number): Promise<void> {
    const currentIntent = ++intent;
    activeGroup = null;
    if (!await assertAuthenticatedBeforeModal() || currentIntent !== intent) return;
    activeGroup = fileGroupId;
    fileListOpen.value = true;
    await fetchFileList(fileGroupId, currentIntent);
  }

  /** 오류 안내는 열린 그룹의 조회만 반복한다. */
  async function retryFileList(): Promise<void> {
    if (!fileListOpen.value || fileListLoading.value || fileListOutcome.value !== "failed" || activeGroup == null) return;
    await fetchFileList(activeGroup, intent);
  }

  /** 조회 결과·로딩·오류는 같은 열기 의도에만 적용한다. */
  async function fetchFileList(fileGroupId: string | number, currentIntent: number): Promise<void> {
    fileListLoading.value = true;
    fileListOutcome.value = "idle";
    fileList.value = [];
    try {
      const res = await axios.get("/api/file/file-info-list", { params: { fileGroupId } });
      if (currentIntent !== intent) return;
      if (!res.data?.rslt) {
        fileListOutcome.value = "failed";
        return;
      }
      fileList.value = Array.isArray(res.data.rsltList) ? (res.data.rsltList as FileRecord[]) : [];
      fileListOutcome.value = "ready";
    } catch (e: unknown) {
      if (currentIntent !== intent) return;
      if (isAuthExpiredError(e)) throw e;
      fileListOutcome.value = "failed";
    } finally {
      if (currentIntent === intent) fileListLoading.value = false;
    }
  }

  /** 파일 목록 모달을 닫는다. */
  function closeFileList(): void {
    ++intent;
    activeGroup = null;
    fileListOpen.value = false;
    fileListLoading.value = false;
    fileListOutcome.value = "idle";
    fileList.value = [];
  }

  return {
    // 파일 목록 모달
    fileListOpen,
    fileListLoading,
    fileList,
    fileListOutcome,
    retryFileList,
    openFileList,
    closeFileList,
  };
});
