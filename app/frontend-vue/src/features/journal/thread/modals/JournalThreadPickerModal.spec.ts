// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import { Modal } from "bootstrap";
import axios from "axios";
import JournalThreadPickerModal from "./JournalThreadPickerModal.vue";
import { useJournalThreadStore } from "../../stores/journalThread";

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => true) }));
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn(async () => true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/journal/stores/journalThread", async () => {
  const { defineStore } = await import("pinia");
  const { createJournalThreadPicker } = await import("../../stores/journalThreadPicker");
  return { useJournalThreadStore: defineStore("fixture-picker", () => ({
    ...createJournalThreadPicker({ t: (key) => key }),
    detailModel: { id: 1 }, detailRelatedThreads: [{ targetId: 2 }], addRelatedThread: add,
  })) };
});

function rows(...ids: number[]) {
  return { data: { rslt: true, rsltObj: { content: ids.map((id) => ({ id, title: `합성 스레드 ${id}` })) } } };
}
function delayed() {
  let resolve!: (value: ReturnType<typeof rows>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof rows>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function mount() {
  vi.mocked(axios.get).mockReset();
  add.mockClear();
  const pinia = createPinia(), store = useJournalThreadStore(pinia);
  const el = document.createElement("div");
  document.body.append(el);
  const app = createApp(JournalThreadPickerModal).use(pinia);
  app.mount(el);
  const root = el.querySelector<HTMLElement>(".modal")!;
  const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
  const search = (keyword: string, viaEnter = false) => {
    input.value = keyword;
    input.dispatchEvent(new Event("input"));
    if (viaEnter) input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    else root.querySelector<HTMLButtonElement>(".modal-body .btn-primary")!.click();
  };
  return { store, el, root, search, unmount() {
    app.unmount(); el.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
  } };
}
const settle = () => new Promise((done) => setTimeout(done, 0));

it("실제 검색 버튼과 Enter가 겹쳐도 최근 결과만 선택할 수 있다", async () => {
  const f = mount();
  try {
    const first = delayed(), later = delayed();
    vi.mocked(axios.get).mockResolvedValueOnce(rows())
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(later.promise);
    await f.store.openPicker();
    await vi.waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));
    f.search("합성 이전");
    f.search("합성 현재", true);
    later.resolve(rows(1, 2, 202));
    await vi.waitFor(() => expect(f.el.textContent).toContain("합성 스레드 202"));
    first.resolve(rows(101));
    await settle(); await nextTick();
    expect(f.el.textContent).not.toContain("합성 스레드 101");
    const results = Array.from(f.root.querySelectorAll<HTMLElement>(".cursor-pointer"));
    const addButton = f.root.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!;
    results[0].click(); results[1].click(); await nextTick();
    expect(addButton.disabled).toBe(true);
    results[2].click(); await nextTick(); addButton.click();
    expect(add).toHaveBeenCalledWith(1, 202);
  } finally { f.unmount(); }
});

it("닫고 다시 연 피커의 조회 중에는 이전 실패를 무시한다", async () => {
  const f = mount();
  try {
    const first = delayed(), later = delayed();
    vi.mocked(axios.get).mockReturnValueOnce(first.promise).mockReturnValueOnce(later.promise);
    await f.store.openPicker();
    await vi.waitFor(() => expect(f.root.classList.contains("show")).toBe(true));
    Modal.getInstance(f.root)!.hide();
    await f.store.openPicker();
    await vi.waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
    first.reject(new Error("낡은 가상 오류"));
    await settle(); await nextTick();
    expect(f.store.pickerLoading).toBe(true);
    later.resolve(rows(202));
    await vi.waitFor(() => expect(f.root.classList.contains("show")).toBe(true));
    expect(f.el.textContent).toContain("합성 스레드 202");
    expect(f.store.pickerSearchError).toBeNull();
  } finally { f.unmount(); }
});

it("현재 실패는 정상 빈 결과와 다르고 이전 성공 행은 보존한다", async () => {
  const f = mount();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    vi.mocked(axios.get).mockResolvedValueOnce(rows(202))
      .mockRejectedValueOnce(new Error("현재 가상 오류")).mockResolvedValueOnce(rows());
    await f.store.openPicker();
    await vi.waitFor(() => expect(f.el.textContent).toContain("합성 스레드 202"));
    f.search("실패 검색");
    await vi.waitFor(() => expect(f.el.textContent).toContain("journal.thread.related.picker.load.failure"));
    expect(f.store.pickerSearchResults.map((row) => row.id)).toEqual([202]);
    f.search("빈 검색", true);
    await vi.waitFor(() => expect(f.el.textContent).toContain("common.search.rslt.empty"));
    expect(f.store.pickerSearchError).toBeNull();
  } finally { log.mockRestore(); f.unmount(); }
});

it.each([true, false])("이전 저장 결과가 새 피커의 선택과 저장을 건드리지 않는다 (%s)", async (oldResult) => {
  const f = mount();
  let finishFirst!: (ok: boolean) => void;
  let finishSecond!: (ok: boolean) => void;
  add.mockImplementationOnce(() => new Promise<boolean>((done) => { finishFirst = done; }))
    .mockImplementationOnce(() => new Promise<boolean>((done) => { finishSecond = done; }));
  try {
    vi.mocked(axios.get).mockResolvedValueOnce(rows(202)).mockResolvedValueOnce(rows(303));
    await f.store.openPicker();
    await vi.waitFor(() => expect(f.el.textContent).toContain("합성 스레드 202"));
    const addButton = f.root.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!;
    f.root.querySelector<HTMLElement>(".cursor-pointer")!.click();
    await nextTick();
    addButton.click();
    expect(add).toHaveBeenNthCalledWith(1, 1, 202);
    f.store.closePicker();
    await nextTick();
    await f.store.openPicker();
    await vi.waitFor(() => expect(f.el.textContent).toContain("합성 스레드 303"));
    f.root.querySelector<HTMLElement>(".cursor-pointer")!.click();
    await nextTick();
    expect(addButton.disabled).toBe(false);
    addButton.click();
    expect(add).toHaveBeenNthCalledWith(2, 1, 303);
    await nextTick();
    expect(addButton.disabled).toBe(true);
    finishFirst(oldResult);
    await settle();
    expect(f.store.pickerOpen).toBe(true);
    expect(addButton.disabled).toBe(true);
    expect(f.el.textContent).toContain("합성 스레드 303");
    finishSecond(true);
    await vi.waitFor(() => expect(f.store.pickerOpen).toBe(false));
    expect(add).toHaveBeenCalledTimes(2);
  } finally {
    finishFirst?.(false);
    finishSecond?.(false);
    f.unmount();
    add.mockReset().mockResolvedValue(true);
  }
});
