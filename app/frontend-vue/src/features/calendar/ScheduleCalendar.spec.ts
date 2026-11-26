// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScheduleCalendar from "./ScheduleCalendar.vue";
import { useScheduleStore } from "./stores/schedule";
import { apiGet, getPage } from "@/shared/api/client";
import { swalAlert } from "@/shared/utils/swal";

vi.mock("@/shared/api/client", () => ({ apiGet: vi.fn(), getPage: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalAlert: vi.fn() }));
vi.mock("@/shared/utils/flatpickrSingleDate", () => ({
  bindSingleDatePicker: vi.fn(), destroySingleDatePicker: vi.fn(),
}));
vi.mock("@fullcalendar/vue3", () => ({ default: { render: () => null } }));
vi.mock("@fullcalendar/daygrid", () => ({ default: {} }));
vi.mock("@fullcalendar/timegrid", () => ({ default: {} }));
vi.mock("@fullcalendar/list", () => ({ default: {} }));
vi.mock("@fullcalendar/interaction", () => ({ default: {} }));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

function page(title: string, number: number, size: number, totalPages: number, totalElements: number) {
  return { content: [{ id: 1, scheduleCd: "INDT", title, bgnDt: "2026-06-05", privateYn: "N" as const }],
    number, size, totalPages, totalElements };
}

function deferredPage() {
  let resolve!: (value: ReturnType<typeof page>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof page>>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  vi.mocked(getPage).mockImplementationOnce(() => promise);
  return { resolve, reject };
}

describe("일정 목록 조회 소유권", () => {
  let app: ReturnType<typeof createApp>;
  let view: HTMLElement;

  async function flushPromises() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }

  function get<E extends HTMLElement = HTMLElement>(selector: string) {
    const node = view.querySelector<E>(selector);
    if (!node) throw new Error(selector);
    return node;
  }
  let store: ReturnType<typeof useScheduleStore>;

  beforeEach(async () => {
    vi.resetAllMocks();
    window.localStorage.clear();
    vi.mocked(apiGet).mockResolvedValue({ rslt: true });
    vi.mocked(getPage).mockResolvedValueOnce(page("직전 성공", 0, 25, 2, 26));
    const pinia = createPinia();
    view = document.createElement("div");
    document.body.append(view);
    app = createApp(ScheduleCalendar);
    app.use(pinia);
    app.mount(view);
    store = useScheduleStore(pinia);
    view.querySelectorAll<HTMLButtonElement>(".nav-link")[1].click();
    await flushPromises();
  });
  afterEach(() => {
    app?.unmount();
    view?.remove();
  });

  async function toggle(checked: boolean) {
    const input = get<HTMLInputElement>('.schedule-aside input[type="checkbox"]');
    input.checked = checked;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await nextTick();
  }

  it.each(["calendar", "unmount"])("지난 목록의 지연 오류는 알리지 않는다 (%s)", async (mode) => {
    const old = deferredPage();
    await toggle(true);
    if (mode === "calendar") {
      view.querySelectorAll<HTMLButtonElement>(".nav-link")[0].click();
    } else {
      app.unmount();
      app = undefined as unknown as ReturnType<typeof createApp>;
    }
    old.reject(new Error("FIXTURE_STALE_LIST_POPUP"));
    await flushPromises();
    expect(swalAlert).not.toHaveBeenCalled();
    if (mode === "calendar") {
      const current = deferredPage();
      view.querySelectorAll<HTMLButtonElement>(".nav-link")[1].click();
      current.reject(new Error("FIXTURE_CURRENT_LIST_POPUP"));
      await flushPromises();
      expect(swalAlert).toHaveBeenCalledTimes(1);
      expect(swalAlert).toHaveBeenCalledWith("FIXTURE_CURRENT_LIST_POPUP");
    }
  });

  it.each(["enter", "click"])("목록에서 명시적으로 검색하면 첫 페이지를 요청한다 (%s)", async (via) => {
    const second = deferredPage();
    Array.from(view.querySelectorAll<HTMLButtonElement>(".pagination .page-link"))
      .find(el => el.textContent?.trim() === "2")!.click();
    second.resolve(page("FIXTURE_PREVIOUS_PAGE", 1, 25, 2, 26));
    await flushPromises();
    expect(store.listCurrentPage).toBe(1);
    const search = deferredPage();
    const input = get<HTMLInputElement>('input[placeholder="schedule.search.placeholder"]');
    const keyword = via === "enter" ? "FIXTURE_NARROW_QUERY" : "";
    input.value = keyword;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (via === "enter") input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    else get('button[title="common.search"]').click();
    await nextTick();
    expect(vi.mocked(getPage).mock.calls[2][1]?.config?.params).toMatchObject({ searchKeyword: keyword, page: 0 });
    search.resolve(page("FIXTURE_FIRST_PAGE", 0, 25, 1, 1)); await flushPromises();
    expect(get(".schedule-list-table").textContent).toContain("FIXTURE_FIRST_PAGE");
  });

  it("늦게 끝난 연간 조회로 최신 월간 행과 페이지 정보를 덮지 않는다", async () => {
    const older = deferredPage();
    const newer = deferredPage();
    await toggle(true);
    await toggle(false);
    expect(getPage).toHaveBeenCalledTimes(3);
    expect(vi.mocked(getPage).mock.calls[1][1]?.config?.params).toMatchObject({
      bgnDt: expect.stringMatching(/-01-01$/), endDt: expect.stringMatching(/-12-31$/), page: 0,
    });
    expect(vi.mocked(getPage).mock.calls[2][1]?.config?.params).toEqual(
      vi.mocked(getPage).mock.calls[0][1]?.config?.params,
    );
    newer.resolve(page("최신 월간", 1, 10, 3, 27));
    await flushPromises();
    older.resolve(page("낡은 연간", 4, 50, 9, 401));
    await flushPromises();
    expect(get(".schedule-list-table").textContent).toContain("최신 월간");
    expect(store).toMatchObject({ listCurrentPage: 1, listPageSize: 10, listTotalPages: 3, listTotalElements: 27 });
  });

  it("먼저 끝난 이전 조회가 최신 일반 새로고침의 스피너와 행을 바꾸지 않는다", async () => {
    const older = deferredPage();
    const newer = deferredPage();
    await toggle(true);
    get('button[title="common.search"]').click();
    older.resolve(page("낡은 연간", 1, 50, 9, 411));
    await flushPromises();
    expect(Boolean(view.querySelector(".schedule-list-loading"))).toBe(true);
    expect(store.listRows[0].title).toBe("직전 성공");
    newer.resolve(page("최신 검색", 0, 25, 2, 33));
    await flushPromises();
    expect(get(".schedule-list-table").textContent).toContain("최신 검색");
  });

  it("이전 실패만 무시하고 최신 실패의 경고와 직전 성공 행을 유지한다", async () => {
    const older = deferredPage();
    const newer = deferredPage();
    await toggle(true);
    await toggle(false);
    newer.reject(new Error("최신 실패"));
    await flushPromises();
    older.reject(new Error("이전 실패"));
    await flushPromises();
    expect(get(".schedule-list-table").textContent).toContain("직전 성공");
    expect(view.textContent).toContain("최신 실패");
    expect(view.textContent).not.toContain("이전 실패");
    expect(swalAlert).toHaveBeenCalledTimes(1);
    expect(swalAlert).toHaveBeenCalledWith("최신 실패");
  });
});


