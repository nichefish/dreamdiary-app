/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import CommentListModal from "./CommentListModal.vue";
import { useCommentModalStore } from "./stores/commentModal";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/auth/sessionPing", () => ({
  assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/profileImage", () => ({
  resolveProfileImageUrl: () => "",
  resolveProfileImageAlt: () => "",
  handleProfileImageError: () => undefined,
}));

const FIXTURE_REF_ID = 11;
const FIXTURE_BOARD_TYPE = "FIXTURE_BOARD";
const FIXTURE_THREAD_TYPE = "JOURNAL_THREAD";
const FIXTURE_OLD_ROW = { id: 111, content: "이전 가상 댓글" };
const FIXTURE_NEW_ROW = { id: 222, content: "최신 가상 댓글" };

async function flushModal(): Promise<void> {
  for (let i = 0; i < 8; i++) await nextTick();
}

describe("공통 댓글 목록의 대상과 응답 소유권", () => {
  let app: App;
  let el: HTMLDivElement;
  let store: ReturnType<typeof useCommentModalStore>;
  let unmounted: boolean;
  const get = vi.mocked(axios.get);
  const auth = vi.mocked(assertAuthenticatedBeforeModal);

  beforeEach(() => {
    get.mockReset();
    auth.mockReset().mockResolvedValue(true);
    const pinia = createPinia();
    store = useCommentModalStore(pinia);
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(CommentListModal) });
    app.use(pinia);
    app.mount(el);
    unmounted = false;
  });

  afterEach(() => { if (!unmounted) app.unmount(); el.remove(); });

  it.each([false, true])("같은 번호의 다른 콘텐츠를 열면 이전 응답을 무시한다 (이전 실패=%s)", async (oldFails) => {
    let finishOld!: () => void;
    let finishNew!: () => void;
    get.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finishOld = () => oldFails ? reject(new Error("이전 가상 조회 오류")) : resolve({ data: { rsltList: [FIXTURE_OLD_ROW] } });
    })).mockImplementationOnce(() => new Promise((resolve) => {
      finishNew = () => resolve({ data: { rsltList: [FIXTURE_NEW_ROW] } });
    }));

    const old = store.openCommentList(FIXTURE_REF_ID, FIXTURE_BOARD_TYPE);
    await flushModal();
    el.querySelector<HTMLButtonElement>(".btn-close")!.click();
    const latest = store.openCommentList(FIXTURE_REF_ID, FIXTURE_THREAD_TYPE);
    await flushModal();
    finishOld();
    await old;
    expect(store.commentListLoading).toBe(true);
    expect(store.commentList).toEqual([]);
    finishNew();
    await latest; await flushModal();
    expect(store.commentListRefContentType).toBe(FIXTURE_THREAD_TYPE);
    expect(store.commentList).toEqual([FIXTURE_NEW_ROW]);
    expect(store.commentListLoading).toBe(false);
    expect(el.textContent).toContain(FIXTURE_NEW_ROW.content);
    expect(el.textContent).not.toContain(FIXTURE_OLD_ROW.content);
  });

  it("늦은 숨김 이벤트는 새로운 열기를 닫지 않고 정상 빈 목록을 표시한다", async () => {
    get.mockResolvedValue({ data: { rsltList: [] } });
    await store.openCommentList(FIXTURE_REF_ID, FIXTURE_BOARD_TYPE);
    const modal = el.querySelector("#comment_list_modal")!;
    modal.dispatchEvent(new Event("hide.bs.modal"));
    await flushModal();
    expect(store.commentListOpen).toBe(false);
    await store.openCommentList(FIXTURE_REF_ID, FIXTURE_THREAD_TYPE);
    modal.dispatchEvent(new Event("hidden.bs.modal"));
    await flushModal();
    expect(store.commentListOpen).toBe(true);
    expect(store.commentList).toEqual([]);
    expect(store.commentListLoading).toBe(false);
  });

  it("화면을 나가면 완료되지 않은 인증 이후에도 목록을 열지 않는다", async () => {
    let finishAuth!: (allowed: boolean) => void;
    auth.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishAuth = resolve; }));
    const opening = store.openCommentList(FIXTURE_REF_ID, FIXTURE_BOARD_TYPE);
    app.unmount();
    unmounted = true;
    finishAuth(true);
    await opening;
    expect(store.commentListOpen).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});
