/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { Modal } from "bootstrap";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalRequestError } from "@/shared/utils/swal";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalDayDetailModal from "./JournalDayDetailModal.vue";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalRequestError: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("../../chapter/components/JournalChapterItem.vue", () => ({ default: { render: () => null } }));
vi.mock("../../dream/components/JournalDreamVirtualSection.vue", () => ({ default: { render: () => null } }));

const FIXTURE_A = { id: 71, stdrdDt: "2030-01-09" };
const FIXTURE_B = { id: 72, stdrdDt: "2030-01-10" };
const FIXTURE_ERROR = new Error("FIXTURE_DAY_LOAD_ERROR");
type Response = { data: { rsltObj: typeof FIXTURE_A } };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function dayReply() {
  const reply = deferred<Response>();
  vi.mocked(axios.get).mockReturnValueOnce(reply.promise);
  return { ...reply, resolve(day: typeof FIXTURE_A) { reply.resolve({ data: { rsltObj: day } }); } };
}
function modalEvent(el: HTMLElement, name: string) {
  return new Promise<void>((resolve) => el.addEventListener(name, () => resolve(), { once: true }));
}

describe("일자 상세 조회와 모달 전이 소유권", () => {
  let app: App;
  let host: HTMLDivElement;
  let el: HTMLElement;
  let bootstrapVisible: boolean;
  let store: ReturnType<typeof useJournalModalStore>;
  beforeEach(() => {
    vi.mocked(axios.get).mockReset();
    vi.mocked(assertAuthenticatedBeforeModal).mockReset().mockResolvedValue(true);
    vi.mocked(swalRequestError).mockClear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pinia = createPinia();
    store = useJournalModalStore(pinia);
    host = document.createElement("div");
    document.body.append(host);
    app = createApp(JournalDayDetailModal).use(pinia);
    app.mount(host);
    el = host.querySelector<HTMLElement>("#journal_day_detail_modal")!;
    bootstrapVisible = false;
    el.addEventListener("show.bs.modal", () => { bootstrapVisible = true; });
    el.addEventListener("hidden.bs.modal", () => { if (!store.dayDetailOpen) bootstrapVisible = false; });
  });
  afterEach(async () => {
    const settled = bootstrapVisible ? modalEvent(el, "hidden.bs.modal") : Promise.resolve();
    store.closeDayDetail();
    await settled;
    Modal.getInstance(el)?.dispose();
    app.unmount();
    host.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
    vi.restoreAllMocks();
  });
  function closeButton() { el.querySelector<HTMLButtonElement>(".btn-close")!.click(); }
  async function beginA() {
    const reply = dayReply();
    const shown = modalEvent(el, "shown.bs.modal");
    const pending = store.openDayDetail(FIXTURE_A.id);
    await shown;
    return { reply, pending };
  }

  it.each(["early A", "late A", "late A failure"])("닫고 다시 연 일자에서 이전 응답을 무시한다: %s", async (mode) => {
    const a = await beginA();
    const firstHidden = modalEvent(el, "hidden.bs.modal");
    closeButton();
    await firstHidden;
    const b = dayReply();
    const shown = modalEvent(el, "shown.bs.modal");
    const pendingB = store.openDayDetail(FIXTURE_B.id);
    await shown;
    if (mode === "early A") {
      a.reply.resolve(FIXTURE_A); await a.pending; await nextTick();
      expect(store.dayDetailLoading).toBe(true);
      expect(store.dayDetailData).toBeNull();
      expect(el.querySelector('[role="status"]')).not.toBeNull();
    }
    b.resolve(FIXTURE_B); await pendingB;
    if (mode === "late A") a.reply.resolve(FIXTURE_A);
    if (mode === "late A failure") a.reply.reject(FIXTURE_ERROR);
    await a.pending; await nextTick();
    expect(store.dayDetailData).toMatchObject(FIXTURE_B);
    expect(el.textContent).toContain(FIXTURE_B.stdrdDt);
    expect(el.textContent).not.toContain(FIXTURE_A.stdrdDt);
    expect(el.classList.contains("show")).toBe(true);
    expect(swalRequestError).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("닫힌 모달과 더 최신 선택은 대기 중인 인증을 무효화한다", async () => {
    const beforeClose = deferred<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(beforeClose.promise);
    const a = store.openDayDetail(FIXTURE_A.id);
    store.closeDayDetail();
    beforeClose.resolve(true); await a;
    expect(axios.get).not.toHaveBeenCalled();
    expect(store.dayDetailOpen).toBe(false);

    const pendingAuth = deferred<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(pendingAuth.promise);
    const old = store.openDayDetail(FIXTURE_A.id);
    const current = dayReply();
    const b = store.openDayDetail(FIXTURE_B.id);
    pendingAuth.reject(FIXTURE_ERROR); await old;
    current.resolve(FIXTURE_B); await b;
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get).toHaveBeenCalledWith("/api/journal/day/72");
  });

  it("이전 Bootstrap hidden은 전환 중 다시 선택한 일자를 닫지 않는다", async () => {
    const a = await beginA();
    const hiding = modalEvent(el, "hide.bs.modal");
    const hidden = modalEvent(el, "hidden.bs.modal");
    closeButton();
    await hiding;
    const b = dayReply();
    const pendingB = store.openDayDetail(FIXTURE_B.id);
    b.resolve(FIXTURE_B); await pendingB;
    await hidden;
    expect(store.dayDetailOpen).toBe(true);
    if (!el.classList.contains("show")) await modalEvent(el, "shown.bs.modal");
    expect(el.textContent).toContain(FIXTURE_B.stdrdDt);
    a.reply.resolve(FIXTURE_A); await a.pending;
    expect(store.dayDetailData).toMatchObject(FIXTURE_B);
  });

  it("Bootstrap Escape로 닫기 시작하면 이전 조회 결과를 즉시 폐기한다", async () => {
    const a = await beginA();
    const hidden = modalEvent(el, "hidden.bs.modal");
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    a.reply.reject(FIXTURE_ERROR); await a.pending; await hidden;
    expect(store.dayDetailOpen).toBe(false);
    expect(store.dayDetailLoading).toBe(false);
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("Bootstrap이 표시 중일 때 닫아도 전환 후 모달을 닫는다", async () => {
    const reply = dayReply();
    const showing = modalEvent(el, "show.bs.modal");
    const pending = store.openDayDetail(FIXTURE_A.id);
    await showing;
    const hidden = modalEvent(el, "hidden.bs.modal");
    closeButton();
    reply.resolve(FIXTURE_A); await pending; await hidden;
    expect(store.dayDetailOpen).toBe(false);
    expect(store.dayDetailLoading).toBe(false);
    expect(store.dayDetailData).toBeNull();
    expect(el.classList.contains("show")).toBe(false);
  });

  it("현재 인증 거부와 실패는 상세 GET을 보내지 않고 기존 처리를 유지한다", async () => {
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValueOnce(false).mockRejectedValueOnce(FIXTURE_ERROR);
    await store.openDayDetail(FIXTURE_A.id);
    await expect(store.openDayDetail(FIXTURE_B.id)).rejects.toBe(FIXTURE_ERROR);
    expect(axios.get).not.toHaveBeenCalled();
    expect(store.dayDetailOpen).toBe(false);
    expect(store.dayDetailLoading).toBe(false);
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("같은 날짜 재조회 후 최신 데이터와 현재 조회 실패 처리를 유지한다", async () => {
    const a = await beginA();
    a.reply.resolve(FIXTURE_A); await a.pending;
    const refreshed = dayReply();
    const same = store.openDayDetail(FIXTURE_A.id);
    const updated = { ...FIXTURE_A, stdrdDt: "2030-01-11" };
    refreshed.resolve(updated); await same; await nextTick();
    expect(el.textContent).toContain(updated.stdrdDt);
    const failed = dayReply();
    const active = store.openDayDetail(FIXTURE_A.id);
    const hidden = modalEvent(el, "hidden.bs.modal");
    failed.reject(FIXTURE_ERROR); await active; await hidden;
    expect(store.dayDetailData).toBeNull();
    expect(store.dayDetailLoading).toBe(false);
    expect(store.dayDetailOpen).toBe(false);
    expect(swalRequestError).toHaveBeenCalledOnce();
    expect(swalRequestError).toHaveBeenCalledWith(FIXTURE_ERROR, "journal.day.detail.load.failure");
    expect(vi.mocked(axios.get).mock.calls).toEqual(Array(3).fill(["/api/journal/day/71"]));
  });
});
