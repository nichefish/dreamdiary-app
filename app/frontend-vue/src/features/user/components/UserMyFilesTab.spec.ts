/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi, type SpyInstance } from "vitest";
import { createApp, nextTick, type App } from "vue";
import axios, { AxiosError, type AxiosRequestConfig } from "axios";
import UserMyFilesTab from "./UserMyFilesTab.vue";

const { auth, requestError } = vi.hoisted(() => ({ auth: { isAuthenticated: true, user: { username: "FIXTURE_ALPHA" } }, requestError: vi.fn() }));
vi.mock("@/shared/auth/stores/auth", async () => {
  const { reactive } = await import("vue");
  const state = reactive(auth);
  return { useAuthStore: () => state };
});
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalRequestError: requestError,
  getAjaxResponseMessage: (error: AxiosError<{ message: string }>) => error.response?.data.message }));
import { useAuthStore } from "@/shared/auth/stores/auth";

const FIXTURE_NAME = "가상 + # 파일.apk";
const FIXTURE_FILE = { name: FIXTURE_NAME, size: 1234, modifiedAt: "2024-02-29T12:00:00Z" };
const FIXTURE_LIST = { folder: "101", maxRequestBytes: 500 * 1024 ** 2, files: [FIXTURE_FILE] };
const response = (value = FIXTURE_LIST) => ({ data: { rslt: true, rsltObj: value } });
const deferred = () => { let resolve!: (value: unknown) => void; let reject!: (error: unknown) => void;
  return { promise: new Promise((yes, no) => { resolve = yes; reject = no; }), resolve, reject }; };
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); };
let app: App, el: HTMLDivElement;
let get: SpyInstance<[url: string, config?: AxiosRequestConfig<unknown>], Promise<unknown>>;
let post: SpyInstance<[url: string, data?: unknown, config?: AxiosRequestConfig<unknown>], Promise<unknown>>;
beforeEach(async () => {
  vi.clearAllMocks();
  Object.assign(useAuthStore(), { isAuthenticated: true, user: { username: "FIXTURE_ALPHA" } });
  get = vi.spyOn(axios, "get").mockResolvedValue(response());
  post = vi.spyOn(axios, "post").mockResolvedValue({ data: { rslt: true, rsltObj: FIXTURE_FILE } });
  el = document.createElement("div"); document.body.appendChild(el);
  app = createApp(UserMyFilesTab); app.mount(el); await flush();
});
afterEach(() => { app.unmount(); el.remove(); vi.restoreAllMocks(); });
function select(size = 4) {
  const picker = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(picker, "files", { value: [new File(["x".repeat(size)], FIXTURE_NAME)], configurable: true });
  picker.dispatchEvent(new Event("change", { bubbles: true }));
}
function submit() { el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }
function refresh() { el.querySelector<HTMLButtonElement>('form button[type="button"]')!.click(); }
function axiosFailure(status?: number) {
  return new AxiosError("FIXTURE_FAILURE", undefined, undefined, undefined,
    status ? { data: { message: "FIXTURE_SAFE_ERROR" }, status, statusText: "", headers: {}, config: {} } as never : undefined);
}

it("본인 폴더와 파일을 표시하고 소유자·토큰 없는 인코딩된 다운로드 주소를 만든다", () => {
  expect(el.textContent).toContain(FIXTURE_NAME);
  expect(el.querySelector("code")?.textContent).toBe("101");
  expect(el.querySelector("a")?.getAttribute("href")).toBe(`/api/my/files/download?name=${encodeURIComponent(FIXTURE_NAME)}`);
  expect(get).toHaveBeenCalledTimes(1);
});

it("업로드 연타를 막고 실제 응답 뒤 목록을 한 번 조회한다", async () => {
  const pending = deferred(); post.mockReturnValueOnce(pending.promise);
  select(); submit(); submit(); await flush();
  expect(post).toHaveBeenCalledTimes(1);
  const config = post.mock.calls[0][2]!;
  expect(config.headers!["X-Requested-With"]).toBe("XMLHttpRequest");
  config.onUploadProgress!({ loaded: 100, total: 100, bytes: 100 }); await nextTick();
  expect(el.textContent).toContain("100% ");
  expect(el.textContent).not.toContain("personal-files.upload.success");
  pending.resolve({ data: { rslt: true, rsltObj: FIXTURE_FILE } }); await flush();
  expect(get).toHaveBeenCalledTimes(2);
  expect(el.textContent).toContain("personal-files.upload.success");
  expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
});

