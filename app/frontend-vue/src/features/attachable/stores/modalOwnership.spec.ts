/** 가상 식별자로 기능별 모달 소유권·인증·오류 전파 계약을 검증한다. */
/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { createApp, nextTick } from "vue";
import FileGroupListModal from "../FileGroupListModal.vue";
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/utils/authError", () => ({ isAuthExpiredError: (e: unknown) => e === FIXTURE_AUTH_ERROR }));
import { useCommentModalStore } from "./commentModal";
import { useHistoryModalStore } from "./historyModal";
import { useFileListModalStore } from "./fileListModal";
const FIXTURE_REF_ID = 10;
const FIXTURE_HISTORY_ID = 20;
const FIXTURE_AUTH_ERROR = new Error("fixture auth expired");
describe("분리된 모달 store 계약", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(axios.get).mockReset();
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
  });
  it("인증 거부 시 세 모달을 열거나 조회하지 않는다", async () => {
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(false);
    const comment = useCommentModalStore(), history = useHistoryModalStore(), files = useFileListModalStore();
    await comment.openCommentList(FIXTURE_REF_ID, "JOURNAL_DIARY");
    await history.openHistory("JOURNAL_DIARY", FIXTURE_REF_ID);
    await files.openFileList("fixture-group");
    expect([comment.commentListOpen, history.historyOpen, files.fileListOpen]).toEqual([false, false, false]);
    expect(axios.get).not.toHaveBeenCalled();
  });
  it("댓글 폼과 목록은 같은 store를 공유하고 다른 모달의 상태를 보존한다", async () => {
    const comment = useCommentModalStore(), history = useHistoryModalStore();
    await comment.openCommentRegist(FIXTURE_REF_ID, "JOURNAL_DIARY");
    comment.commentContent = "가상 댓글";
    expect(useCommentModalStore().commentContent).toBe("가상 댓글");
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rsltList: [] } });
    await comment.openCommentList(FIXTURE_REF_ID, "JOURNAL_DIARY");
    expect(comment.commentContent).toBe("가상 댓글");
    expect(history.historyOpen).toBe(false);
    comment.closeCommentRegist();
    expect(comment.commentContent).toBe("");
    expect(comment.commentListOpen).toBe(true);
  });
  it("이력 쓰기 잠금과 삭제 후 목록 갱신을 보존한다", async () => {
    const history = useHistoryModalStore();
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltObj: { id: FIXTURE_REF_ID, historyList: [{ id: FIXTURE_HISTORY_ID }] } } });
    await history.openHistory("JOURNAL_DIARY", FIXTURE_REF_ID, { writeLocked: true });
    expect(history.historyWriteLocked).toBe(true);
    vi.mocked(axios.delete).mockResolvedValueOnce({ data: { rslt: true } });
    expect(await history.deleteHistory(FIXTURE_HISTORY_ID)).toBe(true);
    expect(history.historyList).toEqual([]);
    history.closeHistory();
    expect(history.historyWriteLocked).toBe(false);
  });
  it("첨부 조회 오류와 정상 빈 화면을 구분하고 현재 그룹만 재시도한다", async () => {
    const pinia = createPinia();
    const files = useFileListModalStore(pinia);
    const host = document.createElement("div");
    const app = createApp(FileGroupListModal).use(pinia);
    app.mount(host);
    try {
      const get = vi.mocked(axios.get);
      get.mockRejectedValueOnce(new Error("FIXTURE_ATTACH_NETWORK"));
      await files.openFileList("FIXTURE_GROUP_A");
      expect(host.querySelector("[role=alert]")?.textContent).toContain("attach.modal.load.failure");
      expect(host.textContent).not.toContain("attach.modal.empty");
      let release!: (value: unknown) => void;
      get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
      const retry = host.querySelector<HTMLButtonElement>("[role=alert] button")!;
      retry.click(); retry.click();
      expect(get.mock.calls.map(([, config]) => config?.params.fileGroupId)).toEqual(["FIXTURE_GROUP_A", "FIXTURE_GROUP_A"]);
      files.closeFileList();
      get.mockResolvedValueOnce({ data: { rslt: false } });
      await files.openFileList("FIXTURE_GROUP_B");
      release({ data: { rslt: true, rsltList: [{ id: 7, orgnFileNm: "FIXTURE_STALE.TXT" }] } });
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(host.textContent).not.toContain("FIXTURE_STALE.TXT");
      expect(host.querySelector("[role=alert]")).not.toBeNull();
      get.mockResolvedValueOnce({ data: { rslt: true, rsltList: [] } });
      host.querySelector<HTMLButtonElement>("[role=alert] button")!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      await nextTick();
      expect(host.textContent).toContain("attach.modal.empty");
      expect(get.mock.calls.at(-1)?.[1]?.params.fileGroupId).toBe("FIXTURE_GROUP_B");
    } finally { app.unmount(); }
  });

  it("이력·파일 조회의 인증 만료는 전파하고 로딩을 종료한다", async () => {
    const history = useHistoryModalStore(), files = useFileListModalStore();
    vi.mocked(axios.get).mockRejectedValue(FIXTURE_AUTH_ERROR);
    await expect(history.openHistory("JOURNAL_DIARY", FIXTURE_REF_ID)).rejects.toBe(FIXTURE_AUTH_ERROR);
    await expect(files.openFileList("fixture-group")).rejects.toBe(FIXTURE_AUTH_ERROR);
    expect([history.historyLoading, files.fileListLoading]).toEqual([false, false]);
  });
});
