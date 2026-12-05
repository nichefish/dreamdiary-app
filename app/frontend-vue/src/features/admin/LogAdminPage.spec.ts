/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import axios from "axios";
import LogAdminPage from "./LogAdminPage.vue";
import { useLogAdminStore } from "./stores/logAdmin";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalAlert } from "@/shared/utils/swal";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn() }));

const FIXTURE_NEW = "FIXTURE_NEW";
const FIXTURE_OLD = "FIXTURE_OLD";
const FIXTURE_LIST_ERROR = "FIXTURE_LIST_ERROR";
const FIXTURE_STATS_ERROR = "FIXTURE_STATS_ERROR";
const FIXTURE_DETAIL_A = "FIXTURE_DETAIL_A";
const FIXTURE_DETAIL_B = "FIXTURE_DETAIL_B";
const FIXTURE_DETAIL_ERROR = "FIXTURE_DETAIL_ERROR";
function detailResult(id: number, traceId: string) {
  return { data: { rslt: true, rsltObj: { id, traceId, content: traceId } } };
}

function listResult(label: string, number = 0, size = 10, totalPages = 5) {
  return { data: { rslt: true, rsltObj: {
    content: label ? [{ id: 501, traceId: label, requestUri: "/fixture/" + label, success: true }] : [],
    number, size, totalPages, totalElements: label ? size * totalPages : 0,
  } } };
}

function statsResult(label: string) {
  return { data: { rslt: true, rsltObj: { userList: label ? [{ userNm: label, actvtyCnt: 5 }] : [], anonymousList: [] } } };
}

