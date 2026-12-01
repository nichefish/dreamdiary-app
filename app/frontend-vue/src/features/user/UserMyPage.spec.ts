/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import axios from "axios";
import { createPinia } from "pinia";
import { createApp, type App, nextTick } from "vue";
import { swalAlert, swalConfirm } from "@/shared/utils/swal";
import { useAuthStore } from "@/shared/auth/stores/auth";
import UserMyPage from "./UserMyPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn() }));
const verifyAuth = vi.fn();
const get = vi.mocked(axios.get);
const post = vi.mocked(axios.post);
const confirm = vi.mocked(swalConfirm);
const before = {data: {rslt: true, rsltObj: {username: "FIXTURE_USER", profileImageUrl: "/fixture-old.png"}}};
const after = {data: {rslt: true, rsltObj: {username: "FIXTURE_USER", profileImageUrl: "/fixture-new.png"}}};
let view: HTMLElement;
let app: App;
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); };

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(useAuthStore).mockReturnValue({ isAuthenticated: true, verifyAuth } as unknown as ReturnType<typeof useAuthStore>);
  get.mockResolvedValue(before);
  post.mockResolvedValue({ data: { rslt: true } });
  confirm.mockResolvedValue(true);
  verifyAuth.mockResolvedValue(undefined);
  view = document.createElement("div");
  app = createApp(UserMyPage).use(createPinia());
  app.component("router-link", { render: () => null });
  app.component("router-view", { render: () => null });
  app.mount(view);
  await flush();
});
afterEach(() => app.unmount());

function click(kind: "change" | "delete") {
  if (kind === "delete") view.querySelector<HTMLButtonElement>(".user-my-avatar__remove")!.click();
  else {
    const input = view.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["FIXTURE_IMAGE"], "fixture.png", {type: "image/png"})], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

it.each([["change", "page"], ["delete", "header"]] as const)("이미지 %s 성공과 %s 갱신 실패를 구분한다", async (kind, layer) => {
  if (layer === "page") get.mockRejectedValueOnce(new Error("FIXTURE_PAGE_FAILURE"));
  else verifyAuth.mockRejectedValueOnce(new Error("FIXTURE_HEADER_FAILURE"));
  click(kind); await flush();
  expect(post).toHaveBeenCalledTimes(1);
  expect(view.querySelector("[role=alert]")?.textContent).toContain(`user.my.profile-image.${kind}.refresh.failure`);
  expect(swalAlert).not.toHaveBeenCalled();
  get.mockResolvedValueOnce(after);
  view.querySelector<HTMLButtonElement>("[role=alert] button")!.click();
  await flush();
  expect(post).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(3);
  expect(verifyAuth).toHaveBeenCalledTimes(2);
  expect(view.querySelector(".user-my-avatar img")?.getAttribute("src")).toBe("/fixture-new.png");
  expect(view.querySelector("[role=alert]")).toBeNull();
});

it("쓰기 실패나 취소는 재조회하지 않고 정상 성공은 기존 안내를 남긴다", async () => {
  post.mockRejectedValueOnce(new Error("FIXTURE_MUTATION_FAILURE"));
  click("delete"); await flush();
  expect(swalAlert).toHaveBeenCalledWith("FIXTURE_MUTATION_FAILURE");
  expect(get).toHaveBeenCalledTimes(1);
  expect(verifyAuth).not.toHaveBeenCalled();
  confirm.mockResolvedValueOnce(false);
  click("delete"); await flush();
  expect(post).toHaveBeenCalledTimes(1);
  click("delete"); await flush();
  expect(swalAlert).toHaveBeenCalledWith("user.my.profile-image.delete.success");
  expect(view.querySelector("[role=alert]")).toBeNull();
});
