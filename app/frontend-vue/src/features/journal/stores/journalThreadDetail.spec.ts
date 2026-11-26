import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { refreshJournalEntryHostForRoute } from "../utils/journalEntryHostRefresh";
import axios from "axios";
import { createJournalThreadDetail, type JournalThreadDetailDeps } from "./journalThreadDetail";
import type { JournalThreadDto } from "@/features/journal/stores/journalThread.types";

vi.mock("axios", () => ({
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/shared/auth/sessionPing", () => ({
  assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true),
}));

const swalConfirm = vi.fn().mockResolvedValue(true);
const swalAlert = vi.fn().mockResolvedValue(undefined);
const swalRequestError = vi.fn().mockResolvedValue(undefined);
const swalAjaxResult = vi.fn().mockResolvedValue(undefined);
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: (...args: unknown[]) => swalConfirm(...args),
  swalAlert: (...args: unknown[]) => swalAlert(...args),
  swalRequestError: (...args: unknown[]) => swalRequestError(...args),
  swalAjaxResult: (...args: unknown[]) => swalAjaxResult(...args),
}));

vi.mock("@/features/attachable/api/attachableActions", () => ({
  setLifecycle: vi.fn(),
}));

const mockedGet = vi.mocked(axios.get);
const mockedPost = vi.mocked(axios.post);
const mockedDelete = vi.mocked(axios.delete);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ok(payload: Record<string, unknown> = {}): any {
  return { data: { rslt: true, ...payload } };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fail(message = "실패"): any {
  return { data: { rslt: false, message } };
}

const fetchList = vi.fn().mockResolvedValue(undefined);

function makeStore(overrides: Partial<JournalThreadDetailDeps> = {}) {
  const deps: JournalThreadDetailDeps = {
    t: (key: string) => key,
    fetchList,
    threadList: ref([]),
    ...overrides,
  };
  return createJournalThreadDetail(deps);
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  swalConfirm.mockResolvedValue(true);
  // 기본: 상세/엔트리/연관 조회는 최소 형태로 성공
  mockedGet.mockResolvedValue(ok({ rsltObj: { id: 1 }, rsltList: [] }));
  mockedPost.mockResolvedValue(ok());
  mockedDelete.mockResolvedValue(ok());
});

afterEach(() => {
  vi.clearAllTimers();
});

describe("loadModify", () => {
  it("비활성 과거 말머리의 ID와 표시 정보를 편집 모델에 보존한다", async () => {
    const FIXTURE_PREFIX = { id: 201, name: "FIXTURE_INACTIVE_PREFIX", activeYn: "N", sortOrder: 0 };
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: { id: 5, prefix: FIXTURE_PREFIX } }));
    await store.openModifyPage(5);
    expect(store.registModel.value).toMatchObject({ prefixId: FIXTURE_PREFIX.id, prefix: FIXTURE_PREFIX });
    expect(store.registDirty.value).toBe(false);
  });

  it("스레드를 조회해 수정 폼을 채운다", async () => {
    const store = makeStore();
    const dto: Partial<JournalThreadDto> = { id: 5, contentType: "JOURNAL_THREAD", title: "제목", content: "본문" };
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: dto }));

    const applied = await store.openModifyPage(5);

    expect(mockedGet).toHaveBeenCalledWith("/api/journal/threads/5");
    expect(applied).toBe(true);
    expect(store.registModel.value?.id).toBe(5);
    expect(store.registModel.value?.title).toBe("제목");
    expect(store.registSurface.value).toBe("page");
  });

  it("응답 ID 불일치는 폼을 닫고 알림한다", async () => {
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: { id: 999 } }));

    const applied = await store.openModifyPage(5);

    expect(applied).toBe(false);
    expect(store.registOpen.value).toBe(false);
    expect(swalAlert).toHaveBeenCalled();
  });
});

