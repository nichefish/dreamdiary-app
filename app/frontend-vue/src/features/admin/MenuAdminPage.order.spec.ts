/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAlert } from "@/shared/utils/swal";
import MenuAdminPage from "./MenuAdminPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ BASE_LOCALE: "ko", SUPPORTED_LOCALES: ["ko", "en"], useLocaleStore: () => ({ locale: "ko", t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn() }));
vi.mock("@metronic/core/plugins/keenthemes", () => ({ reinitializeComponents: vi.fn() }));
const FIXTURE_FIRST = "FIXTURE_FIRST_MENU";
const FIXTURE_SECOND = "FIXTURE_SECOND_MENU";
const FIXTURE_CHILD_A = "FIXTURE_FIRST_CHILD";
const FIXTURE_CHILD_B = "FIXTURE_SECOND_CHILD";
const FIXTURE_PUT_ERROR = "FIXTURE_PUT_FAILED";
const FIXTURE_GET_ERROR = "FIXTURE_GET_FAILED";
const node = (id: number, menuName: string, parentMenuId?: number) => ({ id, menuName, parentMenuId, menuType: parentMenuId ? "SUB" : "MAIN" });
const first = () => ({ ...node(11, FIXTURE_FIRST), subMenuList: [node(111, FIXTURE_CHILD_A, 11), node(112, FIXTURE_CHILD_B, 11)] });
const second = () => node(12, FIXTURE_SECOND);
const rows = () => [first(), second()];
const envelope = (list = rows()) => ({ data: { rslt: true, rsltList: list } });
let app: App;
let el: HTMLDivElement;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(axios.get).mockResolvedValue(envelope());
  el = document.createElement("div"); document.body.append(el);
  app = createApp(MenuAdminPage).use(createPinia()); app.directive("tooltip", {}); app.component("RouterLink", { template: "<a><slot /></a>" }); app.mount(el);
  await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_CHILD_B));
});
afterEach(() => { app.unmount(); el.remove(); });
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }
function target(name: string) {
  return Array.from(el.querySelectorAll<HTMLElement>(".menu-admin-node-name > span")).find(el => el.textContent === name)!.closest<HTMLElement>(".menu-admin-node")!;
}
function drag(from: string, to: string) {
  target(from).querySelector(".menu-admin-node-icon")!.dispatchEvent(new Event("dragstart", { bubbles: true, cancelable: true }));
  target(to).dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
}
it.each(["main", "child"])("저장 실패 뒤 복구 조회도 실패하면 확인된 순서를 유지하고 조회만 재시도한다 (%s)", async (mode) => {
  const [a, b] = mode === "main" ? [FIXTURE_FIRST, FIXTURE_SECOND] : [FIXTURE_CHILD_A, FIXTURE_CHILD_B];
  vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_PUT_ERROR } });
  vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_GET_ERROR } });
  drag(a, b);
  await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_GET_ERROR));
  expect(el.textContent!.indexOf(a)).toBeLessThan(el.textContent!.indexOf(b));
  expect(swalAlert).toHaveBeenCalledWith(FIXTURE_PUT_ERROR);
  const retry = Array.from(el.querySelectorAll<HTMLButtonElement>(".alert-warning button"))[0]!;
  retry.click(); await render();
  expect(axios.put).toHaveBeenCalledTimes(1);
  expect(axios.get).toHaveBeenCalledTimes(3);
  expect(el.textContent).not.toContain(FIXTURE_GET_ERROR);
});
it.each(["main", "child"])("저장 성공 뒤 조회 실패는 저장한 순서를 취소하거나 다시 쓰지 않는다 (%s)", async (mode) => {
  const [a, b] = mode === "main" ? [FIXTURE_FIRST, FIXTURE_SECOND] : [FIXTURE_CHILD_A, FIXTURE_CHILD_B];
  vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: true } });
  vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_GET_ERROR } });
  drag(a, b);
  await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_GET_ERROR));
  expect(el.textContent!.indexOf(b)).toBeLessThan(el.textContent!.indexOf(a));
  expect(swalAlert).toHaveBeenCalledWith("common.result.sort-order-saved");
  expect(axios.put).toHaveBeenCalledTimes(1);
});
