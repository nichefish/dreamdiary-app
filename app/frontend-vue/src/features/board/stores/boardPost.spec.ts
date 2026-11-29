import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { useBoardPostStore } from "./boardPost";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalRequestError } from "@/shared/utils/swal";

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@/shared/auth/sessionPing", () => ({
  assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: vi.fn(),
  swalAlert: vi.fn(),
  swalRequestError: vi.fn(),
  swalFire: vi.fn(),
  swalAjaxResult: vi.fn(),
}));

const FIXTURE_BOARD_KEY = "FIXTURE_BOARD";
const FIXTURE_PREFIX = {
  id: 21,
  name: "가상 말머리",
  color: "#009EF7",
  sortOrder: 0,
  activeYn: "Y",
};

describe("boardPost store 게시판 재진입 조회", () => {
  const mockedGet = vi.mocked(axios.get);

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it("같은 boardKey에 재진입하면 활성 Prefix 선택지를 다시 조회한다", async () => {
    let prefixRequestCount = 0;
    mockedGet.mockImplementation((url) => {
      if (url === "/api/board/posts") {
        return Promise.resolve({
          data: {
            rsltObj: { content: [], totalElements: 0, totalPages: 0, number: 0 },
          },
        });
      }
      if (url === `/api/board/${FIXTURE_BOARD_KEY}/prefixes`) {
        prefixRequestCount += 1;
        return Promise.resolve({
          data: { rsltList: prefixRequestCount === 1 ? [] : [FIXTURE_PREFIX] },
        });
      }
      if (url === "/api/tags") {
        return Promise.resolve({ data: { rsltList: [] } });
      }
      return Promise.reject(new Error(`예상하지 않은 URL: ${String(url)}`));
    });

    const store = useBoardPostStore();
    await store.setBoard(FIXTURE_BOARD_KEY);
    expect(store.prefixOptions).toEqual([]);

    await store.setBoard(FIXTURE_BOARD_KEY);

    expect(prefixRequestCount).toBe(2);
    expect(store.prefixOptions).toEqual([FIXTURE_PREFIX]);
  });
});

