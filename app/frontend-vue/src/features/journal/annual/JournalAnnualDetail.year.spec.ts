/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, type App } from "vue";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import { createPinia } from "pinia";
import axios from "axios";
import { swalConfirm } from "@/shared/utils/swal";
import { AuthExpiredError } from "@/shared/utils/authError";
import { useJournalAnnualStore } from "../stores/journalAnnual";
import JournalAnnualDetail from "./JournalAnnualDetail.vue";
import JournalAnnualDetailAside from "./components/JournalAnnualDetailAside.vue";

vi.mock("axios", () => ({default: {get: vi.fn(), post: vi.fn(), delete: vi.fn()}}));
vi.mock("@/shared/i18n/stores/locale", () => ({useLocaleStore: () => ({t: (key: string) => key})}));
vi.mock("@/features/journal/shared/composables/useJournalTagMenu", () => ({useJournalTagMenu: () => ({openJournalTagMenu: vi.fn()})}));
vi.mock("@/features/journal/shared/composables/useAnnualTagMenu", () => ({useAnnualTagMenu: () => ({openAnnualTagMenu: vi.fn()})}));
vi.mock("@/features/journal/day/components/JournalPeriodThreadSummary.vue", () => ({default: {render: () => null}}));

vi.mock("@/shared/auth/sessionPing", () => ({assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true)}));
vi.mock("@/shared/utils/swal", () => ({
  swalAlert: vi.fn(), swalConfirm: vi.fn().mockResolvedValue(true), swalAjaxResult: vi.fn(), swalRequestError: vi.fn(),
}));

const FIXTURE_OLD_YEAR = 2024;
const FIXTURE_NEW_YEAR = 2025;
const FIXTURE_TAG_ID = 71;
const FIXTURE_ENTRY_ID = 72;
const FIXTURE_ERROR = new Error("FIXTURE_REQUEST_FAILURE");
type MockResponse = {data: {rslt: boolean; rsltObj?: unknown; rsltList?: unknown[]}};
function defer() {
  let resolve!: (value: MockResponse) => void;
  let reject!: (value: Error) => void;
  const promise = new Promise<MockResponse>((yes, no) => { resolve = yes; reject = no; });
  return {resolve, reject, promise};
}
const url = (year: number, suffix = "") => `/api/journal/annual/${year}${suffix}`;
const summary = (yy: number) => ({data: {rslt: true, rsltObj: {id: yy, yy, title: `FIXTURE_SUMMARY_${yy}`}}});
const rows = (yy: number) => ({data: {rslt: true, rsltList: [{id: FIXTURE_ENTRY_ID, stdrdDt: `${yy}-01-01`, title: `FIXTURE_ROW_${yy}`}]}});
const tag = (yy: number) => ({data: {rslt: true, rsltList: [{id: FIXTURE_TAG_ID, name: `FIXTURE_TAG_${yy}`}]}});
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const get = vi.mocked(axios.get);

