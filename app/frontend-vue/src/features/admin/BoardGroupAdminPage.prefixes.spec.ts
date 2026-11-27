/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import BoardGroupAdminPage from "./BoardGroupAdminPage.vue";

const FIXTURE_A = { id: 11, boardKey: "FIXTURE_A", boardName: "FIXTURE_BOARD_A", useYn: "Y" };
const FIXTURE_B = { id: 12, boardKey: "FIXTURE_B", boardName: "FIXTURE_BOARD_B", useYn: "Y" };
const FIXTURE_LATEST = "FIXTURE_LATEST_PREFIX";
const FIXTURE_STALE = "FIXTURE_STALE_PREFIX";
const FIXTURE_ERROR = "FIXTURE_PREFIX_ERROR";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), isAxiosError: () => false } }));
vi.mock("@/shared/i18n/stores/locale", () => ({
  useLocaleStore: () => ({ t: (key: string) => key === "board.group.prefix.title" ? "{boardName}" : key }),
}));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn().mockResolvedValue(true), swalAlert: vi.fn() }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@/features/attachable/stores/tagProfileModal", () => ({
  useTagProfileModalStore: () => ({ tagProfileTextClassOptions: [], loadTagProfileTextClassOptions: vi.fn() }),
}));
vi.mock("@/shared/api/client", () => ({
  getPage: async () => ({ content: [FIXTURE_A, FIXTURE_B], totalElements: 2, totalPages: 1, number: 0, size: 10 }),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function result(board: typeof FIXTURE_A, name = "", activeYn = "Y") {
  return { data: { rslt: true, rsltObj: {
    boardId: board.id, boardKey: board.boardKey, boardName: board.boardName,
    prefixes: name ? [{ id: 51, name, sortOrder: 0, activeYn }] : [],
  } } };
}

type Result = ReturnType<typeof result> | { data: { rslt: false; message: string } };
async function render() { await new Promise((done) => setTimeout(done, 0)); await nextTick(); }

describe("게시판 관리 행 메뉴의 말머리 창", () => {
  let app: App;
  let el: HTMLDivElement;
  const requests: Array<{ url: string; response: ReturnType<typeof deferred<Result>> }> = [];
  const modal = () => el.querySelector<HTMLElement>('[role="dialog"]');
  const contents = () => modal()?.textContent ?? "";
  const loading = () => Boolean(modal()?.querySelector(".board-prefix-loading"));
  const error = () => modal()?.querySelector(".alert-danger")?.textContent?.trim();
  async function open(board: typeof FIXTURE_A) {
    const row = Array.from(el.querySelectorAll("tbody tr")).find((node) => node.textContent?.includes(board.boardName))!;
    row.querySelector<HTMLButtonElement>("[data-kt-menu-trigger]")!.click();
    row.querySelector<HTMLElement>(".menu .menu-link")!.click();
    await render();
  }
  async function close() { modal()!.querySelector<HTMLButtonElement>(".btn-close")!.click(); await render(); }
  function button(key: string) {
    return Array.from(modal()!.querySelectorAll<HTMLButtonElement>("button")).find((node) => node.textContent?.trim() === key)!;
  }

  beforeEach(async () => {
    requests.length = 0;
    vi.clearAllMocks();
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    vi.mocked(axios.get).mockImplementation(async (url) => {
      const response = deferred<Result>();
      requests.push({ url, response });
      return response.promise;
    });
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true } });
    vi.mocked(axios.patch).mockResolvedValue({ data: { rslt: true } });
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp(BoardGroupAdminPage);
    app.use(createPinia()); app.mount(el);
    await render();
  });
  afterEach(() => { app.unmount(); el.remove(); });

  it("A를 닫고 연 B의 로딩·정상 결과에 늦은 A 오류를 표시하지 않는다", async () => {
    await open(FIXTURE_A); await close(); await open(FIXTURE_B);
    requests[0].response.reject(new Error(FIXTURE_ERROR)); await render();
    expect(loading()).toBe(true);
    expect(error()).toBeUndefined();
    requests[1].response.resolve(result(FIXTURE_B, FIXTURE_LATEST)); await render();
    expect(contents()).toContain(FIXTURE_B.boardName);
    expect(contents()).toContain(FIXTURE_LATEST);
    expect(error()).toBeUndefined();
    expect(requests.map((x) => x.url)).toEqual(["/api/board/groups/11/prefixes", "/api/board/groups/12/prefixes"]);
  });

  it("같은 A를 다시 연 뒤 처음 시작한 성공 응답은 최신 목록을 덮지 않는다", async () => {
    await open(FIXTURE_A); await close(); await open(FIXTURE_A);
    requests[1].response.resolve(result(FIXTURE_A, FIXTURE_LATEST)); await render();
    requests[0].response.resolve(result(FIXTURE_A, FIXTURE_STALE)); await render();
    expect(contents()).toContain(FIXTURE_LATEST);
    expect(contents()).not.toContain(FIXTURE_STALE);
  });

  it("가장 최근에 선택한 게시판만 인증 확인 뒤 열린다", async () => {
    const oldAuth = deferred<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(oldAuth.promise);
    await open(FIXTURE_A); await open(FIXTURE_B);
    oldAuth.resolve(true); await render();
    expect(requests.map((x) => x.url)).toEqual(["/api/board/groups/12/prefixes"]);
    expect(contents()).toContain(FIXTURE_B.boardName);
  });

  it("현재 실패와 정상 빈 목록을 구분하고 등록과 활성 변경 뒤 각각 한 번만 재조회한다", async () => {
    await open(FIXTURE_B);
    requests[0].response.resolve({ data: { rslt: false, message: FIXTURE_ERROR } }); await render();
    expect(error()).toBe(FIXTURE_ERROR);
    expect(contents()).not.toContain("board.group.prefix.empty");
    await close(); await open(FIXTURE_B);
    requests[1].response.resolve(result(FIXTURE_B)); await render();
    expect(contents()).toContain("board.group.prefix.empty");
    button("board.group.prefix.add").click(); await nextTick();
    const input = modal()!.querySelector<HTMLInputElement>('form input:not([type="number"])')!;
    input.value = FIXTURE_LATEST;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    modal()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await render();
    expect(axios.post).toHaveBeenCalledWith("/api/board/groups/12/prefixes", expect.objectContaining({ name: FIXTURE_LATEST }));
    expect(requests).toHaveLength(3);
    requests[2].response.resolve(result(FIXTURE_B, FIXTURE_LATEST)); await render();
    button("status.unuse").click(); await render();
    expect(axios.patch).toHaveBeenCalledWith("/api/board/groups/12/prefixes/51/active", null, { params: { active: false } });
    expect(requests).toHaveLength(4);
    requests[3].response.resolve(result(FIXTURE_B, FIXTURE_LATEST, "N")); await render();
    expect(button("status.use")).toBeDefined();
  });
});
