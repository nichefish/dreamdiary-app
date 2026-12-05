/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import UserSignupPage from "./UserSignupPage.vue";

const { confirm, alert, resultAlert, nativeConfirm, push, submitSignup, get } = vi.hoisted(() => ({
  confirm: vi.fn(), alert: vi.fn(), resultAlert: vi.fn(), nativeConfirm: vi.fn(),
  push: vi.fn(), submitSignup: vi.fn(), get: vi.fn(),
}));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: confirm, swalAlert: alert, swalAjaxResult: resultAlert }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/features/user/stores/userSignup", () => ({ useUserSignupStore: () => ({ submitting: false, submitSignup }) }));
vi.mock("axios", () => ({ default: { get } }));

const FIXTURE_USERNAME = "fixtureuser";
const FIXTURE_PASSWORD = "Fixture-pass1!";
const FIXTURE_NICKNAME = "FIXTURE_NICKNAME";
const FIXTURE_EMAIL_ID = "fixture";
const FIXTURE_EMAIL_DOMAIN = "example.com";
const FIXTURE_MESSAGE = "FIXTURE_RESULT";

/** 확인 결과와 결과 안내의 완료 시점을 테스트에서 제어한다. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** 비동기 이벤트 처리와 Vue 화면 반영을 완료한다. */
async function flushUi(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

describe("계정 신청 Swal 확인", () => {
  let app: App;
  let el: HTMLDivElement;

  beforeEach(() => {
    vi.resetAllMocks();
    nativeConfirm.mockReturnValue(false);
    vi.stubGlobal("confirm", nativeConfirm);
    get.mockResolvedValue({ data: { rslt: true } });
    submitSignup.mockResolvedValue({ ok: true, message: FIXTURE_MESSAGE });
    resultAlert.mockResolvedValue(undefined);
    el = document.createElement("div");
    document.body.appendChild(el);
    app = createApp({ render: () => h(UserSignupPage) });
    app.mount(el);
  });

  afterEach(() => {
    app.unmount(); el.remove(); vi.unstubAllGlobals();
  });

  /** 카탈로그 키로 표시된 실제 화면 버튼을 누른다. */
  function clickButton(key: string): void {
    const button = Array.from(el.querySelectorAll<HTMLButtonElement>("button"))
      .find((item) => item.textContent?.includes(key));
    expect(button).toBeDefined();
    button!.click();
  }

  /** 가상 입력을 실제 input 이벤트와 중복 확인 경로로 채운다. */
  async function fillForm(): Promise<void> {
    for (const [id, value] of [
      ["username", FIXTURE_USERNAME], ["password", FIXTURE_PASSWORD], ["passwordCf", FIXTURE_PASSWORD],
      ["nickname", FIXTURE_NICKNAME], ["emailId", FIXTURE_EMAIL_ID], ["emailDomain", FIXTURE_EMAIL_DOMAIN],
    ]) {
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.querySelector<HTMLButtonElement>("#idDupChckBtn")!.click();
    el.querySelector<HTMLButtonElement>("#emailDupChckBtn")!.click();
    await flushUi();
  }

  it.each(["button", "breadcrumb"])("%s 돌아가기는 Swal 확인을 기다리고 취소 시 입력을 유지한다", async (entry) => {
    await fillForm();
    const confirmation = deferred<boolean>();
    confirm.mockReturnValueOnce(confirmation.promise);
    if (entry === "button") clickButton("user.form.go-back");
    else el.querySelector<HTMLAnchorElement>(".card-header a")!.click();
    expect(confirm).toHaveBeenCalledWith("user.signup.return.confirm");
    expect(nativeConfirm).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    confirmation.resolve(false);
    await flushUi();
    expect(push).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>("#username")!.value).toBe(FIXTURE_USERNAME);
    expect(el.querySelector<HTMLInputElement>("#password")!.value).toBe(FIXTURE_PASSWORD);
  });

  it("돌아가기 확인 후 로그인 화면으로 이동한다", async () => {
    confirm.mockResolvedValueOnce(true);
    clickButton("user.form.go-back");
    await flushUi();
    expect(confirm).toHaveBeenCalledWith("user.signup.return.confirm");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/sign-in");
  });

  it("신청 확인을 기다리고 취소하면 요청과 결과 안내를 실행하지 않는다", async () => {
    await fillForm();
    const confirmation = deferred<boolean>();
    confirm.mockReturnValueOnce(confirmation.promise);
    clickButton("user.form.request-new-account");
    expect(confirm).toHaveBeenCalledWith("user.signup.confirm");
    expect(nativeConfirm).not.toHaveBeenCalled();
    expect(submitSignup).not.toHaveBeenCalled();
    confirmation.resolve(false);
    await flushUi();
    expect(submitSignup).not.toHaveBeenCalled();
    expect(resultAlert).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>("#nickname")!.value).toBe(FIXTURE_NICKNAME);
  });

  it.each([true, false])("신청 확인 후 결과(ok=%s)를 알리고 성공 안내 종료 후에만 이동한다", async (ok) => {
    await fillForm();
    const confirmation = deferred<boolean>();
    const notification = deferred<void>();
    confirm.mockReturnValueOnce(confirmation.promise);
    submitSignup.mockResolvedValueOnce({ ok, message: FIXTURE_MESSAGE });
    resultAlert.mockReturnValueOnce(notification.promise);
    clickButton("user.form.request-new-account");
    expect(confirm).toHaveBeenCalledWith("user.signup.confirm");
    expect(submitSignup).not.toHaveBeenCalled();
    confirmation.resolve(true);
    await flushUi();
    expect(submitSignup).toHaveBeenCalledTimes(1);
    const data = submitSignup.mock.calls[0][0] as FormData;
    expect(data.get("username")).toBe(FIXTURE_USERNAME);
    expect(data.get("emailDomain")).toBe(FIXTURE_EMAIL_DOMAIN);
    expect(resultAlert).toHaveBeenCalledWith(expect.objectContaining({ rslt: ok, message: FIXTURE_MESSAGE }));
    expect(push).not.toHaveBeenCalled();
    notification.resolve();
    await flushUi();
    if (ok) {
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith("/sign-in");
    } else expect(push).not.toHaveBeenCalled();
  });

  it("입력 검증 실패 시 중립 안내만 표시한다", async () => {
    clickButton("user.form.request-new-account");
    await flushUi();
    expect(alert).toHaveBeenCalledWith("user.signup.username.size");
    expect(confirm).not.toHaveBeenCalled();
    expect(submitSignup).not.toHaveBeenCalled();
  });
});
