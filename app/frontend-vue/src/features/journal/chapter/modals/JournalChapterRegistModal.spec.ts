/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import JournalChapterRegistModal from "./JournalChapterRegistModal.vue";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";

const { confirm, fire, result, requestError, refresh, bind, destroy } = vi.hoisted(() => ({
  confirm: vi.fn(), fire: vi.fn(), result: vi.fn(), requestError: vi.fn(), refresh: vi.fn(), bind: vi.fn(), destroy: vi.fn(),
}));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));
vi.mock("bootstrap", async () => {
  const actual = await vi.importActual<typeof import("bootstrap")>("bootstrap");
  return { ...actual, Modal: class extends actual.Modal {
    constructor(element: HTMLElement, options: object) { element.classList.remove("fade"); super(element, options); }
  } };
});
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-daily-tab", query: { stdrdDt: "2030-01-10" } }) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({}) }));
vi.mock("@/features/journal/utils/journalDayRefresh", () => ({ refreshJournalDaysForRoute: refresh }));
vi.mock("@/shared/utils/flatpickrSingleDate", () => ({ bindSingleDatePicker: bind, destroySingleDatePicker: destroy }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: confirm, swalFire: fire, swalAlert: vi.fn(), swalRequestError: requestError, swalAjaxResult: result }));
const { authenticate } = vi.hoisted(() => ({ authenticate: vi.fn(async () => true) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: authenticate }));
vi.mock("@/features/journal/stores/journalModal", async () => {
  const { defineStore } = await import("pinia");
  const { createJournalModalChapter } = await import("@/features/journal/stores/journalModalChapter");
  return { useJournalModalStore: defineStore("fixture-chapter-date", () => createJournalModalChapter({
    personalPrefixOptionsStore: {
      optionsFor: () => [{ id: 201, name: "FIXTURE_PREFIX", activeYn: "Y" }],
      hasFailed: () => false, fetchOptions: async () => true,
    },
  })) };
});

const FIXTURE_ID = 101;
const FIXTURE_DAY_ID = 11;
const FIXTURE_NEW_DAY_ID = 12;
const FIXTURE_DATE = "2030-01-10";
const FIXTURE_NEW_DATE = "2030-02-12";
const FIXTURE_TITLE = "FIXTURE_DRAFT_TITLE";
const FIXTURE_PREFIX_ID = 201;
const FIXTURE_SORT_ORDER = 7;
const FIXTURE_ERROR = "FIXTURE_MOVE_ERROR";

/** API 응답과 Vue 렌더를 마친다. */
async function flushUi() { await new Promise((resolve) => setTimeout(resolve, 0)); await nextTick(); }

