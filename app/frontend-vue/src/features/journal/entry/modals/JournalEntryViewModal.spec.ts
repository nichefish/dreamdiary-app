/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, createApp, nextTick, type App } from "vue";
import { useEntryRelatedContent } from "../composables/useEntryRelatedContent";
import { createPinia } from "pinia";
import { Modal } from "bootstrap";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalRequestError } from "@/shared/utils/swal";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalEntryViewModal from "./JournalEntryViewModal.vue";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

const FIXTURE_A = { id: 71, stdrdDt: "2030-01-09", contentType: "JOURNAL_DIARY", markdownContent: "<p>FIXTURE_ORIGINAL_A</p>" };
const FIXTURE_B = { id: 72, stdrdDt: "2030-01-10", contentType: "JOURNAL_DREAM", markdownContent: "<p>FIXTURE_ORIGINAL_B</p>" };
const FIXTURE_ERROR = new Error("FIXTURE_VIEW_ERROR");
const get = vi.mocked(axios.get);
const auth = vi.mocked(assertAuthenticatedBeforeModal);
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function reply() {
  const wait = deferred<{data: {rsltObj?: typeof FIXTURE_A}}>();
  get.mockReturnValueOnce(wait.promise);
  return {...wait, resolve(value?: typeof FIXTURE_A) { wait.resolve({data: {rsltObj: value}}); }};
}
const event = (el: HTMLElement, name: string) => new Promise<void>((resolve) => el.addEventListener(name, () => resolve(), {once: true}));

