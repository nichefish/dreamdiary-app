// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { expect, it, vi } from "vitest";
import axios from "axios";
import JournalDayMeta from "./JournalDayMeta.vue";

const { bind } = vi.hoisted(() => ({ bind: { select: (_id: number) => {} } }));
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("./components/JournalDayViewToolbar.vue", () => ({ default: { render: () => null } }));
vi.mock("vue3-apexcharts", () => ({ default: { render: () => null } }));
vi.mock("apexcharts/dist/apexcharts.css", () => ({}));
vi.mock("@/features/journal/stores/metaContextMenu", () => ({
  useMetaContextMenuStore: () => ({ open: (_: unknown, payload: { metaId: number }) => bind.select(payload.metaId) }),
}));
vi.mock("@/features/journal/stores/journal", async () => {
  const { reactive } = await import("vue");
  const metaList = [{ id: 42, name: "합성 지표 A" }, { id: 43, name: "합성 지표 B" }];
  const data = reactive({ metaList, selectedMetas: [] as typeof metaList, fetchMetas: vi.fn() });
  const state = Object.assign(data, {
    isMetaSelected: (meta: { id: number }) => data.selectedMetas.some((item) => item.id === meta.id),
    removeMetaFromGraph: (id: number) => { data.selectedMetas = data.selectedMetas.filter((item) => item.id !== id); },
  });
  bind.select = (id: number) => { if (!state.selectedMetas.some((item) => item.id === id)) {
    state.selectedMetas = [...state.selectedMetas, metaList.find((item) => item.id === id)!];
  } };
  return { useJournalStore: () => state };
});

function points(metaId: number, value: number, year: string) {
  return { data: { rsltList: [{ stdrdDt: year + "-03-01", meta: { list: [{ metaId, value: String(value) }] } }] } };
}
function deferred<T = ReturnType<typeof points>>() {
  let resolve!: (value: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
it.each(["success", "failure"])("연도 변경 후 최신 표시 날짜·통계를 이전 결과로 바꾸지 않는다 (%s)", async (kind) => {
  const old = deferred(), current = deferred();
  let count = 0;
  vi.mocked(axios.get).mockImplementation(async (url, config) => {
    if (url.endsWith("/years")) return { data: { rsltList: [2025, 2026] } };
    if (++count === 1) return { data: { rsltList: [] } };
    if (count === 2) return old.promise;
    if (count === 3) return current.promise;
    expect(config?.params).not.toHaveProperty("yy");
    return { data: { rsltList: [] } };
  });
  const el = document.createElement("div"), app = createApp(JournalDayMeta);
  app.mount(el);
  try {
    const selectMeta = () => el.querySelector<HTMLButtonElement>('[title="journal.day.meta.menu.tooltip"]')!.click();
    const removeMeta = () => el.querySelector<HTMLElement>(".bi-x-circle-fill")?.click();
    removeMeta();
    await nextTick();
    selectMeta();
    await vi.waitFor(() => expect(count).toBe(1));
    const picker = el.querySelector<HTMLSelectElement>("select")!;
    const choose = (year: string) => { picker.value = year; picker.dispatchEvent(new Event("change")); };
    choose("2025");
    choose("2026");
    current.resolve(points(42, 200, "2026"));
    await vi.waitFor(() => expect(el.textContent).toContain("2026-03-01"));
    if (kind === "success") old.resolve(points(42, 10, "2025"));
    else old.reject(new Error("낡은 가상 그래프 오류"));
    await new Promise((done) => setTimeout(done, 0));
    expect(el.textContent).toContain("2026-03-01");
    expect(el.textContent).not.toContain("2025-03-01");
    choose("");
    await vi.waitFor(() => expect(el.textContent).not.toContain("2026-03-01"));
    expect(count).toBe(4);
    removeMeta();
  } finally { app.unmount(); }
});

it("실패한 지표만 다시 조회하고 정상 지표의 통계를 유지한다", async () => {
  const reads: number[] = [];
  let recovered = false;
  vi.mocked(axios.get).mockImplementation(async (url, config) => {
    if (url.endsWith("/years")) return { data: { rsltList: [2026] } };
    const id = Number(config?.params?.metaId);
    reads.push(id);
    if (id === 43) {
      if (!recovered) throw new Error("FIXTURE_METRIC_FAILURE");
      return { data: { rslt: true, rsltList: [] } };
    }
    return points(42, 12, "2026");
  });
  const el = document.createElement("div"), app = createApp(JournalDayMeta);
  app.mount(el);
  try {
    const menus = el.querySelectorAll<HTMLButtonElement>('[title="journal.day.meta.menu.tooltip"]');
    menus[0].click(); menus[1].click();
    await vi.waitFor(() => expect(el.querySelector("[role=alert]")?.textContent).toContain("journal.day.meta.graph.load.failure"));
    expect(el.textContent).toContain("2026-03-01");
    expect(el.textContent).not.toContain("journal.day.meta.graph.empty");
    recovered = true;
    const button = el.querySelector<HTMLButtonElement>("[role=alert] button")!;
    button.click(); button.click();
    await vi.waitFor(() => expect(el.querySelector("[role=alert]")).toBeNull());
    expect(el.textContent).toContain("2026-03-01");
    expect(reads).toEqual([42, 43, 43]);
    el.querySelector<HTMLElement>(".bi-x-circle-fill")!.click();
    await vi.waitFor(() => expect(el.textContent).toContain("journal.day.meta.graph.empty"));
  } finally {
    for (const remove of Array.from(el.querySelectorAll<HTMLElement>(".bi-x-circle-fill"))) remove.click();
    await nextTick();
    app.unmount();
  }
});

it("지표를 바꾼 뒤 이전 연도 목록은 선택 옵션이나 그래프 조회를 바꾸지 않는다", async () => {
  const oldYear = deferred<{ data: { rsltList: number[] } }>();
  const yearIds: number[] = [];
  const graphIds: number[] = [];
  vi.mocked(axios.get).mockImplementation(async (url, config) => {
    const id: number = config?.params?.metaId;
    if (url.endsWith("/years")) {
      yearIds.push(id);
      if (yearIds.length === 1) return oldYear.promise;
      return { data: { rsltList: id === 42 ? [2025] : [2026] } };
    }
    graphIds.push(id);
    return points(id, 10, String(config?.params?.yy));
  });
  const el = document.createElement("div"), app = createApp(JournalDayMeta);
  app.mount(el);
  try {
    const menus = () => el.querySelectorAll<HTMLButtonElement>('[title="journal.day.meta.menu.tooltip"]');
    const remove = () => el.querySelector<HTMLElement>(".bi-x-circle-fill")?.click();
    menus()[0].click();
    await vi.waitFor(() => expect(yearIds).toHaveLength(1));
    remove();
    await nextTick();
    menus()[1].click();
    await vi.waitFor(() => expect(el.textContent).toContain("2026-03-01"));
    const picker = el.querySelector<HTMLSelectElement>("select")!;
    oldYear.resolve({ data: { rsltList: [2025] } });
    await new Promise((done) => setTimeout(done, 0));
    expect(picker.value).toBe("2026");
    expect(Array.from(picker.options).slice(1).map((option) => option.value)).toEqual(["2026"]);
    expect(graphIds).toEqual([43]);
    remove();
  } finally { app.unmount(); }
});
