/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import CommentRegistModal from "./CommentRegistModal.vue";
import { useCommentModalStore, type CommentSavedTarget } from "./stores/commentModal";
import { swalAjaxResult } from "@/shared/utils/swal";

vi.mock("axios", () => ({ default: { post: vi.fn() } }));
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
    setActivePinia(createPinia()); vi.clearAllMocks();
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

  it("저장 실패 응답은 호스트 갱신을 요청하지 않는다", async () => {
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: false } });
    el.querySelector<HTMLButtonElement>("button.btn-primary")!.click();
    await flushSave();
    expect(saved).not.toHaveBeenCalled();
  });
});