describe("읽기 전용 원문 모달의 최신 요청", () => {
  let app: App;
  let host: HTMLDivElement;
  let el: HTMLElement;
  let visible: boolean;
  let store: ReturnType<typeof useJournalModalStore>;
  beforeEach(() => {
    get.mockReset().mockResolvedValue({data: {rslt: true, rsltMap: {}, rsltList: []}});
    auth.mockReset().mockResolvedValue(true);
    push.mockClear(); vi.mocked(swalRequestError).mockClear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pinia = createPinia();
    store = useJournalModalStore(pinia);
    host = document.createElement("div"); document.body.append(host);
    app = createApp(JournalEntryViewModal).use(pinia); app.mount(host);
    el = host.querySelector<HTMLElement>("#journal_entry_view_modal")!;
    visible = false;
    el.addEventListener("show.bs.modal", () => { visible = true; });
    el.addEventListener("hidden.bs.modal", () => { if (!store.entryViewOpen) visible = false; });
  });
  afterEach(async () => {
    const closed = visible ? event(el, "hidden.bs.modal") : Promise.resolve();
    store.closeEntryView();
    await closed;
    Modal.getInstance(el)?.dispose();
    app.unmount(); host.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
    vi.restoreAllMocks();
  });
  function click(label: string) {
    const button = Array.from(el.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.title === label || item.textContent?.trim() === label);
    expect(button).toBeDefined(); button!.click();
  }
  async function begin() {
    const a = reply();
    const shown = event(el, "shown.bs.modal");
    const pending = store.openEntryView(FIXTURE_A.id);
    await shown;
    return {a, pending};
  }
  it.each(["old-first", "old-last", "failure", "missing"])("겹친 원문은 최신 본문·로딩·푸터만 유지한다: %s", async (order) => {
    const {a, pending} = await begin();
    const b = reply();
    const latest = store.openEntryView(FIXTURE_B.id);
    await Promise.resolve(); await nextTick();
    if (order === "old-first") {
      a.resolve(FIXTURE_A); await pending; await nextTick();
      expect(el.querySelector('[role="status"]')).not.toBeNull();
      expect(el.textContent).not.toContain("FIXTURE_ORIGINAL_A");
    }
    b.resolve(FIXTURE_B); await latest;
    if (order === "old-last") a.resolve(FIXTURE_A);
    if (order === "failure") a.reject(FIXTURE_ERROR);
    if (order === "missing") a.resolve();
    await pending; await nextTick();
    expect(el.classList.contains("show")).toBe(true);
    expect(el.textContent).toContain("FIXTURE_ORIGINAL_B");
    expect(el.textContent).not.toContain("FIXTURE_ORIGINAL_A");
    expect(swalRequestError).not.toHaveBeenCalled();
    click("journal.entry.view.go-to");
    expect(push).toHaveBeenCalledWith({ name: "journal-daily-tab", query: { stdrdDt: FIXTURE_B.stdrdDt } });
    expect(get.mock.calls.map(([url]) => url)).toEqual(["/api/journal/entry/71", "/api/journal/entry/72"]);
  });
  it("닫은 원문의 인증과 오류는 새 조회나 경고를 만들지 않는다", async () => {
    const late = deferred<boolean>();
    auth.mockReturnValueOnce(late.promise);
    const authPending = store.openEntryView(FIXTURE_A.id);
    store.closeEntryView();
    late.resolve(true); await authPending;
    expect(get).not.toHaveBeenCalled();

    const {a, pending} = await begin();
    click("common.close");
    a.reject(FIXTURE_ERROR); await pending;
    expect(swalRequestError).not.toHaveBeenCalled();
    expect(store.entryViewLoading).toBe(false);
  });
  it("숨김 전환 전에 다시 연 원문을 이전 hidden 이벤트가 닫지 않는다", async () => {
    const {a, pending} = await begin();
    const hiding = event(el, "hide.bs.modal");
    const hidden = event(el, "hidden.bs.modal");
    click("common.close"); await hiding;
    const b = reply();
    const latest = store.openEntryView(FIXTURE_B.id);
    b.resolve(FIXTURE_B); await latest; await hidden;
    expect(store.entryViewOpen).toBe(true);
    if (!el.classList.contains("show")) await event(el, "shown.bs.modal");
    expect(el.textContent).toContain("FIXTURE_ORIGINAL_B");
    a.resolve(FIXTURE_A); await pending;
    expect(store.entryViewModel?.id).toBe(FIXTURE_B.id);
  });
  it("관련글 액션에서 다시 선택할 때 대기 중 인증은 새 선택을 덮지 않는다", async () => {
    const lateAuth = deferred<boolean>();
    auth.mockReturnValueOnce(lateAuth.promise);
    const related = useEntryRelatedContent({
      entry: computed(() => FIXTURE_A),
      guardAxisWrite: () => true, scrollAfterFetch: () => undefined, t: (key) => key,
    });
    related.openRelatedTarget(FIXTURE_A.id);
    const b = reply();
    const shown = event(el, "shown.bs.modal");
    related.openRelatedTarget(FIXTURE_B.id);
    b.resolve(FIXTURE_B);
    await shown;
    lateAuth.resolve(true);
    await nextTick(); await nextTick();
    expect(el.textContent).toContain("FIXTURE_ORIGINAL_B");
    expect(get.mock.calls.map(([url]) => url)).toEqual(["/api/journal/entry/72"]);
  });
  it("현재 조회 실패는 같은 경고를 한 번 보여 준다", async () => {
    const {a, pending} = await begin();
    a.reject(FIXTURE_ERROR); await pending;
    expect(swalRequestError).toHaveBeenCalledTimes(1);
    expect(swalRequestError).toHaveBeenCalledWith(FIXTURE_ERROR, "journal.entry.view.load.failure");
    expect(store.entryViewOpen).toBe(false);
  });
  it.each(["JOURNAL_DREAM", "JOURNAL_REFLECTION"])("편집은 최신 원문의 올바른 편집 경로를 연다: %s", async (contentType) => {
    const {a, pending} = await begin();
    const b = reply();
    const latest = store.openEntryView(FIXTURE_B.id);
    b.resolve({...FIXTURE_B, contentType}); await latest;
    a.resolve(FIXTURE_A); await pending; await nextTick();
    get.mockResolvedValueOnce({data: {rslt: true, rsltObj: {...FIXTURE_B, contentType}}});
    click("common.edit");
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (contentType === "JOURNAL_REFLECTION") {
      expect(get).toHaveBeenLastCalledWith("/api/journal/reflection/72");
      expect(store.reflectionRegistModel?.id).toBe(FIXTURE_B.id);
    } else {
      expect(get.mock.calls[2][0]).toBe("/api/journal/entry/72");
      expect(store.entryRegistModel?.id).toBe(FIXTURE_B.id);
    }
  });
});