describe("boardPost store 상세 표면", () => {
  const mockedGet = vi.mocked(axios.get);

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mockedGet.mockReset();
    vi.mocked(assertAuthenticatedBeforeModal).mockReset().mockResolvedValue(true);
  });

  it("상세 조회는 경로 변수 URL을 쓰고 요청한 표면으로 연다", async () => {
    mockedGet.mockResolvedValue({ data: { rslt: true, rsltObj: { id: 7, title: "가상 게시물" } } });
    const store = useBoardPostStore();

    expect(await store.openDetailPage(7)).toBe(true);

    expect(mockedGet).toHaveBeenCalledWith("/api/board/posts/7");
    expect(store.detailOpen).toBe(true);
    expect(store.detailSurface).toBe("page");
    expect(store.detailModel?.id).toBe(7);
  });

  it("상세 조회가 실패하면 상세 상태를 닫는다", async () => {
    mockedGet.mockRejectedValue(new Error("가상 오류"));
    const store = useBoardPostStore();

    expect(await store.openDetail(7)).toBe(false);

    expect(store.detailOpen).toBe(false);
    expect(store.detailSurface).toBeNull();
    expect(store.detailLoading).toBe(false);
  });

  it("최근 상세 열기만 인증을 통과해 활성 본문을 바꾼다", async () => {
    const FIXTURE_OLD_ID = 17;
    const FIXTURE_NEXT_ID = 22;
    let finishOldAuth!: (allowed: boolean) => void;
    const auth = vi.mocked(assertAuthenticatedBeforeModal);
    auth.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishOldAuth = resolve; }));
    mockedGet.mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_NEXT_ID } } });
    const store = useBoardPostStore();

    const old = store.openDetailPage(FIXTURE_OLD_ID);
    const latest = store.openDetailPage(FIXTURE_NEXT_ID);
    expect(await latest).toBe(true);
    finishOldAuth(true);
    expect(await old).toBe(false);
    expect(mockedGet.mock.calls.map(([url]) => url)).toEqual([`/api/board/posts/${FIXTURE_NEXT_ID}`]);
    expect(store.detailModel?.id).toBe(FIXTURE_NEXT_ID);
  });

  it("페이지 닫기는 대기 중인 페이지를 무효화하고 빠른 보기를 유지한다", async () => {
    const FIXTURE_PAGE_ID = 31;
    const FIXTURE_MODAL_ID = 32;
    let finishPageAuth!: (allowed: boolean) => void;
    let finishModalAuth!: (allowed: boolean) => void;
    const auth = vi.mocked(assertAuthenticatedBeforeModal);
    auth.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishPageAuth = resolve; }))
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishModalAuth = resolve; }));
    mockedGet.mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_MODAL_ID } } });
    const store = useBoardPostStore();

    const page = store.openDetailPage(FIXTURE_PAGE_ID);
    store.closeDetailModal();
    store.closeDetailPage();
    const modal = store.openDetail(FIXTURE_MODAL_ID);
    store.closeDetailPage();
    finishPageAuth(true);
    expect(await page).toBe(false);
    finishModalAuth(true);
    expect(await modal).toBe(true);
    store.closeDetailPage();
    expect(store.detailSurface).toBe("modal");
    expect(store.detailModel?.id).toBe(FIXTURE_MODAL_ID);
  });

  it("이전 요청의 오류는 현재 상세나 오류 안내를 바꾸지 않는다", async () => {
    const FIXTURE_OLD_ID = 41;
    const FIXTURE_NEW_ID = 42;
    let failOldGet!: (reason: Error) => void;
    let markOldGetStarted!: () => void;
    const oldGetStarted = new Promise<void>((resolve) => { markOldGetStarted = resolve; });
    mockedGet.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      failOldGet = reject;
      markOldGetStarted();
    })).mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_NEW_ID } } });
    const store = useBoardPostStore();

    const old = store.openDetail(FIXTURE_OLD_ID);
    await oldGetStarted;
    const latest = store.openDetail(FIXTURE_NEW_ID);
    expect(await latest).toBe(true);
    failOldGet(new Error("가상 이전 요청 오류"));
    expect(await old).toBe(false);
    expect(store.detailModel?.id).toBe(FIXTURE_NEW_ID);
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("다음 게시물의 권한 확인 동안 이전 본문과 동작 대상을 비운다", async () => {
    const FIXTURE_OLD_ID = 51;
    const FIXTURE_NEW_ID = 52;
    mockedGet.mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_OLD_ID } } })
      .mockResolvedValueOnce({ data: { rsltObj: { id: FIXTURE_NEW_ID } } });
    const store = useBoardPostStore();
    expect(await store.openDetailPage(FIXTURE_OLD_ID)).toBe(true);
    let finishAuth!: (allowed: boolean) => void;
    vi.mocked(assertAuthenticatedBeforeModal)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishAuth = resolve; }));

    const next = store.openDetailPage(FIXTURE_NEW_ID);
    expect(store.detailModel).toBeNull();
    expect(await store.refreshOpenDetail()).toBe(false);
    finishAuth(true);
    expect(await next).toBe(true);
    expect(store.detailModel?.id).toBe(FIXTURE_NEW_ID);
  });

  it("같은 게시판에 재진입하면 보존된 페이지를 다시 조회한다", async () => {
    const pageParams: unknown[] = [];
    mockedGet.mockImplementation((url, config) => {
      if (url === "/api/board/posts") {
        const page = (config?.params as { page?: number } | undefined)?.page ?? 0;
        pageParams.push(page);
        return Promise.resolve({
          data: { rslt: true, rsltObj: { content: [], totalElements: 30, totalPages: 3, number: page } },
        });
      }
      return Promise.resolve({ data: { rsltList: [] } });
    });
    const store = useBoardPostStore();

    await store.setBoard(FIXTURE_BOARD_KEY);
    await store.fetchList(2);
    await store.setBoard(FIXTURE_BOARD_KEY);

    expect(pageParams).toEqual([0, 2, 2]);
    expect(store.currentPage).toBe(2);
  });
});
/** 댓글 저장 뒤 현재 게시판의 조회 조건과 상세 표면을 보존하는 계약. */
describe("게시판 댓글 저장 후 갱신", () => {
  const FIXTURE_POST_ID = 71;
  const FIXTURE_KEYWORD = "가상 검색어";

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.mocked(axios.get).mockImplementation((url, config) => {
      if (url === "/api/board/posts") {
        return Promise.resolve({ data: { rslt: true, rsltObj: {
          content: [], number: config?.params.page, totalPages: 4, totalElements: 32,
        } } });
      }
      return Promise.resolve({ data: { rslt: true, rsltObj: {
        id: FIXTURE_POST_ID, contentType: FIXTURE_BOARD_KEY, comment: { cnt: 1, list: [{ id: 1, content: "가상 댓글" }] },
      } } });
    });
  });

  it.each(["page", "modal"] as const)("%s 상세와 현재 목록 페이지·검색 조건을 유지한다", async (surface) => {
    const store = useBoardPostStore();
    store.boardKey = FIXTURE_BOARD_KEY;
    store.currentPage = 2;
    store.filterKeyword = FIXTURE_KEYWORD;
    store.filterPrefixId = FIXTURE_PREFIX.id;
    store.filterTagId = 31;
    if (surface === "page") await store.openDetailPage(FIXTURE_POST_ID);
    else await store.openDetail(FIXTURE_POST_ID);
    vi.mocked(axios.get).mockClear();

    await store.refreshAfterComment(FIXTURE_POST_ID, FIXTURE_BOARD_KEY);

    expect(axios.get).toHaveBeenCalledWith("/api/board/posts", { params: {
      contentType: FIXTURE_BOARD_KEY, page: 2, size: store.pageSize,
      searchKeyword: FIXTURE_KEYWORD, prefixId: FIXTURE_PREFIX.id, tags: [31],
    } });
    expect(axios.get).toHaveBeenCalledWith(`/api/board/posts/${FIXTURE_POST_ID}`);
    expect(store.detailSurface).toBe(surface);
    expect(store.detailModel?.comment?.cnt).toBe(1);
    expect(store.currentPage).toBe(2);
    expect(store.filterKeyword).toBe(FIXTURE_KEYWORD);
  });

  it("직접 진입한 상세는 목록이 초기화되지 않았어도 갱신한다", async () => {
    const store = useBoardPostStore();
    await store.openDetailPage(FIXTURE_POST_ID);
    vi.mocked(axios.get).mockClear();

    await store.refreshAfterComment(FIXTURE_POST_ID, FIXTURE_BOARD_KEY);

    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get).toHaveBeenCalledWith(`/api/board/posts/${FIXTURE_POST_ID}`);
  });

  it("다른 게시판의 저장 결과는 현재 목록과 상세를 재조회하지 않는다", async () => {
    const store = useBoardPostStore();
    store.boardKey = FIXTURE_BOARD_KEY;
    await store.openDetailPage(FIXTURE_POST_ID);
    vi.mocked(axios.get).mockClear();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await store.refreshAfterComment(FIXTURE_POST_ID, "FIXTURE_OTHER_BOARD");

    expect(axios.get).not.toHaveBeenCalled();
    expect(store.detailModel?.id).toBe(FIXTURE_POST_ID);
    warning.mockRestore();
  });
});
