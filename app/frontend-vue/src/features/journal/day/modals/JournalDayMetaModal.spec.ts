/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, reactive, type App } from "vue";
import axios from "axios";
import JournalDayMetaModal from "./JournalDayMetaModal.vue";

const mocks = vi.hoisted(() => ({ store: {} as any }));
vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/features/journal/stores/journalModal", () => ({ useJournalModalStore: () => mocks.store }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

const FIXTURE_SEED = "FIXTURE_EXISTING_TAG";
const FIXTURE_INPUT = "FIXTURE_ADDED_TAG";
const FIXTURE_CATEGORY = "FIXTURE_CATEGORY";
const FIXTURE_SECOND_CATEGORY = "FIXTURE_SECOND_CATEGORY";
const FIXTURE_FAILURE = "FIXTURE_NETWORK_FAILURE";
const FIXTURE_RETRY_HINT = "journal.entry.search.tag.catalog.load.failure";
const FIXTURE_MISSING_HINT = "journal.entry.search.tag.select-existing";

let app: App;
let root: HTMLDivElement;

beforeEach(() => {
  vi.mocked(axios.get).mockReset();
  mocks.store = reactive({
    filterModalOpen: false,
    filterModalPayload: { seedType: "tag", seedId: "4", seedName: FIXTURE_SEED, list: [] },
    dayTagCategoryMap: {},
    preloadAllCategoryMaps: vi.fn().mockResolvedValue(undefined),
  });
  root = document.createElement("div");
  document.body.append(root);
  app = createApp(JournalDayMetaModal);
  app.mount(root);
});
afterEach(() => { app.unmount(); root.remove(); });

it("DD-182 메타 검색은 팝업 차단 안내로 필터를 닫거나 변경하지 않는다", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    mocks.store.filterModalPayload = {
      ...mocks.store.filterModalPayload, list: [{ id: 9, stdrdDt: "2026-01-07", tag: { list: [{ tagId: 4, name: FIXTURE_SEED }] } }],
    };
    await nextTick();
    const trigger = root.querySelector<HTMLButtonElement>('button[title="journal.entry.search.open-daily.tooltip"]')!;
    expect(trigger).toBeTruthy();
    trigger.click(); await nextTick();
    expect(root.querySelector('a[data-daily-popup-fallback]')?.getAttribute("href")).toContain("/journal/daily-popup?stdrdDt=2026-01-07");
    expect(root.textContent).toContain(FIXTURE_SEED);
  } finally { open.mockRestore(); }
});

function input() { return root.querySelector<HTMLInputElement>('input[placeholder="journal.entry.search.tag.placeholder"]')!; }
function type(name: string) { input().value = name; input().dispatchEvent(new Event("input", { bubbles: true })); }
function submit(via: string) {
  if (via === "button") root.querySelector<HTMLButtonElement>("button.flex-shrink-0.btn-light-primary")!.click();
  else input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}
function list(...categories: string[]) {
  return { data: { rslt: true, rsltList: categories.map((ctgr, idx) => ({ id: idx + 40, name: FIXTURE_INPUT, ctgr })) } };
}
function hint() { return root.querySelector(".text-danger.fs-8")?.textContent; }

it.each(["network", "business"])("태그 조회 실패와 미등록을 구별하고 같은 입력으로 재시도한다 (%s)", async failure => {
  const get = vi.mocked(axios.get);
  if (failure === "network") get.mockRejectedValueOnce(new Error(FIXTURE_FAILURE));
  else get.mockResolvedValueOnce({ data: { rslt: false } });
  get.mockResolvedValueOnce(list(FIXTURE_CATEGORY));
  type(FIXTURE_INPUT); submit("enter");
  await vi.waitFor(() => expect(hint()).toBe(FIXTURE_RETRY_HINT));
  expect(input().value).toBe(FIXTURE_INPUT);
  expect(root.textContent).toContain(FIXTURE_SEED);
  expect(root.textContent).not.toContain(FIXTURE_MISSING_HINT);
  submit("button");
  await vi.waitFor(() => expect(root.textContent).toContain("#[" + FIXTURE_CATEGORY + "] " + FIXTURE_INPUT));
  expect(hint()).toBeUndefined();
  expect(root.textContent).toContain(FIXTURE_SEED);
  expect(get).toHaveBeenCalledTimes(2);
  expect(input().value).toBe("");
});

it("정상 빈 목록의 입력은 미등록이며 성공 카탈로그를 재사용한다", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce(list());
  type(FIXTURE_INPUT); submit("enter");
  await vi.waitFor(() => expect(hint()).toBe(FIXTURE_MISSING_HINT));
  submit("button");
  await nextTick();
  expect(axios.get).toHaveBeenCalledTimes(1);
  expect(input().value).toBe(FIXTURE_INPUT);
});

it("동명 카테고리 선택과 중복 방지를 유지한다", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce(list(FIXTURE_CATEGORY, FIXTURE_SECOND_CATEGORY));
  type(FIXTURE_INPUT); submit("enter");
  const choice = () => Array.from(root.querySelectorAll("button")).find(el => el.textContent?.trim() === FIXTURE_SECOND_CATEGORY);
  await vi.waitFor(() => expect(choice()).toBeTruthy());
  choice()!.click();
  await nextTick();
  const label = "#[" + FIXTURE_SECOND_CATEGORY + "] " + FIXTURE_INPUT;
  expect(root.textContent).toContain(label);
  type(FIXTURE_INPUT); submit("button");
  await vi.waitFor(() => expect(choice()).toBeTruthy());
  choice()!.click();
  await nextTick();
  const chips = Array.from(root.querySelectorAll(".badge-light-success"));
  expect(chips.filter(chip => chip.textContent?.trim() === label)).toHaveLength(1);
  expect(axios.get).toHaveBeenCalledTimes(1);
});
