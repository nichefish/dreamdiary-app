/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia, type Pinia } from "pinia";
import { useUserAdminStore } from "../stores/userAdmin";
import UserAdminFormModal from "./UserAdminFormModal.vue";
import UserAdminAccountList from "./UserAdminAccountList.vue";

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: confirm, swalAlert: vi.fn(), swalAjaxResult: vi.fn(), swalFire: vi.fn(),
}));
const FIXTURE_ID = 31;
const FIXTURE_USERNAME = "fixture-account";
const FIXTURE_NICKNAME = "FIXTURE_NICKNAME";
const FIXTURE_PASSWORD = "FIXTURE_PASSWORD";
const FIXTURE_EMAIL_ID = "fixture";
const FIXTURE_EMAIL_DOMAIN = "example.com";
const FIXTURE_RESULT = "FIXTURE_RESULT";

/** 실제 확인창의 결정 시점을 제어한다. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** Vue 이벤트 처리와 렌더를 완료한다. */
async function flushUi(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0)); await nextTick();
}

describe("계정 등록·수정·삭제 확인 분리", () => {
  let app: App;
  let el: HTMLDivElement;
  let pinia: Pinia;
  let store: ReturnType<typeof useUserAdminStore>;

  beforeEach(() => {
    vi.resetAllMocks(); pinia = createPinia(); setActivePinia(pinia);
    store = useUserAdminStore();
    Object.assign(store.form, {
      id: FIXTURE_ID, username: FIXTURE_USERNAME, nickname: FIXTURE_NICKNAME,
      emailId: FIXTURE_EMAIL_ID, emailDomain: FIXTURE_EMAIL_DOMAIN, roleKeyList: ["USER"],
    });
    vi.spyOn(store, "submit").mockResolvedValue(FIXTURE_RESULT);
    vi.spyOn(store, "deleteUser").mockResolvedValue(FIXTURE_RESULT);
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(UserAdminFormModal) }); app.use(pinia); app.mount(el);
  });
  afterEach(() => { app.unmount(); el.remove(); vi.restoreAllMocks(); });

  /** 실제 수정 폼의 제출 이벤트를 발생시킨다. */
  function submit(): void {
    el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  it.each([true, false])("수정 확인 결과(%s)를 기다리며 취소하면 입력을 유지한다", async (accepted) => {
    const confirmation = deferred<boolean>(); confirm.mockReturnValueOnce(confirmation.promise);
    submit();
    expect(confirm).toHaveBeenCalledWith("common.confirm.mdf", { action: "modify" });
    expect(store.submit).not.toHaveBeenCalled();
    confirmation.resolve(accepted); await flushUi();
    expect(store.submit).toHaveBeenCalledTimes(accepted ? 1 : 0);
    expect(store.form.nickname).toBe(FIXTURE_NICKNAME);
  });

  it("신규 등록은 수정 대기 확인을 추가하지 않는다", async () => {
    store.form.id = null; store.form.password = FIXTURE_PASSWORD; await nextTick();
    submit(); await flushUi();
    expect(confirm).not.toHaveBeenCalled();
    expect(store.submit).toHaveBeenCalledTimes(1);
  });

  it("삭제 확인 취소 시 삭제 요청과 목록 변경을 실행하지 않는다", async () => {
    app.unmount();
    store.rows = [{ id: FIXTURE_ID, username: FIXTURE_USERNAME }];
    app = createApp({ render: () => h(UserAdminAccountList) }); app.use(pinia); app.mount(el);
    confirm.mockResolvedValueOnce(false);
    const button = Array.from(el.querySelectorAll<HTMLElement>(".menu-link"))
      .find((item) => item.textContent?.trim() === "common.del");
    expect(button).toBeDefined(); button!.click(); await flushUi();
    expect(confirm).toHaveBeenCalledWith("user.admin.delete.confirm", { action: "delete" });
    expect(store.deleteUser).not.toHaveBeenCalled();
    expect(store.rows[0].id).toBe(FIXTURE_ID);
  });
});
