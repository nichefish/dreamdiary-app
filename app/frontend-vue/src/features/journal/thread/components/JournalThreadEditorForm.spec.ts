/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { Modal } from "bootstrap";
import axios from "axios";
import JournalThreadEditorForm from "./JournalThreadEditorForm.vue";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import type { UserPrefix } from "@/features/user/stores/userPrefixes";

const { authenticated, confirm } = vi.hoisted(() => ({ authenticated: vi.fn(), confirm: vi.fn() }));
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), isAxiosError: () => false } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: authenticated }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: confirm, swalAlert: vi.fn(), swalRequestError: vi.fn(), swalAjaxResult: vi.fn() }));
vi.mock("@/features/attachable/stores/tagProfileModal", () => ({ useTagProfileModalStore: () => ({
  tagProfileTextClassOptions: [], loadTagProfileTextClassOptions: vi.fn().mockResolvedValue(undefined),
}) }));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: {
  props: ["modelValue"], emits: ["update:modelValue"],
  template: '<textarea data-fixture-editor :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
} }));

const FIXTURE_PREFIX_ID = 201;
const FIXTURE_NEW_PREFIX_ID = 202;
const FIXTURE_NAME = "FIXTURE_PREFIX";
const FIXTURE_RENAMED = "FIXTURE_RENAMED";
const FIXTURE_TITLE = "FIXTURE_DRAFT_TITLE";
const FIXTURE_CONTENT = "<p>FIXTURE_DRAFT_CONTENT</p>";
const FIXTURE_PREFIX: UserPrefix = { id: FIXTURE_PREFIX_ID, name: FIXTURE_NAME, sortOrder: 0, activeYn: "Y" };

/** 관리 API·옵션 API의 비동기 응답과 Vue 렌더를 마친다. */
async function flushUi() { await new Promise((resolve) => setTimeout(resolve, 0)); await nextTick(); }

