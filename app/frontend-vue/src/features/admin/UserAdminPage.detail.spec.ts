/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAlert } from "@/shared/utils/swal";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import UserAdminPage from "./UserAdminPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalRequestError: vi.fn(), swalAjaxResult: vi.fn() }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn(), isMetronicMenuEventTarget: () => false }));
vi.mock("@/features/user/stores/userSignup", () => ({ useUserSignupStore: () => ({ pendingList: [], ensureApprovalList: vi.fn() }) }));
vi.mock("@/features/user/signup/UserSignupApprovalList.vue", () => ({ default: { template: "<div />" } }));
vi.mock("./components/UserAdminFormModal.vue", () => ({ default: { template: "<div />" } }));
const FIXTURE_A = { id: 31, username: "FIXTURE_ACCOUNT_A" };
const FIXTURE_B = { id: 32, username: "FIXTURE_ACCOUNT_B" };
const FIXTURE_FAILURE = "FIXTURE_ACCOUNT_FAILURE";
const envelope = (data: object) => ({ data: { rslt: true, ...data } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
let app: App;
let el: HTMLDivElement;
let a: ReturnType<typeof deferred<any>>;
let b: ReturnType<typeof deferred<any>>;
const dialog = () => el.querySelector<HTMLElement>('[role="dialog"]');
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }
function row(name: string) { return Array.from(el.querySelectorAll<HTMLElement>("tr")).find(node => node.textContent?.includes(name))!; }
async function open(name: string) { row(name).click(); await render(); }
async function close() { dialog()!.querySelector<HTMLButtonElement>(".btn-close")!.click(); await render(); }
beforeEach(async () => {
  vi.clearAllMocks(); a = deferred(); b = deferred();
  vi.mocked(axios.get).mockImplementation((url: string) => {
    if (url === "/api/users/31") return a.promise;
    if (url === "/api/users/32") return b.promise;
    return Promise.resolve(envelope({ rsltObj: { content: [FIXTURE_A, FIXTURE_B], number: 0, size: 10, totalPages: 1, totalElements: 2 }, rsltList: [] }));
  });
  el = document.createElement("div"); document.body.append(el);
  app = createApp(UserAdminPage).use(createPinia()); app.mount(el);
  await vi.waitFor(() => expect(row(FIXTURE_A.username)).toBeTruthy());
});
afterEach(() => { app.unmount(); el.remove(); });
it("닫은 계정 A의 응답이 최신 계정 B를 덮지 않는다", async () => {
  await open(FIXTURE_A.username); await close(); await open(FIXTURE_B.username);
  b.resolve(envelope({ rsltObj: FIXTURE_B })); await render();
  a.resolve(envelope({ rsltObj: FIXTURE_A })); await render();
  expect(dialog()?.textContent).toContain(FIXTURE_B.username);
  expect(dialog()?.textContent).not.toContain(FIXTURE_A.username);
});
it("이전 실패는 무시하고 새 계정의 로딩과 현재 실패만 표시한다", async () => {
  await open(FIXTURE_A.username); await close(); await open(FIXTURE_B.username);
  a.reject(new Error(FIXTURE_FAILURE)); await render();
  expect(dialog()?.querySelector(".user-admin-loading")).toBeTruthy();
  expect(swalAlert).not.toHaveBeenCalled();
  b.reject(new Error(FIXTURE_FAILURE)); await render();
  expect(swalAlert).toHaveBeenCalledTimes(1);
  expect(dialog()?.querySelector(".user-admin-loading")).toBeNull();
});
it("인증 순서가 뒤집혀도 나중에 선택한 계정만 가져온다", async () => {
  const auth = deferred<boolean>();
  vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(auth.promise);
  await open(FIXTURE_A.username); await open(FIXTURE_B.username);
  auth.resolve(true);
  b.resolve(envelope({ rsltObj: FIXTURE_B })); await render();
  expect(axios.get).not.toHaveBeenCalledWith("/api/users/31");
  expect(dialog()?.textContent).toContain(FIXTURE_B.username);
});
