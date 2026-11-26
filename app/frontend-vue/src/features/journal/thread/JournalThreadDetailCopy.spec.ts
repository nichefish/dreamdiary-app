// @vitest-environment happy-dom
import { createApp, nextTick, ref } from "vue";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import axios from "axios";
import Page from "./JournalThreadDetailPage.vue";
import Popup from "./modals/JournalThreadDetailModal.vue";
import { useJournalThreadStore } from "../stores/journalThread";

const { copy, download } = vi.hoisted(() => ({ copy: vi.fn(), download: vi.fn() }));
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("vue-router", () => ({ useRouter: () => ({}) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: async () => true }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/features/attachable/stores/historyModal", () => ({ useHistoryModalStore: () => ({}) }));
vi.mock("@/features/journal/thread/components/JournalThreadDetailContent.vue", () => ({ default: { render: () => null } }));
vi.mock("@/features/journal/utils/journalThreadExport", () => ({ copyThreadDetail: copy, downloadThreadDetail: download }));
vi.mock("@/features/journal/stores/journalThread", async () => {
  const { defineStore } = await import("pinia");
  const { createJournalThreadDetail } = await import("../stores/journalThreadDetail");
  return { useJournalThreadStore: defineStore("fixture-thread-copy", () =>
    createJournalThreadDetail({ t: (key) => key, fetchList: async () => {}, threadList: ref([]) })) };
});

const thread = { id: 17, title: "fixture thread" };
const entry = { id: 71, title: "fixture entry" };
const makeResponse = (body: object) => ({ data: { rslt: true, ...body } });
function deferred() {
  let resolve!: (value: ReturnType<typeof makeResponse>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof makeResponse>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

it.each([["page", Page], ["modal", Popup]] as const)("copy in %s waits for a successful latest listing", async (surface, Component) => {
  vi.resetAllMocks();
  const pending = deferred(), refresh = deferred();
  const get = vi.mocked(axios.get);
  get.mockImplementation(async (url) => {
    if (url.endsWith("/entries")) return pending.promise;
    return makeResponse(url.includes("/related/") ? { rsltList: [] } : { rsltObj: thread });
  });
  const pinia = createPinia(), store = useJournalThreadStore(pinia);
  const host = document.createElement("div");
  document.body.append(host);
  const app = createApp(Component).use(pinia);
  app.mount(host);
  const controls = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".copy-split-main, .copy-split-caret"));
  const menus = () => Array.from(host.querySelectorAll<HTMLElement>(".menu-link"));
  try {
    const open = () => surface === "page" ? store.openDetailPage(thread.id) : store.openDetail(thread.id);
    await open(); await nextTick();
    expect(controls().map((button) => button.disabled)).toEqual([true, true, false, false]);
    menus()[0].click();
    expect(copy).not.toHaveBeenCalled();
    controls()[2].click();
    expect(download).toHaveBeenCalledWith(17, true);
    pending.reject(new Error("fixture listing failure"));
    await vi.waitFor(() => expect(store.detailEntriesError).toBeTruthy());
    expect(controls()[0].disabled).toBe(true);

    get.mockImplementation(async (url) =>
      makeResponse(url.endsWith("/entries") || url.includes("/related/") ? { rsltList: [] } : { rsltObj: thread }));
    await open();
    await vi.waitFor(() => expect(controls()[0].disabled).toBe(false));
    controls()[0].click();
    expect(copy).toHaveBeenLastCalledWith(expect.objectContaining(thread), [], expect.any(Function), "full");

    get.mockImplementation(async (url) =>
      url.endsWith("/entries") ? refresh.promise : makeResponse({ rsltObj: thread }));
    const replacing = store.refreshOpenDetail();
    await nextTick();
    expect(controls()[0].disabled).toBe(true);
    menus()[1].click();
    expect(copy).toHaveBeenCalledTimes(1);
    refresh.resolve(makeResponse({ rsltList: [entry] }));
    await replacing; await nextTick();
    menus()[0].click();
    menus()[1].click();
    expect(copy).toHaveBeenNthCalledWith(2, expect.objectContaining(thread), [entry], expect.any(Function), "no-pending");
    expect(copy).toHaveBeenNthCalledWith(3, expect.objectContaining(thread), [entry], expect.any(Function), "body");

    const composed = deferred();
    get.mockImplementation(async (url) => url.endsWith("/entries") ? composed.promise : makeResponse({ rsltObj: thread }));
    const joining = store.toggleRelatedThreadInclude(19);
    await nextTick();
    expect(controls()[1].disabled).toBe(true);
    menus()[0].click();
    expect(copy).toHaveBeenCalledTimes(3);
    const relatedEntry = { id: 81, title: "fixture related entry" };
    composed.resolve(makeResponse({ rsltList: [entry, relatedEntry] }));
    await joining; await nextTick();
    controls()[0].click();
    expect(copy).toHaveBeenLastCalledWith(expect.objectContaining(thread), [entry, relatedEntry], expect.any(Function), "full");
  } finally {
    app.unmount();
    host.remove();
  }
});