describe("일정 목록에서 달력으로 돌아오기", () => {
  let app: ReturnType<typeof createApp>;
  let view: HTMLDivElement;
  const requests = (url: string) => vi.mocked(apiGet).mock.calls.filter(([path]) => path === url);
  const get = <E extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<E>(selector)!;
  const select = (index: number) => view.querySelectorAll<HTMLButtonElement>(".nav-link")[index].click();
  const flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    window.localStorage.clear();
    vi.mocked(apiGet).mockImplementation(async (url) => url === "/api/schedule/cal-list"
      ? { rslt: true, rsltList: [{ id: 1, title: "이전 일정", start: "2026-06-05" }] }
      : { rslt: true });
    vi.mocked(getPage).mockResolvedValue(page("합성 목록", 0, 25, 1, 1));
    view = document.createElement("div");
    document.body.append(view);
    app = createApp(ScheduleCalendar).use(createPinia());
    app.mount(view);
    get('button[title="common.search"]').click();
    await flush();
  });

  afterEach(() => {
    app.unmount();
    view.remove();
  });

  it("목록 검색을 달력에 적용하고 성공한 빈 달력은 재진입할 때 재조회하지 않는다", async () => {
    select(1);
    await flush();
    const input = get<HTMLInputElement>('input[type="search"]');
    input.value = "합성 무결과";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    get('button[title="common.search"]').click();
    await flush();
    vi.mocked(apiGet).mockResolvedValueOnce({ rslt: true, rsltList: [] });
    select(0);
    await flush();
    expect(requests("/api/schedule/cal-list")).toHaveLength(2);
    expect(requests("/api/schedule/cal-list")[1][1]?.params?.searchKeyword).toBe("합성 무결과");
    select(1);
    await flush();
    select(0);
    await flush();
    expect(requests("/api/schedule/cal-list")).toHaveLength(2);
  });

  it("다른 필터·월에 맞게 조회하되 같은 조회가 이미 진행 중이면 중복 요청하지 않는다", async () => {
    select(1);
    await flush();
    const filter = get<HTMLInputElement>("#schedule_filter_panel input");
    filter.checked = true;
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    const month = get<HTMLButtonElement>(".schedule-aside .d-grid button:nth-child(2)");
    month.click();
    let settle!: () => void;
    vi.mocked(apiGet).mockImplementationOnce(() => new Promise<Awaited<ReturnType<typeof apiGet>>>((resolve) => {
      settle = () => resolve({ rslt: false, message: "현재 달력 실패" });
    }));
    select(0);
    await flush();
    select(1);
    await flush();
    select(0);
    await flush();
    expect(requests("/api/schedule/cal-list")).toHaveLength(2);
    expect(requests("/api/schedule/cal-list")[1][1]?.params).toMatchObject({
      myPaprChked: "Y", bgnDt: expect.stringMatching(/-02-01$/),
    });
    settle();
    await flush();
    expect(view.textContent).toContain("현재 달력 실패");
    select(1);
    await flush();
    select(0);
    await flush();
    expect(requests("/api/schedule/cal-list")).toHaveLength(3);
    expect(view.textContent).not.toContain("현재 달력 실패");
  });
});
