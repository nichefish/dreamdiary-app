/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAlert } from "@/shared/utils/swal";
import CodeAdminPage from "./CodeAdminPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ BASE_LOCALE: "ko", SUPPORTED_LOCALES: ["en", "ko"], useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn(), isMetronicMenuEventTarget: () => false }));
const FIXTURE_A = { id: 21, groupCode: "FIXTURE_GRP_A", groupName: "FIXTURE_NAME_A" };
const FIXTURE_B = { id: 22, groupCode: "FIXTURE_GRP_B", groupName: "FIXTURE_NAME_B" };
const FIXTURE_A_ITEM = { id: 29, code: "FIXTURE_ITEM_A", codeName: "FIXTURE_ITEM_NAME_A" };
const FIXTURE_B_ITEM = { id: 39, code: "FIXTURE_ITEM_B", codeName: "FIXTURE_ITEM_NAME_B" };
const FIXTURE_FAILURE = "FIXTURE_GROUP_FAILURE";
const envelope = (data: object) => ({ data: { rslt: true, ...data } });
function deferred() {
  let resolve!: (value: any) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<any>((ok, error) => { resolve = ok; reject = error; });
  return { promise, resolve, reject };
}
let app: App;
let el: HTMLDivElement;
let a: ReturnType<typeof deferred>;
let b: ReturnType<typeof deferred>;
let aItems: ReturnType<typeof deferred>;
const dialog = () => el.querySelector<HTMLElement>('[role="dialog"]');
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }
function row(name: string) { return Array.from(el.querySelectorAll<HTMLElement>("tr")).find(node => node.textContent?.includes(name))!; }
async function open(name: string) { row(name).click(); await render(); }
async function close() { dialog()!.querySelector<HTMLButtonElement>(".btn-close")!.click(); await render(); }
beforeEach(async () => {
  vi.clearAllMocks(); a = deferred(); b = deferred(); aItems = deferred();
  vi.mocked(axios.get).mockImplementation((url: string) => {
    if (url.endsWith("/group/21")) return a.promise;
    if (url.endsWith("/group/22")) return b.promise;
    if (url.endsWith("/items")) return aItems.promise;
    return Promise.resolve(envelope({ rsltObj: { content: [FIXTURE_A, FIXTURE_B], number: 0, size: 10, totalPages: 1, totalElements: 2 } }));
  });
  el = document.createElement("div"); document.body.append(el);
  app = createApp(CodeAdminPage).use(createPinia()); app.mount(el);
  await vi.waitFor(() => expect(row(FIXTURE_A.groupName)).toBeTruthy());
});
afterEach(() => { app.unmount(); el.remove(); });
it("이전 그룹의 별도 항목 목록이 새로운 그룹에 끼지 않는다", async () => {
  await open(FIXTURE_A.groupName);
  a.resolve(envelope({ rsltObj: FIXTURE_A })); await render();
  await close(); await open(FIXTURE_B.groupName);
  b.resolve(envelope({ rsltObj: { ...FIXTURE_B, codeItems: [FIXTURE_B_ITEM] } })); await render();
  aItems.resolve(envelope({ rsltList: [FIXTURE_A_ITEM] })); await render();
  expect(dialog()?.textContent).toContain(FIXTURE_B.groupName);
  expect(dialog()?.textContent).toContain(FIXTURE_B_ITEM.codeName);
  expect(dialog()?.textContent).not.toContain(FIXTURE_A_ITEM.codeName);
});
it("이전 상세 실패가 새 로딩을 끄거나 팝업을 띄우지 않는다", async () => {
  await open(FIXTURE_A.groupName); await close(); await open(FIXTURE_B.groupName);
  a.reject(new Error(FIXTURE_FAILURE)); await render();
  expect(dialog()?.querySelector(".code-admin-loading")).toBeTruthy();
  expect(swalAlert).not.toHaveBeenCalled();
  b.reject(new Error(FIXTURE_FAILURE)); await render();
  expect(swalAlert).toHaveBeenCalledTimes(1);
});
it("닫은 후 이전 상세 성공은 항목을 요청하거나 창을 다시 열지 않는다", async () => {
  await open(FIXTURE_A.groupName); await close();
  a.resolve(envelope({ rsltObj: FIXTURE_A })); await render();
  expect(dialog()).toBeNull();
  expect(vi.mocked(axios.get).mock.calls.some(([url]) => url === "/api/code/items")).toBe(false);
});
