/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import axios from "axios";
import { swalConfirm } from "@/shared/utils/swal";
import BoardPostLayout from "./BoardPostLayout.vue";
import BoardPostDetailPage from "./BoardPostDetailPage.vue";
import { useBoardPostStore } from "./stores/boardPost";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";

vi.mock("axios", () => ({ default: { get: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({
  assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalAlert: vi.fn(), swalConfirm: vi.fn(), swalFire: vi.fn(), swalRequestError: vi.fn(), swalAjaxResult: vi.fn(),
}));
vi.mock("./components/BoardPostViewToolbar.vue", () => ({ default: { template: "<div />" } }));
vi.mock("./modals/BoardPostRegistModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("./modals/BoardPostDetailModal.vue", async () => {
  const { default: actions } = await import("./components/BoardPostDetailActions.vue");
  return { default: { components: { actions }, template: '<div data-fixture-modal><actions /></div>' } };
});
vi.mock("@/features/attachable/CommentListModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/features/attachable/CommentRegistModal.vue", () => ({ default: { template: "<div />" } }));

const FIXTURE_BOARD = "FIXTURE_BOARD";
const FIXTURE_FIRST_ID = 11;
const FIXTURE_SECOND_ID = 12;
const FIXTURE_FIRST_TITLE = "첫 가상 게시물";
const FIXTURE_SECOND_TITLE = "다음 가상 게시물";
const FIXTURE_LIST_ROUTE = { name: "board-post-list", params: { boardKey: FIXTURE_BOARD } };
const FIXTURE_FIRST_ROUTE = { name: "board-post-detail", params: { boardKey: FIXTURE_BOARD, id: FIXTURE_FIRST_ID } };
const FIXTURE_SECOND_ROUTE = { name: "board-post-detail", params: { boardKey: FIXTURE_BOARD, id: FIXTURE_SECOND_ID } };

async function flushRoute() {
  for (let i = 0; i < 15; i++) await nextTick();
}

describe("게시판 라우트의 상세 화면 소유권", () => {
  let app: App;
  let el: HTMLDivElement;
  let router: Router;
  let store: ReturnType<typeof useBoardPostStore>;
  const get = vi.mocked(axios.get);
  const auth = vi.mocked(assertAuthenticatedBeforeModal);

  beforeEach(async () => {
    get.mockReset();
    auth.mockReset().mockResolvedValue(true);
    const pinia = createPinia();
    store = useBoardPostStore(pinia);
    router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: "/board/:boardKey",
        component: BoardPostLayout,
        children: [
          { path: "", name: "board-post-list", component: { template: "<div />" } },
          { path: ":id", name: "board-post-detail", component: BoardPostDetailPage },
        ],
      }, { path: "/other", component: { template: "<div />" } }, { path: "/", component: { template: "<div />" } }],
    });
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(RouterView) });
    app.use(pinia); app.use(router);
    await router.push(FIXTURE_LIST_ROUTE);
    await router.isReady();
    app.mount(el);
  });

  afterEach(() => { app.unmount(); el.remove(); });

  it("라우트가 바뀌면 대기 동안 이전 액션을 숨기고 현재 글만 표시·수정한다", async () => {
    get.mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_FIRST_ID, title: FIXTURE_FIRST_TITLE } } })
      .mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_SECOND_ID, title: FIXTURE_SECOND_TITLE } } });
    await router.push(FIXTURE_FIRST_ROUTE); await flushRoute();
    expect(el.textContent).toContain(FIXTURE_FIRST_TITLE);
    expect(el.querySelector('button[title="common.edit"]')).not.toBeNull();

    let finishAuth!: (allow: boolean) => void;
    auth.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishAuth = resolve; }));
    await router.push(FIXTURE_SECOND_ROUTE); await flushRoute();
    expect(el.textContent).not.toContain(FIXTURE_FIRST_TITLE);
    expect(el.querySelector('button[title="common.edit"]')).toBeNull();
    finishAuth(true); await flushRoute();

    expect(el.textContent).toContain(FIXTURE_SECOND_TITLE);
    expect(store.detailModel?.id).toBe(FIXTURE_SECOND_ID);
    const modify = vi.spyOn(store, "openModify").mockResolvedValue(undefined);
    el.querySelector<HTMLButtonElement>('.card-toolbar button[title="common.edit"]')!.click();
    expect(modify).toHaveBeenCalledWith(FIXTURE_SECOND_ID);
    modify.mockRestore();
  });

  it.each(["next-detail", "same-id-return", "original", "failure"])("삭제 성공은 삭제를 시작한 상세 방문에서만 목록으로 돌아간다 (%s)", async scenario => {
    const postResult = (id: number, title: string) => ({ data: { rslt: true, rsltObj: { id, title }, rsltList: [] } });
    get.mockImplementation(async (url: string) => url.endsWith("/" + FIXTURE_SECOND_ID)
      ? postResult(FIXTURE_SECOND_ID, FIXTURE_SECOND_TITLE)
      : postResult(FIXTURE_FIRST_ID, FIXTURE_FIRST_TITLE));
    vi.mocked(swalConfirm).mockResolvedValueOnce(true);
    const remove = vi.mocked(axios.delete);
    let finishDelete!: (value: any) => void;
    remove.mockReset().mockReturnValueOnce(new Promise(resolve => { finishDelete = resolve; }));
    await router.push(FIXTURE_FIRST_ROUTE);
    await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_FIRST_TITLE));
    el.querySelector<HTMLButtonElement>('.card-toolbar button[title="common.delete"]')!.click();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith("/api/board/posts/" + FIXTURE_FIRST_ID));
    if (scenario === "next-detail" || scenario === "same-id-return") {
      await router.push(FIXTURE_SECOND_ROUTE);
      await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_SECOND_TITLE));
    }
    if (scenario === "same-id-return") {
      await router.push(FIXTURE_FIRST_ROUTE);
      await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_FIRST_TITLE));
    }
    const visit = router.currentRoute.value;
    finishDelete({ data: { rslt: scenario !== "failure" } });
    if (scenario === "original") {
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("board-post-list"));
    } else {
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(router.currentRoute.value === visit).toBe(true);
    }
    if (scenario === "next-detail") expect(el.textContent).toContain(FIXTURE_SECOND_TITLE);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("빠른 보기에서 삭제하면 모달을 닫고 현재 목록 방문은 유지한다", async () => {
    get.mockResolvedValue({ data: { rslt: true, rsltObj: { id: FIXTURE_FIRST_ID }, rsltList: [] } });
    vi.mocked(swalConfirm).mockResolvedValueOnce(true);
    vi.mocked(axios.delete).mockReset().mockResolvedValueOnce({ data: { rslt: true } });
    await store.openDetail(FIXTURE_FIRST_ID);
    await flushRoute();
    const visit = router.currentRoute.value;
    el.querySelector<HTMLButtonElement>('[data-fixture-modal] button[title="common.delete"]')!.click();
    await vi.waitFor(() => expect(store.detailOpen).toBe(false));
    expect(router.currentRoute.value === visit).toBe(true);
    expect(axios.delete).toHaveBeenCalledWith("/api/board/posts/" + FIXTURE_FIRST_ID);
  });

  it.each(["list", "outside"])("이탈한 상세의 이전 인증은 새 화면을 열지 않는다 (%s)", async (destination) => {
    let finishAuth!: (allow: boolean) => void;
    auth.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishAuth = resolve; }));
    await router.push(FIXTURE_FIRST_ROUTE); await flushRoute();
    await router.push(destination === "list" ? FIXTURE_LIST_ROUTE : "/other");
    finishAuth(true); await flushRoute();
    expect(get).not.toHaveBeenCalled();
    expect(store.detailOpen).toBe(false);

    if (destination === "list") {
      get.mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_SECOND_ID } } });
      expect(await store.openDetail(FIXTURE_SECOND_ID)).toBe(true);
      await flushRoute();
      expect(router.currentRoute.value.name).toBe("board-post-list");
      expect(store.detailSurface).toBe("modal");
    } else {
      expect(router.currentRoute.value.path).toBe("/other");
    }
  });
});
