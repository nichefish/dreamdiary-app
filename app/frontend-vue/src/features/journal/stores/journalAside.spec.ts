/** 본문 기간과 달력 탐색 월의 독립성 및 재조회 계약을 검증한다. 가상 날짜만 사용한다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import axios from "axios";
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
import { useJournalStore } from "./journal";
import { useJournalAsideStore } from "./journalAside";
const FIXTURE_DATE = "2024-02-29";
describe("aside 달력 표시 연월", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    setActivePinia(createPinia());
    vi.mocked(axios.get).mockReset();
    vi.mocked(axios.get).mockResolvedValue({ data: { rslt: true, rsltList: [] } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("달력 탐색과 닫기·재열기는 본문 기간을 보존한다", async () => {
    const journal = useJournalStore();
    journal.yy = 2024; journal.mnth = 2; journal.dailyStdrdDt = FIXTURE_DATE;
    journal.setViewType("DAILY");
    const aside = useJournalAsideStore();
    aside.setCalendarMonth(2025, 7);
    aside.hide(); aside.show();
    await nextTick();
    expect([journal.yy, journal.mnth, journal.dailyStdrdDt]).toEqual([2024, 2, FIXTURE_DATE]);
    expect([aside.calendarYy, aside.calendarMnth]).toEqual([2025, 7]);
    await journal.fetchDays();
    expect(axios.get).toHaveBeenCalledWith("/api/journal/days", expect.objectContaining({
      params: expect.objectContaining({ yy: 2024, mnth: 2, stdrdDt: FIXTURE_DATE }),
    }));
  });
  it("같은 달의 날짜 이동도 탐색 월을 본문 월로 맞춘다", async () => {
    const journal = useJournalStore();
    journal.yy = 2024; journal.mnth = 2; journal.dailyStdrdDt = FIXTURE_DATE;
    journal.setViewType("DAILY");
    const aside = useJournalAsideStore();
    aside.setCalendarMonth(2025, 7);
    journal.dailyStdrdDt = "2024-02-28";
    await nextTick();
    expect([aside.calendarYy, aside.calendarMnth]).toEqual([2024, 2]);
  });
  it("Pinpoint 저장은 본문 기간을 유지하며 같은 기간의 표시 월도 복원한다", () => {
    const journal = useJournalStore();
    journal.yy = 2024; journal.mnth = 2;
    const aside = useJournalAsideStore();
    aside.setCalendarMonth(2025, 7);
    aside.setPinpoint({ viewType: "DAILY", yy: journal.yy, mnth: journal.mnth, stdrdDt: FIXTURE_DATE });
    expect([aside.pinnedYy, aside.pinnedMnth]).toEqual([2024, 2]);
    aside.setCalendarMonth(aside.pinnedYy!, aside.pinnedMnth!);
    expect([aside.calendarYy, aside.calendarMnth]).toEqual([2024, 2]);
  });
});
