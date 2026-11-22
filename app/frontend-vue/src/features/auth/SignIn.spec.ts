/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import SignIn from "./SignIn.vue";

const { auth, push, setLocale, confirm, expireSession, showPasswordChange } = vi.hoisted(() => ({
  auth: {
    login: vi.fn(),
    errors: [] as string[],
    loginAction: null as null | {
      username: string;
      isDupIdLogin?: boolean;
      needsPasswordReset?: boolean;
      passwordToken?: string;
    },
  },
  push: vi.fn(),
  setLocale: vi.fn(),
  confirm: vi.fn(),
  expireSession: vi.fn(),
  showPasswordChange: vi.fn(),
}));

vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({
    locale: "ko", t: (key: string) => key, setLocale,
    ensureCatalog: async () => {},
  }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }), useRoute: () => ({ query: {} }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: confirm }));
vi.mock("axios", () => ({ default: { post: expireSession, isAxiosError: () => false } }));
vi.mock("bootstrap", () => ({
  Modal: class {
    show() { showPasswordChange(); }
    hide() {}
  },
}));

const FIXTURE_USERNAME = "fixture-user";
const FIXTURE_PASSWORD = "Fixture-password-1!";
const FIXTURE_LOGIN_ERROR = "Fixture login failed";

/** 로그인 응답·이동·확인창의 완료 시점을 테스트에서 제어한다. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** 이벤트 핸들러의 Promise와 Vue 화면 반영을 완료한다. */
async function flushUi(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

describe("로그인 화면 처리 중 잠금", () => {
  let app: App;
  let el: HTMLDivElement;

  beforeEach(async () => {
    vi.clearAllMocks();
    auth.login.mockReset();
    auth.errors = [];
    auth.loginAction = null;
    push.mockReset();
    push.mockResolvedValue(undefined);
    confirm.mockReset();
    expireSession.mockReset();
    expireSession.mockResolvedValue(undefined);
    vi.spyOn(window, "open").mockReturnValue(null);
    el = document.createElement("div");
    document.body.appendChild(el);
    app = createApp({ render: () => h(SignIn) });
    app.mount(el);
    await flushUi();
    for (const [id, value] of [["username", FIXTURE_USERNAME], ["password", FIXTURE_PASSWORD]]) {
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await nextTick();
  });

  afterEach(() => {
    app.unmount();
    el.remove();
    vi.restoreAllMocks();
  });

  /** 실제 submit 이벤트로 로그인을 시작한다. */
  function submit(): void {
    el.querySelector<HTMLFormElement>("#loginForm")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  /** 로그인 패널의 모든 조작 요소가 같은 잠금 상태인지 확인한다. */
  function expectLocked(locked: boolean): void {
    const controls = el.querySelectorAll<HTMLInputElement | HTMLButtonElement>("#loginForm input, #loginForm button, button.btn-icon");
    expect(controls.length).toBe(9);
    controls.forEach((control) => expect(control.disabled).toBe(locked));
  }

  it("응답 대기 중 전체 조작과 중복 제출·언어 변경·소셜 로그인·회원가입 이동을 막는다", async () => {
    const request = deferred<void>();
    auth.login.mockReturnValueOnce(request.promise);
    submit();
    await nextTick();
    expectLocked(true);
    expect(el.querySelector("#loginForm button[type=submit]")!.getAttribute("aria-busy")).toBe("true");
    expect(auth.login).toHaveBeenCalledWith({ username: FIXTURE_USERNAME, password: FIXTURE_PASSWORD });

    submit();
    el.querySelectorAll<HTMLButtonElement>("button.btn-icon, #loginForm button[type=button]").forEach((button) => button.click());
    await nextTick();
    const requestCount = auth.login.mock.calls.length;
    const languageCount = setLocale.mock.calls.length;
    const popupCount = vi.mocked(window.open).mock.calls.length;
    const navigationCount = push.mock.calls.length;
    request.resolve();
    await flushUi();

    expect(requestCount).toBe(1);
    expect(languageCount).toBe(0);
    expect(popupCount).toBe(0);
    expect(navigationCount).toBe(0);
  });

  it.each(["server", "network"])("%s 실패 후 입력값을 보존하고 다시 입력·제출할 수 있다", async (failure) => {
    const request = deferred<void>();
    auth.login.mockReturnValueOnce(request.promise);
    submit();
    await nextTick();
    if (failure === "server") auth.errors = [FIXTURE_LOGIN_ERROR];
    request.reject(new Error(FIXTURE_LOGIN_ERROR));
    await flushUi();

    expectLocked(false);
    expect(el.querySelector<HTMLInputElement>("#username")!.value).toBe(FIXTURE_USERNAME);
    expect(el.querySelector<HTMLInputElement>("#password")!.value).toBe(FIXTURE_PASSWORD);
    expect(el.querySelector("#errorMsgSpan")!.textContent).toContain(failure === "server" ? FIXTURE_LOGIN_ERROR : "auth.login.failure");
    auth.login.mockResolvedValueOnce(undefined);
    submit();
    await flushUi();
    expect(auth.login).toHaveBeenCalledTimes(2);
  });

  it("인증 성공 후에도 화면 이동이 끝날 때까지 잠금을 유지한다", async () => {
    const navigation = deferred<void>();
    auth.login.mockResolvedValueOnce(undefined);
    push.mockReturnValueOnce(navigation.promise);
    submit();
    await flushUi();
    expect(push).toHaveBeenCalledWith({ name: "journal-day-home" });
    expectLocked(true);

    navigation.resolve();
    await flushUi();
    expectLocked(false);
  });

  it("중복 로그인 확인과 재시도 중에도 잠그고 재시도 실패 후 해제한다", async () => {
    const confirmation = deferred<boolean>();
    const retry = deferred<void>();
    auth.login.mockRejectedValueOnce(new Error(FIXTURE_LOGIN_ERROR)).mockReturnValueOnce(retry.promise);
    auth.loginAction = { username: FIXTURE_USERNAME, isDupIdLogin: true };
    confirm.mockReturnValueOnce(confirmation.promise);
    submit();
    await flushUi();
    expect(confirm).toHaveBeenCalledTimes(1);
    expectLocked(true);

    confirmation.resolve(true);
    await flushUi();
    expect(auth.login).toHaveBeenCalledTimes(2);
    expectLocked(true);
    retry.reject(new Error(FIXTURE_LOGIN_ERROR));
    await flushUi();
    expectLocked(false);
  });

  it("중복 로그인을 취소하면 세션 처리가 끝난 뒤 해제한다", async () => {
    const cancellation = deferred<void>();
    auth.login.mockRejectedValueOnce(new Error(FIXTURE_LOGIN_ERROR));
    auth.loginAction = { username: FIXTURE_USERNAME, isDupIdLogin: true };
    confirm.mockResolvedValueOnce(false);
    expireSession.mockReturnValueOnce(cancellation.promise);
    submit();
    await flushUi();
    expect(expireSession).toHaveBeenCalledWith("/api/auth/expire-session");
    expectLocked(true);

    cancellation.resolve();
    await flushUi();
    expectLocked(false);
    expect(el.querySelector<HTMLInputElement>("#password")!.value).toBe("");
  });

  it("비밀번호 변경 안내로 모달을 연 뒤에는 입력 가능한 상태로 돌아간다", async () => {
    auth.login.mockRejectedValueOnce(new Error(FIXTURE_LOGIN_ERROR));
    auth.loginAction = { username: FIXTURE_USERNAME, needsPasswordReset: true };
    submit();
    await flushUi();

    expect(showPasswordChange).toHaveBeenCalledTimes(1);
    expectLocked(false);
    expect(el.querySelector<HTMLInputElement>("#currPw")!.disabled).toBe(false);
  });

  it("필수 입력이 없으면 요청을 보내거나 화면을 잠그지 않는다", async () => {
    const password = el.querySelector<HTMLInputElement>("#password")!;
    password.value = "";
    password.dispatchEvent(new Event("input", { bubbles: true }));
    submit();
    await flushUi();

    expect(auth.login).not.toHaveBeenCalled();
    expectLocked(false);
    expect(el.querySelector("#password_validate_span")!.textContent).toContain("auth.login.required");
  });
});
