import { useRoute } from "vue-router";
import type { CommentSavedTarget } from "@/features/attachable/stores/commentModal";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import { refreshJournalEntryHostForRoute } from "@/features/journal/utils/journalEntryHostRefresh";

/** 저널 호스트가 댓글 저장 뒤 전경 상세·배경 목록을 현재 경로의 갱신 계약으로 맞춘다. */
export function useJournalCommentRefresh() {
  const journalStore = useJournalStore();
  const threadStore = useJournalThreadStore();
  const route = useRoute();

  /** 저장 성공 안내 확인 뒤 호스트와 스레드 댓글 건수를 갱신한다. */
  function refreshAfterCommentSaved(target: CommentSavedTarget): void {
    void refreshJournalEntryHostForRoute(journalStore, threadStore, route);
    if (target.refContentType === "JOURNAL_THREAD") {
      void threadStore.fetchList(threadStore.currentPage);
    }
  }

  return { refreshAfterCommentSaved };
}