it("이름 충돌은 기존 목록과 선택 파일을 보존하고 자동 재전송하지 않는다", async () => {
  post.mockRejectedValueOnce(axiosFailure(409));
  select(); submit(); await flush();
  expect(el.textContent).toContain("FIXTURE_SAFE_ERROR");
  expect(el.textContent).toContain(FIXTURE_NAME);
  expect(post).toHaveBeenCalledTimes(1); expect(get).toHaveBeenCalledTimes(1);
  expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
});

it("응답 없는 업로드는 결과 확인을 안내하고 파일 재선택 전 중복 전송을 막는다", async () => {
  post.mockRejectedValueOnce(axiosFailure());
  select(); submit(); await flush();
  expect(el.textContent).toContain("personal-files.upload.uncertain");
  submit(); await flush(); expect(post).toHaveBeenCalledTimes(1);
  refresh(); await flush(); expect(get).toHaveBeenCalledTimes(2); expect(post).toHaveBeenCalledTimes(1);
});

it.each([false, true])("DD-172: 업로드 미확정은 이전 GET 또는 뒤따른 조회 실패로 사라지지 않는다 (%s)", async (oldFails) => {
  const old = deferred();
  get.mockReturnValueOnce(old.promise);
  post.mockRejectedValueOnce(axiosFailure());
  refresh(); await flush();
  select(); submit(); await flush();
  expect(el.textContent).toContain("personal-files.upload.uncertain");

  if (oldFails) old.reject(axiosFailure(500));
  else old.resolve(response());
  await flush();
  expect(el.textContent).toContain("personal-files.upload.uncertain");
  get.mockRejectedValueOnce(axiosFailure(500));
  refresh(); await flush();
  expect(el.textContent).toContain("personal-files.upload.uncertain");
  expect(el.textContent).toContain("FIXTURE_SAFE_ERROR");
  refresh(); await flush();
  expect(el.textContent).not.toContain("personal-files.upload.uncertain");
  expect(el.textContent).not.toContain("FIXTURE_SAFE_ERROR");
  expect(el.textContent).toContain(FIXTURE_NAME);
  expect(post).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(4);
});

it("업로드 성공 뒤 조회 실패는 성공과 조회 오류를 함께 남기며 조회만 재시도한다", async () => {
  get.mockRejectedValueOnce(axiosFailure(500));
  select(); submit(); await flush();
  expect(el.textContent).toContain("personal-files.upload.success"); expect(el.textContent).toContain("FIXTURE_SAFE_ERROR");
  refresh(); await flush();
  expect(post).toHaveBeenCalledTimes(1); expect(get).toHaveBeenCalledTimes(3);
});

it("목록 실패를 빈 결과로 바꾸지 않고 이전 파일을 유지한다", async () => {
  get.mockRejectedValueOnce(axiosFailure(500));
  refresh(); await flush();
  expect(el.textContent).toContain("FIXTURE_SAFE_ERROR"); expect(el.textContent).toContain(FIXTURE_NAME);
  expect(el.textContent).not.toContain("personal-files.empty");
});

it("계정이 바뀌면 이전 업로드 응답과 선택 파일을 새 보관함에 반영하지 않는다", async () => {
  const pending = deferred(); post.mockReturnValueOnce(pending.promise);
  select(); submit(); await flush();
  const oldSignal = post.mock.calls[0][2]!.signal!;
  get.mockResolvedValueOnce(response({ ...FIXTURE_LIST, folder: "202", files: [] }));
  useAuthStore().user = { username: "FIXTURE_BETA" } as never; await flush();
  expect(oldSignal.aborted).toBe(true); expect(el.textContent).not.toContain(FIXTURE_NAME);
  pending.resolve({ data: { rslt: true, rsltObj: FIXTURE_FILE } }); await flush();
  expect(el.querySelector("code")?.textContent).toBe("202");
  expect(el.textContent).not.toContain("personal-files.upload.success");
});

it("같은 계정의 인증 정보 갱신은 업로드와 선택 파일을 초기화하지 않는다", async () => {
  const pending = deferred(); post.mockReturnValueOnce(pending.promise);
  select(); submit(); await flush();
  const signal = post.mock.calls[0][2]!.signal!;
  useAuthStore().user = { username: "FIXTURE_ALPHA" } as never; await flush();
  expect(signal.aborted).toBe(false); expect(get).toHaveBeenCalledTimes(1);
  pending.resolve({ data: { rslt: true, rsltObj: FIXTURE_FILE } }); await flush();
  expect(el.textContent).toContain("personal-files.upload.success");
});

it("요청 한도 이상의 파일은 전송 전에 안내한다", async () => {
  get.mockResolvedValueOnce(response({ ...FIXTURE_LIST, maxRequestBytes: 4 })); refresh(); await flush();
  select(4); submit(); await flush();
  expect(el.textContent).toContain("personal-files.size.exceeded"); expect(post).not.toHaveBeenCalled();
});
