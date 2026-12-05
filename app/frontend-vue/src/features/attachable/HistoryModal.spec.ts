// @vitest-environment happy-dom
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { Modal } from "bootstrap";
import HistoryModal from "./HistoryModal.vue";
import { useHistoryModalStore } from "./stores/historyModal";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalConfirm, swalFire } from "@/shared/utils/swal";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn(async () => true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalFire: vi.fn() }));

function response(id: number, revision: number) {
  return { data: { rslt: true, rsltObj: { id, historyList: [{ id: revision, previewContent: `합성 이력 ${revision}` }] } } };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe("이력 모달 최신 선택", () => {
  let app: App;
  let el: HTMLDivElement;
  let store: ReturnType<typeof useHistoryModalStore>;
  let opening: Promise<void>;
  const refresh = vi.fn();
  const root = () => el.querySelector<HTMLElement>(".modal")!;
  const click = (title: string) => el.querySelector<HTMLButtonElement>(`[title="${title}"]`)!.click();
  const open = (id: number) => {
    el.querySelector<HTMLButtonElement>(`[data-history="${id}"]`)!.click();
    return opening;
  };
  const waitShown = () => vi.waitFor(() => expect(root().classList.contains("show")).toBe(true));
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    el = document.createElement("div");
    document.body.append(el);
    const pinia = createPinia();
    store = useHistoryModalStore(pinia);
    app = createApp({
      render: () => [
        ...[10, 20].map((id) => h("button", {
          "data-history": id,
          onClick: () => { opening = store.openHistory("JOURNAL_DIARY", id); },
        }, "이력")),
        h(HistoryModal, { onSuccess: refresh }),
      ],
    }).use(pinia);
    app.mount(el);
  });
  afterEach(() => {
    app.unmount();
    el.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
  });

  it("닫기 뒤 최신 이력만 표시하고 이전 성공은 무시한다", async () => {
    const earlier = deferred<ReturnType<typeof response>>();
    vi.mocked(axios.get).mockImplementationOnce(() => earlier.promise).mockResolvedValueOnce(response(20, 220));
    const old = open(10);
    await waitShown();
    Modal.getInstance(root())!.hide();
    await open(20);
    await waitShown();
    earlier.resolve(response(10, 110));
    await old;
    await nextTick();
    expect(el.textContent).toContain("합성 이력 220");
    expect(el.textContent).not.toContain("합성 이력 110");
    expect(store.historyPostId).toBe(20);
  });

  it("새 이력 조회 중 이전 실패는 스피너를 끄지 않는다", async () => {
    const earlier = deferred<ReturnType<typeof response>>();
    const later = deferred<ReturnType<typeof response>>();
    vi.mocked(axios.get).mockImplementationOnce(() => earlier.promise).mockImplementationOnce(() => later.promise);
    const old = open(10);
    await waitShown();
    el.querySelector<HTMLButtonElement>(".btn-close")!.click();
    const active = open(20);
    await vi.waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
    earlier.reject(new Error("합성 과거 오류"));
    await old;
    await nextTick();
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    later.resolve(response(20, 220));
    await active;
    expect(store.historyList[0].id).toBe(220);
  });

  it.each(["history.restore.tooltip", "history.delete.tooltip", "history.delete-all.tooltip"])("이전 확인의 쓰기를 무시한다: %s", async (title) => {
    vi.mocked(axios.get).mockResolvedValueOnce(response(10, 110)).mockResolvedValueOnce(response(20, 220));
    const confirm = deferred<boolean>();
    vi.mocked(swalConfirm).mockReturnValueOnce(confirm.promise);
    await open(10);
    await nextTick();
    click(title);
    await open(20);
    await nextTick();
    confirm.resolve(true);
    await new Promise((done) => setTimeout(done, 0));
    expect(axios.post).not.toHaveBeenCalled();
    expect(axios.delete).not.toHaveBeenCalled();
    expect(store.historyList[0].id).toBe(220);
  });


  it.each(["declined", "transport"])("DD-167: 실패를 빈 목록으로 표시하지 않고 같은 이력만 다시 읽는다 (%s)", async (kind) => {
    if (kind === "declined") vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false } });
    else vi.mocked(axios.get).mockRejectedValueOnce(new Error("FIXTURE_HISTORY_READ_FAILURE"));
    const retry = deferred<{ data: { rslt: boolean; rsltObj: { historyList: unknown[] } } }>();
    vi.mocked(axios.get).mockImplementationOnce(() => retry.promise);
    await store.openHistory("JOURNAL_DIARY", 20, { writeLocked: true });
    await nextTick();
    expect(el.textContent).toContain("history.load.failure");
    expect(el.textContent).not.toContain("history.empty");
    const button = el.querySelector<HTMLButtonElement>('[data-history-retry]')!;
    button.click();
    button.click();
    await vi.waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
    expect(vi.mocked(axios.get).mock.calls).toEqual([
      ["/api/history/JOURNAL_DIARY/20"], ["/api/history/JOURNAL_DIARY/20"],
    ]);
    expect(axios.post).not.toHaveBeenCalled();
    expect(axios.delete).not.toHaveBeenCalled();
    expect(store.historyWriteLocked).toBe(true);
    retry.resolve({ data: { rslt: true, rsltObj: { historyList: [] } } });
    await vi.waitFor(() => expect(el.textContent).toContain("history.empty"));
    expect(el.textContent).not.toContain("history.load.failure");
  });

  it("읽기 전용 이력에서 복사와 상세만 허용한다", async () => {
    vi.mocked(axios.get).mockResolvedValueOnce(response(20, 220));
    await store.openHistory("JOURNAL_DIARY", 20, { writeLocked: true });
    await nextTick();
    expect(el.querySelector('[title="history.copy.tooltip"]')).not.toBeNull();
    expect(el.querySelector('[aria-controls="attachable_history_detail_220"]')).not.toBeNull();
    expect(el.querySelector('[title="history.restore.tooltip"]')).toBeNull();
    expect(el.querySelector('[title="history.delete.tooltip"]')).toBeNull();
    expect(el.querySelector('[title="history.delete-all.tooltip"]')).toBeNull();
  });

  it.each([
    ["<p>**Fixture** &euro;</p><p>&nbsp;</p><p>note &#169;</p>", "<p><strong>Fixture</strong> &euro;</p>", "**Fixture** €\n\n\nnote ©"],
    ["<p>FIXTURE_RAW_ONLY</p>", undefined, "FIXTURE_RAW_ONLY"],
    ["", "<p>FIXTURE_RENDERED_ONLY</p>", ""],
    [undefined, "<p>FIXTURE_COMPAT</p>", "FIXTURE_COMPAT"],
  ])("이력 복사는 미리보기 대신 저장 원문을 우선한다", async (content, markdownContent, expected) => {
    const copied = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
    try {
      const data = response(10, 110);
      Object.assign(data.data.rsltObj.historyList[0], { content, markdownContent });
      vi.mocked(axios.get).mockResolvedValueOnce(data);
      await open(10);
      await nextTick();
      click("history.copy.tooltip");
      await vi.waitFor(() => expect(swalFire).toHaveBeenCalledWith(expect.objectContaining({text: "history.copy.success"})));
      expect(copied).toHaveBeenCalledWith(expected);
      copied.mockRejectedValueOnce(new Error("FIXTURE_CLIPBOARD_FAILURE"));
      click("history.copy.tooltip");
      await vi.waitFor(() => expect(swalFire).toHaveBeenCalledWith(expect.objectContaining({text: "history.copy.failure"})));
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("이미 전송한 삭제의 완료는 새 화면의 목록을 바꾸지 않는다", async () => {
    const deletion = deferred<{ data: { rslt: boolean } }>();
    vi.mocked(axios.get).mockResolvedValueOnce(response(10, 110)).mockResolvedValueOnce(response(20, 110));
    vi.mocked(axios.delete).mockImplementationOnce(() => deletion.promise);
    await open(10);
    await nextTick();
    vi.mocked(swalConfirm).mockResolvedValueOnce(true);
    click("history.delete.tooltip");
    await vi.waitFor(() => expect(axios.delete).toHaveBeenCalledWith("/api/history/JOURNAL_DIARY/10/110"));
    await open(20);
    deletion.resolve({ data: { rslt: true } });
    await new Promise((done) => setTimeout(done, 0));
    expect(store.historyList[0].id).toBe(110);
    expect(store.historyPostId).toBe(20);
    expect(store.historyOpen).toBe(true);
  });

  it("현재 대상의 확인된 복원만 보내고 완료 시 상위 갱신을 알린다", async () => {
    vi.mocked(axios.get).mockResolvedValueOnce(response(20, 220));
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: true } });
    await open(20);
    await nextTick();
    vi.mocked(swalConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    click("history.restore.tooltip");
    await nextTick();
    expect(axios.post).not.toHaveBeenCalled();
    click("history.restore.tooltip");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(axios.post).toHaveBeenCalledWith("/api/history/JOURNAL_DIARY/20/220/restore");
    expect(store.historyOpen).toBe(false);
  });
});
