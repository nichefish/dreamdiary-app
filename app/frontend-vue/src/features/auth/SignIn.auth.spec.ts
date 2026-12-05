/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios, { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { RouterView } from "vue-router";
import ApiService from "@metronic/core/services/ApiService";
import router from "@/app/router";
import { useAuthStore, type AuthUser } from "@/shared/auth/stores/auth";

const { confirmDuplicate, sessionDialog, showPasswordChange } = vi.hoisted(() => ({
  confirmDuplicate: vi.fn(), sessionDialog: vi.fn(), showPasswordChange: vi.fn(),
}));

/** 제품의 라우트 정의와 가드를 실행하며 브라우저 이력은 메모리에서 관리한다. */
vi.mock("vue-router", async () => {
  const actual = await vi.importActual<typeof import("vue-router")>("vue-router");
  return { ...actual, createWebHistory: actual.createMemoryHistory };
});
vi.mock("@/app/layouts/AuthLayout.vue", () => ({ __esModule: true, default: { template: "<router-view />" } }));
vi.mock("@/app/layouts/default/DefaultLayout.vue", () => ({ __esModule: true, default: { template: "<router-view />" } }));
vi.mock("@/features/journal/day/JournalDayLayout.vue", () => ({ __esModule: true, default: { template: "<router-view />" } }));
vi.mock("@/features/journal/day/JournalDayHome.vue", () => ({
  __esModule: true, default: { template: '<div data-testid="fixture-home">Fixture home</div>' },
}));
vi.mock("@/features/journal/stores/journalModal", () => ({
  preloadCategoryMaps: async () => {},
  useJournalModalStore: () => ({ resetCategoryMaps: () => {} }),
}));
vi.mock("@/features/journal/stores/journal", () => ({
  useJournalStore: () => ({ resetTagCloudState: () => {} }),
}));
vi.mock("@/features/prospective/keep/stores/prospectiveKeepCategoryMap", () => ({
  useProspectiveKeepCategoryMapStore: () => ({ reset: () => {} }),
}));
vi.mock("@/shared/menu/stores/menu", () => ({
  useMenuStore: () => ({ mode: "USER", resetMenu: () => {}, setMenuMode: async () => {} }),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({ locale: "ko", t: (key: string) => key, ensureCatalog: async () => {} }),
}));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: confirmDuplicate }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire: sessionDialog } }));
vi.mock("bootstrap", () => ({ Modal: class { show() { showPasswordChange(); } hide() {} } }));

const FIXTURE_USER: AuthUser = {
  username: "fixture-user", nickname: "Fixture User", email: "fixture@example.invalid",
  profileImageUrl: "", roles: [], isMngr: false, isDev: false,
};
const FIXTURE_CREDENTIALS = { username: FIXTURE_USER.username, password: "Fixture-password-1!" };
const FIXTURE_SERVER_MESSAGE = "가상 인증 요청 실패";
const FIXTURE_PASSWORD_TOKEN = "fixture-password-token";
const loginHttp = vi.fn<[unknown], Promise<AxiosResponse>>();
const authInfoHttp = vi.fn<[], Promise<AxiosResponse>>();
const originalAdapter = axios.defaults.adapter;
const originalBaseUrl = axios.defaults.baseURL;
const originalApiApp = ApiService.vueInstance;

/** Axios 전송 경계의 응답 픽스처. */
function response(data: unknown): AxiosResponse {
  return { data, status: 200, statusText: "OK", headers: {}, config: { headers: new AxiosHeaders() } };
}

/** 서버 본문·HTTP 상태를 실제 Axios 오류로 전달한다. */
function httpError(status: number, rsltMap?: Record<string, unknown>): AxiosError {
  return new AxiosError(FIXTURE_SERVER_MESSAGE, "ERR_BAD_RESPONSE", undefined, undefined, {
    ...response({ rslt: false, message: FIXTURE_SERVER_MESSAGE, rsltMap }), status,
  });
}

