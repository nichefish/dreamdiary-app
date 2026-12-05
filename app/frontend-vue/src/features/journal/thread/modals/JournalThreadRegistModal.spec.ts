/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAjaxResult, swalConfirm } from "@/shared/utils/swal";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import JournalThreadRegistModal from "./JournalThreadRegistModal.vue";
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("vue-router", () => ({ useRoute: () => ({ fullPath: "/thread" }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn().mockResolvedValue(true), swalAjaxResult: vi.fn(), swalAlert: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/features/journal/thread/components/JournalThreadEditorForm.vue", () => ({ default: { template: "<span />" } }));
const FIXTURE_FIRST = "FIXTURE_SENT_THREAD";
const FIXTURE_NEXT = "FIXTURE_NEXT_THREAD";
const FIXTURE_ID = 71;
let app: App;
let el: HTMLElement;
let store: ReturnType<typeof useJournalThreadStore>;
function deferred() {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(axios.post).mockReset();
  vi.mocked(axios.get).mockImplementation(async url => ({ data: { rslt: true, rsltList: [], rsltObj: { id: Number(url.split("/").at(-1)), content: "" } } }));
  el = document.createElement("div"); document.body.append(el);
  const pinia = createPinia();
  store = useJournalThreadStore(pinia);
  app = createApp(JournalThreadRegistModal).use(pinia); app.mount(el);
});
afterEach(() => { app.unmount(); el.remove(); });
const save = () => el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!;
function close() {
  const button = el.querySelector<HTMLButtonElement>(".modal-header button")!;
  button.click(); button.click();
}
async function render() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }
async function edit(id: number) {
  await store.openDetail(id);
  await store.openModifyFromDetail(id);
}
it.each(["create", "same", "different", "failure"])("늦은 이전 쓰기는 새 모달 초안과 저장 상태를 바꾸지 않는다 (%s)", async kind => {
  const old = deferred();
  const current = deferred();
  vi.mocked(axios.post).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  if (kind === "same" || kind === "different") await edit(FIXTURE_ID);
  else await store.openRegist();
  store.registModel!.title = FIXTURE_FIRST;
  await nextTick(); save().click();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
  const [url, body] = vi.mocked(axios.post).mock.calls[0]!;
  expect(url).toBe(kind === "same" || kind === "different" ? "/api/journal/threads/" + FIXTURE_ID : "/api/journal/threads");
  expect((body as FormData).get("title")).toBe(FIXTURE_FIRST);
  close(); await nextTick();
  if (kind === "same" || kind === "different") await edit(FIXTURE_ID + (kind === "different" ? 1 : 0));
  else await store.openRegist();
  store.registModel!.title = FIXTURE_NEXT;
  await nextTick();
  el.querySelector(".modal")!.dispatchEvent(new Event("hidden.bs.modal"));
  expect(store.registModel?.title).toBe(FIXTURE_NEXT);
  expect(save().disabled).toBe(false);
  save().click();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
  old.resolve({ data: { rslt: kind !== "failure" } }); await render();
  expect(store.registOpen).toBe(true);
  expect(store.registModel?.title).toBe(FIXTURE_NEXT);
  expect(store.submitting).toBe(true);
  if (kind === "failure") expect(swalAjaxResult).not.toHaveBeenCalled();
  current.resolve({ data: { rslt: true } }); await render();
  expect(store.registOpen).toBe(false);
});
it("교체된 창의 늦은 확인은 현재 모델을 전송하지 않는다", async () => {
  await store.openRegist(); await nextTick();
  const confirm = deferred();
  vi.mocked(swalConfirm).mockReturnValueOnce(confirm.promise);
  save().click(); close(); await nextTick();
  await store.openRegist(); await nextTick();
  confirm.resolve(true); await render();
  expect(axios.post).not.toHaveBeenCalled();
});
