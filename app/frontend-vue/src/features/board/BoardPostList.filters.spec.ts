/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import axios from "axios";
import BoardPostList from "./BoardPostList.vue";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/features/attachable/TagProfileModal.vue", async () => {
  const { defineComponent, h } = await import("vue");
  return { default: defineComponent({
    emits: ["success"],
    setup(_props, { emit }) {
      return () => h("button", { class: "fixture-profile-saved", onClick: () => emit("success") });
    },
  }) };
});
vi.mock("@/features/attachable/stores/commentModal", () => ({ useCommentModalStore: () => ({}) }));
vi.mock("@/features/attachable/composables/useTagProfileAction", () => ({
  useTagProfileAction: () => ({ tagProfileAction: () => ({ label: "fixture.profile", run: vi.fn() }) }),
}));
vi.mock("@/shared/utils/metronicReinit", () => ({
  isMetronicMenuEventTarget: () => false, reinitMetronicAfterDom: vi.fn(),
}));

const FIXTURE_A = "FIXTURE_A";
const FIXTURE_B = "FIXTURE_B";
function deferred() {
  type Response = { data: { rsltList: Array<{ id: number; name: string }> } };
  let resolve!: (value: Response) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Response>((done, fail) => { resolve = done; reject = fail; });
  return { promise, reject, reply: (...rsltList: Array<{ id: number; name: string }>) => resolve({ data: { rsltList } }) };
}
async function render() { await new Promise((done) => setTimeout(done, 0)); await nextTick(); }

describe("게시판 태그와 말머리의 현재 조회", () => {
  let app: App;
  let el: HTMLDivElement;
  let router: ReturnType<typeof createRouter>;
  const tags: Array<{ key: string; response: ReturnType<typeof deferred> }> = [];
  const prefixes: typeof tags = [];
  const list: Array<Record<string, unknown>> = [];
  const go = async (boardKey: string) => {
    await router.push({ name: "board-post-list", params: { boardKey } }); await render();
  };
  const tag = () => el.querySelector<HTMLButtonElement>('[title="journal.tag-cloud.menu.tooltip"]');
  const select = () => el.querySelector<HTMLSelectElement>("form select");
  const prefix = () => select()?.options[1]?.textContent?.trim();

  beforeEach(async () => {
    tags.length = prefixes.length = list.length = 0;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      if (url === "/api/board/posts") {
        const params = config?.params;
        list.push(params);
        return { data: { rslt: true, rsltObj: {
          content: [{ id: 201, title: params.contentType + " row" }], number: 0, totalPages: 1, totalElements: 1,
        } } };
      }
      const response = deferred();
      const isTag = url === "/api/tags";
      (isTag ? tags : prefixes).push({
        key: isTag ? config?.params.contentType : decodeURIComponent(url.split("/")[3]),
        response,
      });
      return response.promise;
    });
    router = createRouter({ history: createMemoryHistory(), routes: [
      { path: "/board/:boardKey", name: "board-post-list", component: BoardPostList },
      { path: "/board/:boardKey/posts/:id", name: "board-post-detail", component: { render: () => null } },
    ] });
    await router.push({ name: "board-post-list", params: { boardKey: FIXTURE_A } });
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(RouterView) });
    app.use(createPinia()); app.use(router); app.mount(el);
    await render();
  });

  afterEach(() => { app.unmount(); el.remove(); });

  it.each(["success", "failure"])("게시판 전환 후 이전 %s 대신 현재 태그와 말머리로 검색한다", async (finish) => {
    await go(FIXTURE_B);
    expect(tags.map((r) => r.key)).toEqual([FIXTURE_A, FIXTURE_B]);
    expect(prefixes.map((r) => r.key)).toEqual([FIXTURE_A, FIXTURE_B]);
    tags[1].response.reply({ id: 22, name: "FIXTURE_TAG_B" });
    prefixes[1].response.reply({ id: 32, name: "FIXTURE_PREFIX_B" });
    await render();
    if (finish === "success") {
      tags[0].response.reply({ id: 21, name: "FIXTURE_TAG_A" });
      prefixes[0].response.reply({ id: 31, name: "FIXTURE_PREFIX_A" });
    } else {
      tags[0].response.reject(new Error("FIXTURE_STALE_TAG"));
      prefixes[0].response.reject(new Error("FIXTURE_STALE_PREFIX"));
    }
    await render();
    expect(tag()?.textContent).toContain("FIXTURE_TAG_B");
    expect(prefix()).toBe("FIXTURE_PREFIX_B");
    expect(el.textContent).not.toContain("load.failure");
    expect(el.querySelector("tbody")?.textContent).toContain(FIXTURE_B + " row");
    select()!.selectedIndex = 1;
    select()!.dispatchEvent(new Event("change", { bubbles: true }));
    tag()!.click(); await nextTick();
    document.querySelector<HTMLButtonElement>(".ctx-menu-btn--search")!.click();
    await render();
    expect(list[list.length - 1]).toMatchObject({ contentType: FIXTURE_B, prefixId: 32, tags: [22], page: 0 });
  });

  it("같은 게시판으로 돌아와도 첫 요청은 새 태그 로딩과 말머리 오류를 바꾸지 않는다", async () => {
    await go(FIXTURE_B); await go(FIXTURE_A);
    prefixes[2].response.reject(new Error("FIXTURE_CURRENT_PREFIX"));
    tags[0].response.reject(new Error("FIXTURE_STALE_TAG"));
    prefixes[0].response.reply({ id: 31, name: "FIXTURE_STALE_PREFIX" });
    tags[1].response.reply({ id: 20, name: "FIXTURE_STALE_TAG_B" });
    prefixes[1].response.reply({ id: 30, name: "FIXTURE_STALE_PREFIX_B" });
    await render();
    expect(el.textContent).toContain("common.loading");
    expect(el.textContent).toContain("board.post.prefix.load.failure");
    expect(select()).toBeNull();
    tags[2].response.reply(); await render();
    expect(tag()).toBeNull();
    expect(el.textContent).not.toContain("common.loading");
    expect(el.textContent).not.toContain("board.post.tag-cloud.load.failure");
  });

  it("같은 게시판 상세 왕복과 프로필 성공 뒤 태그와 말머리를 독립적으로 반영한다", async () => {
    tags[0].response.reply(); prefixes[0].response.reply(); await render();
    await router.push({ name: "board-post-detail", params: { boardKey: FIXTURE_A, id: 201 } });
    await render(); await go(FIXTURE_A);
    el.querySelector<HTMLButtonElement>(".fixture-profile-saved")!.click(); await render();
    expect(tags.map((r) => r.key)).toEqual([FIXTURE_A, FIXTURE_A, FIXTURE_A]);
    expect(prefixes.map((r) => r.key)).toEqual([FIXTURE_A, FIXTURE_A]);
    expect(list).toHaveLength(2);
    prefixes[1].response.reply({ id: 42, name: "FIXTURE_FRESH_PREFIX" });
    tags[2].response.reject(new Error("FIXTURE_CURRENT_TAG"));
    tags[1].response.reply({ id: 41, name: "FIXTURE_STALE_TAG" });
    await render();
    expect(prefix()).toBe("FIXTURE_FRESH_PREFIX");
    expect(tag()).toBeNull();
    expect(el.textContent).toContain("board.post.tag-cloud.load.failure");
  });
});
