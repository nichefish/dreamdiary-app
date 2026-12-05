/**
 * auth store 인증 확인·사용자 세션 초기화 계약.
 * 짧은 신선도 재사용과 동시 요청 병합, 로그아웃 전 응답 폐기를 함께 고정한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { AxiosError, type AxiosResponse } from "axios";
import { AuthVerificationError } from "@/shared/utils/authError";

vi.mock("@metronic/core/services/ApiService", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("@/features/journal/stores/journalModal", () => ({
  preloadCategoryMaps: vi.fn(() => Promise.resolve()),
  useJournalModalStore: () => ({ resetCategoryMaps: vi.fn() }),
}));
vi.mock("@/features/prospective/keep/stores/prospectiveKeepCategoryMap", () => ({
  useProspectiveKeepCategoryMapStore: () => ({ reset: vi.fn() }),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({ t: (key: string) => key }),
}));
vi.mock("@/shared/utils/metronicReinit", () => ({
  reinitMetronicAfterDom: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/shared/menu/stores/menu", () => ({
  useMenuStore: () => ({ resetMenu: vi.fn() }),
}));

import { useJournalStore } from "@/features/journal/stores/journal";
import ApiService from "@metronic/core/services/ApiService";
import {
  AUTH_VERIFICATION_FRESHNESS_MS,
  useAuthStore,
  type AuthUser,
} from "./auth";

const FIXTURE_AUTH_USER: AuthUser = {
  username: "fixture-user",
  nickname: "Fixture User",
  email: "fixture@example.invalid",
  profileImageUrl: "",
  roles: [],
  isMngr: false,
  isDev: false,
};

const mockedApiGet = vi.mocked(ApiService.get);
const mockedApiPost = vi.mocked(ApiService.post);
type ApiGetResponse = Awaited<ReturnType<typeof ApiService.get>>;
const FIXTURE_CREDENTIALS = { username: FIXTURE_AUTH_USER.username, password: "Fixture-password-1!" };
const FIXTURE_SERVER_MESSAGE = "가상 인증 요청 실패";
const FIXTURE_PASSWORD_TOKEN = "fixture-password-token";

/** HTTP 상태와 서버 본문을 보존하는 Axios 오류 픽스처. */
function httpError(status: number, rsltMap?: Record<string, unknown>): AxiosError {
  return new AxiosError(FIXTURE_SERVER_MESSAGE, "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    data: { rslt: false, message: FIXTURE_SERVER_MESSAGE, rsltMap },
  } as AxiosResponse);
}

/** 정상 인증 확인 Axios 응답 픽스처. */
function verifiedResponse(): ApiGetResponse {
  return {
    data: { rslt: true, rsltObj: FIXTURE_AUTH_USER },
  } as unknown as ApiGetResponse;
}

/** 응답 타이밍을 테스트가 직접 제어하기 위한 deferred 헬퍼. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** node 환경의 저널 store 초기화를 위한 in-memory localStorage stub. */
function makeLocalStorageStub() {
  const bag = new Map<string, string>();
  return {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => void bag.set(key, value),
    removeItem: (key: string) => void bag.delete(key),
    clear: () => bag.clear(),
  };
}

