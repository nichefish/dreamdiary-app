/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import JournalDayHome from "./JournalDayHome.vue";
import { reportRuntimeError } from "@/shared/utils/appRuntimeStatus";
const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("vue-router", () => ({ useRouter: () => ({ replace }) }));
vi.mock("axios", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/shared/utils/appRuntimeStatus", () => ({ reportRuntimeError: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
const FIXTURE_READ_ERROR = "FIXTURE_SETTING_FAILURE";
const FIXTURE_ROUTE_ERROR = "FIXTURE_ROUTE_FAILURE";
const FIXTURE_API = "/api/journal/settings/me";
const setting = (defaultEntryView: string) => ({ data: { rslt: true, rsltObj: { defaultEntryView } } });
const fail = { data: { rslt: false, message: FIXTURE_READ_ERROR } };
let app: App;
let el: HTMLElement;
function mount() {
  el = document.createElement("div"); document.body.append(el);
  app = createApp(JournalDayHome).use(createPinia());
  app.mount(el);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(axios.get).mockReset(); replace.mockReset(); });
afterEach(() => { app.unmount(); el.remove(); });
it("설정 실패만 지역 오류로 표시하고, 다시 시도하면 확정된 주간 화면을 연다", async () => {
  let settle!: (value: any) => void;
  vi.mocked(axios.get).mockResolvedValueOnce(fail).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
  mount();
  await vi.waitFor(() => expect(el.querySelector('[role="alert"]')).not.toBeNull());
  expect(reportRuntimeError).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
  const retry = el.querySelector("button")!;
  retry.click(); retry.click(); await nextTick();
  expect(vi.mocked(axios.get).mock.calls.map(([url]) => url)).toEqual([FIXTURE_API, FIXTURE_API]);
  settle(setting("WEEKLY"));
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith({ name: "journal-weekly" }));
  expect(axios.put).not.toHaveBeenCalled();
});
it("반복 실패는 조회만 재시도하도록 유지한다", async () => {
  vi.mocked(axios.get).mockResolvedValue(fail);
  mount();
  await vi.waitFor(() => expect(el.querySelector("button")).not.toBeNull());
  el.querySelector("button")!.click();
  await vi.waitFor(() => expect(el.querySelector("button")).not.toBeNull());
  expect(axios.get).toHaveBeenCalledTimes(2);
  expect(replace).not.toHaveBeenCalled();
});
it("설정 성공 후 라우터 예외는 기존 전역 오류 경로를 사용한다", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce(setting("MONTHLY"));
  const error = new Error(FIXTURE_ROUTE_ERROR);
  replace.mockRejectedValueOnce(error);
  mount();
  await vi.waitFor(() => expect(reportRuntimeError).toHaveBeenCalledWith(error, "journal-day-home", "runtime.error.navigation"));
  expect(replace).toHaveBeenCalledWith({ name: "journal-monthly" });
  expect(el.querySelector("button")).toBeNull();
});
