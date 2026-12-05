/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { createApp, nextTick } from "vue";
import { swalConfirm } from "@/shared/utils/swal";
import BoardPrefixManagementModal from "../components/BoardPrefixManagementModal.vue";
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn() }));
vi.mock("@/features/attachable/stores/tagProfileModal", () => ({
  useTagProfileModalStore: () => ({ tagProfileTextClassOptions: [], loadTagProfileTextClassOptions: vi.fn() })
}));
import { useBoardPrefixesStore } from "./boardPrefixes";

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    isAxiosError: vi.fn(),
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

const FIXTURE_BOARD = {
  id: 11,
  boardKey: "FIXTURE_BOARD",
  boardName: "가상 게시판",
};

const FIXTURE_MANAGEMENT = {
  boardId: FIXTURE_BOARD.id,
  boardKey: FIXTURE_BOARD.boardKey,
  boardName: FIXTURE_BOARD.boardName,
  prefixes: [
    { id: 21, name: "가상 말머리", textClassCd: "PRIMARY", textClass: "text-primary", sortOrder: 0, activeYn: "Y" },
  ],
};

describe("boardPrefixes store 게시판별 GLOBAL Scope 관리", () => {
  const mockedGet = vi.mocked(axios.get);
  const mockedPost = vi.mocked(axios.post);
  const mockedPut = vi.mocked(axios.put);
  const mockedPatch = vi.mocked(axios.patch);

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it("게시판 ID로 독립 GLOBAL Prefix 관리 정보를 조회한다", async () => {
    mockedGet.mockResolvedValue({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } });
    const store = useBoardPrefixesStore();

    await store.open(FIXTURE_BOARD);

    expect(mockedGet).toHaveBeenCalledWith("/api/board/groups/11/prefixes");
    expect(store.modalOpen).toBe(true);
    expect(store.boardKey).toBe("FIXTURE_BOARD");
    expect(store.prefixes[0]?.id).toBe(21);
  });

  it("신규 Prefix를 게시판 관리 API로 저장한 뒤 서버 목록을 재조회한다", async () => {
    mockedPost.mockResolvedValue({ data: { rslt: true } });
    mockedGet
      .mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } })
      .mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } });
    const store = useBoardPrefixesStore();
    await store.open(FIXTURE_BOARD);

    const payload = { name: "신규 가상 말머리", textClassCd: "DIALOG", sortOrder: 1 };
    await store.savePrefix(payload);

    expect(mockedPost).toHaveBeenCalledWith("/api/board/groups/11/prefixes", payload);
    expect(mockedGet).toHaveBeenCalledTimes(2);
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it.each(["create", "edit", "active"])("말머리 %s 성공 뒤 실패한 목록만 재시도한다", async (kind) => {
    const pinia = createPinia(), store = useBoardPrefixesStore(pinia);
    const view = document.createElement("div"), app = createApp(BoardPrefixManagementModal).use(pinia);
    const click = (text: string) => Array.from(view.querySelectorAll("button")).find(b => b.textContent?.trim() === text)!.click();
    app.mount(view);
    try {
      const data = { data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } };
      mockedGet.mockResolvedValueOnce(data);
      vi.mocked(swalConfirm).mockResolvedValue(true);
      await store.open(FIXTURE_BOARD); await nextTick();
      mockedGet.mockRejectedValueOnce(new Error("FIXTURE_MANAGEMENT_REFRESH"));
      const write = kind === "active" ? mockedPatch : kind === "edit" ? mockedPut : mockedPost;
      write.mockResolvedValueOnce({ data: { rslt: true } });
      if (kind === "active") click("status.unuse");
      else {
        click(kind === "edit" ? "common.edit" : "board.group.prefix.add");
        await nextTick();
        const form = view.querySelector("form")!;
        const input = form.querySelector<HTMLInputElement>("input")!;
        input.value = "FIXTURE_MODIFIED_PREFIX";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
      }
      await vi.waitFor(() => expect(view.textContent).toContain("board.group.prefix.refresh.failure"));
      expect(write).toHaveBeenCalledTimes(1);
      expect(view.querySelector("form")).toBeNull();
      expect(store.prefixes[0]?.id).toBe(21);
      mockedGet.mockResolvedValueOnce(data);
      click("board.group.prefix.refresh.retry");
      await vi.waitFor(() => expect(view.textContent).not.toContain("board.group.prefix.refresh.failure"));
      expect(mockedGet).toHaveBeenCalledTimes(3);
      expect(write).toHaveBeenCalledTimes(1);
    } finally { app.unmount(); }
  });

  it("확인 취소와 실제 쓰기 실패에는 목록을 새로 조회하지 않는다", async () => {
    const pinia = createPinia(), store = useBoardPrefixesStore(pinia);
    const view = document.createElement("div"), app = createApp(BoardPrefixManagementModal).use(pinia);
    const click = (text: string) => Array.from(view.querySelectorAll("button")).find(b => b.textContent?.trim() === text)!.click();
    app.mount(view);
    try {
      mockedGet.mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } });
      await store.open(FIXTURE_BOARD); await nextTick();
      vi.mocked(swalConfirm).mockResolvedValueOnce(false);
      click("status.unuse"); await nextTick();
      expect(mockedPatch).not.toHaveBeenCalled();
      click("board.group.prefix.add"); await nextTick();
      const form = view.querySelector("form")!;
      const input = form.querySelector<HTMLInputElement>("input")!;
      input.value = "FIXTURE_WRITE_FAILURE";
      input.dispatchEvent(new Event("input"));
      mockedPost.mockResolvedValueOnce({ data: { rslt: false, message: "FIXTURE_WRITE_REJECTED" } });
      form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
      await vi.waitFor(() => expect(view.textContent).toContain("FIXTURE_WRITE_REJECTED"));
      expect(view.querySelector("form")).not.toBeNull();
      expect(mockedGet).toHaveBeenCalledTimes(1);
      expect(store.listRefreshFailed).toBe(false);
    } finally { app.unmount(); }
  });

  it("창을 바꾼 뒤 이전 저장의 완료는 새 게시판 목록을 갱신하지 않는다", async () => {
    const store = useBoardPrefixesStore();
    const current = { data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } };
    mockedGet.mockResolvedValueOnce(current).mockResolvedValueOnce(current);
    await store.open(FIXTURE_BOARD);
    let resolve!: (value: unknown) => void;
    mockedPost.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const writing = store.savePrefix({ name: "FIXTURE_STALE_PREFIX", sortOrder: 1 });
    store.close();
    await store.open(FIXTURE_BOARD);
    resolve({ data: { rslt: true } }); await writing;
    expect(mockedGet).toHaveBeenCalledTimes(2);
    expect(store.saving).toBe(false);
  });

  it("활성 상태 변경 뒤 같은 게시판 관리 정보를 재조회한다", async () => {
    mockedPatch.mockResolvedValue({ data: { rslt: true } });
    mockedGet
      .mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } })
      .mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_MANAGEMENT } });
    const store = useBoardPrefixesStore();
    await store.open(FIXTURE_BOARD);

    await store.setPrefixActive(21, false);

    expect(mockedPatch).toHaveBeenCalledWith(
      "/api/board/groups/11/prefixes/21/active",
      null,
      { params: { active: false } },
    );
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });
});