describe("웹 결산 연도 소유권", () => {
  let app: App;
  let host: HTMLDivElement;
  let router: Router;
  let store: ReturnType<typeof useJournalAnnualStore>;
  let replies: Map<string, ReturnType<typeof defer>>;
  const yearSelect = () => host.querySelector<HTMLSelectElement>(".journal-annual-aside select")!;
  function mount() {
    app = createApp({render: () => h(RouterView)}).use(router).use(pinia);
    app.mount(host);
  }
  let pinia: ReturnType<typeof createPinia>;
  async function selectYear(year: number) {
    yearSelect().value = String(year);
    yearSelect().dispatchEvent(new Event("change", {bubbles: true}));
    await flush();
    expect(router.currentRoute.value.params.yy).toBe(String(year));
  }
  const wait = (path: string) => { const request = defer(); replies.set(path, request); return request; };
  beforeEach(async () => {
    get.mockReset();
    vi.mocked(swalConfirm).mockResolvedValue(true);
    replies = new Map();
    get.mockImplementation((path: string) => {
      const pending = replies.get(path);
      if (pending) { replies.delete(path); return pending.promise; }
      const year = Number(path.split("/")[4]);
      if (path.endsWith("/tags")) return Promise.resolve(tag(year));
      if (path.endsWith("/diaries") || path.endsWith("/dreams")) return Promise.resolve(rows(year));
      return Promise.resolve(summary(year));
    });
    pinia = createPinia();
    store = useJournalAnnualStore(pinia);
    router = createRouter({history: createMemoryHistory(), routes: [
      {path: "/annual/:yy", name: "annual-detail", component: {render: () => h("main", [h(JournalAnnualDetailAside), h(JournalAnnualDetail)])}},
      {path: "/other", name: "other", component: {render: () => h("div")}},
    ]});
    await router.push({name: "annual-detail", params: {yy: String(FIXTURE_OLD_YEAR)}});
    host = document.createElement("div");
    document.body.append(host);
  });
  afterEach(() => { app?.unmount(); host.remove(); vi.restoreAllMocks(); });

  it.each(["new-first", "old-first", "stale-failure"])("연도 선택 후 이전 상세 완료는 결과나 후속 조회를 바꾸지 않는다: %s", async (order) => {
    const old = wait(url(FIXTURE_OLD_YEAR));
    const next = wait(url(FIXTURE_NEW_YEAR));
    mount(); await flush();
    await selectYear(FIXTURE_NEW_YEAR);
    if (order === "old-first") {
      old.resolve(summary(FIXTURE_OLD_YEAR)); await flush();
      expect(store.detailLoading).toBe(true);
      expect(store.annualDetail).toBeNull();
    }
    next.resolve(summary(FIXTURE_NEW_YEAR)); await flush();
    if (order === "stale-failure") old.reject(FIXTURE_ERROR);
    if (order === "new-first") old.resolve(summary(FIXTURE_OLD_YEAR));
    await flush();
    expect(router.currentRoute.value.params.yy).toBe(String(FIXTURE_NEW_YEAR));
    expect(store.annualDetail?.yy).toBe(FIXTURE_NEW_YEAR);
    expect(store.diaryEntries[0]?.stdrdDt).toBe("2025-01-01");
    expect(store.tagRows.DIARY[0]?.name).toBe("FIXTURE_TAG_2025");
    expect(host.textContent).toContain("FIXTURE_SUMMARY_2025");
    expect(host.textContent).not.toContain("FIXTURE_SUMMARY_2024");
    expect(get.mock.calls.map(([path]) => path)).not.toContain(url(FIXTURE_OLD_YEAR, "/diaries"));
    expect(get.mock.calls.map(([path]) => path)).not.toContain(url(FIXTURE_OLD_YEAR, "/tags"));
  });

  it("브라우저 뒤로/앞으로와 탭 전환에서 이전 연도의 지연된 목록·태그를 버린다", async () => {
    const oldRows = wait(url(FIXTURE_OLD_YEAR, "/diaries"));
    const oldTags = wait(url(FIXTURE_OLD_YEAR, "/tags"));
    mount(); await flush();
    await selectYear(FIXTURE_NEW_YEAR);
    expect(store.diaryEntries[0]?.stdrdDt).toBe("2025-01-01");
    oldTags.resolve(tag(FIXTURE_OLD_YEAR));
    oldRows.resolve(rows(FIXTURE_OLD_YEAR)); await flush();
    expect(store.diaryEntries[0]?.stdrdDt).toBe("2025-01-01");
    expect(store.tagRows.DAY[0]?.name).toBe("FIXTURE_TAG_2025");
    router.back(); await flush(); await flush();
    expect(store.annualDetail?.yy).toBe(FIXTURE_OLD_YEAR);
    router.forward(); await flush(); await flush();
    expect(store.annualDetail?.yy).toBe(FIXTURE_NEW_YEAR);
    await store.setSection("DREAM", FIXTURE_NEW_YEAR);
    expect(store.dreamEntries[0]?.stdrdDt).toBe("2025-01-01");
    expect(store.tagRows.DREAM[0]?.name).toBe("FIXTURE_TAG_2025");
    expect(store.activeSection).toBe("DREAM");
  });

  it("상세 오류는 현재 연도 상세만 다시 시도하고 정상 미등록과 구분한다", async () => {
    const first = wait(url(FIXTURE_OLD_YEAR));
    mount(); await flush();
    first.reject(FIXTURE_ERROR); await flush();
    const retry = () => Array.from(host.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("journal.annual.detail.retry"));
    expect(retry()).toBeDefined();
    const initialCalls = get.mock.calls.length;
    const empty = wait(url(FIXTURE_OLD_YEAR));
    const button = retry()!;
    button.click(); button.click(); await flush();
    expect(get.mock.calls.slice(initialCalls).map(([path]) => path)).toEqual([url(FIXTURE_OLD_YEAR)]);
    empty.resolve({data: {rslt: true}}); await flush();
    expect(host.textContent).toContain("journal.annual.detail.empty");
    expect(host.textContent).not.toContain("journal.annual.detail.load.failure");
    expect(retry()).toBeUndefined();
  });

  it("만료된 인증에는 미등록이나 다시 시도를 표시하지 않는다", async () => {
    const first = wait(url(FIXTURE_OLD_YEAR));
    mount(); await flush();
    first.reject(new AuthExpiredError()); await flush();
    expect(host.textContent).not.toContain("journal.annual.detail.retry");
    expect(host.textContent).not.toContain("journal.annual.detail.empty");
  });

  it("실패 응답은 미등록이 아니며, 연도 변경 뒤 오래된 상세 재시도는 표시하지 않는다", async () => {
    const first = wait(url(FIXTURE_OLD_YEAR));
    mount(); await flush();
    first.resolve({data: {rslt: false}}); await flush();
    expect(host.textContent).toContain("journal.annual.detail.load.failure");
    const stale = wait(url(FIXTURE_OLD_YEAR));
    Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("journal.annual.detail.retry"))!.click();
    await selectYear(FIXTURE_NEW_YEAR);
    stale.reject(FIXTURE_ERROR); await flush();
    expect(host.textContent).toContain("FIXTURE_SUMMARY_2025");
    expect(host.textContent).not.toContain("journal.annual.detail.retry");
  });

  it("현재 상세 실패는 기존 오류를 보이고 화면을 떠나면 지연된 요약이 후속 조회를 시작하지 않는다", async () => {
    const active = wait(url(FIXTURE_OLD_YEAR));
    mount(); await flush();
    active.reject(FIXTURE_ERROR); await flush();
    expect(store.detailLoading).toBe(false);
    expect(store.annualDetail).toBeNull();
    expect(host.textContent).toContain("journal.annual.detail.load.failure");

    const next = wait(url(FIXTURE_NEW_YEAR));
    await selectYear(FIXTURE_NEW_YEAR);
    await router.push({name: "other"});
    await flush();
    next.resolve(summary(FIXTURE_NEW_YEAR)); await flush();
    expect(store.detailLoading).toBe(false);
    expect(store.annualDetail).toBeNull();
    expect(get.mock.calls.map(([path]) => path)).not.toContain(url(FIXTURE_NEW_YEAR, "/diaries"));
  });

  it("하루 태그는 즉시 표시하고 실패한 일기 태그만 다시 조회한다", async () => {
    const tagPath = url(FIXTURE_OLD_YEAR, "/tags");
    const diary = defer();
    const fallback = get.getMockImplementation()!;
    get.mockImplementation((path, config) => path === tagPath && config?.params?.type === "DIARY"
      ? diary.promise : fallback(path, config));
    mount(); await flush();
    expect(host.querySelector("#journal_tag_header")?.textContent).toContain("FIXTURE_TAG_2024");
    expect(store.tagRows.DAY).toHaveLength(1);
    diary.resolve({data: {rslt: false}}); await flush();
    expect(host.querySelector("#journal_tag_header")?.textContent).toContain("journal.annual.tags.load.failure");
    expect(host.querySelector("#journal_tag_header")?.textContent).toContain("FIXTURE_TAG_2024");
    get.mockImplementation(fallback);
    get.mockClear();
    const retry = host.querySelector<HTMLButtonElement>("#journal_tag_header button[data-tag-retry='DIARY']")!;
    retry.click(); await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(tagPath, {params: {type: "DIARY"}});
    expect(store.tagRows.DAY).toHaveLength(1);
    expect(store.tagRows.DIARY).toHaveLength(1);
    expect(host.querySelector("#journal_tag_header")?.textContent).not.toContain("journal.annual.tags.load.failure");
    const empty = defer();
    get.mockImplementation((path, config) => path === tagPath && config?.params?.type === "DIARY"
      ? empty.promise : fallback(path, config));
    const refresh = store.fetchTagRows(FIXTURE_OLD_YEAR, "DIARY");
    empty.resolve({data: {rslt: true, rsltList: []}}); await refresh;
    expect(store.tagRows.DAY).toHaveLength(1);
    expect(store.tagRows.DIARY).toHaveLength(0);
    expect(host.querySelector("#journal_tag_header button[data-tag-retry='DIARY']")).toBeNull();
    expect(host.textContent).toContain("FIXTURE_ROW_2024");
  });

  it("같은 연도 태그 실패는 직전 행을 유지하고 인증 만료는 대기 중인 행까지 비운다", async () => {
    mount(); await flush();
    const day = defer();
    const diary = defer();
    const tagPath = url(FIXTURE_OLD_YEAR, "/tags");
    const fallback = get.getMockImplementation()!;
    get.mockImplementation((path, config) => path === tagPath
      ? (config?.params?.type === "DAY" ? day.promise : diary.promise) : fallback(path, config));
    const pending = store.fetchTagRows(FIXTURE_OLD_YEAR, "DIARY");
    day.reject(FIXTURE_ERROR); await flush();
    expect(store.tagRows.DAY).toHaveLength(1);
    expect(host.querySelector("#journal_tag_header button[data-tag-retry='DAY']")).not.toBeNull();
    diary.reject(new AuthExpiredError()); await pending;
    expect(store.tagRows.DAY).toHaveLength(0);
    expect(store.tagRows.DIARY).toHaveLength(0);
    expect(host.querySelector("#journal_tag_header button[data-tag-retry]")).toBeNull();
  });

  it("바뀐 필터의 실패에서는 이전 글을 숨기고 실패한 조건의 목록만 다시 조회한다", async () => {
    mount(); await flush();
    const entryPath = url(FIXTURE_OLD_YEAR, "/diaries");
    const failing = wait(entryPath);
    const toggle = host.querySelector<HTMLInputElement>("#toggleImprtc")!;
    toggle.click();
    failing.reject(FIXTURE_ERROR); await flush();
    expect(toggle.checked).toBe(false);
    expect(host.textContent).not.toContain("FIXTURE_ROW_2024");
    const retry = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "journal.annual.entries.retry")!;
    expect(retry).toBeDefined();
    get.mockClear();
    const empty = wait(entryPath);
    store.diaryKeyword = "FIXTURE_UNSUBMITTED";
    retry.click();
    empty.resolve({data: {rslt: true, rsltList: []}}); await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(entryPath, {params: {showImprtc: false, showRefrnc: store.showRefrnc}});
    expect(host.textContent).toContain("journal.annual.diary.empty");
    expect(host.textContent).not.toContain("journal.annual.entries.load.failure");
  });

  it("빨리 바꾼 필터에서 이전 성공이 최신 실패와 재시도 조건을 바꾸지 않는다", async () => {
    mount(); await flush();
    const entryPath = url(FIXTURE_OLD_YEAR, "/diaries");
    const late = wait(entryPath);
    host.querySelector<HTMLInputElement>("#toggleImprtc")!.click();
    const current = wait(entryPath);
    host.querySelector<HTMLInputElement>("#toggleRefrnc")!.click();
    current.reject(FIXTURE_ERROR); await flush();
    late.resolve(rows(FIXTURE_NEW_YEAR)); await flush();
    expect(host.textContent).toContain("journal.annual.entries.load.failure");
    expect(host.textContent).not.toMatch(/FIXTURE_ROW_202[45]/);
    get.mockClear();
    const retry = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "journal.annual.entries.retry")!;
    retry.click(); await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[1]?.params).toMatchObject({showImprtc: false, showRefrnc: store.showRefrnc});
  });

  it("같은 조건의 목록 실패는 직전 정상 목록을 보존하고 리뷰 후 상세가 갱신된다", async () => {
    mount(); await flush();
    const failing = wait(url(FIXTURE_OLD_YEAR, "/diaries"));
    const pending = store.applyEntryFilters(FIXTURE_OLD_YEAR);
    failing.reject(FIXTURE_ERROR); await pending;
    expect(store.diaryEntries[0]?.stdrdDt).toBe("2024-01-01");
    expect(store.entriesError).toBe("journal.annual.entries.load.failure");
    vi.mocked(axios.delete).mockResolvedValue({data: {rslt: true}});
    const refreshed = wait(url(FIXTURE_OLD_YEAR));
    await store.deleteReview(FIXTURE_ENTRY_ID, FIXTURE_OLD_YEAR);
    refreshed.resolve({data: {rslt: true, rsltObj: {id: 91, yy: FIXTURE_OLD_YEAR, title: "FIXTURE_REVIEW_RELOAD"}}});
    await flush();
    expect(axios.delete).toHaveBeenCalledWith("/api/journal/annual/review/72");
    expect(get).toHaveBeenCalledWith(url(FIXTURE_OLD_YEAR));
    expect(store.detailLoading).toBe(false);
    expect(store.annualDetail?.title).toBe("FIXTURE_REVIEW_RELOAD");
    expect(host.textContent).toContain("FIXTURE_REVIEW_RELOAD");
    expect(store.diaryEntries[0]?.stdrdDt).toBe("2024-01-01");
  });
});
