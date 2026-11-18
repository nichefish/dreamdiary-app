import { beforeEach, describe, expect, it, vi } from "vitest";

const FIXTURE = vi.hoisted(() => ({
  route: { name: "annual-detail", params: { yy: "2026" }, query: {} },
  journal: { fetchTagCloud: vi.fn() },
  thread: { detailOpen: false, refreshOpenDetail: vi.fn() },
  annual: { filterYy: 2026, activeSection: "DREAM", fetchTagRows: vi.fn() },
  refreshDays: vi.fn(),
}));
vi.mock("vue-router", () => ({ useRoute: () => FIXTURE.route }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => FIXTURE.journal }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => FIXTURE.thread }));
vi.mock("@/features/journal/stores/journalAnnual", () => ({ useJournalAnnualStore: () => FIXTURE.annual }));
vi.mock("@/features/journal/utils/journalDayRefresh", () => ({ refreshJournalDaysForRoute: FIXTURE.refreshDays }));
import { useJournalTagProfileRefresh } from "./useJournalTagProfileRefresh";

/** 프로필 원천이 다른 결산 본문과 저널 집계 태그의 갱신 범위를 구분한다. */
describe("결산 화면 태그 프로필 저장 후 갱신", () => {
  beforeEach(() => { vi.clearAllMocks(); FIXTURE.route.name = "annual-detail"; });

  it.each(["JOURNAL_ANNUAL", "JOURNAL_ANNUAL_REVIEW"])("%s는 무관한 일자·엔트리 집계를 재조회하지 않는다", async (contentType) => {
    await useJournalTagProfileRefresh().refreshAfterTagProfileChange(contentType);
    expect(FIXTURE.refreshDays).not.toHaveBeenCalled();
    expect(FIXTURE.annual.fetchTagRows).not.toHaveBeenCalled();
    expect(FIXTURE.journal.fetchTagCloud).not.toHaveBeenCalled();
    FIXTURE.route.name = "annual-list";
    await useJournalTagProfileRefresh().refreshAfterTagProfileChange(contentType);
    expect(FIXTURE.refreshDays).not.toHaveBeenCalled();
  });

  it("일기 태그 프로필은 선택 연도·활성 탭의 집계 행을 갱신한다", async () => {
    await useJournalTagProfileRefresh().refreshAfterTagProfileChange("JOURNAL_DIARY");
    expect(FIXTURE.annual.fetchTagRows).toHaveBeenCalledWith(2026, "DREAM");
    expect(FIXTURE.refreshDays).not.toHaveBeenCalled();
  });
});
