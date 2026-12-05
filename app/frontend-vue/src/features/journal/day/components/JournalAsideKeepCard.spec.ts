/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import JournalAsideKeepCard from "./JournalAsideKeepCard.vue";
import { useJournalStore } from "@/features/journal/stores/journal";

vi.mock("axios", () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/prospective/keep/stores/prospectiveKeepModal", () => ({ useProspectiveKeepModalStore: () => ({}) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn().mockResolvedValue(true), swalAjaxResult: vi.fn(), swalRequestError: vi.fn() }));

const FIXTURE_KEEP = { id: 91, title: "FIXTURE_KEEP_TO_REMOVE" };
const FIXTURE_FAILURE = "FIXTURE_KEEP_FAILURE";
let app: App;
let root: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  root = document.createElement("div");
  document.body.append(root);
});

afterEach(() => { app?.unmount(); root.remove(); });

function deferred() {
  let resolve!: (value: any) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function mount() {
  const pinia = createPinia();
  const store = useJournalStore(pinia);
  store.keepList = [FIXTURE_KEEP];
  app = createApp(JournalAsideKeepCard).use(pinia);
  app.mount(root);
  return store;
}

it.each(["complete", "delete", "failure", "business"])("후속 Keep 목록을 이전 응답이 덮지 않는다 (%s)", async scenario => {
  const initial = deferred();
  const refresh = deferred();
  vi.mocked(axios.get).mockReturnValueOnce(initial.promise).mockReturnValueOnce(refresh.promise);
  vi.mocked(axios.put).mockResolvedValue({ data: { rslt: true } });
  vi.mocked(axios.delete).mockResolvedValue({ data: { rslt: true } });
  const store = mount();
  if (scenario === "delete") {
    root.querySelector<HTMLElement>(".text-danger.dropdown-item")!.click();
  } else {
    root.querySelector("input")!.dispatchEvent(new Event("change"));
  }
  await vi.waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  expect(vi.mocked(axios.put).mock.calls.length + vi.mocked(axios.delete).mock.calls.length).toBe(1);
  refresh.resolve({ data: { rslt: true, rsltList: [] } });
  await vi.waitFor(() => expect(root.textContent).toContain("prospective.keep.empty"));
  if (scenario === "failure") initial.reject(new Error(FIXTURE_FAILURE));
  else if (scenario === "business") initial.resolve({ data: { rslt: false, message: FIXTURE_FAILURE } });
  else initial.resolve({ data: { rslt: true, rsltList: [FIXTURE_KEEP] } });
  await new Promise(resolve => setTimeout(resolve, 0)); await nextTick();
  expect(root.textContent).toContain("prospective.keep.empty");
  expect(root.textContent).not.toContain(FIXTURE_KEEP.title);
  expect(store.keepError).toBeNull();
});

it("현재 조회 실패는 빈 목록과 구분하고 최근 성공 행을 보존한다", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_FAILURE } });
  const store = mount();
  await vi.waitFor(() => expect(root.textContent).toContain(FIXTURE_FAILURE));
  expect(store.keepList).toEqual([FIXTURE_KEEP]);
  expect(root.textContent).not.toContain("prospective.keep.empty");
});
