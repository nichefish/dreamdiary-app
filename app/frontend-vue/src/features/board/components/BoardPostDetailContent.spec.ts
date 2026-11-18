/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import BoardPostDetailContent from "./BoardPostDetailContent.vue";
import { useCommentModalStore } from "@/features/attachable/stores/commentModal";

vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

const FIXTURE_POST_ID = 71;
const FIXTURE_BOARD_KEY = "FIXTURE_BOARD";
const FIXTURE_COMMENT = "가상 댓글 본문";

/** 독립 상세와 빠른 보기의 공통 본문에서 표시와 댓글 대상 전달을 검증한다. */
describe("게시판 상세 댓글", () => {
  let app: App;
  let el: HTMLDivElement;
  beforeEach(() => {
    setActivePinia(createPinia());
    el = document.createElement("div");
    document.body.appendChild(el);
  });
  afterEach(() => { app?.unmount(); el.remove(); vi.restoreAllMocks(); });

  it("본문·건수를 표시하고 등록·목록에 같은 게시물 대상을 전달한다", async () => {
    const store = useCommentModalStore();
    const regist = vi.spyOn(store, "openCommentRegist").mockResolvedValue();
    const list = vi.spyOn(store, "openCommentList").mockResolvedValue();
    app = createApp({ render: () => h(BoardPostDetailContent, { post: {
      id: FIXTURE_POST_ID, contentType: FIXTURE_BOARD_KEY,
      comment: { cnt: 2, list: [{ id: 1, markdownContent: `<p>${FIXTURE_COMMENT}</p>` }] },
    } }) });
    app.mount(el);
    expect(el.textContent).toContain(FIXTURE_COMMENT);
    const buttons = el.querySelectorAll("button");
    expect(buttons[1].textContent).toContain("2");
    buttons[0].click(); buttons[1].click(); await nextTick();
    expect(regist).toHaveBeenCalledWith(FIXTURE_POST_ID, FIXTURE_BOARD_KEY);
    expect(list).toHaveBeenCalledWith(FIXTURE_POST_ID, FIXTURE_BOARD_KEY);
  });

  it("댓글이 없으면 빈 상태와 등록 버튼을 표시한다", () => {
    app = createApp({ render: () => h(BoardPostDetailContent, { post: {
      id: FIXTURE_POST_ID, contentType: FIXTURE_BOARD_KEY, comment: { cnt: 0, list: [] },
    } }) });
    app.mount(el);
    expect(el.textContent).toContain("comment.modal.empty");
    expect(el.querySelectorAll("button")).toHaveLength(1);
  });

  it("상세의 contentType이 없으면 다른 게시판으로 보정하지 않고 등록을 차단한다", () => {
    const regist = vi.spyOn(useCommentModalStore(), "openCommentRegist").mockResolvedValue();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    app = createApp({ render: () => h(BoardPostDetailContent, { post: { id: FIXTURE_POST_ID } }) });
    app.mount(el);
    el.querySelector("button")!.click();
    expect(regist).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalled();
  });
});
