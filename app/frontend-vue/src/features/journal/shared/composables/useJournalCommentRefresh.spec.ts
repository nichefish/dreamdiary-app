import { beforeEach, describe, expect, it, vi } from "vitest";

const FIXTURE = vi.hoisted(() => ({
  journal: {},
  thread: { currentPage: 2, fetchList: vi.fn() },
  route: { name: "journal-weekly", query: {} },
  refresh: vi.fn(),
}));
vi.mock("vue-router", () => ({ useRoute: () => FIXTURE.route }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => FIXTURE.journal }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => FIXTURE.thread }));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ refreshJournalEntryHostForRoute: FIXTURE.refresh }));

import { useJournalCommentRefresh } from "./useJournalCommentRefresh";

/** 공통 댓글 모달로 옮겨도 저널의 전경·배경·스레드 목록 갱신 범위는 유지한다. */
describe("저널 댓글 저장 호스트", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("엔트리 댓글 저장은 현재 경로의 호스트를 갱신한다", () => {
    useJournalCommentRefresh().refreshAfterCommentSaved({ refId: 17, refContentType: "JOURNAL_DIARY" });
    expect(FIXTURE.refresh).toHaveBeenCalledWith(FIXTURE.journal, FIXTURE.thread, FIXTURE.route);
    expect(FIXTURE.thread.fetchList).not.toHaveBeenCalled();
  });

  it("스레드 댓글 저장은 호스트와 현재 페이지의 스레드 목록을 갱신한다", () => {
    useJournalCommentRefresh().refreshAfterCommentSaved({ refId: 17, refContentType: "JOURNAL_THREAD" });
    expect(FIXTURE.refresh).toHaveBeenCalledTimes(1);
    expect(FIXTURE.thread.fetchList).toHaveBeenCalledWith(2);
  });
});