describe("submitRegist", () => {
  it("신규는 /api/journal/threads 로 multipart POST 하고 목록을 재조회한다", async () => {
    const store = makeStore();
    await store.openRegist();
    if (store.registModel.value) store.registModel.value.title = "새 스레드";
    mockedPost.mockResolvedValueOnce(ok({ message: "등록됨" }));

    const okResult = await store.submitRegist();

    const [url, body, config] = mockedPost.mock.calls[0];
    expect(url).toBe("/api/journal/threads");
    expect(body).toBeInstanceOf(FormData);
    expect(config?.headers?.["Content-Type"]).toBe("multipart/form-data");
    expect(okResult).toBe(true);
    expect(store.registOpen.value).toBe(false);
    expect(fetchList).toHaveBeenCalledWith(0);
  });

  it("수정은 /api/journal/threads/{id} 로 POST 한다", async () => {
    const store = makeStore();
    const dto: Partial<JournalThreadDto> = { id: 7, contentType: "JOURNAL_THREAD", title: "t", content: "c" };
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: dto }));
    await store.openModifyPage(7);
    mockedPost.mockResolvedValueOnce(ok({ message: "수정됨" }));

    await store.submitRegist();

    expect(mockedPost.mock.calls[0][0]).toBe("/api/journal/threads/7");
  });

  it("실패 응답은 swalAjaxResult 로 알리고 false 를 반환한다", async () => {
    const store = makeStore();
    await store.openRegist();
    mockedPost.mockResolvedValueOnce(fail("등록 실패"));

    const okResult = await store.submitRegist();

    expect(okResult).toBe(false);
    expect(swalAjaxResult).toHaveBeenCalledWith(expect.objectContaining({ rslt: false }));
    expect(fetchList).not.toHaveBeenCalled();
  });
});

describe("deleteThread", () => {
  it("확인 후 삭제하고 목록을 재조회한다", async () => {
    const store = makeStore();
    mockedDelete.mockResolvedValueOnce(ok({ message: "삭제됨" }));

    await store.deleteThread(3);

    expect(mockedDelete).toHaveBeenCalledWith("/api/journal/threads/3");
    expect(fetchList).toHaveBeenCalledWith(0);
  });

  it("확인 취소 시 삭제하지 않는다", async () => {
    const store = makeStore();
    swalConfirm.mockResolvedValueOnce(false);

    await store.deleteThread(3);

    expect(mockedDelete).not.toHaveBeenCalled();
  });
});

describe("연관 스레드", () => {
  it("fetchRelatedThreads 는 rsltList 를 상태에 반영한다", async () => {
    const store = makeStore();
    mockedGet.mockImplementation(async (url) => url === "/api/related/JOURNAL_THREAD/9"
      ? ok({ rsltList: [{ targetId: 11 }, { targetId: 12 }] })
      : ok({ rsltObj: { id: 9 }, rsltList: [] }));
    await store.openDetail(9);
    await vi.waitFor(() => expect(store.detailRelatedThreads.value).toHaveLength(2));

    expect(mockedGet).toHaveBeenCalledWith("/api/related/JOURNAL_THREAD/9");
    expect(store.detailRelatedThreads.value.map((r) => r.targetId)).toEqual([11, 12]);
  });


  it("현재 직접 관계 오류와 빈 결과를 나누며 재조회 성공 시 오류를 지운다", async () => {
    const store = makeStore();
    mockedGet.mockImplementation(async (url) => url === "/api/related/JOURNAL_THREAD/9"
      ? fail("가상 조회 실패")
      : ok({ rsltObj: { id: 9 }, rsltList: [] }));
    await store.openDetail(9);
    await vi.waitFor(() => expect(store.detailRelatedError.value).toBe("journal.thread.related.load.failure"));
    mockedGet.mockResolvedValueOnce(ok({ rsltList: [] }));
    await store.fetchRelatedThreads(9);
    expect(store.detailRelatedError.value).toBeNull();
    expect(store.detailRelatedThreads.value).toEqual([]);
  });

  it("addRelatedThread 는 관계를 추가하고 true 를 반환한다", async () => {
    const store = makeStore();
    mockedPost.mockResolvedValueOnce(ok());

    const result = await store.addRelatedThread(9, 12);

    const [url, body] = mockedPost.mock.calls[0];
    expect(url).toBe("/api/related/JOURNAL_THREAD/9");
    expect((body as { targetId: number }).targetId).toBe(12);
    expect(result).toBe(true);
  });

  it("addRelatedThread 실패 응답은 swalAjaxResult 로 알리고 false 를 반환한다", async () => {
    const store = makeStore();
    mockedPost.mockResolvedValueOnce(fail("관계 실패"));

    const result = await store.addRelatedThread(9, 12);

    expect(result).toBe(false);
    expect(swalAjaxResult).toHaveBeenCalledWith(expect.objectContaining({ rslt: false }));
  });

  it("removeRelatedThread 는 related_content 행을 삭제하고 true 를 반환한다", async () => {
    const store = makeStore();
    mockedDelete.mockResolvedValueOnce(ok());

    const result = await store.removeRelatedThread(9, 101);

    expect(mockedDelete).toHaveBeenCalledWith("/api/related/101");
    expect(result).toBe(true);
  });
});