type Payload = ReturnType<typeof listResult> | ReturnType<typeof statsResult> | ReturnType<typeof detailResult> | { data: { rslt: false; message: string } };
function deferred() {
  let resolve!: (value: Payload) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Payload>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function render() { await new Promise((done) => setTimeout(done, 0)); await nextTick(); }

describe("관리자 로그 목록과 통계 요청", () => {
  let app: App;
  let el: HTMLDivElement;
  let router: Router;
  let store: ReturnType<typeof useLogAdminStore>;
  const list: Array<{ params: Record<string, unknown>; result: ReturnType<typeof deferred> }> = [];
  const stats: typeof list = [];
  const detail: string[] = [];
  const visible = () => el.textContent ?? "";
  const warning = () => el.querySelector(".alert-warning")?.textContent?.trim();
  const loading = () => el.querySelector(".log-admin-loading") !== null;
  const size = () => el.querySelector<HTMLSelectElement>(".log-admin-page-size")!;
  const refresh = () => el.querySelector<HTMLElement>(".log-admin-listbar .bi-arrow-clockwise")!.parentElement!.click();
  const tab = async (target: "list" | "stats") => {
    const name = target === "list" ? "log-list" : "log-stats-user";
    const path = target === "list" ? "/admin/log" : "/admin/log/stats-user";
    el.querySelector<HTMLAnchorElement>('.log-admin-toolbar a[href="' + path + '"]')!.click();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe(name)); await render();
  };

  beforeEach(async () => {
    list.length = stats.length = detail.length = 0;
    vi.mocked(assertAuthenticatedBeforeModal).mockReset().mockResolvedValue(true);
    vi.mocked(swalAlert).mockClear();
    vi.mocked(axios.get).mockClear().mockImplementation(async (url, config) => {
      if (url === "/api/logs/501") {
        detail.push(url);
        return { data: { rslt: true, rsltObj: { id: 501, traceId: FIXTURE_NEW, content: "FIXTURE_DETAIL" } } };
      }
      const result = deferred();
      if (url === "/api/logs") list.push({ params: config?.params, result });
      else if (url === "/api/logs/stats-user") stats.push({ params: config?.params, result });
      else throw new Error("Unexpected endpoint: " + url);
      return result.promise;
    });
    router = createRouter({ history: createMemoryHistory(), routes: [
      { path: "/admin/log", name: "log-list", component: LogAdminPage },
      { path: "/admin/log/stats-user", name: "log-stats-user", component: LogAdminPage },
    ] });
    await router.push({ name: "log-list" });
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(RouterView) });
    const pinia = createPinia();
    app.use(pinia); app.use(router); app.mount(el);
    store = useLogAdminStore(pinia);
    await render();
  });

  afterEach(() => { app.unmount(); el.remove(); });

  async function prepareDetailButtons(a: ReturnType<typeof deferred>, b: ReturnType<typeof deferred>) {
    const currentList = listResult(FIXTURE_NEW);
    currentList.data.rsltObj.content.push({ id: 502, traceId: FIXTURE_OLD, requestUri: "/fixture/502", success: true });
    list[0].result.resolve(currentList); await render();
    vi.mocked(axios.get).mockImplementation(async (url) => {
      if (url === "/api/logs/501") return a.promise;
      if (url === "/api/logs/502") return b.promise;
      throw new Error("Unexpected endpoint: " + url);
    });
    return Array.from(el.querySelectorAll<HTMLButtonElement>("tbody tr td:last-child button"));
  }

  it("A 상세를 닫은 뒤 B 응답이 먼저 오면 A의 늦은 성공은 B를 덮지 않는다", async () => {
    const a = deferred(), b = deferred();
    const [first, second] = await prepareDetailButtons(a, b);
    first.click(); await render();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .btn-close')!.click();
    second.click(); await render();
    b.resolve(detailResult(502, FIXTURE_DETAIL_B)); await render();
    a.resolve(detailResult(501, FIXTURE_DETAIL_A)); await render();
    expect(el.querySelector('[role="dialog"]')?.textContent).toContain(FIXTURE_DETAIL_B);
    expect(store.detail?.id).toBe(502);
  });

  it("A의 늦은 실패는 B의 로딩과 알림을 바꾸지 않고 B의 실제 실패는 알려준다", async () => {
    const a = deferred(), b = deferred();
    const [first, second] = await prepareDetailButtons(a, b);
    first.click(); await render();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .btn-close')!.click();
    second.click(); await render();
    a.reject(new Error(FIXTURE_DETAIL_A)); await render();
    expect(store.detailLoading).toBe(true);
    expect(swalAlert).not.toHaveBeenCalled();
    b.reject(new Error(FIXTURE_DETAIL_ERROR)); await render();
    expect(swalAlert).toHaveBeenCalledTimes(1);
    expect(swalAlert).toHaveBeenCalledWith(FIXTURE_DETAIL_ERROR);
    expect(store.detailLoading).toBe(false);
  });

  it("먼저 누른 A의 인증이 나중에 끝나도 B 상세만 조회한다", async () => {
    let authA!: (value: boolean) => void;
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => new Promise<boolean>(resolve => { authA = resolve; }));
    const a = deferred(), b = deferred();
    const [first, second] = await prepareDetailButtons(a, b);
    first.click(); second.click(); await render();
    b.resolve(detailResult(502, FIXTURE_DETAIL_B)); await render();
    authA(true); await render();
    expect(axios.get).not.toHaveBeenCalledWith("/api/logs/501");
    expect(store.detail?.id).toBe(502);
  });

  it("같은 행을 다시 열어도 이전 응답은 무시하고 통계로 가면 상세를 닫는다", async () => {
    const a = deferred(), b = deferred();
    const [first] = await prepareDetailButtons(a, b);
    vi.mocked(axios.get).mockImplementationOnce(() => a.promise).mockImplementationOnce(() => b.promise);
    first.click(); await render();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .btn-close')!.click();
    first.click(); await render();
    a.resolve(detailResult(501, FIXTURE_DETAIL_A)); await render();
    expect(store.detail).toBeNull();
    expect(store.detailLoading).toBe(true);
    vi.mocked(axios.get).mockImplementationOnce(() => Promise.resolve(statsResult("")));
    await tab("stats");
    b.resolve(detailResult(501, FIXTURE_DETAIL_B)); await render();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(store.detail).toBeNull();
  });

  it("이전 페이지 응답은 최신 크기·페이지·행·Trace를 바꾸지 않는다", async () => {
    list[0].result.resolve(listResult(FIXTURE_OLD)); await render();
    Array.from(el.querySelectorAll<HTMLButtonElement>(".pagination .page-link")).find((b) => b.textContent?.trim() === "3")!.click();
    size().value = "25";
    size().dispatchEvent(new Event("change", { bubbles: true }));
    expect(list.map((r) => r.params)).toEqual([{ page: 0, size: 10 }, { page: 2, size: 10 }, { page: 0, size: 25 }]);
    list[2].result.resolve(listResult(FIXTURE_NEW, 0, 25, 2)); await render();
    list[1].result.resolve(listResult(FIXTURE_OLD, 2, 10)); await render();
    expect(store.pageSize).toBe(25);
    expect(el.querySelector(".pagination .active")?.textContent?.trim()).toBe("1");
    expect(el.querySelector(".log-admin-metric strong")?.textContent).toBe("50");
    expect(el.querySelector(".log-admin-row-active")?.textContent).toContain("/fixture/" + FIXTURE_NEW);
    expect(el.querySelector(".log-admin-flow-head strong")?.textContent).toBe(FIXTURE_NEW);
    expect(visible()).not.toContain(FIXTURE_OLD);
    el.querySelector<HTMLButtonElement>(".log-admin-row-active td:last-child button")!.click();
    await render();
    expect(detail).toEqual(["/api/logs/501"]);
    expect(el.querySelector('[role="dialog"]')?.textContent).toContain(FIXTURE_NEW);
  });

  it("목록 실패가 통계 로딩과 결과를 가리지 않으며 목록으로 돌아오면 이전 성공 데이터를 유지한다", async () => {
    list[0].result.resolve(listResult(FIXTURE_NEW)); await render();
    refresh(); await tab("stats");
    expect(stats).toHaveLength(1);
    list[1].result.reject(new Error(FIXTURE_LIST_ERROR)); await render();
    expect(warning()).toBeUndefined();
    expect(loading()).toBe(true);
    expect(visible()).not.toContain("log.user-stats.empty");
    stats[0].result.resolve(statsResult("FIXTURE_STATS")); await render();
    expect(visible()).toContain("FIXTURE_STATS");
    expect(loading()).toBe(false);
    expect(warning()).toBeUndefined();
    await tab("list");
    expect(list).toHaveLength(2);
    expect(warning()).toBe(FIXTURE_LIST_ERROR);
    expect(visible()).toContain(FIXTURE_NEW);
    expect(visible()).not.toContain("log.list.empty");
    refresh();
    list[2].result.resolve(listResult("", 0, 10, 0)); await render();
    expect(warning()).toBeUndefined();
    expect(visible()).toContain("log.list.empty");
  });

  it("통계의 늦은 실패는 현재 목록을 가리지 않고 최신 통계의 정상 빈값과 실패를 구분한다", async () => {
    list[0].result.resolve(listResult(FIXTURE_NEW)); await render();
    await tab("stats"); await tab("list");
    expect(list).toHaveLength(1);
    expect(loading()).toBe(false);
    stats[0].result.reject(new Error(FIXTURE_STATS_ERROR)); await render();
    expect(warning()).toBeUndefined();
    expect(visible()).toContain(FIXTURE_NEW);
    await tab("stats");
    stats[1].result.resolve(statsResult("FIXTURE_STATS")); await render();
    await tab("list"); await tab("stats");
    stats[2].result.resolve({ data: { rslt: false, message: FIXTURE_STATS_ERROR } }); await render();
    expect(warning()).toBe(FIXTURE_STATS_ERROR);
    expect(visible()).toContain("FIXTURE_STATS");
    await tab("list"); await tab("stats");
    stats[3].result.resolve(statsResult("")); await render();
    expect(warning()).toBeUndefined();
    expect(visible()).toContain("log.user-stats.empty");
    expect(list).toHaveLength(1);
  });

  it("다시 연 통계에서 이전 통계 성공과 실패를 무시한다", async () => {
    list[0].result.resolve(listResult(FIXTURE_NEW)); await render();
    await tab("stats"); await tab("list"); await tab("stats"); await tab("list"); await tab("stats");
    expect(stats).toHaveLength(3);
    stats[2].result.resolve(statsResult("FIXTURE_STATS_LATEST")); await render();
    stats[0].result.resolve(statsResult("FIXTURE_STATS_OBSOLETE"));
    stats[1].result.reject(new Error("FIXTURE_STATS_OBSOLETE_ERROR")); await render();
    expect(visible()).toContain("FIXTURE_STATS_LATEST");
    expect(visible()).not.toContain("FIXTURE_STATS_OBSOLETE");
    expect(warning()).toBeUndefined();
  });
});
