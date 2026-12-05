/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalEntryRegistModal from "./JournalEntryRegistModal.vue";

const { fire, refresh } = vi.hoisted(() => ({
  fire: vi.fn(),
  refresh: vi.fn().mockResolvedValue("journal-day"),
}));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire, getContainer: () => null } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: { props: ["modelValue"], template: "<div>{{ modelValue }}</div>" } }));
vi.mock("@/shared/ui/tag/TagifyEditor.vue", () => ({ default: { template: "<div/>" } }));
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-daily-tab", query: {}, fullPath: "/fixture/entry" }) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({ fetchTagCloud: vi.fn() }) }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({ detailOpen: false }) }));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ refreshJournalEntryHostForRoute: refresh }));
vi.mock("@/features/journal/stores/journalModal", async () => {
  const { defineStore } = await import("pinia");
  const { createJournalModalEntry } = await import("@/features/journal/stores/journalModalEntry");
  return { useJournalModalStore: defineStore("fixture-entry-submit", () => ({
    ...createJournalModalEntry({
      t: (key) => key,
      ensureCategoryMap: async () => ({}),
      mapForEntryContentType: () => null,
      personalPrefixOptionsStore: { optionsFor: () => [], hasFailed: () => false, fetchOptions: async () => true },
      openReflectionRegist: async () => {},
    }),
    applyCategoryMapsFromSaveResponse: vi.fn(),
    requestEntryCreatedChapterExpand: vi.fn(),
    clearEntryCreatedChapterExpand: vi.fn(),
  })) };
});
const FIXTURE_A = { id: 101, contentType: "JOURNAL_NOTE", stdrdDt: "2003-04-05", journalChapterId: 11, content: "FIXTURE_A_CONTENT" };
const FIXTURE_B = { id: 102, contentType: "JOURNAL_DREAM", stdrdDt: "2004-05-06", journalChapterId: 22, content: "FIXTURE_B_CONTENT" };
const turn = async () => { await new Promise((resolve) => setTimeout(resolve, 24)); await nextTick(); };

describe("DD-189: 엔트리 저장의 편집 의도", () => {
  let app: App;
  let root: HTMLElement;
  let store: ReturnType<typeof useJournalModalStore>;
  beforeEach(async () => {
    vi.clearAllMocks();
    fire.mockResolvedValue({ isConfirmed: true });
    refresh.mockResolvedValue("journal-day");
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    const pinia = createPinia();
    setActivePinia(pinia);
    store = useJournalModalStore();
    root = document.createElement("div");
    document.body.appendChild(root);
    app = createApp({ render: () => h(JournalEntryRegistModal) });
    app.use(pinia);
    app.mount(root);
    await store.openEntryRegist(FIXTURE_A);
    await turn();
  });
  afterEach(() => {
    app.unmount();
    root.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
    vi.restoreAllMocks();
  });
  const save = () => root.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();

  it("다른 편집이 열린 뒤 이전 확인을 승인해도 전송하지 않는다", async () => {
    let confirm!: (value: { isConfirmed: boolean }) => void;
    fire.mockImplementationOnce(() => new Promise((resolve) => { confirm = resolve; }));
    const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { rslt: false } });
    save();
    await vi.waitFor(() => expect(confirm).toBeTypeOf("function"));
    store.closeEntryRegist();
    await store.openEntryRegist(FIXTURE_B);
    confirm({ isConfirmed: true });
    await turn();
    expect(post).not.toHaveBeenCalled();
    expect(store.entryRegistModel).toMatchObject(FIXTURE_B);
  });

  it("이미 전송한 저장의 늦은 성공은 원래 날짜만 갱신하고 새 초안을 닫지 않는다", async () => {
    let settle!: () => void;
    const applyCategory = vi.spyOn(store, "applyCategoryMapsFromSaveResponse");
    const post = vi.spyOn(axios, "post").mockImplementationOnce(() => new Promise((resolve) => {
      settle = () => resolve({ data: { rslt: true } });
    }));
    save();
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    store.closeEntryRegist();
    await store.openEntryRegist(FIXTURE_B);
    settle();
    await turn();
    expect(post.mock.calls[0][0]).toBe("/api/journal/entry/101");
    expect((post.mock.calls[0][1] as FormData).get("content")).toBe(FIXTURE_A.content);
    expect(store.entryRegistOpen).toBe(true);
    expect(store.entryRegistModel).toMatchObject(FIXTURE_B);
    expect(applyCategory).not.toHaveBeenCalled();
    expect(fire).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ name: "journal-daily-tab" }), FIXTURE_A.stdrdDt);
  });

  it("확인이 시작된 현재 초안을 보내고 현재 정상 성공만 편집을 닫는다", async () => {
    let confirm!: (value: { isConfirmed: boolean }) => void;
    fire.mockImplementationOnce(() => new Promise((resolve) => { confirm = resolve; }));
    const post = vi.spyOn(axios, "post").mockResolvedValueOnce({ data: { rslt: true } });
    save();
    await vi.waitFor(() => expect(confirm).toBeTypeOf("function"));
    store.entryRegistModel!.content = "FIXTURE_LATER_TYPED";
    confirm({ isConfirmed: true });
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect((post.mock.calls[0][1] as FormData).get("content")).toBe(FIXTURE_A.content);
    expect(store.entryRegistOpen).toBe(false);
    expect(fire).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), FIXTURE_A.stdrdDt);
  });
});
