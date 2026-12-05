/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, reactive, type App } from "vue";
import JournalEntrySearchPage from "./JournalEntrySearchPage.vue";
import { swalAlert } from "@/shared/utils/swal";

const mocks = vi.hoisted(() => ({ get: vi.fn(), replace: vi.fn(), realCatalog: false, route: {} as any, emitSave: undefined as undefined | ((payload: any) => void) }));
vi.mock("axios", () => ({ default: { get: mocks.get } }));
vi.mock("vue-router", () => ({ useRoute: () => mocks.route, useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire: vi.fn() } }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalFire: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ registerJournalEntrySearchHost: () => () => {} }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@/features/journal/shared/composables/useJournalCommentRefresh", () => ({ useJournalCommentRefresh: () => ({ refreshAfterCommentSaved: vi.fn() }) }));
vi.mock("./composables/useSearchTagCatalog", async (importOriginal) => {
  const { ref } = await import("vue");
  const original = await importOriginal<typeof import("./composables/useSearchTagCatalog")>();
  return { useSearchTagCatalog: (deps: Parameters<typeof original.useSearchTagCatalog>[0]) => mocks.realCatalog
    ? original.useSearchTagCatalog(deps) : ({
    tagCatalog: ref([]), tagCategoryMap: ref({}), tagLabelMap: ref({}), tagCategoryLabelMap: ref({}), tagNameOptions: ref([]),
    cacheTagName: vi.fn(), cacheTagCategory: vi.fn(), hydrateTagNamesFromEntries: vi.fn(), hydrateMissingTagNames: vi.fn(),
    ensureTagSelectorData: vi.fn().mockResolvedValue(true), findKnownTagName: vi.fn(),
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
    mocks.replace.mockReset();
    mocks.realCatalog = false;
    vi.mocked(swalAlert).mockClear();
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

  it("DD-182 검색에서는 팝업 실패 후 해당 날짜 링크만 제공한다", async () => {
    const open = vi.spyOn(window, "open").mockReturnValueOnce(null).mockReturnValueOnce({} as Window);
    mocks.get.mockResolvedValue(response(FIXTURE_FIRST));
    await mount();
    const trigger = root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.open-daily.tooltip"]')!;
    trigger.click(); await nextTick();
    expect(root.querySelector('a[data-daily-popup-fallback]')?.getAttribute("href")).toContain("/journal/daily-popup?stdrdDt=" + FIXTURE_DATE);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(shown()).toContain(FIXTURE_FIRST);
    trigger.click(); await nextTick();
    expect(root.querySelector('a[data-daily-popup-fallback]')).toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("꿈 태그 조회에 실패하면 일기 추천을 숨기고 이전 태그를 새 조건에 추가하지 않는다", async () => {
    const FIXTURE_DIARY_TAG = "FIXTURE_ONLY_DIARY";
    const FIXTURE_DREAM_TAG = "FIXTURE_ONLY_DREAM";
    let dreamUnavailable = true;
    mocks.realCatalog = true;
    mocks.get.mockImplementation(async (url: string, config: { params: { type: string } }) => {
      if (url === "/api/journal/entries") return response(FIXTURE_FIRST);
      const dream = config.params.type === "DREAM";
      if (dream && dreamUnavailable) throw new Error(FIXTURE_NETWORK_ERROR);
      const name = dream ? FIXTURE_DREAM_TAG : FIXTURE_DIARY_TAG;
      return url.endsWith("/categories")
        ? { data: { rsltMap: { [name]: ["FIXTURE_CATEGORY"] } } }
        : { data: { rsltList: [{ id: dream ? 39 : 19, name, ctgr: "FIXTURE_CATEGORY" }] } };
    });
    await mount();
    const input = root.querySelector<HTMLInputElement>('input[list="journal-entry-search-tag-options"]')!;
    const options = () => Array.from(root.querySelectorAll<HTMLOptionElement>("#journal-entry-search-tag-options option")).map(o => o.value);
    const enter = (name: string) => {
      input.value = name; input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    };
    input.dispatchEvent(new Event("focus"));
    await flush();
    expect(options()).toEqual([FIXTURE_DIARY_TAG]);
    mocks.route.query = { ...mocks.route.query, type: "DREAM", tagIds: ["19"] };
    mocks.route.fullPath = "/search?type=DREAM&tagIds=19";
    await flush();
    expect(options()).toEqual([]);
    enter(FIXTURE_DIARY_TAG); await flush();
    expect(mocks.replace).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(swalAlert).toHaveBeenCalledWith("journal.entry.search.tag.catalog.load.failure"));
    dreamUnavailable = false;
    enter(FIXTURE_DREAM_TAG); await flush();
    await vi.waitFor(() => expect(options()).toEqual([FIXTURE_DREAM_TAG]));
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.objectContaining({ type: "DREAM", tagIds: ["19", "39"] }),
    })));
  });

  it.each(["leave", "route", "input", "failure"])("태그 조회가 늦어도 바뀐 검색 의도를 덮지 않는다 (%s)", async (changeKind) => {
    const tag = "FIXTURE_DELAYED_TAG";
    const lookup = deferred();
    mocks.realCatalog = true;
    mocks.get.mockImplementation((url: string) => url === "/api/journal/entries"
      ? Promise.resolve(response(FIXTURE_FIRST)) : lookup.promise.then(() => url.endsWith("/categories")
        ? { data: { rsltMap: { [tag]: ["FIXTURE_CATEGORY"] } } }
        : { data: { rsltList: [{ id: 77, name: tag, ctgr: "FIXTURE_CATEGORY" }] } }));
    await mount();
    const input = root.querySelector<HTMLInputElement>('input[list="journal-entry-search-tag-options"]')!;
    function write(name: string) {
      input.value = name;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    write(tag);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flush();
    if (changeKind === "leave" || changeKind === "failure") {
      app.unmount();
      app = undefined!;
    } else if (changeKind === "route") {
      await change(FIXTURE_SECOND);
    } else {
      write("FIXTURE_REVISED_INPUT");
    }
    if (changeKind === "failure") lookup.reject(new Error(FIXTURE_NETWORK_ERROR));
    else lookup.resolve(undefined);
    await flush();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(swalAlert).not.toHaveBeenCalled();
    if (changeKind === "input") expect(input.value).toBe("FIXTURE_REVISED_INPUT");
  });

  const FIXTURE_DRAFT_TAG = "FIXTURE_DRAFT_TAG";
  const FIXTURE_DRAFT_KEYWORD = "FIXTURE_DRAFT_KEYWORD";
  const FIXTURE_DRAFT_CATEGORY = "FIXTURE_DRAFT_CATEGORY";

  function setDraft(selector: string, value: string) {
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return input;
  }

  async function prepareSearchDraft(options: { fail?: boolean; tags?: number[]; empty?: boolean } = {}) {
    mocks.realCatalog = true;
    if (options.empty) mocks.route.query = { type: "DIARY" };
    mocks.replace.mockImplementation(async ({ query }) => {
      mocks.route.query = query;
      mocks.route.fullPath = "/search?" + JSON.stringify(query);
    });
    mocks.get.mockImplementation(async (url, config) => {
      if (url === "/api/journal/entries") {
        if (options.fail && new URLSearchParams(config.params).get("title") === FIXTURE_TITLE_FILTER) {
          throw new Error(FIXTURE_NETWORK_ERROR);
        }
        return response(FIXTURE_FIRST);
      }
      const choices = (options.tags ?? [19]).map((id, index) => ({
        id, name: FIXTURE_DRAFT_TAG, ctgr: index === 0 ? FIXTURE_DRAFT_CATEGORY : "FIXTURE_SECOND_CATEGORY",
      }));
      return url.endsWith("/categories")
        ? { data: { rsltMap: { [FIXTURE_DRAFT_TAG]: choices.map(x => x.ctgr) } } }
        : { data: { rsltList: choices } };
    });
    await mount();
    root.querySelector<HTMLButtonElement>('[aria-expanded="false"]')?.click();
    await flush();
  }

  function fillAllDrafts() {
    setDraft('input[placeholder="journal.entry.search.keyword.placeholder"]', FIXTURE_DRAFT_KEYWORD);
    const title = setDraft('input[placeholder="journal.entry.search.title.placeholder"]', FIXTURE_TITLE_FILTER);
    setDraft('input[list="journal-entry-search-tag-options"]', FIXTURE_DRAFT_TAG);
    return title;
  }

  function submitTitle(title: HTMLInputElement) {
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }

  it("검색은 키워드·태그·제목을 한 주소와 한 조회로 확정한다", async () => {
    await prepareSearchDraft();
    submitTitle(fillAllDrafts());
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.objectContaining({ searchKeywords: [FIXTURE_FIRST, FIXTURE_DRAFT_KEYWORD], tagIds: ["19"], title: FIXTURE_TITLE_FILTER }),
    })));
    const entryCalls = mocks.get.mock.calls.filter(([url]) => url === "/api/journal/entries");
    expect(mocks.replace).toHaveBeenCalledOnce();
    expect(entryCalls).toHaveLength(2);
    const params = new URLSearchParams(entryCalls[1][1].params);
    expect(params.getAll("searchKeywords")).toEqual([FIXTURE_FIRST, FIXTURE_DRAFT_KEYWORD]);
    expect(params.getAll("tagIds")).toEqual(["19"]);
    expect(params.get("title")).toBe(FIXTURE_TITLE_FILTER);
  });

  it("제목만 넣어도 복사를 실행하되 새 조회가 실패하면 이전 결과를 복사하지 않는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await prepareSearchDraft({ fail: true, empty: true });
    setDraft('input[placeholder="journal.entry.search.title.placeholder"]', FIXTURE_TITLE_FILTER);
    await flush();
    const copy = root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.copy-all.include.tooltip"]')!;
    expect(copy.disabled).toBe(false);
    copy.click();
    await vi.waitFor(() => expect(root.textContent).toContain("journal.entry.search.load.failure.keep-previous"));
    expect(writeText).not.toHaveBeenCalled();
    expect(mocks.get.mock.calls.filter(([url]) => url === "/api/journal/entries")).toHaveLength(1);
  });

  it("복사는 새 조건의 응답을 기다리고 한 번만 조회한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await prepareSearchDraft();
    const next = deferred();
    const catalogGet = mocks.get.getMockImplementation()!;
    mocks.get.mockImplementation((url, config) => url === "/api/journal/entries" ? next.promise : catalogGet(url, config));
    fillAllDrafts();
    root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.copy-all.include.tooltip"]')!.click();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(writeText).not.toHaveBeenCalled();
    const updated = response(FIXTURE_FIRST);
    updated.data.rsltList[0].content = "<p>FIXTURE_UPDATED_BODY</p>";
    next.resolve(updated);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("FIXTURE_UPDATED_BODY")));
    expect(mocks.get.mock.calls.filter(([url]) => url === "/api/journal/entries")).toHaveLength(2);
  });

  it("TXT는 같은 키워드·태그·제목을 쿼리에 전송한다", async () => {
    const href = vi.spyOn(window.location, "href", "set").mockImplementation(() => {});
    await prepareSearchDraft();
    fillAllDrafts();
    root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.export-txt.tooltip"]')!.click();
    await vi.waitFor(() => expect(href).toHaveBeenCalledOnce());
    const target = new URL(href.mock.calls[0][0], "https://example.test");
    expect(target.pathname).toBe("/api/journal/entries/export");
    expect(target.searchParams.getAll("searchKeywords")).toEqual([FIXTURE_FIRST, FIXTURE_DRAFT_KEYWORD]);
    expect(target.searchParams.getAll("tagIds")).toEqual(["19"]);
    expect(target.searchParams.get("title")).toBe(FIXTURE_TITLE_FILTER);
    expect(target.searchParams.get("includeReflection")).toBe("true");
  });

  it("중복 키워드가 있으면 제목도 부분 확정하지 않는다", async () => {
    await prepareSearchDraft();
    const title = fillAllDrafts();
    setDraft('input[placeholder="journal.entry.search.keyword.placeholder"]', FIXTURE_FIRST.toLowerCase());
    submitTitle(title);
    await vi.waitFor(() => expect(swalAlert).toHaveBeenCalledWith("journal.entry.search.keyword.duplicate"));
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(title.value).toBe(FIXTURE_TITLE_FILTER);
  });

  it("모호한 태그는 선택 전 주소를 건드리지 않고 취소해도 다른 조건을 보존한다", async () => {
    await prepareSearchDraft({ tags: [19, 39] });
    const title = fillAllDrafts();
    submitTitle(title);
    await vi.waitFor(() => expect(root.textContent).toContain("FIXTURE_SECOND_CATEGORY"));
    expect(mocks.replace).not.toHaveBeenCalled();
    const button = (label: string) => Array.from(root.querySelectorAll<HTMLButtonElement>("button"))
      .find(b => b.textContent?.trim() === label);
    button("common.cancel")!.click();
    await flush();
    expect(title.value).toBe(FIXTURE_TITLE_FILTER);
    expect(root.querySelector<HTMLInputElement>('input[placeholder="journal.entry.search.keyword.placeholder"]')?.value).toBe(FIXTURE_DRAFT_KEYWORD);
    submitTitle(title);
    await vi.waitFor(() => expect(button("FIXTURE_SECOND_CATEGORY")).toBeDefined());
    button("FIXTURE_SECOND_CATEGORY")!.click();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.objectContaining({ searchKeywords: [FIXTURE_FIRST, FIXTURE_DRAFT_KEYWORD], tagIds: ["39"], title: FIXTURE_TITLE_FILTER }),
    })));
    expect(mocks.replace).toHaveBeenCalledOnce();
  });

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
