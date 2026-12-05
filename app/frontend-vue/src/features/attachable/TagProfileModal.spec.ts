/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import TagProfileModal from "./TagProfileModal.vue";
import { useTagProfileModalStore } from "./stores/tagProfileModal";
import { swalConfirm, swalAjaxResult } from "@/shared/utils/swal";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: vi.fn(), swalAjaxResult: vi.fn(), swalRequestError: vi.fn(),
}));
const FIXTURE_A = { id: "1", tagId: "91", contentType: "JOURNAL_DREAM", name: "FIXTURE_A" };
const FIXTURE_B = { id: "2", tagId: "92", contentType: "JOURNAL_DIARY", content: "FIXTURE_B" };
let app: App;
let el: HTMLElement;
let store: ReturnType<typeof useTagProfileModalStore>;
const success = vi.fn();
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(swalConfirm).mockResolvedValue(true);
  vi.mocked(axios.get).mockResolvedValue({ data: { rslt: true, rsltList: [] } });
  el = document.createElement("div"); document.body.append(el);
  const pinia = createPinia();
  store = useTagProfileModalStore(pinia);
  app = createApp({ render: () => h(TagProfileModal, { onSuccess: success }) }).use(pinia);
  app.mount(el);
  await store.openTagProfile(FIXTURE_A); await nextTick();
});
afterEach(() => { app.unmount(); el.remove(); delete (window as any).JournalDayTagProfileVueApp; });
function button(kind: string) {
  return el.querySelector<HTMLButtonElement>(".modal-footer .btn-" + kind)!;
}
async function switchDraft(same = false) {
  button("light").click();
  await store.openTagProfile(same ? { ...FIXTURE_A, content: FIXTURE_B.content } : FIXTURE_B);
  await nextTick();
}
async function settle() { await new Promise(resolve => setTimeout(resolve, 0)); }
it.each(["save", "delete", "same", "failure"])("이전 변경 응답이 새 창을 건드리지 않는다 (%s)", async (scenario) => {
  const write = pending<any>();
  const api = scenario === "delete" ? axios.delete : axios.post;
  vi.mocked(api).mockReturnValueOnce(write.promise);
  button(scenario === "delete" ? "light-danger" : "primary").click();
  await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api).mock.calls[0]?.[0]).toContain("/91/profile");
  await switchDraft(scenario === "same");
  expect(button("primary").disabled).toBe(false);
  write.resolve({ data: { rslt: scenario !== "failure" } });
  await settle();
  expect(store.tagProfileOpen).toBe(true);
  expect(store.tagProfileModel.content).toBe(FIXTURE_B.content);
  expect(swalAjaxResult).not.toHaveBeenCalled();
  if (scenario !== "failure") expect(success).toHaveBeenCalledWith(FIXTURE_A.contentType);
  else expect(success).not.toHaveBeenCalled();
});
it("다른 창에서 늦은 확인 버튼을 눌러도 이전 저장을 전송하지 않는다", async () => {
  const confirm = pending<boolean>();
  vi.mocked(swalConfirm).mockReturnValueOnce(confirm.promise);
  button("primary").click();
  await switchDraft();
  confirm.resolve(true);
  await settle();
  expect(axios.post).not.toHaveBeenCalled();
});
it.each(["primary", "light-danger"])("현재 변경의 성공 안내 중 다른 창을 열어도 원래 유형을 갱신한다 (%s)", async kind => {
  const guide = pending<undefined>();
  vi.mocked(swalAjaxResult).mockReturnValueOnce(guide.promise);
  vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true } });
  vi.mocked(axios.delete).mockResolvedValue({ data: { rslt: true } });
  button(kind).click();
  await vi.waitFor(() => expect(store.tagProfileOpen).toBe(false));
  await store.openTagProfile(FIXTURE_B);
  guide.resolve(undefined); await settle();
  expect(store.tagProfileOpen).toBe(true);
  expect(success).toHaveBeenCalledWith(FIXTURE_A.contentType);
});
