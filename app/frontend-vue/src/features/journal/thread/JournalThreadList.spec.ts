// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import axios from "axios";
import JournalThreadList from "./JournalThreadList.vue";
import { useJournalThreadStore } from "../stores/journalThread";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/user/components/PersonalPrefixManageModal.vue", () => ({ default: { render: () => null } }));
vi.mock("@/features/attachable/stores/personalPrefixOptions", () => ({
  usePersonalPrefixOptionsStore: () => ({ optionsFor: () => [{ id: 5, name: "합성 말머리" }] }),
}));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn(), isMetronicMenuEventTarget: () => false }));

function page(id: number | null, number: number, totalPages: number) {
  return { data: { rslt: true, rsltObj: { content: id == null ? [] : [{ id, title: `합성 스레드 ${id}` }], number, totalPages, totalElements: totalPages * 10 } } };
}
function delayed() {
  let resolve!: (value: ReturnType<typeof page>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof page>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

it.each(["success", "failure"])("페이지 요청보다 나중에 선택한 말머리가 목록을 소유한다 (%s)", async (kind) => {
  const older = delayed(), newer = delayed();
  const get = vi.mocked(axios.get);
  get.mockReset().mockResolvedValueOnce(page(101, 0, 3))
    .mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
  const pinia = createPinia(), store = useJournalThreadStore(pinia);
  const el = document.createElement("div");
  const app = createApp(JournalThreadList).use(pinia);
  app.mount(el);
  try {
    await vi.waitFor(() => expect(el.textContent).toContain("합성 스레드 101"));
    const buttons = () => Array.from(el.querySelectorAll<HTMLButtonElement>("button"));
    buttons().find((button) => button.textContent?.trim() === "3")!.click();
    buttons().find((button) => button.textContent?.trim() === "합성 말머리")!.click();
    expect(get).toHaveBeenCalledTimes(3);
    if (kind === "failure") {
      older.reject(new Error("이전 가상 오류"));
      await new Promise((done) => setTimeout(done, 0));
      expect(store.loading).toBe(true);
      expect(store.error).toBeNull();
    }
    newer.resolve(page(501, 0, 1));
    await vi.waitFor(() => expect(el.textContent).toContain("합성 스레드 501"));
    if (kind === "success") older.resolve(page(201, 2, 4));
    await new Promise((done) => setTimeout(done, 0));
    await nextTick();
    expect(store.currentPage).toBe(0);
    expect(store.totalPages).toBe(1);
    expect(store.filterPrefixId).toBe("5");
    expect(el.textContent).not.toContain("합성 스레드 201");
  } finally { app.unmount(); }
});

it("현재 오류와 빈 목록을 구분하고 상세 왕복 때 저장한 페이지를 읽는다", async () => {
  const get = vi.mocked(axios.get);
  get.mockReset().mockResolvedValueOnce(page(101, 2, 3))
    .mockResolvedValueOnce({ data: { rslt: false, message: "현재 가상 오류" } })
    .mockResolvedValueOnce(page(null, 0, 0));
  const pinia = createPinia(), store = useJournalThreadStore(pinia);
  store.currentPage = 2;
  const el = document.createElement("div"), app = createApp(JournalThreadList).use(pinia);
  app.mount(el);
  try {
    await vi.waitFor(() => expect(el.textContent).toContain("합성 스레드 101"));
    expect((get.mock.calls[0][1]?.params as URLSearchParams).get("page")).toBe("2");
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    const clickSearch = () => input.form!.dispatchEvent(new Event("submit", { cancelable: true }));
    input.value = "가상 제목";
    input.dispatchEvent(new Event("input"));
    clickSearch();
    await vi.waitFor(() => expect(el.textContent).toContain("현재 가상 오류"));
    clickSearch();
    await vi.waitFor(() => expect(store.threadList).toEqual([]));
    expect(store.currentPage).toBe(0);
    expect(store.error).toBeNull();
  } finally { app.unmount(); }
});
