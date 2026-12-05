/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import axios from "axios";
import { useBoardPostStore } from "./stores/boardPost";
import BoardPostList from "./BoardPostList.vue";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/ui/tag/TagCloud.vue", () => ({ default: { render: () => null } }));
vi.mock("@/shared/ui/tag/TagContextMenu.vue", () => ({ default: { render: () => null } }));
vi.mock("@/features/attachable/TagProfileModal.vue", () => ({ default: { render: () => null } }));
vi.mock("@/features/attachable/stores/commentModal", () => ({ useCommentModalStore: () => ({}) }));
vi.mock("@/features/attachable/composables/useTagProfileAction", () => ({ useTagProfileAction: () => ({}) }));
vi.mock("@/shared/utils/metronicReinit", () => ({
  isMetronicMenuEventTarget: () => false, reinitMetronicAfterDom: vi.fn(),
}));

function page(title: string, id: number, number: number, totalPages: number) {
  return { data: { rslt: true, rsltObj: {
    content: title ? [{ id, title }] : [], number, totalPages, totalElements: title ? totalPages * 10 : 0,
  } } };
}

type ListResponse = ReturnType<typeof page> | { data: { rslt: false; message: string } };
function deferred() {
  let resolve!: (value: ListResponse) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<ListResponse>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function render() { await new Promise((done) => setTimeout(done, 0)); await nextTick(); }

describe("게시판 목록의 최신 요청", () => {
  let app: App;
  let router: Router;
  let el: HTMLDivElement;
  let store: ReturnType<typeof useBoardPostStore>;
  const reads: Array<{ key: string; targetPage: number; keyword?: string; result: ReturnType<typeof deferred> }> = [];
  const rows = () => el.querySelector("tbody")?.textContent ?? "";
  const loading = () => Boolean(el.querySelector(".post [role=status]"));
  const go = async (boardKey: string) => { await router.push({ name: "board-list", params: { boardKey } }); await render(); };
  function search(keyword: string) {
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = keyword;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  beforeEach(async () => {
    reads.length = 0;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      if (url !== "/api/board/posts") return { data: { rslt: true, rsltList: [] } };
      const result = deferred();
      reads.push({ key: config?.params.contentType, targetPage: config?.params.page, keyword: config?.params.searchKeyword, result });
      return result.promise;
    });
    const pinia = createPinia(); store = useBoardPostStore(pinia);
    router = createRouter({ history: createMemoryHistory(), routes: [
      { path: "/boards/:boardKey", name: "board-list", component: BoardPostList },
      { path: "/boards/:boardKey/posts/:id", name: "board-post-detail", component: { render: () => h("div") } },
    ] });
    await router.push({ name: "board-list", params: { boardKey: "FIXTURE_A" } });
    el = document.createElement("div");
    app = createApp({ render: () => h(RouterView) });
    app.use(pinia); app.use(router); app.mount(el);
    await render();
  });

  afterEach(() => { app.unmount(); });

  it("A→B→A에서 처음 A가 늦게 돌아와도 새 A의 행·페이지를 보존한다", async () => {
    await go("FIXTURE_B");
    await go("FIXTURE_A");
    expect(reads.map((r) => [r.key, r.targetPage])).toEqual([["FIXTURE_A", 0], ["FIXTURE_B", 0], ["FIXTURE_A", 0]]);
    reads[2].result.resolve(page("최신 A의 가상 게시물", 3, 0, 2)); await render();
    reads[1].result.resolve(page("이전 B의 가상 게시물", 2, 1, 6));
    reads[0].result.resolve(page("이전 A의 가상 게시물", 1, 3, 9)); await render();
    expect(rows()).toContain("최신 A의 가상 게시물");
    expect(store.currentPage).toBe(0);
    expect(store.totalPages).toBe(2);
    expect(store.totalElements).toBe(20);
    expect(el.querySelectorAll(".post .card-footer button")).toHaveLength(2);
  });

  it.each(["실패", "성공"])("이전 페이지의 %s 응답이 현재 키워드 조회의 로딩을 끄지 않는다", async (outcome) => {
    reads[0].result.resolve(page("첫 가상 게시물", 1, 0, 3)); await render();
    el.querySelectorAll<HTMLButtonElement>(".post .card-footer button")[1].click();
    search("합성 키워드"); await render();
    expect(reads.map((r) => [r.targetPage, r.keyword])).toEqual([[0, undefined], [1, undefined], [0, "합성 키워드"]]);
    if (outcome === "실패") reads[1].result.reject(new Error("합성 이전 페이지 오류"));
    else reads[1].result.resolve(page("오래된 페이지", 2, 1, 7));
    await render();
    expect(loading()).toBe(true);
    expect(store.error).toBeNull();
    expect(store.currentPage).toBe(0);
    expect(store.totalPages).toBe(3);
    reads[2].result.resolve(page("", 0, 0, 0)); await render();
    expect(loading()).toBe(false);
    expect(rows()).toContain("board.post.list.empty");
  });

  it("같은 게시판의 상세 왕복은 페이지를 유지하며 현재 실패를 기존 문구로 표시한다", async () => {
    reads[0].result.resolve(page("첫 페이지", 1, 0, 3)); await render();
    el.querySelectorAll<HTMLButtonElement>(".post .card-footer button")[1].click();
    reads[1].result.resolve(page("둘째 페이지", 2, 1, 3)); await render();
    el.querySelector<HTMLElement>("tbody tr.cursor-pointer")!.click(); await render();
    expect(router.currentRoute.value.name).toBe("board-post-detail");
    await go("FIXTURE_A");
    expect(reads.map((r) => r.targetPage)).toEqual([0, 1, 1]);
    reads[2].result.resolve({ data: { rslt: false, message: "합성 현재 오류" } }); await render();
    expect(loading()).toBe(false);
    expect(rows()).toContain("합성 현재 오류");
    expect(store.currentPage).toBe(1);
    expect(store.postList[0]?.title).toBe("둘째 페이지");
  });
});
