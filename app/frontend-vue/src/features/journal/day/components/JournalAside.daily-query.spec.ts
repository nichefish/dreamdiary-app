/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import axios from "axios";
import { useJournalStore } from "../../stores/journal";
import { refreshJournalDaysForRoute } from "../../utils/journalDayRefresh";
import JournalAside from "./JournalAside.vue";

vi.mock("axios", () => ({default: {get: vi.fn()}}));
vi.mock("@/shared/utils/metronicReinit", () => ({reinitMetronicAfterDom: vi.fn().mockResolvedValue(undefined)}));
vi.mock("@/features/journal/stores/journalModal", () => ({
  useJournalModalStore: () => ({
    prefetchChapterPrefixes: vi.fn().mockResolvedValue(undefined), chapterPrefixOptionsFor: () => [], chapterPrefixLoadFailedFor: () => false,
  }),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({useLocaleStore: () => ({t: (key: string) => key})}));
vi.mock("@/shared/utils/swal", () => ({swalAlert: vi.fn()}));
vi.mock("./JournalAsideKeepCard.vue", () => ({default: {render: () => null}}));

const FIXTURE_DATE = "2029-12-09";
const FIXTURE_TODAY = "2030-01-04";
const FIXTURE_NOW = new Date(FIXTURE_TODAY + "T12:00:00");
const FIXTURE_URL = "/api/journal/days";
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const listCalls = () => vi.mocked(axios.get).mock.calls.filter(([url]) => url === FIXTURE_URL).map(([, conf]) => conf?.params);

let router: Router;
let store: ReturnType<typeof useJournalStore>;
let app: App;
let host: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers({toFake: ["Date"]});
  vi.setSystemTime(FIXTURE_NOW);
  localStorage.clear();
  vi.mocked(axios.get).mockReset().mockResolvedValue({data: {rslt: true, rsltList: [], rsltObj: []}});
  const pinia = createPinia();
  store = useJournalStore(pinia);
  router = createRouter({history: createMemoryHistory(), routes: [
    {path: "/daily", name: "journal-daily-tab", component: {render: () => null}},
    {path: "/weekly", name: "journal-weekly", component: {render: () => null}},
    {path: "/monthly", name: "journal-monthly", component: {render: () => null}},
    {path: "/calendar", name: "journal-calendar", component: {render: () => null}},
  ]});
  await router.push({name: "journal-daily-tab", query: {stdrdDt: FIXTURE_DATE}});
  await refreshJournalDaysForRoute(store, router.currentRoute.value);
  host = document.createElement("div");
  document.body.append(host);
  app = createApp(JournalAside).use(pinia).use(router);
  app.mount(host);
  await flush();
});
afterEach(() => { app.unmount(); host.remove(); vi.useRealTimers(); });

function button(label: string) {
  return Array.from(host.querySelectorAll<HTMLButtonElement>("button"))
    .find((b) => b.title === label || b.textContent?.trim() === label)!;
}

it("라우트 이동 확정 전에도 필터·정렬·초기화는 화면의 일자와 연월을 함께 쓴다", async () => {
  let finishNavigation!: () => void;
  const navigation = new Promise<void>((resolve) => { finishNavigation = resolve; });
  router.beforeEach(async (to) => { if (to.query.stdrdDt === FIXTURE_TODAY) await navigation; });
  button("journal.aside.today").click();
  await flush();
  expect(router.currentRoute.value.query.stdrdDt).toBe(FIXTURE_DATE);

  host.querySelector<HTMLInputElement>("#toggleDiaries")!.dispatchEvent(new Event("change", {bubbles: true}));
  await nextTick();
  button("journal.aside.sort.tooltip.short").click();
  await nextTick();
  button("journal.aside.filter.reset").click();
  await flush();
  const queries = listCalls();
  expect(queries).toHaveLength(4);
  for (const query of queries) {
    expect(query).toMatchObject({viewType: "DAILY", stdrdDt: FIXTURE_DATE, yy: 2029, mnth: 12});
  }
  expect(queries[1].showDiaries).toBe(false);
  expect(queries[2].sort).not.toBe(queries[1].sort);
  expect(queries[3].showDiaries).toBe(true);
  finishNavigation();
  await flush();
  expect(router.currentRoute.value.query.stdrdDt).toBe(FIXTURE_TODAY);
  await refreshJournalDaysForRoute(store, router.currentRoute.value);
  expect(listCalls().at(-1)).toMatchObject({viewType: "DAILY", stdrdDt: FIXTURE_TODAY, yy: 2030, mnth: 1});
});

it("일간 일자가 주간·월간·달력에 섞이지 않고 저장 후 일간 갱신은 같은 날짜를 쓴다", async () => {
  for (const [name, viewType, query] of [
    ["journal-weekly", "WEEKLY", {weekStartDt: "2030-02-04"}],
    ["journal-monthly", "LIST", {yy: "2031", mnth: "3"}],
    ["journal-calendar", "CAL", {yy: "2032", mnth: "4"}],
  ] as const) {
    await router.push({name, query});
    await refreshJournalDaysForRoute(store, router.currentRoute.value);
    await store.fetchDays();
    const latest = listCalls().at(-1);
    expect(latest.viewType).toBe(viewType);
    expect(latest.stdrdDt).toBeUndefined();
  }
  await router.push({name: "journal-daily-tab", query: {stdrdDt: FIXTURE_DATE}});
  await refreshJournalDaysForRoute(store, router.currentRoute.value);
  expect(listCalls().at(-1)).toMatchObject({viewType: "DAILY", stdrdDt: FIXTURE_DATE, yy: 2029, mnth: 12});
});
