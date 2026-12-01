// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { Modal } from "bootstrap";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScheduleCalendar from "./ScheduleCalendar.vue";
import { useScheduleStore } from "./stores/schedule";
import { useScheduleAsideStore } from "./stores/scheduleAside";
import { apiGet, apiPost, getObj, getPage, unwrapOk } from "@/shared/api/client";
import { swalAlert, swalConfirm } from "@/shared/utils/swal";
import { bindSingleDatePicker } from "@/shared/utils/flatpickrSingleDate";

vi.mock("@/shared/api/client", () => ({ apiGet: vi.fn(), apiPost: vi.fn(), getObj: vi.fn(), getPage: vi.fn(), unwrapOk: vi.fn() }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalAlert: vi.fn() }));
vi.mock("@/shared/utils/flatpickrSingleDate", () => ({
  bindSingleDatePicker: vi.fn(), destroySingleDatePicker: vi.fn(),
}));
vi.mock("@fullcalendar/vue3", () => ({
  default: {
    props: ["options"],
    setup(props: { options: { eventClick: (arg: { event: { id: string; groupId: string } }) => void } }) {
      return () => h("button", {
        "data-test-calendar": "",
        onClick: () => props.options.eventClick({ event: { id: "2", groupId: "INDT" } }),
      });
    },
  },
}));
vi.mock("@fullcalendar/daygrid", () => ({ default: {} }));
vi.mock("@fullcalendar/timegrid", () => ({ default: {} }));
vi.mock("@fullcalendar/list", () => ({ default: {} }));
vi.mock("@fullcalendar/interaction", () => ({ default: {} }));
const fixtureRouter = vi.hoisted(() => ({ query: {} as Record<string, string>, replace: vi.fn() }));
vi.mock("vue-router", () => ({ useRoute: () => fixtureRouter, useRouter: () => ({ replace: fixtureRouter.replace }) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

describe("일정 사이드바 저장소", () => {
  it("저장소가 정상일 때는 기존 키의 접힘을 복원하고 서버 렌더는 기본 펼침이다", () => {
    window.localStorage.setItem("schedule_aside_visible", "false");
    const browser = useScheduleAsideStore(createPinia());
    expect(browser.visible).toBe(false);
    browser.show();
    expect(window.localStorage.getItem("schedule_aside_visible")).toBe("true");
    const savedWindow = window;
    vi.stubGlobal("window", undefined);
    try { expect(useScheduleAsideStore(createPinia()).visible).toBe(true); }
    finally {
      vi.unstubAllGlobals();
      savedWindow.localStorage.removeItem("schedule_aside_visible");
    }
  });

  it.each(["access", "getItem", "setItem"])("저장소 실패가 달력과 사이드바 조작을 막지 않는다: %s", async (mode) => {
    const original = window.localStorage;
    original.clear();
    if (mode === "access") vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("FIXTURE_ACCESS"); });
    else vi.spyOn(original, mode as "getItem" | "setItem").mockImplementation(() => { throw new Error("FIXTURE_STORAGE"); });
    vi.mocked(apiGet).mockResolvedValue({ rslt: true });
    const pinia = createPinia();
    const app = createApp(ScheduleCalendar).use(pinia);
    const view = document.createElement("div");
    try {
      app.mount(view);
      expect(view.querySelector(".schedule-calendar-page__aside")).not.toBeNull();
      const store = useScheduleStore(pinia);
      expect(store.filter.myPaprChk).toBe(false);
      const filter = view.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      filter.checked = true;
      filter.dispatchEvent(new Event("change", { bubbles: true }));
      await nextTick();
      expect(store.filter.myPaprChk).toBe(true);
      view.querySelector<HTMLButtonElement>('button[title="schedule.aside.close"]')!.click();
      await nextTick();
      expect(view.querySelector(".schedule-calendar-page__aside")).toBeNull();
      view.querySelector<HTMLButtonElement>('button[title="schedule.aside.open"]')!.click();
      await nextTick();
      expect(view.querySelector(".schedule-calendar-page__aside")).not.toBeNull();
    } finally {
      if (view.firstChild) app.unmount();
      vi.restoreAllMocks();
    }
  });
});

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

describe("일정 상세 최근 선택", () => {
  let app: ReturnType<typeof createApp>;
  let view: HTMLDivElement;
  const get = <E extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<E>(selector)!;
  const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 15)); await nextTick(); };
  const row = (id: number, scheduleCd = "INDT") => ({ id, scheduleCd, title: `합성 일정 ${id}`, bgnDt: "2026-06-05", privateYn: "N" as const });
  const pending = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  const chooseList = (index: number) => view.querySelectorAll<HTMLElement>(".schedule-list-table__row")[index].click();
  const calendar = () => get('button[data-test-calendar]').click();
  const detailModal = () => view.querySelectorAll<HTMLElement>(".modal")[1];
  const displayed = () => detailModal().textContent;
  const action = (key: string) => Array.from(detailModal().querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => button.textContent?.trim() === key)!.click();

  beforeEach(async () => {
    vi.resetAllMocks();
    window.localStorage.clear();
    vi.mocked(apiGet).mockResolvedValue({ rslt: true, rsltObj: { brthdyCd: "BDAY" } });
    vi.mocked(getPage).mockResolvedValue({ ...page("합성", 0, 25, 1, 3), content: [row(1), row(2), row(3, "BDAY")] });
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    vi.mocked(unwrapOk).mockReturnValue("합성 삭제 성공");
    view = document.createElement("div");
    document.body.append(view);
    app = createApp(ScheduleCalendar).use(createPinia());
    app.mount(view);
    view.querySelectorAll<HTMLButtonElement>(".nav-link")[1].click();
    await flush();
  });
  afterEach(() => {
    app?.unmount();
    view?.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
  });

  it("목록 A의 늦은 성공이 달력 B를 덮지 않는다", async () => {
    const older = pending<ReturnType<typeof row>>();
    vi.mocked(getObj).mockImplementationOnce(() => older.promise).mockResolvedValueOnce(row(2));
    chooseList(0);
    await flush();
    calendar();
    await flush();
    older.resolve(row(1));
    await flush();
    expect(displayed()).toContain("합성 일정 2");
    expect(displayed()).not.toContain("합성 일정 1");
  });

  it("이전 인증 및 실패를 무시하지만 현재 실패를 알리고 생일은 열지 않는다", async () => {
    const auth = pending<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => auth.promise);
    vi.mocked(getObj).mockRejectedValueOnce(new Error("현재 상세 실패"));
    chooseList(0);
    chooseList(1);
    await flush();
    auth.resolve(true);
    await flush();
    chooseList(2);
    expect(getObj).toHaveBeenCalledTimes(1);
    expect(swalAlert).toHaveBeenCalledTimes(1);
    expect(swalAlert).toHaveBeenCalledWith("현재 상세 실패");
    const older = pending<ReturnType<typeof row>>();
    vi.mocked(getObj).mockImplementationOnce(() => older.promise).mockResolvedValueOnce(row(2));
    chooseList(0);
    await flush();
    calendar();
    await flush();
    older.reject(new Error("이전 상세 실패"));
    await flush();
    expect(swalAlert).toHaveBeenCalledTimes(1);
  });

  it("상세가 바뀌면 기다리던 수정 인증과 삭제 확인으로 새 대상을 처리하지 않는다", async () => {
    vi.mocked(getObj).mockResolvedValue({ ...row(1), isCreatedBy: true, prtcpntList: [] });
    chooseList(0);
    await flush();
    const auth = pending<boolean>();
    const confirm = pending<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => auth.promise);
    vi.mocked(swalConfirm).mockImplementationOnce(() => confirm.promise);
    action("common.mdf");
    action("common.del");
    vi.mocked(getObj).mockResolvedValue({ ...row(2), isCreatedBy: true, prtcpntList: [] });
    calendar();
    await flush();
    auth.resolve(true);
    confirm.resolve(true);
    await flush();
    expect(apiPost).not.toHaveBeenCalled();
    expect(displayed()).toContain("합성 일정 2");
    expect(detailModal().classList.contains("show")).toBe(true);
  });

  it("삭제 확인을 끝낸 A만 전송하고 이전 삭제 완료로 새 상세 B를 닫지 않는다", async () => {
    const write = pending<Awaited<ReturnType<typeof apiPost>>>();
    vi.mocked(getObj).mockResolvedValue({ ...row(1), isCreatedBy: true, prtcpntList: [] });
    vi.mocked(swalConfirm).mockResolvedValue(true);
    vi.mocked(apiPost).mockImplementationOnce(() => write.promise);
    chooseList(0);
    await flush();
    action("common.del");
    await flush();
    expect((vi.mocked(apiPost).mock.calls[0][1] as FormData).get("id")).toBe("1");
    vi.mocked(getObj).mockResolvedValue({ ...row(2), isCreatedBy: true, prtcpntList: [] });
    calendar();
    await flush();
    write.resolve({ rslt: true });
    await flush();
    expect(displayed()).toContain("합성 일정 2");
    expect(detailModal().classList.contains("show")).toBe(true);
  });

  it.each(["same", "new", "closed"])("삭제 실패 안내는 시작한 상세 방문의 소유권을 따른다 (%s)", async scenario => {
    const FIXTURE_FAILURE = "FIXTURE_SCHEDULE_DELETE_FAILURE";
    const write = pending<Awaited<ReturnType<typeof apiPost>>>();
    vi.mocked(getObj).mockResolvedValueOnce({ ...row(1), isCreatedBy: true, prtcpntList: [] })
      .mockResolvedValueOnce({ ...row(2), isCreatedBy: true, prtcpntList: [] });
    vi.mocked(swalConfirm).mockResolvedValue(true);
    vi.mocked(apiPost).mockImplementationOnce(() => write.promise);
    chooseList(0); await flush();
    action("common.del"); await flush();
    expect((vi.mocked(apiPost).mock.calls[0][1] as FormData).get("id")).toBe("1");
    if (scenario === "new") { calendar(); await flush(); }
    if (scenario === "closed") { action("common.close"); await flush(); }
    write.reject(new Error(FIXTURE_FAILURE)); await flush();
    if (scenario === "same") {
      expect(swalAlert).toHaveBeenCalledWith(FIXTURE_FAILURE);
      expect(displayed()).toContain("합성 일정 1");
    } else {
      expect(swalAlert).not.toHaveBeenCalled();
      const host = scenario === "new" ? detailModal() : view;
      expect(host.querySelector(".schedule-delete-notice")?.textContent).toContain(FIXTURE_FAILURE);
      if (scenario === "new") expect(displayed()).toContain("합성 일정 2");
    }
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(getPage).toHaveBeenCalledTimes(1);
  });

  it("Bootstrap 닫기를 시작한 뒤 보류 중이던 상세로 다시 열지 않는다", async () => {
    const request = pending<ReturnType<typeof row>>();
    vi.mocked(getObj).mockResolvedValueOnce(row(1)).mockImplementationOnce(() => request.promise);
    chooseList(0);
    await flush();
    calendar();
    await flush();
    Modal.getInstance(detailModal())!.hide();
    request.resolve(row(2));
    await flush();
    expect(detailModal().classList.contains("show")).toBe(false);
    expect(displayed()).not.toContain("합성 일정 2");
  });

  it("이전 Bootstrap 숨김 전환이 끝나도 그 사이에 다시 선택한 상세를 연다", async () => {
    vi.mocked(getObj).mockResolvedValueOnce(row(1)).mockResolvedValueOnce(row(2));
    chooseList(0);
    await flush();
    Modal.getInstance(detailModal())!.hide();
    calendar();
    await flush();
    await flush();
    expect(displayed()).toContain("합성 일정 2");
    expect(detailModal().classList.contains("show")).toBe(true);
  });

  it("작성자가 아닌 일정의 수정·삭제 버튼은 비활성 상태를 유지한다", async () => {
    vi.mocked(getObj).mockResolvedValue({ ...row(1), isCreatedBy: false });
    chooseList(0);
    await flush();
    const buttons = Array.from(detailModal().querySelectorAll<HTMLButtonElement>("button"));
    expect(buttons.find((button) => button.textContent?.trim() === "common.mdf")?.disabled).toBe(true);
    expect(buttons.find((button) => button.textContent?.trim() === "common.del")?.disabled).toBe(true);
    expect(apiPost).not.toHaveBeenCalled();
  });
});

