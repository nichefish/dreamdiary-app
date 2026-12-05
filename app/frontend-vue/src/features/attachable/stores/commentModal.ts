import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";

/** 댓글 저장 성공 시 호스트가 갱신할 대상. */
export interface CommentSavedTarget {
  refId: number;
  refContentType: string;
}

/** 댓글 목록 항목 */
export interface CommentListItem {
  id: number | string;
  content: string;
  markdownContent?: string;
  createdAt?: string;
  updatedAt?: string;
  createdByNm?: string;
  createdByInfo?: {
    profileImageUrl?: string;
  };
}

export const useCommentModalStore = defineStore("commentModal", () => {
  // ---- 댓글 등록/수정 모달 ----

  /** 댓글 등록/수정 모달 오픈 여부 */
  const commentRegistOpen = ref(false);
  /** 댓글 등록/수정 로딩 여부 */
  const commentRegistLoading = ref(false);
  /** 수정 대상 댓글 번호 (신규 시 undefined) */
  const commentId = ref<number | undefined>(undefined);
  /** 참조 게시물 번호 */
  const commentRefId = ref<number>(0);
  /** 참조 콘텐츠 타입 */
  const commentRefContentType = ref<string>("");
  /** 댓글 내용 */
  const commentContent = ref<string>("");
  const commentEditSession = ref(0);

  async function authenticateCommentOpen(intent: number): Promise<boolean> {
    try {
      const authorized = await assertAuthenticatedBeforeModal();
      if (intent !== commentEditSession.value) return false;
      if (!authorized) commentRegistLoading.value = false;
      return authorized;
    } catch (error) {
      if (intent !== commentEditSession.value) return false;
      commentRegistLoading.value = false;
      throw error;
    }
  }

  /**
   * 댓글 신규 등록 모달을 연다.
   * @param refId - 참조 게시물 번호
   * @param refContentType - 참조 콘텐츠 타입
   */
  async function openCommentRegist(refId: number, refContentType: string): Promise<void> {
    const intent = ++commentEditSession.value;
    if (!await authenticateCommentOpen(intent) || intent !== commentEditSession.value) return;
    commentRegistLoading.value = false;
    commentId.value = undefined;
    commentRefId.value = refId;
    commentRefContentType.value = refContentType;
    commentContent.value = "";
    commentRegistOpen.value = true;
  }

  /**
   * 댓글 수정 모달을 연다. API에서 댓글 데이터를 조회한다.
   * @param id - 수정할 댓글 번호
   */
  async function openCommentModify(id: number): Promise<void> {
    const intent = ++commentEditSession.value;
    if (!await authenticateCommentOpen(intent) || intent !== commentEditSession.value) return;
    commentRegistOpen.value = true;
    commentRegistLoading.value = true;
    commentContent.value = "";
    try {
      const res = await axios.get(`/api/comment/${id}`);
      if (intent !== commentEditSession.value) return;
      const data = res.data?.rsltObj;
      if (!data) { commentRegistOpen.value = false; return; }
      commentId.value = Number(data.id);
      commentRefId.value = Number(data.refId);
      commentRefContentType.value = String(data.refContentType ?? "");
      commentContent.value = String(data.content ?? "");
    } catch {
      if (intent === commentEditSession.value) commentRegistOpen.value = false;
    } finally {
      if (intent === commentEditSession.value) commentRegistLoading.value = false;
    }
  }

  /** 댓글 등록/수정 모달을 닫는다. */
  function closeCommentRegist(): void {
    commentEditSession.value++;
    commentRegistLoading.value = false;
    commentRegistOpen.value = false;
    commentContent.value = "";
  }

  /** 댓글을 삭제한다. DELETE /api/comment/{id} — 성공 여부만 반환하고 호스트 갱신은 호출부가 담당한다. */
  async function deleteComment(id: number): Promise<boolean> {
    const res = await axios.delete(`/api/comment/${id}`);
    return res.data?.rslt === true;
  }

  // ---- 댓글 목록 모달 ----

  /** 댓글 목록 모달 오픈 여부 */
  const commentListOpen = ref(false);
  /** 댓글 목록 로딩 여부 */
  const commentListLoading = ref(false);
  /** 댓글 목록 */
  const commentList = ref<CommentListItem[]>([]);
  /** 댓글 목록 참조 게시물 번호 */
  const commentListRefId = ref<number | string>(0);
  /** 댓글 목록 참조 콘텐츠 타입 */
  const commentListRefContentType = ref<string>("");
  /** 인증 확인부터 목록 완료까지 최근 댓글 목록 열기만 상태를 소유한다. */
  let commentListRequestToken = 0;

  /** 댓글 목록 모달을 연다. */
  async function openCommentList(refId: number | string, refContentType: string): Promise<void> {
    const token = ++commentListRequestToken;
    const isCurrent = () => token === commentListRequestToken;
    try {
      if (!await assertAuthenticatedBeforeModal() || !isCurrent()) return;
    } catch (error: unknown) {
      if (isCurrent()) throw error;
      return;
    }
    commentListOpen.value = true;
    commentListLoading.value = true;
    commentList.value = [];
    commentListRefId.value = refId;
    commentListRefContentType.value = refContentType;
    try {
      const res = await axios.get("/api/comments", {
        params: { refId, refContentType },
      });
      if (!isCurrent()) return;
      commentList.value = Array.isArray(res.data?.rsltList)
        ? (res.data.rsltList as CommentListItem[])
        : [];
    } catch {
      if (isCurrent()) commentList.value = [];
    } finally {
      if (isCurrent()) commentListLoading.value = false;
    }
  }

  /** 댓글 목록을 닫고 대기 중인 인증과 조회를 무효화한다. */
  function closeCommentList(): void {
    commentListRequestToken += 1;
    commentListOpen.value = false;
    commentListLoading.value = false;
  }

  return {
    // 댓글 등록/수정
    commentRegistOpen,
    commentRegistLoading,
    commentId,
    commentRefId,
    commentRefContentType,
    commentContent,
    commentEditSession,
    openCommentRegist,
    openCommentModify,
    closeCommentRegist,
    deleteComment,
    // 댓글 목록
    commentListOpen,
    commentListLoading,
    commentList,
    commentListRefId,
    commentListRefContentType,
    openCommentList,
    closeCommentList,
  };
});
