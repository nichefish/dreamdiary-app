/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, reactive, type App } from "vue";
import JournalEntrySearchPage from "./JournalEntrySearchPage.vue";

const mocks = vi.hoisted(() => ({ get: vi.fn(), route: {} as any, emitSave: undefined as undefined | ((payload: any) => void) }));
vi.mock("axios", () => ({ default: { get: mocks.get } }));
vi.mock("vue-router", () => ({ useRoute: () => mocks.route, useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire: vi.fn() } }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalFire: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ registerJournalEntrySearchHost: () => () => {} }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@/features/journal/shared/composables/useJournalCommentRefresh", () => ({ useJournalCommentRefresh: () => ({ refreshAfterCommentSaved: vi.fn() }) }));
vi.mock("./composables/useSearchTagCatalog", async () => {
  const { ref } = await import("vue");
  return { useSearchTagCatalog: () => ({
    tagCatalog: ref([]), tagCategoryMap: ref({}), tagLabelMap: ref({}), tagCategoryLabelMap: ref({}), tagNameOptions: ref([]),
    cacheTagName: vi.fn(), cacheTagCategory: vi.fn(), hydrateTagNamesFromEntries: vi.fn(), hydrateMissingTagNames: vi.fn(),
    ensureTagSelectorData: vi.fn(), findKnownTagName: vi.fn(),
  }) };
});
vi.mock("./composables/useEntryBulkTag", async () => {
  const { ref } = await import("vue");
  return { useEntryBulkTag: () => ({
    selectedCount: ref(0), allSelected: ref(false), canApplyBulk: ref(false), isBulkTagCategoryChoicePending: ref(false),
    isEntrySelected: () => false, toggleEntrySelection: vi.fn(), toggleSelectAll: vi.fn(),
    bulkTagInput: ref(""), bulkTagIds: ref([]), bulkTagCategoryChoices: ref([]), bulkActionInProgress: ref(false), lastBulkAction: ref(null),
    bulkTagLabel: vi.fn(), bulkTagCategory: vi.fn(), addBulkTagFromInput: vi.fn(), selectBulkTagCategory: vi.fn(),
    cancelBulkTagCategoryChoice: vi.fn(), removeBulkTag: vi.fn(), applyBulkTag: vi.fn(), undoLastBulk: vi.fn(),
  }) };
});
vi.mock("./components/JournalEntryItem.vue", () => ({ default: { template: "<div />" } }));
vi.mock("./modals/JournalEntryRegistModal.vue", () => ({ default: {
  emits: ["prepare-success"],
  setup(_props: unknown, { emit }: { emit: (event: string, payload: unknown) => void }) {
    mocks.emitSave = payload => emit("prepare-success", payload);
    return () => null;
  },
} }));
vi.mock("../reflection/modals/JournalReflectionRegistModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/features/attachable/CommentRegistModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/features/attachable/CommentListModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/features/attachable/HistoryModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("../shared/modals/RelatedContentAddModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/shared/ui/tag/TagContextMenu.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/features/attachable/TagProfileModal.vue", () => ({ default: { template: "<div />" } }));

const FIXTURE_FIRST = "FIXTURE_FIRST_QUERY";
const FIXTURE_SECOND = "FIXTURE_SECOND_QUERY";
const FIXTURE_DATE = "2026-01-05";
const FIXTURE_BODY = "FIXTURE_PRIMARY_BODY";
const FIXTURE_BODY_HTML = `<p>${FIXTURE_BODY}</p>`;
const FIXTURE_TITLE_FILTER = "FIXTURE_TITLE_FILTER";
const FIXTURE_NETWORK_ERROR = "FIXTURE_NETWORK_ERROR";
const FIXTURE_ENTRY_ID = 101;

/** 독립된 응답을 임의 순서로 완료해 실제 검색 화면의 상태 전이를 검사한다. */
function deferred() {
  let resolve!: (value: any) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function response(keyword: string) {
  return { data: { rslt: true, rsltList: [{ id: FIXTURE_ENTRY_ID, stdrdDt: FIXTURE_DATE, contentType: "JOURNAL_DIARY",
    content: FIXTURE_BODY_HTML, markdownContent: FIXTURE_BODY_HTML, sortOrder: 1,
    searchMatch: { keywords: [{ value: keyword, fields: ["CONTENT"] }], snippets: [{ field: "CONTENT", snippets: [] }] },
  }] } };
}

describe("검색 결과와 응답 당시 근거", () => {
  let app: App;
  let root: HTMLDivElement;
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.emitSave = undefined;
    mocks.route = reactive({ query: { type: "DIARY", searchKeywords: FIXTURE_FIRST }, fullPath: "/search?" + FIXTURE_FIRST });
    root = document.createElement("div"); document.body.append(root);
  });
  afterEach(() => { app?.unmount(); root.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  async function flush() { await Promise.resolve(); await nextTick(); await Promise.resolve(); await nextTick(); }
  async function mount() { app = createApp(JournalEntrySearchPage); app.mount(root); await flush(); }
  async function change(keyword: string) {
    mocks.route.query = keyword ? { type: "DIARY", searchKeywords: keyword } : { type: "DIARY" };
    mocks.route.fullPath = "/search?" + keyword;
    await flush();
  }
  function shown() { return root.querySelector(".journal-search-match")?.textContent ?? ""; }

  it("목록에 표시 정보를 요청하고 실패하면 이전 키워드와 근거를 함께 보존한다", async () => {
    mocks.get.mockResolvedValueOnce(response(FIXTURE_FIRST));
    await mount();
    const params = new URLSearchParams(mocks.get.mock.calls[0][1].params);
    expect(params.get("type")).toBe("DIARY");
    expect(params.getAll("searchKeywords")).toEqual([FIXTURE_FIRST]);
    expect(params.get("includeSearchMatches")).toBe("true");
    expect(shown()).toContain(FIXTURE_FIRST);
    const failure = deferred(); mocks.get.mockReturnValueOnce(failure.promise);
    await change(FIXTURE_SECOND);
    vi.spyOn(console, "error").mockImplementation(() => {});
    failure.reject(new Error(FIXTURE_NETWORK_ERROR)); await flush();
    expect(shown()).toContain(FIXTURE_FIRST);
    expect(shown()).not.toContain(FIXTURE_SECOND);
    expect(root.textContent).toContain("journal.entry.search.load.failure.keep-previous");
  });

  it("늦은 이전 조건의 성공이 새 조건의 결과와 근거를 덮어쓰지 않는다", async () => {
    const first = deferred(); const second = deferred();
    mocks.get.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await mount(); await change(FIXTURE_SECOND);
    second.resolve(response(FIXTURE_SECOND)); await flush();
    first.resolve(response(FIXTURE_FIRST)); await flush();
    expect(shown()).toContain(FIXTURE_SECOND);
    expect(shown()).not.toContain(FIXTURE_FIRST);
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("조건 초기화가 진행 중 응답을 무효화하고 검색 전 상태를 유지한다", async () => {
    const pending = deferred(); mocks.get.mockReturnValueOnce(pending.promise);
    await mount(); await change("");
    pending.resolve(response(FIXTURE_FIRST)); await flush();
    expect(shown()).toBe(""); expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(root.querySelector(".journal-search-match")).toBeNull();
  });

  it("표시 옵션을 더해도 복수 키워드·태그·꿈 상태와 제목·정렬 파라미터를 보존한다", async () => {
    mocks.route.query = { type: "DREAM", searchKeywords: [FIXTURE_FIRST, FIXTURE_SECOND], tagIds: ["3", "5"],
      states: ["NHTMR", "HALLUC"], title: FIXTURE_TITLE_FILTER, sort: "asc", sortField: "title" };
    mocks.get.mockResolvedValueOnce(response(FIXTURE_FIRST));
    await mount();
    const params = new URLSearchParams(mocks.get.mock.calls[0][1].params);
    expect(params.get("type")).toBe("DREAM");
    expect(params.getAll("searchKeywords")).toEqual([FIXTURE_FIRST, FIXTURE_SECOND]);
    expect(params.getAll("tagIds")).toEqual(["3", "5"]);
    expect(params.getAll("states")).toEqual(["NHTMR", "HALLUC"]);
    expect(params.get("title")).toBe(FIXTURE_TITLE_FILTER);
    expect(params.get("sort")).toBe("asc"); expect(params.get("sortField")).toBe("TITLE");
    expect(params.get("includeSearchMatches")).toBe("true");
  });

  it("저장 prepare 이벤트는 같은 표시 요청을 기다려 조건에서 빠진 엔트리의 근거도 제거한다", async () => {
    mocks.get.mockResolvedValueOnce(response(FIXTURE_FIRST));
    await mount();
    const refreshed = deferred(); mocks.get.mockReturnValueOnce(refreshed.promise);
    let waiting: Promise<void> | undefined;
    mocks.emitSave!({ entryId: FIXTURE_ENTRY_ID, isModify: true, waitUntil: (task: Promise<void>) => { waiting = task; } });
    await flush(); expect(waiting).toBeDefined();
    refreshed.resolve({ data: { rslt: true, rsltList: [] } }); await waiting; await flush();
    expect(new URLSearchParams(mocks.get.mock.calls[1][1].params).get("includeSearchMatches")).toBe("true");
    expect(root.querySelector(".journal-search-match")).toBeNull();
  });

  it("전체 복사는 원문을 사용하고 검색어·위치 배지·관련 구절을 넣지 않는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mocks.get.mockResolvedValueOnce(response(FIXTURE_FIRST));
    await mount();
    root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.copy-all.include.tooltip"]')!.click();
    await flush();
    expect(writeText).toHaveBeenCalledOnce();
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain(FIXTURE_BODY);
    expect(copied).not.toContain(FIXTURE_FIRST);
    expect(copied).not.toContain("journal.entry.search.match");
  });
});
