// @vitest-environment happy-dom
/**
 * relatedContentModal store — 관련 글 연결 대상 검색 계약 단위 테스트.
 * 통합 엔트리 API와 실패/빈 결과 분리 상태를 가상 데이터로 검증한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import RelatedContentAddModal from "@/features/journal/shared/modals/RelatedContentAddModal.vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalAjaxResult } from "@/shared/utils/swal";
import { refreshJournalEntryHostForRoute } from "@/features/journal/utils/journalEntryHostRefresh";

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("@/shared/auth/sessionPing", () => ({
  assertAuthenticatedBeforeModal: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({ t: (key: string) => key }),
}));
vi.mock("@/shared/utils/authError", () => ({
  isAuthExpiredError: vi.fn(() => false),
}));

vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("vue-router", () => ({ useRoute: () => ({}) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({}) }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({}) }));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ refreshJournalEntryHostForRoute: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalAjaxResult: vi.fn() }));

import { useRelatedContentModalStore } from "./relatedContentModal";

const mockedGet = vi.mocked(axios.get);
const mockedAssertAuthenticated = vi.mocked(assertAuthenticatedBeforeModal);

describe("관련 글 연결 대상 검색", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockedGet.mockReset();
    vi.mocked(axios.post).mockReset();
    vi.mocked(swalAjaxResult).mockClear();
    vi.mocked(refreshJournalEntryHostForRoute).mockClear();
    mockedAssertAuthenticated.mockReset();
    mockedAssertAuthenticated.mockResolvedValue(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("선택한 대상 유형과 키워드로 통합 엔트리 API를 호출한다", async () => {
    mockedGet.mockResolvedValueOnce({
      data: {
        rslt: true,
        rsltList: [
          {
            id: 20,
            contentType: "JOURNAL_DIARY",
            title: "검색 대상 기록",
            stdrdDt: "2026-01-02",
            content: "가상 본문",
          },
        ],
      },
    });
    const store = useRelatedContentModalStore();
    await store.openRelated("JOURNAL_DIARY", 10);
    store.relatedKeyword = "  검색어  ";

    await store.searchRelatedTargets();

    /* 대상 유형 기본값은 출발 엔트리와 같은 유형이다 (변경 전: 반대 유형이라 DREAM 을 기대했다) */
    expect(mockedGet).toHaveBeenCalledWith("/api/journal/entries", {
      params: {
        type: "DIARY",
        searchKeywords: "검색어",
        pageSize: 8,
        sort: "DESC",
      },
    });
    expect(store.relatedSearchResults.map((item) => item.id)).toEqual([20]);
    expect(store.relatedSearchErrorMsg).toBe("");
  });


  it.each(["success", "failure"])("늦은 일기 검색이 꿈 선택·저장을 바꾸지 않는다 (%s)", async (outcome) => {
    let resolveOld!: (value: unknown) => void;
    let rejectOld!: (error: Error) => void;
    const delay = new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject; });
    mockedGet.mockReturnValueOnce(delay as ReturnType<typeof axios.get>)
      .mockResolvedValueOnce({ data: { rslt: true, rsltList: [{ id: 302, contentType: "JOURNAL_DREAM", title: "합성 꿈" }] } });
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true } });
    const el = document.createElement("div");
    document.body.append(el);
    const app = createApp(RelatedContentAddModal).use(createPinia());
    app.mount(el);
    const active = useRelatedContentModalStore();
    try {
      await active.openRelated("JOURNAL_DIARY", 101);
      await nextTick();
      const input = el.querySelector<HTMLInputElement>('input[type="text"]')!;
      input.value = "합성 검색";
      input.dispatchEvent(new Event("input"));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      const select = el.querySelectorAll<HTMLSelectElement>("select")[1];
      select.value = "JOURNAL_DREAM";
      select.dispatchEvent(new Event("change"));
      await nextTick();
      el.querySelector<HTMLButtonElement>(".btn-light-info")!.click();
      await vi.waitFor(() => expect(el.textContent).toContain("합성 꿈"));
      if (outcome === "success") resolveOld({ data: { rslt: true, rsltList: [{ id: 207, contentType: "JOURNAL_DIARY", title: "낡은 일기" }] } });
      else rejectOld(new Error("낡은 실패"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(el.textContent).not.toContain("낡은 일기");
      expect(active.relatedSearchErrorMsg).toBe("");
      el.querySelector<HTMLButtonElement>(".btn.w-100.text-start")!.click();
      el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
      await vi.waitFor(() => expect(axios.post).toHaveBeenCalledWith("/api/related/JOURNAL_DIARY/101",
        expect.objectContaining({ targetId: 302, targetContentType: "JOURNAL_DREAM" })));
    } finally {
      app.unmount();
      el.remove();
    }
  });
  it.each(["success", "failure", "same-source"])("이전 연결 저장 완료가 다시 연 폼을 닫지 않는다 (%s)", async (end) => {
    const pinia = createPinia(), active = useRelatedContentModalStore(pinia);
    const view = document.createElement("div"), app = createApp(RelatedContentAddModal).use(pinia);
    const saveButton = () => view.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!;
    const post = vi.mocked(axios.post);
    let resolveOld!: (value: unknown) => void, rejectOld!: (error: Error) => void;
    post.mockImplementationOnce(() => new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject; }));
    app.mount(view);
    try {
      await active.openRelated("JOURNAL_DIARY", 101);
      active.selectRelatedTarget({ id: 301, title: "FIXTURE_A", contentType: "JOURNAL_DIARY", content: "", stdrdDt: "" });
      active.relatedReason = "FIXTURE_OLD_REASON";
      await nextTick();
      saveButton().click();
      expect(post).toHaveBeenCalledWith("/api/related/JOURNAL_DIARY/101", expect.objectContaining({targetId: 301, reason: "FIXTURE_OLD_REASON"}));
      active.closeRelated();
      await active.openRelated("JOURNAL_DIARY", end === "same-source" ? 101 : 102);
      active.selectRelatedTarget({ id: 302, title: "FIXTURE_B", contentType: "JOURNAL_DIARY", content: "", stdrdDt: "" });
      active.relatedReason = "FIXTURE_NEW_REASON";
      await nextTick();
      expect(saveButton().disabled).toBe(false);
      let resolveNew!: (value: unknown) => void;
      post.mockImplementationOnce(() => new Promise(resolve => { resolveNew = resolve; }));
      saveButton().click();
      await nextTick();
      expect(saveButton().disabled).toBe(true);
      if (end === "failure") rejectOld(new Error("FIXTURE_OLD_SAVE")); else resolveOld({data: {rslt: true}});
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(active.relatedOpen).toBe(true);
      expect(active.relatedReason).toBe("FIXTURE_NEW_REASON");
      expect(saveButton().disabled).toBe(true);
      expect(swalAjaxResult).not.toHaveBeenCalled();
      expect(refreshJournalEntryHostForRoute).not.toHaveBeenCalled();
      resolveNew({data: {rslt: true}});
      await vi.waitFor(() => expect(active.relatedOpen).toBe(false));
      expect(post).toHaveBeenCalledTimes(2);
      expect(swalAjaxResult).toHaveBeenCalledTimes(1);
      expect(refreshJournalEntryHostForRoute).toHaveBeenCalledTimes(1);
    } finally { app.unmount(); }
  });

  it("이전 저장 실패는 새 폼에 선택이 없어도 수습되고 현재 오류는 자기 폼에 남는다", async () => {
    const active = useRelatedContentModalStore();
    let reject!: (error: Error) => void;
    vi.mocked(axios.post).mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    await active.openRelated("JOURNAL_DIARY", 101);
    active.selectRelatedTarget({ id: 301, title: "FIXTURE_A", contentType: "JOURNAL_DIARY", content: "", stdrdDt: "" });
    const old = active.saveRelated();
    active.closeRelated();
    await active.openRelated("JOURNAL_DIARY", 102);
    expect(active.relatedSelectedTarget).toBeNull();
    reject(new Error("FIXTURE_OLD_FAILURE"));
    await expect(old).resolves.toMatchObject({ rslt: false });
    expect(active.relatedOpen).toBe(true);
    expect(active.relatedSaving).toBe(false);
    active.selectRelatedTarget({ id: 302, title: "FIXTURE_B", contentType: "JOURNAL_DIARY", content: "", stdrdDt: "" });
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false, message: "FIXTURE_CURRENT_FAILURE" } });
    await expect(active.saveRelated()).resolves.toEqual({ rslt: false, message: "FIXTURE_CURRENT_FAILURE" });
    expect(active.relatedOpen).toBe(true);
  });

  it("대상 유형 기본값은 출발 엔트리와 같은 유형이다", async () => {
    const store = useRelatedContentModalStore();

    await store.openRelated("JOURNAL_DIARY", 10);
    expect(store.relatedTargetContentType).toBe("JOURNAL_DIARY");

    await store.openRelated("JOURNAL_DREAM", 20);
    expect(store.relatedTargetContentType).toBe("JOURNAL_DREAM");
  });

  it("대상 유형 select 에 없는 출발 유형(노트)은 일기로 떨어뜨린다", async () => {
    const store = useRelatedContentModalStore();

    await store.openRelated("JOURNAL_NOTE", 30);

    expect(store.relatedTargetContentType).toBe("JOURNAL_DIARY");
  });


  it("같은 유형의 이전 요청·검색 지우기·닫기 후 완료를 반영하지 않는다", async () => {
    const store = useRelatedContentModalStore();
    let settle!: () => void;
    const defer = () => mockedGet.mockImplementationOnce(() => new Promise((resolve) => {
      settle = () => resolve({ data: { rslt: true, rsltList: [{ id: 207, title: "낡은 가상 결과" }] } });
    }));
    await store.openRelated("JOURNAL_DIARY", 101);
    defer();
    store.relatedKeyword = "처음 검색";
    const first = store.searchRelatedTargets();
    mockedGet.mockResolvedValueOnce({ data: { rslt: true, rsltList: [{ id: 208 }] } });
    store.relatedKeyword = "새 검색";
    await store.searchRelatedTargets();
    settle(); await first;
    expect(store.relatedSearchResults.map((row) => row.id)).toEqual([208]);
    defer();
    const cleared = store.searchRelatedTargets();
    store.relatedKeyword = "";
    await store.searchRelatedTargets();
    settle(); await cleared;
    expect(store.relatedSearchResults).toEqual([]);
    expect(store.relatedSearching).toBe(false);
    defer();
    store.relatedKeyword = "닫기 직전 검색";
    const closed = store.searchRelatedTargets();
    store.closeRelated();
    await store.openRelated("JOURNAL_DIARY", 102);
    settle(); await closed;
    expect(store.relatedSearchResults).toEqual([]);
    expect(store.relatedSearchAttempted).toBe(false);
  });

  it("표시 유형과 다른 대상은 선택할 수 없고 오래된 선택으로 저장할 수도 없다", async () => {
    const store = useRelatedContentModalStore();
    await store.openRelated("JOURNAL_DREAM", 123);
    const diary = { id: 1, contentType: "JOURNAL_DIARY", title: "", stdrdDt: "", content: "" };
    store.selectRelatedTarget(diary);
    expect(store.relatedSelectedTarget).toBeNull();
    store.relatedSelectedTarget = diary;
    await expect(store.saveRelated()).resolves.toEqual({ rslt: false });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("검색 요청 실패는 정상 0건과 구분하는 오류 상태를 남긴다", async () => {
    mockedGet.mockRejectedValueOnce(new Error("search request failed"));
    const store = useRelatedContentModalStore();
    await store.openRelated("JOURNAL_DREAM", 20);
    store.relatedKeyword = "검색어";

    await store.searchRelatedTargets();

    expect(store.relatedSearchAttempted).toBe(true);
    expect(store.relatedSearchResults).toEqual([]);
    expect(store.relatedSearchErrorMsg).toBe("related-content.search.failure");
  });
});