describe("스레드 편집 폼의 말머리 관리", () => {
  let app: App;
  let host: HTMLDivElement;
  let parentModal: Modal | undefined;
  let store: ReturnType<typeof useJournalThreadStore>;
  let prefixes: UserPrefix[];

  beforeEach(() => {
    vi.clearAllMocks(); authenticated.mockResolvedValue(true); confirm.mockResolvedValue(true);
    const pinia = createPinia(); setActivePinia(pinia); store = useJournalThreadStore();
    prefixes = [{ ...FIXTURE_PREFIX }];
    vi.mocked(axios.get).mockImplementation(async (url) => ({ data: { rslt: true,
      rsltList: String(url).endsWith("/options") ? prefixes.filter((prefix) => prefix.activeYn === "Y").map((prefix) => ({ ...prefix })) : prefixes.map((prefix) => ({ ...prefix })),
    } }));
    vi.mocked(axios.put).mockImplementation(async (_url, payload) => {
      prefixes[0] = { ...prefixes[0], ...(payload as UserPrefix) }; return { data: { rslt: true } };
    });
    vi.mocked(axios.post).mockImplementation(async (_url, payload) => {
      prefixes.push({ ...(payload as UserPrefix), id: FIXTURE_NEW_PREFIX_ID, activeYn: "Y" }); return { data: { rslt: true } };
    });
    vi.mocked(axios.patch).mockImplementation(async () => { prefixes[0].activeYn = "N"; return { data: { rslt: true } }; });
    host = document.createElement("div"); document.body.append(host);
    app = createApp(JournalThreadEditorForm); app.use(pinia);
  });

  afterEach(() => {
    app.unmount(); parentModal?.hide(); parentModal?.dispose(); parentModal = undefined; host.remove();
    document.querySelectorAll(".modal-backdrop").forEach((element) => element.remove());
    document.body.classList.remove("modal-open");
  });

  async function mount(surface: "page" | "modal" = "page") {
    await store.openRegist(); store.registSurface = surface;
    Object.assign(store.registModel!, { prefixId: FIXTURE_PREFIX_ID, prefix: { ...prefixes[0] }, title: FIXTURE_TITLE, content: FIXTURE_CONTENT });
    await store.ensurePrefixOptions();
    if (surface === "modal") {
      host.className = "modal"; host.tabIndex = -1;
      host.innerHTML = '<div class="modal-dialog"><div class="modal-content"><div class="modal-body"></div></div></div>';
      app.mount(host.querySelector(".modal-body")!);
      parentModal = new Modal(host, { backdrop: "static", keyboard: false }); parentModal.show();
    } else app.mount(host);
    await flushUi();
  }

  function manageButton() {
    return Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent?.includes("journal.thread.prefix.manage.button"))!;
  }
  function manager() { return host.querySelector<HTMLElement>('[aria-labelledby="user-prefix-modal-title"]')!; }
  function clickByText(root: Element, text: string) {
    const button = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((element) => element.textContent?.trim() === text);
    expect(button).toBeTruthy(); button!.click();
  }
  function assertDraft() {
    expect(store.registModel).toMatchObject({ prefixId: FIXTURE_PREFIX_ID, title: FIXTURE_TITLE, content: FIXTURE_CONTENT });
    expect(host.querySelector<HTMLSelectElement>("#journalThreadRegistForm select")!.value).toBe(String(FIXTURE_PREFIX_ID));
    expect(host.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe(FIXTURE_TITLE);
    expect(host.querySelector<HTMLTextAreaElement>("[data-fixture-editor]")!.value).toBe(FIXTURE_CONTENT);
  }
  async function openManager() { expect(manageButton()).toBeTruthy(); manageButton().click(); await flushUi(); expect(manager()).toBeTruthy(); }
  async function closeManager() { clickByText(manager(), "common.close"); await flushUi(); expect(manager()).toBeNull(); }

  it.each(["page", "modal"] as const)("%s에서 이름을 관리해도 선택값·제목·본문과 에디터 인스턴스를 유지한다", async (surface) => {
    await mount(surface);
    const editor = host.querySelector("[data-fixture-editor]");
    await openManager();
    expect(manager().contains(document.activeElement)).toBe(true);
    clickByText(manager(), "common.edit"); await flushUi();
    const input = manager().querySelector<HTMLInputElement>('input[maxlength="100"]')!;
    input.value = FIXTURE_RENAMED; input.dispatchEvent(new Event("input", { bubbles: true }));
    manager().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flushUi(); await closeManager();
    assertDraft(); expect(host.querySelector("[data-fixture-editor]")).toBe(editor);
    expect(Array.from(host.querySelector<HTMLSelectElement>("#journalThreadRegistForm select")!.options).find((option) => option.selected)!.textContent).toBe(FIXTURE_RENAMED);
    expect(document.activeElement).toBe(manageButton());
    if (surface === "modal") { expect(host.classList.contains("show")).toBe(true); expect(document.body.classList.contains("modal-open")).toBe(true); }
  });

  it("새 항목 추가·관리 재진입 후에도 기존 선택을 유지한다", async () => {
    await mount(); await openManager(); clickByText(manager(), "user.my.prefixes.add"); await flushUi();
    const input = manager().querySelector<HTMLInputElement>('input[maxlength="100"]')!;
    input.value = FIXTURE_RENAMED; input.dispatchEvent(new Event("input", { bubbles: true }));
    manager().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flushUi(); await closeManager(); assertDraft();
    expect(store.prefixOptions.map((prefix) => prefix.id)).toEqual([FIXTURE_PREFIX_ID, FIXTURE_NEW_PREFIX_ID]);
    await openManager(); await closeManager(); assertDraft();
  });

  it("선택한 말머리가 비활성화되어도 표시와 ID를 보존한다", async () => {
    await mount(); await openManager(); clickByText(manager(), "status.unuse"); await flushUi(); await closeManager();
    assertDraft(); expect(store.prefixOptions).toEqual([]);
    const option = Array.from(host.querySelector<HTMLSelectElement>("#journalThreadRegistForm select")!.options).find((option) => option.selected)!;
    expect(option.textContent).toContain(FIXTURE_NAME); expect(option.textContent).toContain("status.unuse"); expect(option.disabled).toBe(true);
  });

  it("옵션 재조회 실패도 선택값과 작성 중인 내용을 초기화하지 않는다", async () => {
    await mount(); await openManager(); clickByText(manager(), "common.edit"); await flushUi();
    const originalGet = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation((url, config) => String(url).endsWith("/options")
      ? Promise.reject(new Error("FIXTURE_OPTIONS_FAILURE")) : originalGet(url, config));
    manager().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flushUi(); await closeManager(); assertDraft(); expect(store.prefixError).toBe("journal.thread.prefix.load.failure");
  });

  it("인증 확인 실패 시 관리 모달을 열지 않고 작성 내용을 보존한다", async () => {
    await mount(); authenticated.mockResolvedValue(false); manageButton().click(); await flushUi(); expect(manager()).toBeNull(); assertDraft();
  });

  it("기존 비활성 선택도 이름과 선택 ID를 표시한다", async () => {
    prefixes[0].activeYn = "N"; await mount(); assertDraft();
    expect(host.querySelector<HTMLSelectElement>("#journalThreadRegistForm select")!.textContent).toContain(FIXTURE_NAME);
  });

  it("말머리 미선택 상태에서 관리하고 돌아와도 미선택과 작성 내용을 유지한다", async () => {
    await mount(); store.registModel!.prefixId = null; await nextTick();
    await openManager(); await closeManager();
    expect(store.registModel).toMatchObject({ prefixId: null, title: FIXTURE_TITLE, content: FIXTURE_CONTENT });
    const selected = Array.from(host.querySelector<HTMLSelectElement>("#journalThreadRegistForm select")!.options).find((option) => option.selected);
    expect(selected?.textContent).toBe("journal.thread.prefix.select");
  });

  it("중첩 관리 모달에서 Tab을 순환하고 Escape로 관리 모달만 닫는다", async () => {
    await mount("modal"); await openManager();
    const buttons = manager().querySelectorAll<HTMLButtonElement>("button");
    const first = buttons[0]; const last = buttons[buttons.length - 1];
    last.focus(); last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(last);
    last.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await flushUi();
    expect(manager()).toBeNull(); expect(host.classList.contains("show")).toBe(true); assertDraft();
  });

  it("부모 모달의 열림 애니메이션이 늦게 끝나도 관리 모달로 포커스를 유지한다", async () => {
    await mount("modal"); await openManager();
    host.focus(); host.dispatchEvent(new Event("shown.bs.modal", { bubbles: true }));
    expect(manager().contains(document.activeElement)).toBe(true); assertDraft();
  });
});