describe("일정 저장과 최신 편집 폼", () => {
  let app: ReturnType<typeof createApp>;
  let view: HTMLDivElement;
  const modal = () => view.querySelectorAll<HTMLElement>(".modal")[0];
  const openButton = (label: string) => Array.from(view.querySelectorAll<HTMLButtonElement>("button"))
    .find(b => b.textContent?.trim() === label)!;
  const save = () => modal().querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!;
  const field = () => view.querySelector<HTMLInputElement>("#scheduleTitle")!;
  const close = () => modal().querySelector<HTMLButtonElement>(".btn-close")!.click();
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  function delayed<T>() {
    let settle!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((resolve, fail) => { settle = resolve; reject = fail; });
    return { promise, settle, reject };
  }
  async function open(title: string) {
    Array.from(view.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => b.textContent?.trim() === "schedule.register")!.click();
    await vi.waitFor(() => expect(modal().classList.contains("show")).toBe(true));
    const select = view.querySelector<HTMLSelectElement>("#scheduleCd")!;
    select.value = "INDT";
    select.dispatchEvent(new Event("change"));
    field().value = title;
    field().dispatchEvent(new Event("input"));
    await nextTick();
  }
  beforeEach(async () => {
    vi.resetAllMocks();
    window.localStorage.clear();
    vi.mocked(apiGet).mockResolvedValue({ rslt: true, rsltObj: { codeOptions: [{ code: "INDT", codeName: "합성 분류" }] } });
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    vi.mocked(swalConfirm).mockResolvedValue(true);
    vi.mocked(unwrapOk).mockReturnValue("합성 저장 성공");
    view = document.createElement("div");
    document.body.append(view);
    app = createApp(ScheduleCalendar).use(createPinia());
    app.mount(view);
    await tick();
  });
  afterEach(() => {
    app.unmount();
    view.remove();
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
    document.body.classList.remove("modal-open");
  });

  it.each([
    ["schedule.register", "schedule.private", true],
    ["schedule.private", "schedule.register", false],
  ])("이전 등록 인증이 늦어도 현재 폼과 입력을 보존한다 (%s → %s)", async (first, second, privateExpected) => {
    const old = delayed<boolean>(), latest = delayed<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => old.promise)
      .mockImplementationOnce(() => latest.promise);
    openButton(first).click();
    openButton(second).click();
    latest.settle(true);
    await vi.waitFor(() => expect(modal().classList.contains("show")).toBe(true));
    expect(modal().textContent?.includes("schedule.form.private-note")).toBe(privateExpected);
    field().value = "FIXTURE_ACTIVE_SCHEDULE_TITLE";
    field().dispatchEvent(new Event("input"));
    await nextTick();
    const boundCount = vi.mocked(bindSingleDatePicker).mock.calls.length;
    old.settle(true);
    await tick();
    expect(field().value).toBe("FIXTURE_ACTIVE_SCHEDULE_TITLE");
    expect(modal().textContent?.includes("schedule.form.private-note")).toBe(privateExpected);
    expect(bindSingleDatePicker).toHaveBeenCalledTimes(boundCount);
  });

  it("현재 인증 거절이나 화면 이탈 뒤에 예전 등록을 열지 않는다", async () => {
    const old = delayed<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => old.promise).mockResolvedValueOnce(false);
    openButton("schedule.register").click();
    openButton("schedule.private").click();
    await tick();
    old.settle(true);
    await tick();
    expect(modal().classList.contains("show")).toBe(false);
    const leaving = delayed<boolean>();
    const shown = vi.spyOn(Modal.prototype, "show");
    vi.mocked(assertAuthenticatedBeforeModal).mockImplementationOnce(() => leaving.promise);
    try {
      openButton("schedule.register").click();
      app.unmount();
      app = createApp({ render: () => null });
      app.mount(view);
      leaving.settle(true);
      await tick();
      expect(shown).not.toHaveBeenCalled();
    } finally {
      shown.mockRestore();
    }
  });

  it("기존 개인 등록 링크는 열고 소비한다", async () => {
    app.unmount();
    fixtureRouter.query = { regist: "private" };
    try {
      app = createApp(ScheduleCalendar).use(createPinia());
      app.mount(view);
      await vi.waitFor(() => expect(modal().classList.contains("show")).toBe(true));
      expect(modal().textContent).toContain("schedule.form.private-note");
      expect(fixtureRouter.replace).toHaveBeenCalledWith({ query: {} });
    } finally {
      fixtureRouter.query = {};
    }
  });

  it.each(["success", "failure"])("먼저 보낸 저장이 새 등록을 닫거나 잠그지 않는다 (%s)", async (outcome) => {
    const old = delayed<Awaited<ReturnType<typeof apiPost>>>();
    vi.mocked(apiPost).mockImplementationOnce(() => old.promise).mockResolvedValueOnce({ rslt: true });
    await open("합성 A");
    save().click();
    await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    const hidden = new Promise<void>((resolve) => modal().addEventListener("hidden.bs.modal", () => resolve(), { once: true }));
    close();
    await hidden;
    await open("미저장 합성 B");
    expect(save().disabled).toBe(false);
    if (outcome === "success") {
      old.settle({ rslt: true });
      await vi.waitFor(() => expect(apiGet).toHaveBeenCalledWith("/api/schedule/cal-list", expect.anything()));
    } else {
      old.reject(new Error("이전 가상 실패"));
    }
    await tick();
    expect(modal().classList.contains("show")).toBe(true);
    expect(field().value).toBe("미저장 합성 B");
    expect(swalAlert).not.toHaveBeenCalledWith("이전 가상 실패");
    save().click();
    await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    expect(vi.mocked(apiPost).mock.calls.map(([, body]) => (body as FormData).get("title"))).toEqual(["합성 A", "미저장 합성 B"]);
  });


  it("새 저장이 진행 중이면 이전 저장 완료로 잠금을 풀지 않는다", async () => {
    const first = delayed<Awaited<ReturnType<typeof apiPost>>>();
    const second = delayed<Awaited<ReturnType<typeof apiPost>>>();
    vi.mocked(apiPost).mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    await open("합성 A");
    save().click();
    await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    const hidden = new Promise<void>((resolve) => modal().addEventListener("hidden.bs.modal", () => resolve(), { once: true }));
    Modal.getInstance(modal())!.hide();
    await hidden;
    await open("합성 B");
    save().click();
    await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    first.settle({ rslt: true });
    await vi.waitFor(() => expect(apiGet).toHaveBeenCalledWith("/api/schedule/cal-list", expect.anything()));
    expect(save().disabled).toBe(true);
    expect(field().value).toBe("합성 B");
    second.reject(new Error("현재 가상 실패"));
    await vi.waitFor(() => expect(swalAlert).toHaveBeenCalledWith("현재 가상 실패"));
    expect(save().disabled).toBe(false);
    expect(field().value).toBe("합성 B");
  });

  it("닫은 폼의 확인과 아직 진행 중인 확인을 중복 전송하지 않는다", async () => {
    const a = delayed<boolean>();
    const b = delayed<boolean>();
    vi.mocked(swalConfirm).mockImplementationOnce(() => a.promise).mockImplementationOnce(() => b.promise);
    await open("합성 A");
    save().click();
    const hidden = new Promise<void>((resolve) => modal().addEventListener("hidden.bs.modal", () => resolve(), { once: true }));
    close();
    await hidden;
    await open("합성 B");
    save().click();
    modal().querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    a.settle(true);
    b.settle(false);
    await tick();
    expect(swalConfirm).toHaveBeenCalledTimes(2);
    expect(apiPost).not.toHaveBeenCalled();
    expect(save().disabled).toBe(false);
  });
});