describe("loadDetail / refreshOpenDetail", () => {
  it("상세를 조회해 열고 detailModel 을 채운다", async () => {
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: { id: 8, title: "상세" } }));

    const applied = await store.openDetail(8);

    expect(mockedGet).toHaveBeenCalledWith("/api/journal/threads/8");
    expect(applied).toBe(true);
    expect(store.detailOpen.value).toBe(true);
    expect(store.detailModel.value?.id).toBe(8);
    expect(store.detailSurface.value).toBe("modal");
  });

  it("빈 상세는 표면을 닫고 알림한다", async () => {
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: null }));

    const applied = await store.openDetail(8);

    expect(applied).toBe(false);
    expect(store.detailOpen.value).toBe(false);
    expect(swalAlert).toHaveBeenCalled();
  });

  it("refreshOpenDetail 은 상세·엔트리를 원자적으로 재조회한다", async () => {
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({ rsltObj: { id: 8, title: "상세" } }));
    await store.openDetail(8);

    mockedGet
      .mockResolvedValueOnce(ok({ rsltObj: { id: 8, title: "갱신됨" } })) // detail
      .mockResolvedValueOnce(ok({ rsltList: [{ id: 100 }] })); // entries

    const refreshed = await store.refreshOpenDetail();

    expect(refreshed).toBe(true);
    expect(store.detailModel.value?.title).toBe("갱신됨");
    expect(store.detailEntries.value.map((e) => e.id)).toEqual([100]);
  });
});


const FIXTURE_THREAD = 81;
const FIXTURE_RELATED = [82, 83];
const FIXTURE_FAILURE = new Error("FIXTURE_THREAD_REFRESH_ERROR");

function deferThreadResponse() {
  let resolve!: (outcome: ReturnType<typeof ok>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof ok>>((yes, no) => { resolve = yes; reject = no; });
  return {resolve, reject, promise};
}

it.each(["replace", "close", "current"])("본문 조회 실패는 현재 스레드 상세에만 알린다 (%s)", async (mode) => {
  const store = makeStore();
  const earlier = deferThreadResponse();
  mockedGet.mockReturnValueOnce(earlier.promise);
  const pending = store.openDetail(FIXTURE_THREAD);
  await vi.waitFor(() => expect(mockedGet).toHaveBeenCalledWith(`/api/journal/threads/${FIXTURE_THREAD}`));
  if (mode === "replace") {
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: 82, title: "FIXTURE_CURRENT"}}));
    await store.openDetailPage(82);
  } else if (mode === "close") store.closeDetail();
  earlier.reject(FIXTURE_FAILURE);
  await expect(pending).resolves.toBe(false);
  expect(swalRequestError).toHaveBeenCalledTimes(mode === "current" ? 1 : 0);
  if (mode === "replace") expect(store.detailModel.value?.id).toBe(82);
  else expect(store.detailOpen.value).toBe(false);
});