/** 로그인 응답·인증 확인·화면 이동의 완료 순서를 제어한다. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe("실제 로그인 화면·인증 store·라우터 가드 연결", () => {
  let app: App;
  let el: HTMLDivElement;
  const removeGuards: (() => void)[] = [];

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    loginHttp.mockReset();
    authInfoHttp.mockReset();
    authInfoHttp.mockRejectedValue(httpError(401));
    sessionDialog.mockReset();
    sessionDialog.mockResolvedValue({ isConfirmed: false });
    confirmDuplicate.mockReset();
    confirmDuplicate.mockResolvedValue(true);
    const pinia = createPinia();
    setActivePinia(pinia);
    el = document.createElement("div");
    document.body.appendChild(el);
    app = createApp({ render: () => h(RouterView) });
    app.use(pinia);
    ApiService.init(app);
    axios.defaults.adapter = async (config) => {
      const url = config.url?.replace(/\/$/, "");
      if (config.method === "post" && url === "/api/auth/login") {
        return loginHttp(JSON.parse(String(config.data)));
      }
      if (config.method === "get" && url === "/api/auth/get-auth-info") return authInfoHttp();
      throw new Error(`Unexpected fixture request: ${config.method} ${url}`);
    };
    await router.push({ name: "sign-in" });
    app.use(router);
    app.mount(el);
    await nextTick();
    for (const [id, value] of Object.entries(FIXTURE_CREDENTIALS)) {
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await nextTick();
    authInfoHttp.mockClear();
    sessionDialog.mockClear();
  });

  afterEach(() => {
    removeGuards.splice(0).forEach((remove) => remove());
    app.unmount();
    el.remove();
    axios.defaults.adapter = originalAdapter;
    axios.defaults.baseURL = originalBaseUrl;
    ApiService.vueInstance = originalApiApp;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** 실제 DOM에서 로그인 폼을 제출한다. */
  function submit(): void {
    el.querySelector("#loginForm")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  /** 화면의 잠금과 라우트 위치를 함께 확인한다. */
  function expectLocked(locked: boolean): void {
    expect(router.currentRoute.value.name).toBe("sign-in");
    const controls = el.querySelectorAll<HTMLInputElement | HTMLButtonElement>("#loginForm input, #loginForm button, button.btn-icon");
    expect(controls.length).toBeGreaterThan(0);
    controls.forEach((control) => expect(control.disabled).toBe(locked));
  }

  /** 비동기 응답 처리가 끝나 다시 입력 가능한 상태가 될 때까지 기다린다. */
  async function expectUnlocked(): Promise<void> {
    await nextTick();
    await vi.waitFor(() => expectLocked(false));
  }

  it("POST 완료 후에도 인증 확인과 화면 이동을 기다리고 인증된 상태로 보호 화면에 도달한다", async () => {
    const loginResponse = deferred<AxiosResponse>();
    const authResponse = deferred<AxiosResponse>();
    const authStarted = deferred<void>();
    const navigation = deferred<void>();
    const navigationStarted = deferred<void>();
    loginHttp.mockReturnValueOnce(loginResponse.promise);
    authInfoHttp.mockImplementationOnce(() => { authStarted.resolve(); return authResponse.promise; });
    removeGuards.push(router.beforeResolve((to) => {
      if (to.name === "journal-day-home") { navigationStarted.resolve(); return navigation.promise; }
    }));
    submit();
    await nextTick();
    expectLocked(true);
    expect(authInfoHttp).not.toHaveBeenCalled();

    loginResponse.resolve(response({ rslt: true }));
    await authStarted.promise;
    expect(loginHttp).toHaveBeenCalledWith(FIXTURE_CREDENTIALS);
    expect(useAuthStore().isAuthenticated).toBe(false);
    expectLocked(true);
    authResponse.resolve(response({ rslt: true, rsltObj: FIXTURE_USER }));
    await navigationStarted.promise;
    expect(useAuthStore().isAuthenticated).toBe(true);
    expectLocked(true);

    navigation.resolve();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("journal-day-home"));
    await nextTick();
    expect(el.querySelector('[data-testid="fixture-home"]')).not.toBeNull();
    expect(el.querySelector("#loginForm")).toBeNull();
    expect(loginHttp).toHaveBeenCalledTimes(1);
  });

  it.each([401, 500])("로그인 HTTP %s 서버 메시지를 표시하고 다시 입력할 수 있다", async (status) => {
    loginHttp.mockRejectedValueOnce(httpError(status));
    submit();
    await nextTick();
    expectLocked(true);
    await expectUnlocked();

    expect(el.querySelector("#errorMsgSpan")!.textContent).toContain(FIXTURE_SERVER_MESSAGE);
    expect(authInfoHttp).not.toHaveBeenCalled();
    expect(sessionDialog).not.toHaveBeenCalled();
    const username = el.querySelector<HTMLInputElement>("#username")!;
    username.value = FIXTURE_USER.username;
    username.dispatchEvent(new Event("input", { bubbles: true }));
    loginHttp.mockResolvedValueOnce(response({ rslt: true }));
    authInfoHttp.mockResolvedValueOnce(response({ rslt: true, rsltObj: FIXTURE_USER }));
    submit();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("journal-day-home"));
    expect(loginHttp).toHaveBeenCalledTimes(2);
  });

  it.each([403, 500, undefined])("로그인 후 인증 확인 %s 실패 시 로그인 화면에서 잠금을 해제한다", async (status) => {
    loginHttp.mockResolvedValueOnce(response({ rslt: true }));
    authInfoHttp.mockRejectedValueOnce(status === undefined
      ? new AxiosError(FIXTURE_SERVER_MESSAGE, "ERR_NETWORK") : httpError(status));
    submit();
    await expectUnlocked();

    expect(useAuthStore().isAuthenticated).toBe(false);
    expect(el.querySelector("#errorMsgSpan")!.textContent).toContain(
      status === undefined ? "auth.verification.failure" : FIXTURE_SERVER_MESSAGE,
    );
    expect(sessionDialog).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="fixture-home"]')).toBeNull();
  });

  it("로그인 직후 인증 확인 401은 오류를 표시하고 보호 화면 이동 없이 잠금을 해제한다", async () => {
    loginHttp.mockResolvedValueOnce(response({ rslt: true }));
    const started = deferred<void>();
    let rejectAuth!: (error: unknown) => void;
    const authResponse = new Promise<AxiosResponse>((_, reject) => { rejectAuth = reject; });
    authInfoHttp.mockImplementationOnce(() => {
      started.resolve();
      return authResponse;
    });
    submit();
    await started.promise;
    expectLocked(true);
    // Axios 경계는 401을 성공 응답으로 반환하지 않고 오류로 전달한다.
    rejectAuth(httpError(401));
    await expectUnlocked();

    expect(useAuthStore().isAuthenticated).toBe(false);
    expect(el.querySelector("#errorMsgSpan")!.textContent).toContain("auth.verification.failure");
    expect(loginHttp).toHaveBeenCalledTimes(1);
    expect(authInfoHttp).toHaveBeenCalledTimes(1);
    expect(sessionDialog).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="fixture-home"]')).toBeNull();
  });

  it("미인증 상태에서 보호 경로로 직접 이동하면 기존 가드 안내로 진입을 막는다", async () => {
    const dialog = deferred<{ isConfirmed: boolean }>();
    const dialogStarted = deferred<void>();
    sessionDialog.mockImplementationOnce(() => { dialogStarted.resolve(); return dialog.promise; });
    const navigation = router.push({ name: "journal-day-home" });
    await dialogStarted.promise;
    try {
      expect(useAuthStore().isAuthenticated).toBe(false);
      expect(sessionDialog).toHaveBeenCalledTimes(1);
      expect(el.querySelector('[data-testid="fixture-home"]')).toBeNull();
    } finally {
      dialog.resolve({ isConfirmed: false });
    }
    await navigation;
    await expectUnlocked();
    expect(loginHttp).not.toHaveBeenCalled();
  });

  it("서버의 중복 로그인 응답을 확인창과 재시도로 연결한다", async () => {
    const confirmation = deferred<boolean>();
    const retryResponse = deferred<AxiosResponse>();
    loginHttp.mockRejectedValueOnce(httpError(401, { username: FIXTURE_USER.username, isDupIdLogin: true }))
      .mockReturnValueOnce(retryResponse.promise);
    confirmDuplicate.mockReturnValueOnce(confirmation.promise);
    submit();
    await vi.waitFor(() => expect(confirmDuplicate).toHaveBeenCalledTimes(1));
    expectLocked(true);

    confirmation.resolve(true);
    await vi.waitFor(() => expect(loginHttp).toHaveBeenCalledTimes(2));
    expectLocked(true);
    authInfoHttp.mockResolvedValueOnce(response({ rslt: true, rsltObj: FIXTURE_USER }));
    retryResponse.resolve(response({ rslt: true }));
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("journal-day-home"));
    expect(useAuthStore().loginAction).toBeNull();
  });

  it.each(["isCredentialExpired", "needsPasswordReset"])("서버의 %s 응답으로 비밀번호 변경 입력을 연다", async (action) => {
    loginHttp.mockRejectedValueOnce(httpError(401, {
      username: FIXTURE_USER.username, [action]: true, passwordToken: FIXTURE_PASSWORD_TOKEN,
    }));
    submit();
    await expectUnlocked();

    expect(showPasswordChange).toHaveBeenCalledTimes(1);
    expect(el.querySelector<HTMLInputElement>("#loginUsername")!.value).toBe(FIXTURE_USER.username);
    expect(useAuthStore().loginAction?.passwordToken).toBe(FIXTURE_PASSWORD_TOKEN);
    expect(el.querySelector<HTMLInputElement>("#currPw")!.disabled).toBe(false);
    expect(authInfoHttp).not.toHaveBeenCalled();
  });
});
