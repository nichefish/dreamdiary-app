/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import axios from "axios";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalAsideStore } from "@/features/journal/stores/journalAside";
import JournalAside from "./JournalAside.vue";
import JournalDayMonthly from "../JournalDayMonthly.vue";

const { alert } = vi.hoisted(() => ({ alert: vi.fn() }));
vi.mock("@/features/journal/stores/journal", async () => {
  const { reactive } = await import("vue");
  const state = reactive({});
  return { useJournalStore: () => state };
});
vi.mock("@/features/journal/stores/journalModal", () => ({ useJournalModalStore: () => ({
  prefetchChapterPrefixes: vi.fn().mockResolvedValue(undefined), chapterPrefixOptionsFor: () => [], chapterPrefixLoadFailedFor: () => false,
}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key === "date.suffix.after-month-number" ? "월" : key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: alert }));
vi.mock("./JournalAsideKeepCard.vue", () => ({ default: { template: '<div class="fixture-keep-card">FIXTURE_KEEP</div>' } }));
vi.mock("./JournalDayCard.vue", () => ({ default: { props: ["day"], template: '<article :id="`journal-day-${day.stdrdDt}`">FIXTURE_DAY</article>' } }));
vi.mock("./JournalDayViewToolbar.vue", () => ({ default: { template: '<div class="journal-day-view-toolbar">FIXTURE_TOOLBAR</div>' } }));
vi.mock("./JournalTagCloudHeader.vue", () => ({ default: { template: '<div>FIXTURE_TAG_CLOUD</div>' } }));

const FIXTURE_YEAR = 2024;
const FIXTURE_MONTH = 2;
const FIXTURE_DAY = "2024-02-29";
const FIXTURE_MISSING_DAY = "2024-02-15";
const FIXTURE_HOLIDAY = "2024-02-09";
const FIXTURE_MARCH_DAY = "2024-03-01";
const FIXTURE_NOW = new Date("2024-02-20T12:00:00");
const FIXTURE_DAYS = [{ id: 101, stdrdDt: FIXTURE_DAY }];
const FIXTURE_MARCH_DAYS = [{ id: 102, stdrdDt: FIXTURE_MARCH_DAY }];

/** 비동기 라우팅과 Vue 렌더를 완료한다. */
async function flushUi() { await new Promise((resolve) => setTimeout(resolve, 0)); await nextTick(); }

describe("월간 aside 날짜 달력과 월 선택", () => {
  let app: App;
  let router: Router;
  let pinia: ReturnType<typeof createPinia>;
  let el: HTMLDivElement;
  let state: ReturnType<typeof useJournalStore>;
  let restoreScroll: PropertyDescriptor | undefined;
  const scrolled: string[] = [];

  beforeEach(async () => {
    vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(FIXTURE_NOW);
    localStorage.clear();
    pinia = createPinia(); setActivePinia(pinia);
    state = useJournalStore();
    Object.assign(state, {
      viewType: "LIST", yy: FIXTURE_YEAR, mnth: FIXTURE_MONTH, sortOrder: "DESC", dayList: [], loading: false, error: "",
      showDiaries: true, showDreams: true, showTagCloud: false, diaryKeyword: "", dreamKeyword: "",
      diaryLifecycleKey: "", dreamLifecycleKey: "", chapterPrefixIds: [], reflectionDefaultCollapsed: false,
      weekStartDt: "2024-02-26", dailyStdrdDt: FIXTURE_DAY,
      setViewType: vi.fn((value: string) => { state.viewType = value as never; }),
      fetchDays: vi.fn(async () => { state.dayList = (state.mnth === FIXTURE_MONTH ? FIXTURE_DAYS : state.mnth === 3 ? FIXTURE_MARCH_DAYS : []) as never; }),
      fetchTagCloud: vi.fn().mockResolvedValue(undefined),
    });
    vi.spyOn(axios, "get").mockResolvedValue({ data: { rsltObj: [FIXTURE_HOLIDAY] } });
    restoreScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    scrolled.length = 0;
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn(function(this: HTMLElement) { scrolled.push(this.id); }) });
    const otherView = (viewType: string) => defineComponent({ setup() { state.setViewType(viewType as never); return () => h("div"); } });
    router = createRouter({ history: createMemoryHistory(), routes: [
      { path: "/monthly", name: "journal-monthly", component: JournalDayMonthly },
      { path: "/daily", name: "journal-daily-tab", component: otherView("DAILY") },
      { path: "/weekly", name: "journal-weekly", component: otherView("WEEKLY") },
      { path: "/calendar", name: "journal-calendar", component: otherView("CAL") },
      { path: "/meta", name: "journal-meta", component: otherView("META") },
    ] });
    await router.push({ name: "journal-monthly", query: { yy: String(FIXTURE_YEAR), mnth: String(FIXTURE_MONTH) } });
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h("div", [h(RouterView), h(JournalAside)]) });
    app.use(router); app.use(pinia); app.mount(el);
    await flushUi();
  });
  afterEach(() => {
    app.unmount(); el.remove();
    useJournalAsideStore(pinia).$dispose();
    if (restoreScroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", restoreScroll);
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    vi.restoreAllMocks(); vi.useRealTimers();
  });

  function day(date: string) { return el.querySelector<HTMLButtonElement>(`.mini-cal-day[title="${date}"]`)!; }
  function monthTrigger() { return el.querySelector<HTMLButtonElement>('[aria-controls="journal-aside-month-options"]')!; }

  it("월간에 날짜 달력과 공휴일을 표시하며 윤년 29일을 선택할 수 있다", () => {
    expect(day(FIXTURE_DAY)).not.toBeNull();
    expect(day(FIXTURE_HOLIDAY).classList.contains("is-holiday")).toBe(true);
    expect(el.querySelector("#journal-aside-month-options")!.classList.contains("show")).toBe(false);
  });

  it("날짜 재클릭도 월간 URL·필터·조회 횟수를 유지하며 해당 카드로 스크롤한다", async () => {
    const path = router.currentRoute.value.fullPath;
    state.diaryKeyword = "FIXTURE_FILTER";
    const fetchCount = vi.mocked(state.fetchDays).mock.calls.length;
    day(FIXTURE_DAY).click(); await flushUi(); day(FIXTURE_DAY).click(); await flushUi();
    expect(scrolled).toEqual([`journal-day-${FIXTURE_DAY}`, `journal-day-${FIXTURE_DAY}`]);
    expect(router.currentRoute.value.fullPath).toBe(path);
    expect(state.fetchDays).toHaveBeenCalledTimes(fetchCount);
    expect(state.diaryKeyword).toBe("FIXTURE_FILTER");
    expect(day(FIXTURE_DAY).classList.contains("is-selected")).toBe(true);
  });

  it("월 제목에서 선택한 월은 URL과 본문에 반영하고 목록은 한 번만 재조회한다", async () => {
    day(FIXTURE_DAY).click(); await flushUi();
    const fetchCount = vi.mocked(state.fetchDays).mock.calls.length;
    monthTrigger().click(); await nextTick();
    expect(monthTrigger().getAttribute("aria-expanded")).toBe("true");
    el.querySelector<HTMLButtonElement>('#journal-aside-month-options button[value="3"]')!.click();
    await flushUi();
    expect(router.currentRoute.value.query).toMatchObject({ yy: String(FIXTURE_YEAR), mnth: "3" });
    expect(state.fetchDays).toHaveBeenCalledTimes(fetchCount + 1);
    expect(day(FIXTURE_MARCH_DAY)).not.toBeNull();
    expect(el.querySelector(".mini-cal-day.is-selected")).toBeNull();
    expect(monthTrigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("해당 일자가 없으면 안내하고 현재 목록을 재조회하지 않는다", async () => {
    const fetchCount = vi.mocked(state.fetchDays).mock.calls.length;
    day(FIXTURE_MISSING_DAY).click(); await flushUi();
    expect(alert).toHaveBeenCalledWith("journal.aside.date-not-visible");
    expect(scrolled).toEqual([]); expect(state.fetchDays).toHaveBeenCalledTimes(fetchCount);
  });

  it("연속 날짜 선택은 마지막 선택만 처리한다", async () => {
    day(FIXTURE_MISSING_DAY).click(); day(FIXTURE_DAY).click(); await flushUi();
    expect(alert).not.toHaveBeenCalled(); expect(scrolled).toEqual([`journal-day-${FIXTURE_DAY}`]);
  });

  it("월 선택 메뉴는 Escape와 외부 클릭으로 닫히고 조회를 일으키지 않는다", async () => {
    const fetchCount = vi.mocked(state.fetchDays).mock.calls.length;
    monthTrigger().click();
    monthTrigger().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(monthTrigger().getAttribute("aria-expanded")).toBe("false");
    monthTrigger().click(); el.querySelector<HTMLElement>(".fixture-keep-card")!.click();
    expect(monthTrigger().getAttribute("aria-expanded")).toBe("false");
    expect(state.fetchDays).toHaveBeenCalledTimes(fetchCount);
  });

  it("고정 툴바의 실제 높이와 top만큼 날짜 카드의 스크롤 여백을 확보한다", async () => {
    const toolbar = el.querySelector<HTMLElement>(".journal-day-view-toolbar")!;
    toolbar.style.top = "74px";
    vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue({ height: 40 } as DOMRect);
    day(FIXTURE_DAY).click(); await flushUi();
    expect(el.querySelector<HTMLElement>(`#journal-day-${FIXTURE_DAY}`)!.style.scrollMarginTop).toBe("114px");
  });

  it("조회 중에는 이전 목록으로 스크롤하지 않도록 날짜 선택을 잠근다", async () => {
    state.loading = true; await nextTick();
    expect(day(FIXTURE_DAY).disabled).toBe(true); day(FIXTURE_DAY).click(); await flushUi();
    expect(scrolled).toEqual([]);
    state.loading = false; await nextTick(); day(FIXTURE_DAY).click(); await flushUi();
    expect(scrolled).toEqual([`journal-day-${FIXTURE_DAY}`]);
  });

  it("연도 변경은 월간 경로로 이동하고 달력의 윤년 표시를 다시 계산한다", async () => {
    const year = el.querySelector<HTMLSelectElement>(".journal-aside select")!;
    year.value = "2023"; year.dispatchEvent(new Event("change", { bubbles: true })); await flushUi();
    expect(router.currentRoute.value.query).toMatchObject({ yy: "2023", mnth: "2" });
    expect(day("2023-02-28")).not.toBeNull(); expect(day("2023-02-29")).toBeNull();
  });

  it("이전 월 화살표는 1월에서 전년도 12월로 이동한다", async () => {
    await router.push({ name: "journal-monthly", query: { yy: String(FIXTURE_YEAR), mnth: "1" } }); await flushUi();
    monthTrigger().parentElement!.querySelector<HTMLButtonElement>(":scope > button:first-child")!.click(); await flushUi();
    expect(router.currentRoute.value.query).toMatchObject({ yy: "2023", mnth: "12" });
  });

  it.each(["성공", "실패"])("달력을 떠난 이전 %s 응답은 다시 열었을 때 표시를 바꾸지 않는다", async (outcome) => {
    const stale = "2024-02-13";
    const current = "2024-02-19";
    type HolidayResponse = { data: { rsltObj: string[] } };
    let resolveOld!: (result: HolidayResponse) => void;
    let rejectOld!: (error: Error) => void;
    let resolveCurrent!: (result: HolidayResponse) => void;
    let reads = 0;
    const pendingOld = new Promise<HolidayResponse>((resolve, reject) => { resolveOld = resolve; rejectOld = reject; });
    const pendingCurrent = new Promise<HolidayResponse>((resolve) => { resolveCurrent = resolve; });
    vi.mocked(axios.get).mockImplementation(async (url) => {
      if (url !== "/api/schedule/holidays") return { data: {} };
      return ++reads === 1 ? pendingOld : pendingCurrent;
    });
    await router.push({ name: "journal-daily-tab", query: { stdrdDt: FIXTURE_DAY } }); await flushUi();
    expect(reads).toBe(1);
    await router.push({ name: "journal-meta" }); await flushUi();
    expect(el.querySelector(".journal-aside-mini-calendar")).toBeNull();
    expect(reads).toBe(1);
    if (outcome === "성공") resolveOld({ data: { rsltObj: [stale] } });
    else rejectOld(new Error("합성 이전 달력 오류"));
    await flushUi();
    await router.push({ name: "journal-weekly" }); await flushUi();
    expect(reads).toBe(2);
    expect(day(stale).classList.contains("is-holiday")).toBe(false);
    expect(day(FIXTURE_HOLIDAY).classList.contains("is-holiday")).toBe(true);
    resolveCurrent({ data: { rsltObj: [current] } });
    await flushUi();
    expect(day(current).classList.contains("is-holiday")).toBe(true);
    expect(day(FIXTURE_HOLIDAY).classList.contains("is-holiday")).toBe(false);
  });

  it.each(["DAILY", "WEEKLY", "CAL", "META"])("%s의 기존 날짜·월 네비게이션은 유지한다", async (viewType) => {
    const names: Record<string, string> = { DAILY: "journal-daily-tab", WEEKLY: "journal-weekly", CAL: "journal-calendar", META: "journal-meta" };
    await router.push({ name: names[viewType], query: { stdrdDt: FIXTURE_DAY } }); await flushUi();
    expect(monthTrigger()).toBeNull();
    expect(el.querySelector(".journal-aside-mini-calendar") !== null).toBe(viewType === "DAILY" || viewType === "WEEKLY");
  });
});
