import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { isAuthExpiredError } from "@/shared/utils/authError";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

export interface BoardPrefix {
  id?: number;
  name: string;
  /** 색 의미 코드 (TEXT_CLASS_CD 어휘). 태그 프로필과 같은 값 집합. */
  textClassCd?: string | null;
  /** 렌더용 CSS 클래스 (서버 해석). 미지정이면 빈 문자열. */
  textClass?: string | null;
  sortOrder: number;
  activeYn?: "Y" | "N";
}

export interface BoardPrefixTarget {
  id: number;
  boardKey: string;
  boardName: string;
}

interface BoardPrefixManagement {
  boardId: number;
  boardKey: string;
  boardName: string;
  prefixes: BoardPrefix[];
}

/**
 * 게시판 관리 화면의 Prefix 전용 상태.
 * 게시판 ID를 관리 문맥으로 고정하고 서버가 반환한 boardKey별 GLOBAL Prefix 목록을 화면 SSOT로 사용한다.
 */
export const useBoardPrefixesStore = defineStore("boardPrefixes", () => {
  const { t } = useLocaleStore();
  const modalOpen = ref(false);
  const boardId = ref<number | null>(null);
  const boardKey = ref("");
  const boardName = ref("");
  const prefixes = ref<BoardPrefix[]>([]);
  const loading = ref(false);
  const saving = ref(false);
  const error = ref("");
  const listRefreshFailed = ref(false);
  const managementVisit = ref(0);
  /** 열기 의도와 현재 창의 조회는 독립적으로 순서를 추적한다. */
  let openToken = 0;
  let fetchToken = 0;

  async function open(target: BoardPrefixTarget) {
    const token = ++openToken;
    if (!await assertAuthenticatedBeforeModal() || token !== openToken) return;
    ++managementVisit.value;
    prefixes.value = [];
    saving.value = false;
    listRefreshFailed.value = false;
    boardId.value = target.id;
    boardKey.value = target.boardKey;
    boardName.value = target.boardName;
    modalOpen.value = true;
    await fetchManagement();
  }

  function close() {
    ++openToken;
    ++fetchToken;
    ++managementVisit.value;
    loading.value = false;
    saving.value = false;
    listRefreshFailed.value = false;
    modalOpen.value = false;
    boardId.value = null;
    boardKey.value = "";
    boardName.value = "";
    prefixes.value = [];
    error.value = "";
  }

  async function fetchManagement() {
    const targetBoardId = boardId.value;
    if (targetBoardId == null) {
      console.error("[BoardPrefixes] 관리 대상 게시판 ID 누락");
      throw new Error(t("board.group.prefix.load.failure"));
    }
    const token = ++fetchToken;
    const isCurrent = () => token === fetchToken && modalOpen.value && boardId.value === targetBoardId;
    loading.value = true;
    error.value = "";
    try {
      const response = await axios.get(`/api/board/groups/${targetBoardId}/prefixes`);
      if (!isCurrent()) return;
      if (!response.data?.rslt) {
        throw new Error(response.data?.message ?? t("board.group.prefix.load.failure"));
      }
      const management = (response.data?.rsltObj ?? {}) as Partial<BoardPrefixManagement>;
      boardKey.value = management.boardKey ?? boardKey.value;
      boardName.value = management.boardName ?? boardName.value;
      prefixes.value = Array.isArray(management.prefixes) ? management.prefixes : [];
      listRefreshFailed.value = false;
    } catch (cause) {
      if (!isCurrent()) return;
      console.error("[BoardPrefixes] 게시판 말머리 관리 조회 실패", {
        boardId: targetBoardId,
        cause,
      });
      error.value = cause instanceof Error ? cause.message : t("board.group.prefix.load.failure");
      throw cause;
    } finally {
      if (isCurrent()) loading.value = false;
    }
  }

  /** 저장 뒤 목록만 읽는다. 현재 창의 실패는 이미 끝난 쓰기와 구분한다. */
  async function refreshSavedPrefixes(): Promise<void> {
    const visit = managementVisit.value;
    try {
      await fetchManagement();
    } catch (cause) {
      if (visit !== managementVisit.value || !modalOpen.value) return;
      if (isAuthExpiredError(cause)) { error.value = ""; return; }
      error.value = "";
      listRefreshFailed.value = true;
    }
  }

  async function retrySavedPrefixes(): Promise<void> {
    if (!listRefreshFailed.value || loading.value || !modalOpen.value) return;
    await refreshSavedPrefixes();
  }

  async function savePrefix(payload: BoardPrefix) {
    const visit = managementVisit.value;
    const targetBoardId = boardId.value;
    if (targetBoardId == null) {
      console.error("[BoardPrefixes] 저장 대상 게시판 ID 누락", { prefixId: payload.id });
      throw new Error(t("board.group.prefix.save.failure"));
    }
    saving.value = true;
    try {
      const response = payload.id
        ? await axios.put(`/api/board/groups/${targetBoardId}/prefixes/${payload.id}`, payload)
        : await axios.post(`/api/board/groups/${targetBoardId}/prefixes`, payload);
      if (!response.data?.rslt) {
        throw new Error(response.data?.message ?? t("board.group.prefix.save.failure"));
      }
      if (visit === managementVisit.value && modalOpen.value) await refreshSavedPrefixes();
    } catch (cause) {
      console.error("[BoardPrefixes] 게시판 말머리 저장 실패", {
        boardId: targetBoardId,
        prefixId: payload.id,
        cause,
      });
      throw cause;
    } finally {
      if (visit === managementVisit.value) saving.value = false;
    }
  }

  async function setPrefixActive(prefixId: number, active: boolean) {
    const visit = managementVisit.value;
    const targetBoardId = boardId.value;
    if (targetBoardId == null) {
      console.error("[BoardPrefixes] 활성 변경 대상 게시판 ID 누락", { prefixId, active });
      throw new Error(t("board.group.prefix.active.failure"));
    }
    saving.value = true;
    try {
      const response = await axios.patch(
        `/api/board/groups/${targetBoardId}/prefixes/${prefixId}/active`,
        null,
        { params: { active } },
      );
      if (!response.data?.rslt) {
        throw new Error(response.data?.message ?? t("board.group.prefix.active.failure"));
      }
      if (visit === managementVisit.value && modalOpen.value) await refreshSavedPrefixes();
    } catch (cause) {
      console.error("[BoardPrefixes] 게시판 말머리 활성 상태 변경 실패", {
        boardId: targetBoardId,
        prefixId,
        active,
        cause,
      });
      throw cause;
    } finally {
      if (visit === managementVisit.value) saving.value = false;
    }
  }

  return {
    modalOpen,
    boardId,
    boardKey,
    boardName,
    prefixes,
    loading,
    saving,
    error,
    listRefreshFailed,
    managementVisit,
    retrySavedPrefixes,
    open,
    close,
    fetchManagement,
    savePrefix,
    setPrefixActive,
  };
});
