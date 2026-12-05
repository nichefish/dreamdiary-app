/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAlert } from "@/shared/utils/swal";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import UserGroupAdminPage from "./UserGroupAdminPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn().mockResolvedValue(true) }));
const FIXTURE_A = { id: 81, groupKey: "FIXTURE_GROUP_A", groupName: "FIXTURE_NAME_A" };
const FIXTURE_B = { id: 82, groupKey: "FIXTURE_GROUP_B", groupName: "FIXTURE_NAME_B" };
const FIXTURE_DRAFT_KEY = "FIXTURE_NEW_GROUP";
const FIXTURE_DRAFT_NAME = "FIXTURE_NEW_NAME";
const FIXTURE_LOADER_FAILURE = "FIXTURE_GROUP_LOOKUP_FAILURE";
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
const key = () => dialog()?.querySelector<HTMLInputElement>('input[maxlength="50"]');
const name = () => dialog()?.querySelector<HTMLInputElement>('input[maxlength="100"]');
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }
function row(group: string) { return Array.from(el.querySelectorAll("tr")).find(node => node.textContent?.includes(group))!; }
async function openEdit(group: string) { row(group).querySelector<HTMLButtonElement>(".btn-light-primary")!.click(); await render(); }
async function close() { dialog()!.querySelector<HTMLButtonElement>(".btn-close")!.click(); await render(); }
async function create() { el.querySelector<HTMLButtonElement>(".user-group-page button.btn-primary")!.click(); await render(); }
function type(input: HTMLInputElement, text: string) {
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
beforeEach(async () => {
  vi.clearAllMocks(); a = deferred(); b = deferred();
  vi.mocked(axios.get).mockImplementation((url: string) => {
    if (url === "/api/user/groups/81") return a.promise;
    if (url === "/api/user/groups/82") return b.promise;
    if (url === "/api/permissions") return Promise.resolve(envelope({ rsltList: [{ key: "FIXTURE_PERMISSION", name: "FIXTURE_PERMISSION_NAME" }] }));
    return Promise.resolve(envelope({ rsltObj: { content: [FIXTURE_A, FIXTURE_B], number: 0, size: 10, totalElements: 2, totalPages: 1 } }));
  });
  vi.mocked(axios.post).mockResolvedValue(envelope({}));
  el = document.createElement("div"); document.body.append(el);
  app = createApp(UserGroupAdminPage).use(createPinia()); app.mount(el);
  await vi.waitFor(() => expect(row(FIXTURE_A.groupName)).toBeTruthy());
});
afterEach(() => { app.unmount(); el.remove(); });

it.each(["success", "fail", "auth"])("이전 수정 결과는 새 그룹을 방해하거나 이전 ID에 저장하지 않는다 (%s)", async mode => {
  const auth = deferred<boolean>();
  if (mode === "auth") vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(auth.promise);
  await openEdit(FIXTURE_A.groupName);
  if (mode !== "auth") await close();
  await create();
  expect(key()).toBeTruthy();
  type(key()!, FIXTURE_DRAFT_KEY); type(name()!, FIXTURE_DRAFT_NAME);
  if (mode === "auth") auth.resolve(true);
  if (mode === "fail") a.reject(new Error(FIXTURE_LOADER_FAILURE));
  else a.resolve(envelope({ rsltObj: FIXTURE_A }));
  await render();
  expect(key()?.value).toBe(FIXTURE_DRAFT_KEY);
  expect(name()?.value).toBe(FIXTURE_DRAFT_NAME);
  expect(swalAlert).not.toHaveBeenCalled();
  dialog()!.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledWith("/api/user/groups", expect.objectContaining({ groupKey: FIXTURE_DRAFT_KEY })));
  expect(axios.put).not.toHaveBeenCalled();
  if (mode === "auth") expect(axios.get).not.toHaveBeenCalledWith("/api/user/groups/81");
  expect(vi.mocked(axios.get).mock.calls.filter(([url]) => url === "/api/permissions")).toHaveLength(1);
});
it("닫은 이전 수정이 최신 수정 로딩을 바꾸지 않고 현재 실패만 안내한다", async () => {
  await openEdit(FIXTURE_A.groupName); await close(); await openEdit(FIXTURE_B.groupName);
  a.resolve(envelope({ rsltObj: FIXTURE_A })); await render();
  expect(dialog()?.textContent).toContain("common.loading");
  expect(swalAlert).not.toHaveBeenCalled();
  b.reject(new Error(FIXTURE_LOADER_FAILURE)); await render();
  expect(dialog()).toBeNull();
  expect(swalAlert).toHaveBeenCalledWith("common.result.failure");
});
it("정상 수정은 현재 그룹을 채운다", async () => {
  await openEdit(FIXTURE_B.groupName);
  b.resolve(envelope({ rsltObj: FIXTURE_B })); await render();
  expect(key()?.value).toBe(FIXTURE_B.groupKey);
  expect(key()?.disabled).toBe(true);
  expect(name()?.value).toBe(FIXTURE_B.groupName);
});
