/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { Modal } from "bootstrap";
import UserMySecurityTab from "./UserMySecurityTab.vue";

const { changePassword, swalAlert, swalConfirm, ping } = vi.hoisted(() => ({
  changePassword: vi.fn(), swalAlert: vi.fn(), swalConfirm: vi.fn(), ping: vi.fn(),
}));
vi.mock("@/features/user/stores/userMy", () => ({ useUserMyStore: () => ({
  user: { username: "FIXTURE_ACCOUNT" }, changePassword,
}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: ping }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm, swalAlert }));

let root: HTMLDivElement;
let app: App;
const key = "user.my.pw-change.success";
const previousKey = "user.my.pw-change.previous.success";
const original = { currPw: "FIXTURE_OLD_A", newPw: "FIXTURE_NEW_A" };
const later = { currPw: "FIXTURE_OLD_B", newPw: "FIXTURE_NEW_B" };
const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
const modal = () => root.querySelector<HTMLElement>(".modal")!;
const save = () => button(".modal-footer .btn-primary");
const err = () => root.querySelector(".alert-danger")?.textContent;
const wait = async () => { await new Promise(resolve => setTimeout(resolve, 25)); await nextTick(); };
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function open() {
  button("section .btn-primary").click();
  await wait();
  expect(modal().classList.contains("show")).toBe(true);
}
function input(sel: string) { return root.querySelector<HTMLInputElement>(sel)!; }
async function fill(data: typeof original) {
  for (const [sel, value] of [["#currPw", data.currPw], ["#newPw", data.newPw], ["#newPwCf", data.newPw]]) {
    input(sel).value = value;
    input(sel).dispatchEvent(new Event("input", { bubbles: true }));
  }
  await nextTick();
}
beforeEach(() => {
  vi.resetAllMocks();
  ping.mockResolvedValue(true);
  swalConfirm.mockResolvedValue(true);
  changePassword.mockResolvedValue(undefined);
  root = document.createElement("div");
  document.body.append(root);
  app = createApp(UserMySecurityTab);
  app.mount(root);
});
afterEach(async () => {
  if (modal().classList.contains("show")) {
    Modal.getInstance(modal())?.hide();
    await wait();
  }
  app.unmount(); root.remove();
  document.querySelectorAll(".modal-backdrop").forEach(el => el.remove());
  document.body.classList.remove("modal-open");
});

it.each([true, false])("old result preserves a reopened password form (success=%s)", async (success) => {
  const a = deferred<void>();
  changePassword.mockReturnValueOnce(a.promise);
  await open(); await fill(original); save().click();
  await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(1));
  if (success) button(".modal-header .btn-close").click();
  else Modal.getInstance(modal())!.hide();
  await wait();
  await open(); await fill(later);
  if (success) a.resolve();
  else a.reject(new Error("FIXTURE_OLD_ERROR"));
  await wait();
  expect(modal().classList.contains("show")).toBe(true);
  expect(input("#newPw").value).toBe(later.newPw);
  expect(err()).toBeUndefined();
  expect(swalAlert).not.toHaveBeenCalled();
  expect(root.querySelector(".password-change-notice")?.textContent?.includes(previousKey) ?? false).toBe(success);
  expect(ping).toHaveBeenCalledTimes(2);
  expect(changePassword).toHaveBeenCalledTimes(1);
});

it("snapshots validated input and rejects reentry during confirmation and the request", async () => {
  const conf = deferred<boolean>();
  const write = deferred<void>();
  swalConfirm.mockReturnValue(conf.promise);
  changePassword.mockReturnValue(write.promise);
  await open(); await fill(original);
  save().click(); save().click();
  await fill(later);
  conf.resolve(true);
  await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(1));
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await wait();
  expect(swalConfirm).toHaveBeenCalledTimes(1);
  expect(swalConfirm).toHaveBeenCalledWith("user.my.pw-change.confirm", { action: "modify" });
  expect(changePassword).toHaveBeenCalledWith({ username: "FIXTURE_ACCOUNT", ...original });
  write.resolve();
  await vi.waitFor(() => expect(swalAlert).toHaveBeenCalledWith(key));
  expect(modal().classList.contains("show")).toBe(false);
});

it("keeps the active inline error, confirmation cancellation and permitted open", async () => {
  ping.mockResolvedValueOnce(false);
  button("section .btn-primary").click(); await wait();
  expect(modal().classList.contains("show")).toBe(false);
  await open(); await fill(original);
  swalConfirm.mockResolvedValueOnce(false);
  save().click(); await wait();
  expect(changePassword).not.toHaveBeenCalled();
  changePassword.mockRejectedValueOnce(new Error("FIXTURE_CURRENT_ERROR"));
  save().click();
  await vi.waitFor(() => expect(err()).toBe("FIXTURE_CURRENT_ERROR"));
  expect(modal().classList.contains("show")).toBe(true);
  expect(input("#currPw").value).toBe(original.currPw);
  expect(save().disabled).toBe(false);
});

it("does not dispatch if confirmation resolves after a close and reopen", async () => {
  const conf = deferred<boolean>();
  swalConfirm.mockReturnValueOnce(conf.promise);
  await open(); await fill(original); save().click();
  await vi.waitFor(() => expect(swalConfirm).toHaveBeenCalledTimes(1));
  button(".modal-header .btn-close").click(); await wait();
  await open(); await fill(later);
  expect(save().disabled).toBe(false);
  conf.resolve(true); await wait();
  expect(changePassword).not.toHaveBeenCalled();
  expect(input("#newPw").value).toBe(later.newPw);
  expect(save().disabled).toBe(false);
});

it("keeps password writes single-flight without blocking the new draft", async () => {
  const a = deferred<void>();
  const b = deferred<void>();
  changePassword.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
  await open(); await fill(original); save().click();
  await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(1));
  button(".modal-header .btn-close").click(); await wait();
  await open(); await fill(later);
  expect(input("#newPw").value).toBe(later.newPw);
  expect(input("#newPw").disabled).toBe(false);
  expect(save().disabled).toBe(true);
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await wait();
  expect(swalConfirm).toHaveBeenCalledTimes(1);
  expect(changePassword).toHaveBeenCalledTimes(1);
  a.resolve(); await wait();
  expect(modal().classList.contains("show")).toBe(true);
  expect(input("#newPw").value).toBe(later.newPw);
  expect(save().disabled).toBe(false);
  save().click();
  await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(2));
  expect(changePassword).toHaveBeenLastCalledWith({ username: "FIXTURE_ACCOUNT", ...later });
  b.resolve();
  await vi.waitFor(() => expect(swalAlert).toHaveBeenCalledTimes(1));
  expect(modal().classList.contains("show")).toBe(false);
});