describe("저장 뒤 스레드 상세의 연관 엔트리 합성", () => {
  async function openThread() {
    const store = makeStore();
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_HEADER"}}));
    await store.openDetail(FIXTURE_THREAD);
    await Promise.resolve();
    mockedGet.mockClear();
    return store;
  }

  it("저장 후 호스트 갱신은 같은 반복 키로 선택된 연관 글·출처를 유지한다", async () => {
    const store = await openThread();
    const composed = [{id: 1}, {id: 2, sourceThreadId: 82}, {id: 3, sourceThreadId: 83}];
    mockedGet.mockImplementation((url, config) => {
      if (!url.endsWith("/entries")) return Promise.resolve(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_SAVED"}}));
      const ids = config?.params?.getAll("relatedThreadIds") ?? [];
      return Promise.resolve(ok({rsltList: composed.filter((e) => e.sourceThreadId == null || ids.includes(String(e.sourceThreadId)))}));
    });
    for (const id of FIXTURE_RELATED) await store.toggleRelatedThreadInclude(id);
    expect(store.detailEntries.value).toEqual(composed);
    const priorCalls = mockedGet.mock.calls.length;
    const scope = await refreshJournalEntryHostForRoute(
      { fetchDays: vi.fn(), setViewType: vi.fn() },
      { detailOpen: true, refreshOpenDetail: store.refreshOpenDetail }, { name: "thread-detail", query: {} },
    );
    expect(scope).toBe("thread-detail");
    expect(mockedGet.mock.calls.length).toBe(priorCalls + 2);
    expect(mockedGet.mock.calls.at(-1)?.[1]?.params.getAll("relatedThreadIds")).toEqual(["82", "83"]);
    expect(store.detailIncludedRelatedThreadIds.value).toEqual(FIXTURE_RELATED);
    expect(store.detailModel.value?.title).toBe("FIXTURE_SAVED");
    expect(store.detailEntries.value).toEqual(composed);
  });

  it("새 표면의 기본 OFF는 목록 요청에 연관 ID를 보내지 않는다", async () => {
    const store = await openThread();
    await store.toggleRelatedThreadInclude(FIXTURE_RELATED[0]);
    store.closeDetail();
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD}}));
    await store.openDetailPage(FIXTURE_THREAD);
    mockedGet.mockClear();
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD}}));
    await store.refreshOpenDetail();
    expect(store.detailIncludedRelatedThreadIds.value).toEqual([]);
    expect(mockedGet.mock.calls).toHaveLength(2);
    expect(mockedGet.mock.calls.at(-1)?.[1]?.params).toBeUndefined();
  });

  it.each(["toggle", "reopen"])("대기 중 갱신이 변경된 현재 표면의 데이터나 오류를 덮지 않는다: %s", async (mode) => {
    const store = await openThread();
    await store.toggleRelatedThreadInclude(FIXTURE_RELATED[0]);
    const header = deferThreadResponse();
    const entries = deferThreadResponse();
    mockedGet.mockReturnValueOnce(header.promise).mockReturnValueOnce(entries.promise);
    const pending = store.refreshOpenDetail();
    if (mode === "toggle") {
      mockedGet.mockResolvedValueOnce(ok({rsltList: [{id: 101}]}));
      await store.toggleRelatedThreadInclude(FIXTURE_RELATED[0]);
      header.resolve(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_STALE"}}));
      entries.resolve(ok({rsltList: [{id: 102}]}));
    } else {
      store.closeDetail();
      mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_REOPENED"}}));
      mockedGet.mockResolvedValueOnce(ok({rsltList: [{id: 101}]}));
      await store.openDetail(FIXTURE_THREAD);
      header.reject(FIXTURE_FAILURE);
      entries.resolve(ok({rsltList: [{id: 102}]}));
    }
    expect(await pending).toBe(false);
    expect(store.detailEntries.value.map((entry) => entry.id)).toEqual([101]);
    expect(store.detailModel.value?.title).toBe(mode === "toggle" ? "FIXTURE_HEADER" : "FIXTURE_REOPENED");
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("같은 선택의 최신 원자적 갱신이 늦은 토글 응답보다 우선한다", async () => {
    const store = await openThread();
    const old = deferThreadResponse();
    mockedGet.mockReturnValueOnce(old.promise);
    const toggled = store.toggleRelatedThreadInclude(FIXTURE_RELATED[0]);
    expect(store.detailEntriesLoading.value).toBe(true);
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_REFRESHED"}}))
      .mockResolvedValueOnce(ok({rsltList: [{id: 111, sourceThreadId: 82}]}));
    expect(await store.refreshOpenDetail()).toBe(true);
    expect(store.detailEntriesLoading.value).toBe(false);
    old.resolve(ok({rsltList: [{id: 112, sourceThreadId: 82}]})); await toggled;
    expect(store.detailEntries.value.map((entry) => entry.id)).toEqual([111]);
  });

  it("현재 갱신에서 한 요청만 실패하면 머리글·소속 글을 둘 다 유지한다", async () => {
    const store = await openThread();
    mockedGet.mockResolvedValueOnce(ok({rsltList: [{id: 101}]}));
    await store.toggleRelatedThreadInclude(FIXTURE_RELATED[0]);
    mockedGet.mockResolvedValueOnce(ok({rsltObj: {id: FIXTURE_THREAD, title: "FIXTURE_NEW_HEADER"}}))
      .mockRejectedValueOnce(FIXTURE_FAILURE);
    expect(await store.refreshOpenDetail()).toBe(false);
    expect(store.detailModel.value?.title).toBe("FIXTURE_HEADER");
    expect(store.detailEntries.value.map((entry) => entry.id)).toEqual([101]);
    expect(swalRequestError).toHaveBeenCalledWith(FIXTURE_FAILURE, "journal.thread.detail.load.failure");
  });
});
