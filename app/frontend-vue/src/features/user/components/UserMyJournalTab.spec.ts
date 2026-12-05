/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import UserMyJournalTab from "./UserMyJournalTab.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn().mockResolvedValue(true), swalAlert: vi.fn() }));
const FIXTURE_READ = "FIXTURE_SETTING_READ_FAILED";
const FIXTURE_WRITE = "FIXTURE_SETTING_SAVE_FAILED";
const setting = (defaultEntryView: string) => ({ data: { rslt: true, rsltObj: { defaultEntryView } } });
let app: App;
let el: HTMLElement;
function mount() {
  el = document.createElement("div"); document.body.append(el);
  app = createApp(UserMyJournalTab).use(createPinia()); app.mount(el);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(axios.get).mockReset(); });
afterEach(() => { app.unmount(); el.remove(); });
const retry = () => el.querySelector<HTMLButtonElement>(".alert button");
const select = () => el.querySelector<HTMLSelectElement>("select");
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }

it.each(["DAILY", "WEEKLY", "MONTHLY"])("읽지 못한 설정은 선택지로 표시하지 않고 실제 값만 복원 (%s)", async serverView => {
  let finish!: (value: any) => void;
  vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_READ } })
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  mount();
  await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_READ));
  expect(select()).toBeNull();
  expect(el.querySelector('button[type="submit"]')).toBeNull();
  const control = retry()!;
  control.click(); control.click(); await render();
  expect(axios.get).toHaveBeenCalledTimes(2);
  expect(axios.put).not.toHaveBeenCalled();
  finish(setting(serverView)); await render();
  expect(select()?.value).toBe(serverView);
  expect(el.textContent).not.toContain(FIXTURE_READ);
  expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
});

it("저장만 실패하면 편집 중인 값을 남긴다", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce(setting("DAILY"));
  vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_WRITE } });
  mount();
  await vi.waitFor(() => expect(select()?.value).toBe("DAILY"));
  select()!.value = "WEEKLY";
  select()!.dispatchEvent(new Event("change", { bubbles: true })); await render();
  el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(el.textContent).toContain(FIXTURE_WRITE));
  expect(select()?.value).toBe("WEEKLY");
  expect(retry()).toBeNull();
  expect(axios.get).toHaveBeenCalledTimes(1);
  expect(axios.put).toHaveBeenCalledTimes(1);
});
