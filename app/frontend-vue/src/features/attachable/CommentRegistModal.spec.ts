/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import CommentRegistModal from "./CommentRegistModal.vue";
import { useCommentModalStore, type CommentSavedTarget } from "./stores/commentModal";
import { swalAjaxResult } from "@/shared/utils/swal";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";

vi.mock("axios", () => ({ default: { post: vi.fn(), get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: vi.fn().mockResolvedValue(true), swalAlert: vi.fn(),
  swalRequestError: vi.fn(), swalAjaxResult: vi.fn().mockResolvedValue(undefined),
}));

const FIXTURE_POST_ID = 71;
const FIXTURE_BOARD_KEY = "FIXTURE_BOARD";
const FIXTURE_CONTENT = "가상 댓글";

/** 저장 성공 알림과 호스트 갱신 이벤트의 순서·대상 계약. */
describe("공통 댓글 저장", () => {
  let app: App;
  let el: HTMLDivElement;
  const saved = vi.fn<[CommentSavedTarget], void>();
  beforeEach(() => {
    setActivePinia(createPinia()); vi.clearAllMocks(); vi.mocked(axios.get).mockReset();
    el = document.createElement("div"); document.body.appendChild(el);
    const store = useCommentModalStore();
    store.commentRefId = FIXTURE_POST_ID;
    store.commentRefContentType = FIXTURE_BOARD_KEY;
    store.commentContent = FIXTURE_CONTENT;
    app = createApp({ render: () => h(CommentRegistModal, { onSaved: saved }) });
    app.mount(el);
  });
  afterEach(() => { app.unmount(); el.remove(); });

  /** 이벤트 처리와 저장 Promise의 마이크로태스크를 완료한다. */
  async function flushSave(): Promise<void> {
    for (let i = 0; i < 8; i++) await nextTick();
  }

  it("성공 안내 확인 뒤 요청에 사용한 대상을 호스트에 전달한다", async () => {
    let confirmSuccess!: () => void;
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true } });
    vi.mocked(swalAjaxResult).mockImplementationOnce(() => new Promise<void>((resolve) => { confirmSuccess = resolve; }));
    el.querySelector<HTMLButtonElement>("button.btn-primary")!.click();
    await flushSave();
    expect(saved).not.toHaveBeenCalled();
    const [url, data] = vi.mocked(axios.post).mock.calls[0];
    expect(url).toBe("/api/comments");
    expect((data as FormData).get("refId")).toBe(String(FIXTURE_POST_ID));
    expect((data as FormData).get("refContentType")).toBe(FIXTURE_BOARD_KEY);
    useCommentModalStore().commentRefId = 99;
    confirmSuccess(); await flushSave();
    expect(saved).toHaveBeenCalledWith({ refId: FIXTURE_POST_ID, refContentType: FIXTURE_BOARD_KEY });
  });

  it.each(["success", "failure", "before-auth"])("이전 댓글 조회는 새 댓글의 본문과 대상에 영향 주지 않는다 (%s)", async mode => {
    const store = useCommentModalStore();
    const FIXTURE_NEXT = 42;
    const FIXTURE_STALE_DTO = { id: 21, refId: 35, refContentType: "JOURNAL_DREAM", content: "FIXTURE_OLD_COMMENT" };
    let resolve!: (value: any) => void;
    let reject!: (reason: Error) => void;
    let auth!: (value: boolean) => void;
    vi.mocked(axios.get).mockReturnValueOnce(new Promise((done, fail) => { resolve = done; reject = fail; }));
    if (mode === "before-auth") vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(new Promise(done => { auth = done; }));
    const old = store.openCommentModify(FIXTURE_STALE_DTO.id);
    await flushSave();
    if (mode !== "before-auth") {
      const close = el.querySelector<HTMLButtonElement>(".modal-header .btn-close")!;
      close.click(); close.click(); await flushSave();
    }
    await store.openCommentRegist(FIXTURE_NEXT, "JOURNAL_DIARY");
    store.commentContent = "FIXTURE_NEW_COMMENT";
    await flushSave();
    expect(store.commentRegistLoading).toBe(false);
    el.querySelector(".modal")!.dispatchEvent(new Event("hidden.bs.modal"));
    if (mode === "before-auth") auth(true);
    if (mode === "failure") reject(new Error("FIXTURE_COMMENT_FETCH_FAILED"));
    else resolve({ data: { rslt: true, rsltObj: FIXTURE_STALE_DTO } });
    await old; await flushSave();
    expect(store.commentId).toBeUndefined();
    expect(store.commentRegistOpen).toBe(true);
    expect(store.commentRefId).toBe(FIXTURE_NEXT);
    expect(store.commentContent).toBe("FIXTURE_NEW_COMMENT");
    if (mode === "before-auth") expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("새 댓글 수정은 이전 완료로 로딩을 끄지 않고 새 상세를 채운다", async () => {
    const store = useCommentModalStore();
    let finishOld!: (value: any) => void;
    let finishNew!: (value: any) => void;
    vi.mocked(axios.get).mockImplementationOnce(() => new Promise(done => { finishOld = done; }))
      .mockImplementationOnce(() => new Promise(done => { finishNew = done; }));
    const old = store.openCommentModify(51); await flushSave();
    const close = el.querySelector<HTMLButtonElement>(".modal-header .btn-close")!;
    close.click(); close.click(); await flushSave();
    const current = store.openCommentModify(52); await flushSave();
    finishOld({ data: { rsltObj: { id: 51, refId: 61 } } });
    await old; await flushSave();
    expect(store.commentRegistLoading).toBe(true);
    finishNew({ data: { rsltObj: { id: 52, refId: 62, content: "FIXTURE_CURRENT_EDIT" } } });
    await current; await flushSave();
    expect(store.commentRegistLoading).toBe(false);
    expect(store.commentId).toBe(52);
    expect(store.commentContent).toBe("FIXTURE_CURRENT_EDIT");
  });

  it("저장 실패 응답은 호스트 갱신을 요청하지 않는다", async () => {
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: false } });
    el.querySelector<HTMLButtonElement>("button.btn-primary")!.click();
    await flushSave();
    expect(saved).not.toHaveBeenCalled();
  });
});