describe("챕터 수정 중 전용 날짜 변경", () => {
  let app: App; let host: HTMLDivElement;
  let store: ReturnType<typeof useJournalModalStore>;
  beforeEach(async () => {
    vi.clearAllMocks(); confirm.mockResolvedValue(true); refresh.mockResolvedValue(undefined);
    fire.mockImplementation(async (options) => { options.didClose?.(); });
    bind.mockReturnValue({ close: vi.fn() });
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true, rsltObj: { id: FIXTURE_ID, journalDayId: FIXTURE_NEW_DAY_ID, stdrdDt: FIXTURE_NEW_DATE } } });
    const pinia = createPinia(); setActivePinia(pinia); store = useJournalModalStore();
    store.chapterRegistModel = { id: FIXTURE_ID, journalDayId: FIXTURE_DAY_ID, stdrdDt: FIXTURE_DATE,
      title: FIXTURE_TITLE, prefixId: FIXTURE_PREFIX_ID, chapterType: "NOTE", sortOrder: FIXTURE_SORT_ORDER };
    host = document.createElement("div"); document.body.append(host);
    app = createApp(JournalChapterRegistModal); app.use(pinia); app.mount(host);
    host.querySelector("#journal_chapter_regist_modal")!.classList.remove("fade");
    store.chapterRegistOpen = true; await flushUi();
  });
  afterEach(async () => {
    store.chapterRegistOpen = false; await flushUi();
    app.unmount(); host.remove(); document.querySelectorAll(".modal-backdrop").forEach((el) => el.remove());
    document.body.classList.remove("modal-open"); vi.restoreAllMocks();
  });
  function parent() { return host.querySelector<HTMLElement>("#journal_chapter_regist_modal")!; }
  function child() { return host.querySelector<HTMLElement>('[aria-labelledby="chapter-date-move-title"]'); }
  function button(root: Element, text: string) { return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((el) => el.textContent?.trim() === text)!; }
  async function openChild() { button(parent(), "journal.chapter.move.btn").click(); await flushUi(); expect(child()).not.toBeNull(); }
  async function selectDate(date = FIXTURE_NEW_DATE) { bind.mock.calls.at(-1)![1].onValue(date); await nextTick(); }
  function assertDraft() {
    expect(store.chapterRegistModel).toMatchObject({ title: FIXTURE_TITLE, prefixId: FIXTURE_PREFIX_ID, chapterType: "NOTE", sortOrder: FIXTURE_SORT_ORDER });
    expect(host.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe(FIXTURE_TITLE);
    expect(host.querySelector<HTMLSelectElement>('[name="prefixId"]')!.value).toBe(String(FIXTURE_PREFIX_ID));
    expect(store.chapterRegistOpen).toBe(true); expect(parent().classList.contains("show")).toBe(true);
  }


  it.each([false, true])("지연된 수정 인증이 새 등록을 덮거나 닫은 뒤 되열지 않는다 (%s)", async (closeBeforeReply) => {
    let finish!: (ok: boolean) => void;
    authenticate.mockImplementationOnce(() => new Promise<boolean>((done) => { finish = done; }));
    const earlier = store.openChapterRegist({ id: 71, journalDayId: 11, title: "이전 합성 초안" });
    await store.openChapterRegist({ journalDayId: 22, title: "새 합성 초안" });
    await flushUi();
    if (closeBeforeReply) { store.closeChapterRegist(); await flushUi(); }
    finish(true);
    await earlier; await flushUi();
    expect(store.chapterRegistModel).toMatchObject({ journalDayId: 22, title: "새 합성 초안" });
    expect(store.chapterRegistModel?.id).toBeUndefined();
    expect(store.chapterRegistOpen).toBe(!closeBeforeReply);
  });

  it("이전 닫힘 이벤트가 새로 연 챕터를 닫지 않는다", async () => {
    store.closeChapterRegist(); await flushUi();
    await store.openChapterRegist({ journalDayId: 22, title: "다시 연 합성 초안" });
    await flushUi();
    parent().dispatchEvent(new Event("hidden.bs.modal"));
    await flushUi();
    expect(store.chapterRegistOpen).toBe(true);
    expect(parent().classList.contains("show")).toBe(true);
    expect(store.chapterRegistModel?.journalDayId).toBe(22);
  });

  it("수정창은 읽기 전용 날짜이며 전용 모달에서만 달력을 초기화한다", async () => {
    expect(parent().querySelector('input[type="date"]')).toBeNull(); expect(bind).not.toHaveBeenCalled();
    await openChild(); expect(bind).toHaveBeenCalledTimes(1);
    expect(bind.mock.calls[0][1].appendTo.closest('[role="dialog"]')).toBe(child());
    expect(child()!.contains(document.activeElement)).toBe(true);
    button(child()!, "common.cancel").click(); await flushUi(); assertDraft(); expect(destroy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button(parent(), "journal.chapter.move.btn"));
  });
  it("날짜·소속 일자만 반영하고 이후 수정 저장에도 새 일자 ID와 작성값을 보낸다", async () => {
    const draft = store.chapterRegistModel;
    await openChild(); await selectDate(); button(child()!, "journal.chapter.move.btn").click(); await flushUi();
    expect(child()).toBeNull(); assertDraft(); expect(store.chapterRegistModel).toBe(draft);
    expect(draft).toMatchObject({ journalDayId: FIXTURE_NEW_DAY_ID, stdrdDt: FIXTURE_NEW_DATE });
    expect(axios.post).toHaveBeenCalledWith(`/api/journal/chapter/${FIXTURE_ID}/move`, null, { params: { targetStdrdDt: FIXTURE_NEW_DATE } });
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false } });
    button(parent(), "common.save").click(); await flushUi();
    const form = vi.mocked(axios.post).mock.calls[1][1] as FormData;
    expect(form.get("journalDayId")).toBe(String(FIXTURE_NEW_DAY_ID)); expect(form.get("title")).toBe(FIXTURE_TITLE);
    expect(form.get("prefixId")).toBe(String(FIXTURE_PREFIX_ID)); expect(form.get("sortOrder")).toBe(String(FIXTURE_SORT_ORDER));
  });
  it.each(["cancel", "reject", "http", "failure"])("%s에서 날짜와 편집 내용을 보존한다", async (mode) => {
    await openChild(); await selectDate();
    if (mode === "reject") confirm.mockResolvedValueOnce(false);
    if (mode === "http") vi.mocked(axios.post).mockRejectedValueOnce(new Error(FIXTURE_ERROR));
    if (mode === "failure") vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_ERROR } });
    button(child()!, mode === "cancel" ? "common.cancel" : "journal.chapter.move.btn").click(); await flushUi();
    assertDraft(); expect(store.chapterRegistModel).toMatchObject({ journalDayId: FIXTURE_DAY_ID, stdrdDt: FIXTURE_DATE });
    if (mode === "cancel" || mode === "reject") expect(axios.post).not.toHaveBeenCalled();
    if (mode === "http") expect(requestError).toHaveBeenCalled();
    if (mode === "failure") expect(result).toHaveBeenCalledWith(expect.objectContaining({ rslt: false, message: FIXTURE_ERROR }));
  });
  it("동일 날짜와 빈 날짜는 이동을 보내지 않는다", async () => {
    await openChild(); expect(button(child()!, "journal.chapter.move.btn").disabled).toBe(true);
    await selectDate(""); expect(button(child()!, "journal.chapter.move.btn").disabled).toBe(true); expect(axios.post).not.toHaveBeenCalled();
  });
  it("결과 알림의 키보드 포커스가 부모 Bootstrap 모달로 회수되지 않는다", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false } });
    let focused = false;
    result.mockImplementationOnce(async () => {
      const container = document.createElement("div"); container.className = "swal2-container";
      const ok = document.createElement("button"); container.append(ok); document.body.append(container);
      ok.focus(); focused = document.activeElement === ok; container.remove();
    });
    await openChild(); await selectDate(); button(child()!, "journal.chapter.move.btn").click(); await flushUi();
    expect(focused).toBe(true); assertDraft();
  });
  it("이동 중 편집 모델이 전환되면 늦은 응답이 새 모델을 덮어쓰지 않는다", async () => {
    let complete!: (value: unknown) => void;
    vi.mocked(axios.post).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    await openChild(); await selectDate(); button(child()!, "journal.chapter.move.btn").click(); await flushUi();
    const replacement = { ...store.chapterRegistModel!, id: FIXTURE_ID + 1 };
    store.chapterRegistModel = replacement; await nextTick();
    complete({ data: { rslt: true, rsltObj: { id: FIXTURE_ID, journalDayId: FIXTURE_NEW_DAY_ID, stdrdDt: FIXTURE_NEW_DATE } } }); await flushUi();
    expect(store.chapterRegistModel).toMatchObject({ id: FIXTURE_ID + 1, journalDayId: FIXTURE_DAY_ID, stdrdDt: FIXTURE_DATE });
  });
  it("확인 대기·요청 중 중복 실행을 막고 부모 저장을 잠근다", async () => {
    let complete!: (value: boolean) => void; confirm.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    await openChild(); await selectDate(); const move = button(child()!, "journal.chapter.move.btn"); move.click(); move.click(); await nextTick();
    expect(confirm).toHaveBeenCalledTimes(1); expect(button(parent(), "common.save").disabled).toBe(true);
    expect(button(child()!, "common.cancel").disabled).toBe(true); complete(true); await flushUi(); expect(axios.post).toHaveBeenCalledTimes(1);
  });
  it("DREAM 수정과 신규 등록에는 날짜 변경 진입점을 표시하지 않는다", async () => {
    store.chapterRegistModel!.chapterType = "DREAM"; await nextTick(); expect(button(parent(), "journal.chapter.move.btn")).toBeUndefined();
    store.chapterRegistModel!.chapterType = "DIARY"; delete store.chapterRegistModel!.id; await nextTick(); expect(button(parent(), "journal.chapter.move.btn")).toBeUndefined();
  });
  it("재진입은 확정 날짜에서 시작하고 Tab·Escape가 부모를 조작하지 않는다", async () => {
    await openChild(); await selectDate(); button(child()!, "common.cancel").click(); await flushUi(); await openChild();
    expect(bind.mock.calls.at(-1)![1].initial).toBe(FIXTURE_DATE);
    const cancel = button(child()!, "common.cancel"); cancel.focus(); cancel.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(child()!.contains(document.activeElement)).toBe(true);
    child()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await flushUi();
    expect(child()).toBeNull(); assertDraft();
  });

  it.each(["cancel", "reject", "success"])("locks all draft inputs while saving (%s)", async (outcome) => {
    const fields = () => ["chapterType", "prefixId", "title", "sortOrder"].map(name =>
      parent().querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!);
    const save = button(parent(), "common.save");
    const title = parent().querySelector<HTMLInputElement>("input[name=title]")!;
    title.focus();
    expect(document.activeElement).toBe(title);
    expect(fields().map(field => field.disabled)).toEqual([false, false, false, false]);

    let decide!: (ok: boolean) => void;
    confirm.mockImplementationOnce(() => new Promise(resolve => { decide = resolve; }));
    let complete!: (result: unknown) => void;
    save.click(); await nextTick();
    expect(axios.post).not.toHaveBeenCalled();
    expect(fields().map(field => field.disabled)).toEqual([true, true, true, true]);
    if (outcome !== "cancel") vi.mocked(axios.post).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    decide(outcome !== "cancel"); await flushUi();

    if (outcome !== "cancel") {
      expect(fields().map(field => field.disabled)).toEqual([true, true, true, true]);
      expect(save.disabled).toBe(true);
      expect(button(parent(), "journal.chapter.move.btn").disabled).toBe(true);
      expect(save.querySelector('[role="status"]')).not.toBeNull();
      const form = vi.mocked(axios.post).mock.calls[0][1] as FormData;
      expect(Object.fromEntries(["chapterType", "prefixId", "title", "sortOrder"].map(name => [name, form.get(name)]))).toEqual({
        chapterType: "NOTE", prefixId: String(FIXTURE_PREFIX_ID),
        title: FIXTURE_TITLE, sortOrder: String(FIXTURE_SORT_ORDER),
      });
      complete({ data: { rslt: outcome === "success", rsltObj: { id: FIXTURE_ID, stdrdDt: FIXTURE_DATE } } });
      await flushUi();
    }

    if (outcome === "success") {
      expect(store.chapterRegistOpen).toBe(false);
      expect(refresh).toHaveBeenCalledTimes(1);
    } else {
      assertDraft();
      expect(fields().map(field => field.disabled)).toEqual([false, false, false, false]);
      title.focus();
      expect(document.activeElement).toBe(title);
    }
  });

});
