/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import type { JournalEntryDto } from "@/features/journal/stores/journal";
import { provideJournalReflectionDefaultCollapsed } from "@/features/journal/utils/journalReflectionCollapseMode";
import JournalReflectionItem from "./JournalReflectionItem.vue";
import { createJournalModalReflection } from "../../stores/journalModalReflection";
import { AuthExpiredError } from "@/shared/utils/authError";
import { swalConfirm } from "@/shared/utils/swal";

const { get, post, put, refresh, requestError, resultError, journal, edit } = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), put: vi.fn(), refresh: vi.fn(), requestError: vi.fn(), resultError: vi.fn(), edit: { action: vi.fn() },
  journal: { yy: 2026, mnth: 1, weekStartDt: "2026-01-05", patchEntryLifecycle: vi.fn() },
}));
vi.mock("axios", () => ({ default: { get, post, put, isAxiosError: (e: unknown) => !!(e as { isAxiosError?: boolean })?.isAxiosError } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-daily-tab" }) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: () => ({ isLocalProfile: false }) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => journal }));
vi.mock("@/features/journal/stores/journalModal", () => ({ useJournalModalStore: () => ({ reflectionCreatedCollapseId: null, openReflectionRegist: edit.action }) }));
vi.mock("@/features/attachable/stores/commentModal", () => ({ useCommentModalStore: () => ({}) }));
vi.mock("@/features/attachable/stores/historyModal", () => ({ useHistoryModalStore: () => ({}) }));
vi.mock("@/features/journal/stores/journalThread", () => ({ useJournalThreadStore: () => ({}) }));
vi.mock("@/features/journal/stores/journalThreadMembership", () => ({
  useJournalThreadMembershipStore: () => ({ prefixOptions: [], optionKeyword: "", optionPrefix: "", threadOptions: [] }),
}));
vi.mock("@/features/journal/utils/journalEntryHostRefresh", () => ({ refreshJournalEntryHostForRoute: refresh }));
vi.mock("@/shared/utils/swal", () => ({
  swalRequestError: requestError, swalFire: resultError, swalAlert: vi.fn(), swalConfirm: vi.fn(), swalAjaxResult: vi.fn(),
}));

const FIXTURE_REFLECTION_ID = 201;
const FIXTURE_BODY = "<p>FIXTURE_REFLECTION_BODY</p>";
const FIXTURE_DATE = "2026-01-05";
const FIXTURE_NETWORK_ERROR = "FIXTURE_NETWORK_ERROR";

/** 서버가 확정한 lifecycle/state 응답을 부모 prop으로 내려준다. */
function fixture(lifecycleKey = "OPEN", states: string[] = []): JournalEntryDto {
  return {
    id: FIXTURE_REFLECTION_ID, contentType: "JOURNAL_REFLECTION", refContentType: "JOURNAL_DIARY",
    isOwnedBy: true, stdrdDt: FIXTURE_DATE, markdownContent: FIXTURE_BODY,
    lifecycle: { lifecycleKey }, state: { list: states.map((stateKey) => ({ stateKey })) },
  } as JournalEntryDto;
}

describe("Reflection 저장된 표시 선호와 완료 전환", () => {
  let app: App | undefined;
  let el: HTMLDivElement;
  const reflection = ref(fixture());
  const defaultCollapsed = ref(true);
  const signal = ref<"expand" | "collapse" | null>(null);
  let editor: ReturnType<typeof createJournalModalReflection>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(swalConfirm).mockReset();
    get.mockReset(); post.mockReset(); put.mockReset(); refresh.mockReset();
    editor = createJournalModalReflection((key) => key);
    edit.action.mockImplementation(editor.openReflectionRegist);
    reflection.value = fixture(); defaultCollapsed.value = true; signal.value = null;
    el = document.createElement("div"); document.body.appendChild(el);
  });
  afterEach(() => { app?.unmount(); app = undefined; el.remove(); });

  /** 일자 provide와 실제 SFC·공유 액션을 연결한다. */
  async function mount() {
    app = createApp({
      setup() {
        provideJournalReflectionDefaultCollapsed(defaultCollapsed);
        return () => h(JournalReflectionItem, { reflection: reflection.value, forceCollapsedSignal: signal.value });
      },
    });
    app.mount(el); await nextTick();
  }
  function stateInput(key: string) { return el.querySelector<HTMLInputElement>(`input[value="${key}"]`)!; }
  function expanded() { return el.querySelector(".journal-content") !== null; }
  async function toggleLocal() {
    el.querySelector<HTMLButtonElement>('button[title="common.expand"], button[title="common.collapse"]')!.click();
    await nextTick();
  }
  async function flushUi() { await new Promise((resolve) => setTimeout(resolve, 0)); await nextTick(); }

  async function clickEdit() {
    const action = Array.from(el.querySelectorAll<HTMLElement>(".menu-link"))
      .find((item) => item.textContent?.trim() === "common.edit")!;
    action.click(); await flushUi();
  }
  async function clickWrap() {
    const action = Array.from(el.querySelectorAll<HTMLElement>(".menu-link"))
      .find((item) => item.textContent?.trim() === "journal.reflection.wrap-noti")!;
    action.click(); await flushUi();
  }

  it.each(["unavailable", "denied", "success"])("DD-183 리플렉션 현재 원문의 복사 형식을 유지한다: %s", async mode => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn().mockResolvedValue(undefined);
    if (mode === "denied") writeText.mockRejectedValueOnce(new Error("FIXTURE_PRIVATE_CLIPBOARD_ERROR"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: mode === "unavailable" ? undefined : { writeText } });
    try {
      reflection.value = {
        ...fixture(), content: "<p>((가상 원문)) &amp; &amp;lt;em&amp;gt;</p><p>둘째 문단</p>",
        markdownContent: "<p>FIXTURE_DERIVED_RENDER</p>",
      };
      await mount();
      el.querySelector<HTMLButtonElement>('button[title="common.copy"]')!.click();
      await flushUi();
      const expected = "2026-01-05 (journal.weekday.mon)\n((가상 원문)) & <em>\n\n둘째 문단";
      expect(resultError).toHaveBeenCalledOnce();
      const options = resultError.mock.calls[0][0];
      if (mode === "success") {
        expect(options).toEqual({ icon: "success", text: "common.copy.success" });
        expect(writeText).toHaveBeenCalledWith(expected);
      } else {
        const plainText = (options.html as HTMLElement).querySelector("pre")!;
        expect(options.titleText).toBe("journal.entry.copy-manual.title");
        expect(plainText.textContent).toBe(expected);
        expect(plainText.querySelector("em")).toBeNull();
        expect(plainText.hasAttribute("contenteditable")).toBe(false);
        if (mode === "denied") expect(writeText).toHaveBeenCalledWith(expected);
        options.didDestroy();
        expect(plainText.textContent).toBe("");
        expect(errorSpy).not.toHaveBeenCalled();
      }
    } finally {
      if (previous) Object.defineProperty(navigator, "clipboard", previous);
      else Reflect.deleteProperty(navigator, "clipboard");
      errorSpy.mockRestore();
    }
  });

  it("DD-183 이전 리플렉션에서 뒤늦게 실패한 복사로 새 화면에 원문을 띄우지 않는다", async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    let reject!: (error: Error) => void;
    const writeText = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      await mount();
      el.querySelector<HTMLButtonElement>('button[title="common.copy"]')!.click();
      expect(writeText).toHaveBeenCalledOnce();
      reflection.value = { ...fixture(), id: 202 };
      await nextTick();
      reject(new Error("fixture clipboard denied"));
      await flushUi();
      expect(resultError).not.toHaveBeenCalled();
    } finally {
      if (previous) Object.defineProperty(navigator, "clipboard", previous);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("알림 감싸기는 같은 상세의 원문을 읽고 승인한 한 번만 저장한다", async () => {
    await mount();
    vi.mocked(swalConfirm).mockResolvedValueOnce(true);
    get.mockResolvedValueOnce({data: {rslt: true, rsltObj: { id: FIXTURE_REFLECTION_ID, content: FIXTURE_BODY }}});
    post.mockResolvedValueOnce({data: {rslt: true}});
    await clickWrap();
    expect(vi.mocked(swalConfirm)).toHaveBeenCalledTimes(1);
    expect(post.mock.calls).toHaveLength(1);
    expect(post.mock.calls[0][0]).toBe("/api/journal/reflection/201");
    expect((post.mock.calls[0][1] as FormData).get("content")).toContain("((FIXTURE_REFLECTION_BODY))");
  });

  it.each(["empty", "wrong-id", "cancel", "replaced", "unmounted", "failure", "wrapped"])("알림 감싸기에서 쓰기 없이 종료: %s", async (mode) => {
    await mount();
    if (mode === "failure") get.mockRejectedValueOnce(new Error("FIXTURE_WRAP_FAILURE"));
    else if (mode === "replaced" || mode === "unmounted") {
      let resolve!: (value: unknown) => void;
      get.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
      await clickWrap();
      if (mode === "unmounted") { app?.unmount(); app = undefined; }
      else { reflection.value = { ...fixture(), id: 202 }; await nextTick(); }
      resolve({ data: { rslt: true, rsltObj: { id: FIXTURE_REFLECTION_ID, content: FIXTURE_BODY } } });
      await flushUi();
      expect(vi.mocked(swalConfirm)).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      return;
    } else {
      get.mockResolvedValueOnce({data: {rslt: true, rsltObj: {
        id: mode === "wrong-id" ? 202 : FIXTURE_REFLECTION_ID, content: mode === "empty" ? "" : mode === "wrapped" ? "<p>((FIXTURE_REFLECTION_BODY))</p>" : FIXTURE_BODY,
      }}});
    }
    vi.mocked(swalConfirm).mockResolvedValueOnce(false);
    await clickWrap();
    expect(post).not.toHaveBeenCalled();
    if (mode === "failure" || mode === "wrong-id") expect(requestError).toHaveBeenCalledTimes(1);
    if (mode === "empty") expect(resultError).toHaveBeenCalledWith(expect.objectContaining({text: "journal.reflection.wrap-noti.empty"}));
    if (mode === "cancel") expect(vi.mocked(swalConfirm)).toHaveBeenCalledTimes(1);
    if (mode === "wrapped") {
      expect(vi.mocked(swalConfirm)).not.toHaveBeenCalled();
      expect(resultError).toHaveBeenCalledWith(expect.objectContaining({text: "journal.reflection.wrap-noti.already"}));
    }
  });

  it.each(["unavailable", "network", "auth"])("인라인 수정 불가 안내와 재시도: %s", async (kind) => {
    await mount();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      if (kind === "auth") get.mockRejectedValueOnce(new AuthExpiredError());
      else if (kind === "network") get.mockRejectedValueOnce(new Error(FIXTURE_NETWORK_ERROR));
      else get.mockResolvedValueOnce({data: {rslt: false, message: "FIXTURE_GENERIC_SUCCESS"}});
      await clickEdit();
      expect(get).toHaveBeenCalledWith("/api/journal/reflection/201");
      expect(editor.reflectionRegistOpen.value).toBe(false);
      expect(editor.reflectionRegistModel.value).toBeNull();
      if (kind === "auth") expect(resultError).not.toHaveBeenCalled();
      else {
        expect(resultError).toHaveBeenCalledTimes(1);
        expect(resultError).toHaveBeenCalledWith({icon: "error", text: kind === "unavailable"
          ? "journal.reflection.modify.load.unavailable" : "journal.reflection.modify.load.failure"});
      }
      get.mockResolvedValueOnce({data: {rslt: true, rsltObj: {id: FIXTURE_REFLECTION_ID, content: FIXTURE_BODY}}});
      await clickEdit();
      expect(editor.reflectionRegistOpen.value).toBe(true);
      expect(editor.reflectionRegistModel.value?.content).toBe(FIXTURE_BODY);
      expect(get).toHaveBeenCalledTimes(2);
    } finally { log.mockRestore(); }
  });

  it("신규 해석은 상세 조회 없이 유효한 대상에서 열린다", async () => {
    await editor.openReflectionRegist({refId: 71, refContentType: "JOURNAL_DIARY"});
    expect(editor.reflectionRegistOpen.value).toBe(true);
    expect(editor.reflectionRegistModel.value?.refId).toBe(71);
    expect(get).not.toHaveBeenCalled();
  });

  it("보류의 펼침 고정은 기본 접힘 모드와 재마운트 후에도 유지된다", async () => {
    reflection.value = fixture("PENDING", ["EXPANDED"]);
    await mount(); expect(expanded()).toBe(true);
    defaultCollapsed.value = false; await nextTick();
    defaultCollapsed.value = true; await nextTick(); expect(expanded()).toBe(true);
    app!.unmount(); app = undefined;
    await mount(); expect(expanded()).toBe(true);
    expect(stateInput("EXPANDED").checked).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it("상태 메뉴는 서버 저장 성공 후 임시 접힘을 지우고 펼침 고정을 적용한다", async () => {
    reflection.value = fixture("PENDING", ["COLLAPSED"]);
    await mount();
    post.mockResolvedValue({ data: { rslt: true } });
    refresh.mockImplementation(async () => { reflection.value = fixture("PENDING", ["EXPANDED"]); });
    stateInput("EXPANDED").click(); await flushUi();
    expect(post).toHaveBeenCalledWith("/api/states", expect.objectContaining({
      id: FIXTURE_REFLECTION_ID, contentType: "JOURNAL_REFLECTION", stateKey: "EXPANDED",
      cacheContext: expect.objectContaining({ yy: 2026, mnth: 1 }),
    }));
    expect(expanded()).toBe(true);
    expect(stateInput("COLLAPSED").checked).toBe(false);
  });

  it("저장된 접기는 부모 펼침 신호보다 우선하며 인라인 버튼은 서버 저장 없이 펼친다", async () => {
    reflection.value = fixture("OPEN", ["COLLAPSED"]); signal.value = "expand";
    await mount(); expect(expanded()).toBe(false);
    await toggleLocal(); expect(expanded()).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it("직접 완료 성공은 고정과 임시 펼침을 해제해 접고 이후 다시 펼쳐 읽을 수 있다", async () => {
    reflection.value = fixture("OPEN", ["EXPANDED"]); signal.value = "expand";
    await mount(); await toggleLocal(); await toggleLocal();
    put.mockResolvedValue({ data: { rslt: true } });
    refresh.mockImplementation(async () => { reflection.value = fixture("RESOLVED", ["COLLAPSED"]); });
    el.querySelector<HTMLInputElement>('input[type="radio"][value="RESOLVED"]')!.click(); await flushUi();
    expect(put).toHaveBeenCalledWith("/api/lifecycles", expect.objectContaining({ lifecycleKey: "RESOLVED" }));
    expect(expanded()).toBe(false);
    expect(stateInput("EXPANDED").disabled).toBe(true);
    await toggleLocal(); expect(expanded()).toBe(true);
  });

  it("원본 완료 연쇄로 lifecycle만 먼저 갱신돼도 임시 펼침을 접는다", async () => {
    reflection.value = fixture("PENDING", ["EXPANDED"]);
    await mount(); await toggleLocal(); await toggleLocal();
    signal.value = "expand";
    reflection.value = fixture("RESOLVED", ["EXPANDED"]);
    await nextTick(); expect(expanded()).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });

  it.each([false, true])("완료 실패(네트워크=%s)는 펼침 고정과 이전 진행 단계를 유지한다", async (network) => {
    reflection.value = fixture("PENDING", ["EXPANDED"]); await mount();
    if (network) put.mockRejectedValue(new Error(FIXTURE_NETWORK_ERROR));
    else put.mockResolvedValue({ data: { rslt: false } });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    el.querySelector<HTMLInputElement>('input[type="radio"][value="RESOLVED"]')!.dispatchEvent(event); await flushUi();
    expect(expanded()).toBe(true); expect(stateInput("EXPANDED").disabled).toBe(false);
    // happy-dom은 취소된 radio 클릭의 이전 그룹 선택 복원을 구현하지 않는다.
    // 이 하네스에서는 클릭 취소와 서버 기준 진행 단계를 검증한다.
    expect(event.defaultPrevented).toBe(true);
    expect(el.querySelector(".journal-reflection-embed")!.getAttribute("data-lifecycle")).toBe("PENDING");
    expect(el.querySelector<HTMLInputElement>('input[type="radio"][value="RESOLVED"]')!.checked).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([false, true])("저장 실패(네트워크=%s)는 현재 표시와 서버 상태를 유지한다", async (network) => {
    reflection.value = fixture("OPEN", ["EXPANDED"]); await mount();
    if (network) post.mockRejectedValue(new Error(FIXTURE_NETWORK_ERROR));
    else post.mockResolvedValue({ data: { rslt: false } });
    stateInput("COLLAPSED").click(); await flushUi();
    expect(expanded()).toBe(true); expect(refresh).not.toHaveBeenCalled();
    expect(stateInput("COLLAPSED").checked).toBe(false);
    expect(stateInput("EXPANDED").checked).toBe(true);
    expect(network ? requestError : resultError).toHaveBeenCalled();
  });

  it("비소유자는 저장 메뉴 없이 현재 화면에서 펼쳐 읽을 수 있다", async () => {
    reflection.value = { ...fixture("RESOLVED", ["COLLAPSED"]), isOwnedBy: false };
    await mount(); expect(stateInput("EXPANDED")).toBeNull();
    await toggleLocal(); expect(expanded()).toBe(true); expect(post).not.toHaveBeenCalled();
  });
});
