// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import type { MenuMode } from "@/shared/menu/stores/menu";
import Navbar from "@/app/layouts/default/components/header/Navbar.vue";

const { setMenuMode } = vi.hoisted(() => ({ setMenuMode: vi.fn<[MenuMode], Promise<void>>() }));
vi.mock("@metronic/core/helpers/assets", () => ({ getAssetPath: (path: string) => path }));
vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: () => ({ canUseMngrMenuMode: () => true }) }));
vi.mock("@/shared/menu/stores/menu", () => ({ useMenuStore: () => ({ mode: "USER", setMenuMode }) }));
vi.mock("@/shared/theme/stores/theme", () => ({ useThemeStore: () => ({ mode: "light" }) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ locale: "ko", t: (key: string) => key }) }));
vi.mock("@/app/layouts/default/components/menus/UserAccountMenu.vue", () => ({ default: { render: () => null } }));

const fixtureView = defineComponent({ render: () => null });
const router = createRouter({
  history: createMemoryHistory(),
  routes: ["/my", "/admin", "/journal/day/home"].map((path) => ({ path, component: fixtureView })),
});
let cleanup: (() => void) | undefined;

/** 실제 헤더 옵션의 변경 이벤트를 보내고 연결된 메뉴 조회의 완료를 제어한다. */
function choose(select: HTMLSelectElement, mode: MenuMode): () => void {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  setMenuMode.mockReturnValueOnce(pending);
  select.value = mode;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return finish;
}

async function mountNavbar() {
  await router.push("/my");
  const push = vi.spyOn(router, "push");
  const app = createApp({ render: () => h(Navbar) });
  app.use(router);
  app.component("KTIcon", fixtureView);
  app.directive("tooltip", {});
  const root = document.createElement("div");
  app.mount(root);
  cleanup = () => { app.unmount(); push.mockRestore(); };
  return { root, select: root.querySelector("select")!, push };
}

describe("헤더 모드 전환 경로", () => {
  beforeEach(() => { setMenuMode.mockReset(); });
  afterEach(() => { cleanup?.(); cleanup = undefined; });

  it("does not render the demo notification bell", async () => {
    const { root } = await mountNavbar();
    expect(root.querySelector("#kt_menu_item_wow")).toBeNull();
    expect(root.querySelector("#kt_header_user_menu_toggle")).not.toBeNull();
    expect(root.querySelector("#kt_app_header_menu_toggle")).not.toBeNull();
    expect(root.querySelector("select")).not.toBeNull();
    expect(root.querySelector('[title="navbar.theme.switch-dark.tooltip"]')).not.toBeNull();
    expect(root.querySelector('[title="navbar.locale.switch-english.tooltip"]')).not.toBeNull();
  });

  it("does not render disconnected activities or chat controls", async () => {
    const { root } = await mountNavbar();
    expect(root.querySelector("#kt_activities_toggle")).toBeNull();
    expect(root.querySelector("#kt_drawer_chat_toggle")).toBeNull();
    expect(root.querySelector(".animation-blink")).toBeNull();
  });

  it.each([true, false])("선택이 겹치면 요청 완료 순서와 무관하게 마지막 경로만 연다 (%s)", async (latestFirst) => {
    const { select, push } = await mountNavbar();
    const a = choose(select, "MNGR");
    const b = choose(select, "USER");
    if (latestFirst) {
      b();
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/journal/day/home"));
      a();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } else {
      a();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(push).not.toHaveBeenCalled();
      b();
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/journal/day/home"));
    }
    expect(push.mock.calls).toEqual([["/journal/day/home"]]);
    expect(setMenuMode.mock.calls).toEqual([["MNGR"], ["USER"]]);
  });

  it("같은 모드가 다시 선택되어도 이전 선택의 완료를 무시한다", async () => {
    const { select, push } = await mountNavbar();
    const a = choose(select, "MNGR");
    const b = choose(select, "USER");
    const c = choose(select, "MNGR");
    a();
    b();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(push).not.toHaveBeenCalled();
    c();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/admin"));
    expect(push.mock.calls).toEqual([["/admin"]]);
  });

  it.each([["MNGR", "/admin"], ["USER", "/journal/day/home"]] as const)(
    "단일 %s 선택은 기존 목적지를 사용한다", async (mode, path) => {
      const { select, push } = await mountNavbar();
      choose(select, mode)();
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(path));
      expect(push.mock.calls).toEqual([[path]]);
    },
  );
});
