/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios, { AxiosError } from "axios";
import { Modal } from "bootstrap";
import { AuthExpiredError } from "@/shared/utils/authError";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalReflectionRegistModal from "./JournalReflectionRegistModal.vue";

const { fire, close, patch } = vi.hoisted(() => ({ fire: vi.fn(), close: vi.fn(), patch: vi.fn() }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire, getContainer: () => null } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: { props: ["modelValue"], template: '<div class="fixture-editor">{{ modelValue }}</div>' } }));
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-daily-tab" }) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({ patchEntryReflections: patch }) }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({ detailOpen: false }) }));
vi.mock("@/features/journal/stores/journalModal", async () => {
  const { defineStore } = await import("pinia");
  const { createJournalModalReflection } = await import("@/features/journal/stores/journalModalReflection");
  return { useJournalModalStore: defineStore("fixture-reflection-error", () => {
    const editor = createJournalModalReflection((key) => key);
    return {
      ...editor,
      closeReflectionRegist() { close(); editor.closeReflectionRegist(); },
      requestReflectionCreatedCollapse: vi.fn(),
      requestEntryCreatedChapterExpand: vi.fn(),
    };
  }) };
});
const FIXTURE_REFLECTION_ID = 201;
const FIXTURE_TARGET_ID = 101;
const FIXTURE_BODY = "FIXTURE_PRIVATE_REFLECTION_BODY";
const FIXTURE_TITLE = "FIXTURE_REFLECTION_TITLE";
const FIXTURE_TRACE_ID = "11111111-2222-4333-8444-555555555555";
const FIXTURE_MESSAGE = "FIXTURE_SAFE_MESSAGE";