describe("auth store 인증 확인과 사용자 세션 초기화", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeLocalStorageStub());
    setActivePinia(createPinia());
    mockedApiGet.mockReset();
    mockedApiPost.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("purgeAuth 는 저널 태그 클라우드 상태를 초기화한다", () => {
    const journalStore = useJournalStore();
    const resetTagCloudState = vi.spyOn(journalStore, "resetTagCloudState");
    const authStore = useAuthStore();

    authStore.purgeAuth();

    expect(resetTagCloudState).toHaveBeenCalledTimes(1);
  });

  it("동시 verifyAuth 는 진행 중 서버 요청을 공유한다", async () => {
    const response = deferred<ApiGetResponse>();
    mockedApiGet.mockReturnValueOnce(response.promise);
    const authStore = useAuthStore();

    const first = authStore.verifyAuth();
    const second = authStore.verifyAuth();
    expect(mockedApiGet).toHaveBeenCalledTimes(1);

    response.resolve(verifiedResponse());
    await Promise.all([first, second]);
    expect(authStore.isAuthenticated).toBe(true);
  });

  it("신선도 구간의 라우트 인증 확인은 서버 요청을 재사용한다", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    mockedApiGet.mockResolvedValue(verifiedResponse());
    const authStore = useAuthStore();

    await authStore.verifyAuth();
    now.mockReturnValue(1_000 + AUTH_VERIFICATION_FRESHNESS_MS - 1);
    await authStore.verifyAuth();

    expect(mockedApiGet).toHaveBeenCalledTimes(1);
  });

  it("신선도 만료와 force 옵션은 서버 인증 정보를 다시 조회한다", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    mockedApiGet.mockResolvedValue(verifiedResponse());
    const authStore = useAuthStore();

    await authStore.verifyAuth();
    await authStore.verifyAuth({ force: true });
    now.mockReturnValue(1_000 + AUTH_VERIFICATION_FRESHNESS_MS);
    await authStore.verifyAuth();

    expect(mockedApiGet).toHaveBeenCalledTimes(3);
  });

  it("purgeAuth 전에 시작한 인증 성공 응답은 로그인 상태를 복원하지 않는다", async () => {
    const response = deferred<ApiGetResponse>();
    mockedApiGet.mockReturnValueOnce(response.promise);
    const authStore = useAuthStore();

    const verification = authStore.verifyAuth();
    authStore.purgeAuth();
    response.resolve(verifiedResponse());
    await verification;

    expect(authStore.isAuthenticated).toBe(false);
    expect(authStore.user).toBeNull();
  });

  it("로그인 성공 응답 뒤 강제 인증 확인이 끝나야 로그인을 완료한다", async () => {
    const store = useAuthStore();
    mockedApiGet.mockResolvedValueOnce(verifiedResponse());
    await store.verifyAuth();
    mockedApiGet.mockClear();
    mockedApiPost.mockResolvedValueOnce({ data: { rslt: true } } as ApiGetResponse);
    const verification = deferred<ApiGetResponse>();
    const verificationStarted = deferred<void>();
    mockedApiGet.mockImplementationOnce(() => {
      verificationStarted.resolve();
      return verification.promise;
    });
    let completed = false;

    const login = store.login(FIXTURE_CREDENTIALS).then(() => { completed = true; });
    await verificationStarted.promise;
    expect(mockedApiPost).toHaveBeenCalledWith("/api/auth/login", FIXTURE_CREDENTIALS);
    expect(mockedApiGet).toHaveBeenCalledWith("/api/auth/get-auth-info");
    expect(completed).toBe(false);

    verification.resolve(verifiedResponse());
    await login;
    expect(completed).toBe(true);
    expect(store.isAuthenticated).toBe(true);
    expect(store.errors).toEqual([]);
  });

  it.each(["응답에 사용자 정보 없음", "미인증 401"])("POST 수락 후 세션 확인 실패는 로그인 실패다: %s", async (scenario) => {
    mockedApiPost.mockResolvedValueOnce({ data: { rslt: true } } as ApiGetResponse);
    if (scenario === "미인증 401") mockedApiGet.mockRejectedValueOnce(httpError(401));
    else mockedApiGet.mockResolvedValueOnce({ data: { rslt: true } } as ApiGetResponse);

    const store = useAuthStore();
    await expect(store.login(FIXTURE_CREDENTIALS)).rejects.toThrow("auth.verification.failure");
    expect(store.errors).toEqual(["auth.verification.failure"]);
    expect(store.isAuthenticated).toBe(false);
    expect(store.user).toBeNull();
    expect(store.loginAction).toBeNull();
    expect(mockedApiPost).toHaveBeenCalledTimes(1);
    expect(mockedApiGet).toHaveBeenCalledTimes(1);
  });

  it("무효화된 강제 인증 확인 응답을 로그인 성공으로 처리하지 않는다", async () => {
    mockedApiPost.mockResolvedValueOnce({ data: { rslt: true } } as ApiGetResponse);
    const response = deferred<ApiGetResponse>();
    const started = deferred<void>();
    mockedApiGet.mockImplementationOnce(() => {
      started.resolve();
      return response.promise;
    });
    const store = useAuthStore();
    const rejection = expect(store.login(FIXTURE_CREDENTIALS)).rejects.toThrow("auth.verification.failure");
    await started.promise;
    store.purgeAuth();
    mockedApiGet.mockResolvedValueOnce(verifiedResponse());
    await store.verifyAuth();
    response.resolve(verifiedResponse());
    await rejection;
    expect(store.isAuthenticated).toBe(true);
    expect(store.user?.username).toBe(FIXTURE_AUTH_USER.username);
    expect(mockedApiPost).toHaveBeenCalledTimes(1);
    expect(mockedApiGet).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 500])("로그인 HTTP %s 실패는 서버 메시지를 보존하고 인증 확인을 호출하지 않는다", async (status) => {
    const error = httpError(status);
    mockedApiPost.mockRejectedValueOnce(error);
    const store = useAuthStore();

    await expect(store.login(FIXTURE_CREDENTIALS)).rejects.toBe(error);
    expect(store.errors).toEqual([FIXTURE_SERVER_MESSAGE]);
    expect(store.loginAction).toBeNull();
    expect(store.isAuthenticated).toBe(false);
    expect(mockedApiGet).not.toHaveBeenCalled();
  });

  it.each(["isDupIdLogin", "isCredentialExpired", "needsPasswordReset"] as const)(
    "로그인 실패의 %s 후속 조치와 사용자·토큰을 보존한다",
    async (action) => {
      mockedApiPost.mockRejectedValueOnce(httpError(401, {
        username: FIXTURE_AUTH_USER.username,
        [action]: true,
        passwordToken: FIXTURE_PASSWORD_TOKEN,
      }));
      const store = useAuthStore();

      await expect(store.login(FIXTURE_CREDENTIALS)).rejects.toBeInstanceOf(AxiosError);
      expect(store.errors).toEqual([FIXTURE_SERVER_MESSAGE]);
      expect(store.loginAction).toMatchObject({
        username: FIXTURE_AUTH_USER.username, [action]: true, passwordToken: FIXTURE_PASSWORD_TOKEN,
      });
      expect(mockedApiGet).not.toHaveBeenCalled();
    },
  );

  it("HTTP 성공 안의 rslt=false도 로그인 실패와 후속 조치로 전달한다", async () => {
    mockedApiPost.mockResolvedValueOnce({ data: {
      rslt: false,
      message: FIXTURE_SERVER_MESSAGE,
      rsltMap: { username: FIXTURE_AUTH_USER.username, needsPasswordReset: true },
    } } as ApiGetResponse);
    const store = useAuthStore();

    await expect(store.login(FIXTURE_CREDENTIALS)).rejects.toThrow(FIXTURE_SERVER_MESSAGE);
    expect(store.errors).toEqual([FIXTURE_SERVER_MESSAGE]);
    expect(store.loginAction).toMatchObject({ username: FIXTURE_AUTH_USER.username, needsPasswordReset: true });
    expect(mockedApiGet).not.toHaveBeenCalled();
  });

  it("로그인 통신 오류는 서버 후속 조치 없이 원래 오류를 전달한다", async () => {
    const error = new AxiosError(FIXTURE_SERVER_MESSAGE, "ERR_NETWORK");
    mockedApiPost.mockRejectedValueOnce(error);
    const store = useAuthStore();

    await expect(store.login(FIXTURE_CREDENTIALS)).rejects.toBe(error);
    expect(store.errors).toEqual([]);
    expect(store.loginAction).toBeNull();
    expect(mockedApiGet).not.toHaveBeenCalled();
  });

  it("인증 확인 HTTP 401만 현재 인증을 해제한다", async () => {
    const store = useAuthStore();
    mockedApiGet.mockResolvedValueOnce(verifiedResponse());
    await store.verifyAuth();
    mockedApiGet.mockRejectedValueOnce(httpError(401));

    await store.verifyAuth({ force: true });
    expect(store.isAuthenticated).toBe(false);
    expect(store.user).toBeNull();
  });

  it.each([403, 500, undefined])("인증 확인 %s 오류는 현재 인증을 보존하고 인증 확인 오류로 전달한다", async (status) => {
    const store = useAuthStore();
    mockedApiGet.mockResolvedValueOnce(verifiedResponse());
    await store.verifyAuth();
    mockedApiGet.mockRejectedValueOnce(status === undefined
      ? new AxiosError(FIXTURE_SERVER_MESSAGE, "ERR_NETWORK") : httpError(status));

    const verification = store.verifyAuth({ force: true });
    await expect(verification).rejects.toBeInstanceOf(AuthVerificationError);
    await expect(verification).rejects.toMatchObject({
      status,
      message: status === undefined ? "auth.verification.failure" : FIXTURE_SERVER_MESSAGE,
    });
    expect(store.isAuthenticated).toBe(true);
    expect(store.user?.username).toBe(FIXTURE_AUTH_USER.username);
  });
});
