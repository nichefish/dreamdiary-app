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

  /**
   * 파일 목록 모달을 연다. API에서 파일 목록을 조회한다.
   * @param fileGroupId - 파일 그룹 번호
   */
  async function openFileList(fileGroupId: string | number): Promise<void> {
    if (!await assertAuthenticatedBeforeModal()) return;
    fileListOpen.value = true;
    fileListLoading.value = true;
    fileList.value = [];
    try {
      const res = await axios.get("/api/file/file-info-list", { params: { fileGroupId } });
      if (!res.data?.rslt) return;
      fileList.value = Array.isArray(res.data.rsltList) ? (res.data.rsltList as FileRecord[]) : [];
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      fileList.value = [];
    } finally {
      fileListLoading.value = false;
    }
  }

  /** 파일 목록 모달을 닫는다. */
  function closeFileList(): void {
    fileListOpen.value = false;
  }

  return {
    // 파일 목록 모달
    fileListOpen,
    fileListLoading,
    fileList,
    openFileList,
    closeFileList,
  };
});