describe("리플렉션 저장에서 공통 오류창까지 연결", () => {
  let app: App;
  let el: HTMLDivElement;
  let modal: ReturnType<typeof useJournalModalStore>;
  beforeEach(() => {
    vi.clearAllMocks(); fire.mockResolvedValue({ isConfirmed: true });
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pinia = createPinia(); setActivePinia(pinia); modal = useJournalModalStore();
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(JournalReflectionRegistModal) }); app.use(pinia);
  });
  afterEach(() => {
    app.unmount();
    el.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
    vi.restoreAllMocks();
  });

  it.each([false, true])("HTTP 오류는 등록/수정(modify=%s) 폼을 보존하고 코드·추적 ID를 표시한다", async (modify) => {
    await mountFixture(modify);
    const res = {
      status: 500, statusText: "", headers: { "x-trace-id": FIXTURE_TRACE_ID },
      data: { rslt: false, errorCode: "INTERNAL_ERROR", message: FIXTURE_MESSAGE, traceId: FIXTURE_TRACE_ID }, config: {} as never,
    };
    vi.spyOn(axios, "post").mockRejectedValueOnce(new AxiosError("FIXTURE_ERROR", "ERR_BAD_RESPONSE", res.config, {}, res));
    await save(); expectDiagnostics("INTERNAL_ERROR"); expectFormPreserved();
    expect(axios.post).toHaveBeenCalledWith(modify ? `/api/journal/reflection/${FIXTURE_REFLECTION_ID}` : "/api/journal/reflections", expect.any(FormData), expect.any(Object));
  });

  it.each([false, true])("200 저장 실패도 등록/수정(modify=%s) 폼을 보존하고 진단 정보를 표시한다", async (modify) => {
    await mountFixture(modify);
    vi.spyOn(axios, "post").mockResolvedValueOnce({ status: 200, headers: { "x-trace-id": FIXTURE_TRACE_ID },
      data: { rslt: false, errorCode: "REFLECTION_SAVE_FAILED", message: FIXTURE_MESSAGE, traceId: FIXTURE_TRACE_ID } });
    await save(); expectDiagnostics("REFLECTION_SAVE_FAILED"); expectFormPreserved();
  });


  it("다른 폼이 열리면 이전 저장 확인으로 새 폼을 전송하지 않는다", async () => {
    await mountFixture(true);
    let confirm!: (value: { isConfirmed: boolean }) => void;
    fire.mockImplementationOnce(() => new Promise((resolve) => { confirm = resolve; }));
    const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { rslt: false } });
    el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
    modal.reflectionRegistModel = { id: 202, refId: 102, refContentType: "JOURNAL_DIARY", title: "다른 가상 해석" };
    await nextTick();
    confirm({ isConfirmed: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(post).not.toHaveBeenCalled();
  });


  async function flushModal() {
    await new Promise((resolve) => setTimeout(resolve, 24));
    await nextTick();
  }

  function fakeResponse(id: number) {
    return { data: { rslt: true, rsltObj: { id, refId: id + 1000, refContentType: "JOURNAL_DIARY", title: `합성 해석 ${id}` } } };
  }

  it.each(["success", "failure"])("실제 모달 닫기 중/이후 낡은 수정은 새 등록을 덮지 않는다 (%s)", async (outcome) => {
    await mountFixture(true);
    const root = el.querySelector<HTMLElement>(".modal")!;
    expect(root.classList.contains("show")).toBe(true);
    let settle!: () => void;
    const get = vi.spyOn(axios, "get").mockImplementationOnce(() => new Promise((resolve, reject) => {
      settle = outcome === "success" ? () => resolve(fakeResponse(202)) : () => reject(new Error("낡은 상세 실패"));
    }));
    const old = modal.openReflectionRegist({ id: 202 });
    await vi.waitFor(() => expect(settle).toBeTypeOf("function"));
    expect(modal.reflectionRegistModel?.id).toBe(FIXTURE_REFLECTION_ID);
    Modal.getInstance(root)!.hide();
    await modal.openReflectionRegist({ refId: 333, refContentType: "JOURNAL_DIARY" });
    settle();
    await old;
    await flushModal();
    expect(get).toHaveBeenCalledTimes(1);
    expect(modal.reflectionRegistModel).toMatchObject({ refId: 333 });
    expect(modal.reflectionRegistModel?.id).toBeUndefined();
    await vi.waitFor(() => expect(root.classList.contains("show")).toBe(true));
    expect(fire).not.toHaveBeenCalled();
  });

  it("다운로드가 끝나기 전에 실제 모달을 닫으면 다시 열리지 않는다", async () => {
    await mountFixture(true);
    const root = el.querySelector<HTMLElement>(".modal")!;
    let settle!: () => void;
    vi.spyOn(axios, "get").mockImplementationOnce(() => new Promise((resolve) => {
      settle = () => resolve(fakeResponse(203));
    }));
    const old = modal.openReflectionRegist({ id: 203 });
    await vi.waitFor(() => expect(settle).toBeTypeOf("function"));
    Modal.getInstance(root)!.hide();
    settle();
    await old;
    await flushModal();
    expect(modal.reflectionRegistOpen).toBe(false);
    expect(modal.reflectionRegistModel).toBeNull();
    expect(root.classList.contains("show")).toBe(false);
  });

  it("전송한 수정이 늦게 성공해도 원래 대상만 갱신하고 최신 폼을 유지한다", async () => {
    await mountFixture(true);
    let settle!: () => void;
    const post = vi.spyOn(axios, "post").mockImplementationOnce(() => new Promise((resolve) => {
      settle = () => resolve({ data: { rslt: true, rsltMap: { targetReflectionList: [{ id: FIXTURE_REFLECTION_ID }] } } });
    }));
    el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const request = post.mock.calls[0];
    expect(request[0]).toBe(`/api/journal/reflection/${FIXTURE_REFLECTION_ID}`);
    expect((request[1] as FormData).get("id")).toBe(String(FIXTURE_REFLECTION_ID));
    vi.spyOn(axios, "get").mockResolvedValueOnce(fakeResponse(202));
    await modal.openReflectionRegist({ id: 202 });
    modal.reflectionRegistModel!.content = FIXTURE_BODY + "_NEW_DRAFT";
    // 성공 팝업을 잘못 열면 확인하지 않아도 원래 대상이 갱신되는지 확인한다.
    fire.mockImplementation(() => new Promise(() => {}));
    settle();
    await flushModal();
    expect(fire).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith(FIXTURE_TARGET_ID, "JOURNAL_DIARY", [{ id: FIXTURE_REFLECTION_ID }], undefined);
    expect(el.querySelector(".reflection-save-notice")?.textContent).toContain("journal.reflection.previous.save.success");
    expect(modal.reflectionRegistModel?.id).toBe(202);
    expect(modal.reflectionRegistModel?.content).toBe(FIXTURE_BODY + "_NEW_DRAFT");
    expect(modal.reflectionRegistOpen).toBe(true);
  });

  it.each(["rejected", "unknown", "auth", "closed"])("이전 저장 결과는 현재 폼을 유지하고 안전한 안내만 표시한다 (%s)", async (outcome) => {
    await mountFixture(true);
    let settle!: () => void;
    const post = vi.spyOn(axios, "post").mockImplementationOnce(() => new Promise((resolve, reject) => {
      settle = outcome === "unknown" ? () => reject(new Error(FIXTURE_BODY))
        : outcome === "auth" ? () => reject(new AuthExpiredError())
        : () => resolve({ status: 200, data: { rslt: false, message: FIXTURE_BODY } });
    }));
    el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const root = el.querySelector<HTMLElement>(".modal")!;
    Modal.getInstance(root)!.hide();
    if (outcome !== "closed") {
      await modal.openReflectionRegist({ refId: 333, refContentType: "JOURNAL_DIARY", content: "NEW_DRAFT" });
    }
    await flushModal();
    settle();
    await flushModal();
    expect(fire).toHaveBeenCalledTimes(1);
    const notice = el.querySelector(".reflection-save-notice");
    if (outcome === "auth") expect(notice).toBeNull();
    else {
      expect(notice?.textContent).toContain(outcome === "unknown" ? "journal.reflection.previous.save.unknown" : "journal.reflection.previous.save.rejected");
      expect(notice?.textContent).not.toContain(FIXTURE_BODY);
      expect(root.contains(notice)).toBe(outcome !== "closed");
      notice!.querySelector<HTMLButtonElement>("button")!.click();
      await nextTick();
      expect(el.querySelector(".reflection-save-notice")).toBeNull();
    }
    if (outcome === "closed") expect(modal.reflectionRegistOpen).toBe(false);
    else {
      expect(modal.reflectionRegistModel?.content).toBe("NEW_DRAFT");
      expect(root.classList.contains("show")).toBe(true);
      expect(root.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.disabled).toBe(false);
    }
  });

  async function mountFixture(modify: boolean) {
    modal.reflectionRegistModel = { id: modify ? FIXTURE_REFLECTION_ID : undefined, refId: FIXTURE_TARGET_ID,
      refContentType: "JOURNAL_DIARY", title: FIXTURE_TITLE, content: FIXTURE_BODY } as never;
    app.mount(el);
    modal.reflectionRegistOpen = true;
    await flushModal();
  }
  async function save() {
    el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
    await vi.waitFor(() => expect(fire).toHaveBeenCalledTimes(2)); await nextTick();
  }
  function expectDiagnostics(code: string) {
    const html = fire.mock.calls[1][0].html as HTMLElement;
    expect(html.textContent).toContain(code); expect(html.textContent).toContain(FIXTURE_TRACE_ID);
    expect(html.textContent).not.toContain(FIXTURE_BODY); expect(html.querySelector("button")).not.toBeNull();
  }
  function expectFormPreserved() {
    expect(modal.reflectionRegistModel?.content).toBe(FIXTURE_BODY);
    expect(modal.reflectionRegistModel?.title).toBe(FIXTURE_TITLE);
    expect(close).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.disabled).toBe(false);
  }
});
