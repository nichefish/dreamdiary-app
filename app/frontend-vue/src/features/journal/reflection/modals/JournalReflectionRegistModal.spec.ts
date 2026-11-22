/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios, { AxiosError } from "axios";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalReflectionRegistModal from "./JournalReflectionRegistModal.vue";

const { fire, close } = vi.hoisted(() => ({ fire: vi.fn(), close: vi.fn() }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire, getContainer: () => null } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: { props: ["modelValue"], template: '<div class="fixture-editor">{{ modelValue }}</div>' } }));
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-daily-tab" }) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({}) }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({ detailOpen: false }) }));
vi.mock("@/features/journal/stores/journalModal", async () => {
  const { defineStore } = await import("pinia");
  const { ref } = await import("vue");
  return { useJournalModalStore: defineStore("fixture-reflection-error", () => {
    const reflectionRegistModel = ref<unknown>(null);
    const reflectionRegistOpen = ref(true);
    function closeReflectionRegist() { close(); reflectionRegistOpen.value = false; reflectionRegistModel.value = null; }
    return { reflectionRegistModel, reflectionRegistOpen, closeReflectionRegist };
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
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pinia = createPinia(); setActivePinia(pinia); modal = useJournalModalStore();
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(JournalReflectionRegistModal) }); app.use(pinia);
  });
  afterEach(() => { app.unmount(); el.remove(); vi.restoreAllMocks(); });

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

  async function mountFixture(modify: boolean) {
    modal.reflectionRegistModel = { id: modify ? FIXTURE_REFLECTION_ID : undefined, refId: FIXTURE_TARGET_ID,
      refContentType: "JOURNAL_DIARY", title: FIXTURE_TITLE, content: FIXTURE_BODY } as never;
    app.mount(el); await nextTick();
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
