/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import { createRouter, createMemoryHistory, RouterView } from "vue-router";
import axios from "axios";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import JournalThreadEditPage from "./JournalThreadEditPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: vi.fn().mockResolvedValue(true), swalAlert: vi.fn(), swalAjaxResult: vi.fn(), swalRequestError: vi.fn(),
}));
vi.mock("./components/JournalThreadEditorForm.vue", () => ({ default: { template: "<div />" } }));

const FIXTURE_A = 91;
const FIXTURE_B = 92;
const FIXTURE_BODY = "FIXTURE_ORIGIN_THREAD";
const FIXTURE_NEW_BODY = "FIXTURE_NEW_THREAD";
let router: ReturnType<typeof createRouter>;
let app: App;
let root: HTMLDivElement;
let store: ReturnType<typeof useJournalThreadStore>;
let complete: (value: unknown) => void;
const edit = (id: number) => ({ name: "thread-edit", params: { id } });
const detail = (id: number) => ({ name: "thread-detail", params: { id } });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(axios.get).mockImplementation(async (url: string) => ({
    data: { rslt: true, rsltList: [], rsltObj: { id: Number(url.split("/").at(-1)), content: "" } },
  }));
  vi.mocked(axios.post).mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const shell = { template: "<div />" };
  router = createRouter({ history: createMemoryHistory(), routes: [
    { path: "/thread", name: "thread-list", component: shell },
    { path: "/thread/:id", name: "thread-detail", component: shell },
    { path: "/thread/:id/edit", name: "thread-edit", component: JournalThreadEditPage },
  ] });
  const pinia = createPinia();
  root = document.createElement("div"); document.body.append(root);
  app = createApp({ render: () => h(RouterView) }).use(pinia).use(router);
  store = useJournalThreadStore(pinia);
  await router.replace(edit(FIXTURE_A));
  await router.isReady();
  await store.openModifyPage(FIXTURE_A);
  app.mount(root);
  await nextTick();
});

afterEach(() => { app.unmount(); root.remove(); });

async function save() {
  store.registModel!.content = FIXTURE_BODY;
  root.querySelector<HTMLButtonElement>(".card-footer .btn-primary")!.click();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
  const [url, body] = vi.mocked(axios.post).mock.calls[0]!;
  expect(url).toBe("/api/journal/threads/" + FIXTURE_A);
  expect((body as FormData).get("content")).toBe(FIXTURE_BODY);
}

it.each(["detail", "other-edit", "same-id", "new-draft"])("이전 저장은 새 독립 편집 방문을 바꾸지 않는다 (%s)", async scenario => {
  await save();
  if (scenario !== "new-draft") await router.push(detail(FIXTURE_B));
  if (scenario !== "detail") {
    const id = scenario === "other-edit" ? FIXTURE_B : FIXTURE_A;
    if (scenario !== "new-draft") await router.push(edit(id));
    await store.openModifyPage(id);
    store.registModel!.content = FIXTURE_NEW_BODY;
  }
  const currentVisit = router.currentRoute.value;
  complete({ data: { rslt: true } });
  await vi.waitFor(() => expect(store.submitting).toBe(false));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(router.currentRoute.value).toBe(currentVisit);
  if (scenario !== "detail") expect(store.registModel?.content).toBe(FIXTURE_NEW_BODY);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

it.each([true, false])("현재 독립 편집 저장은 성공할 때만 상세로 돌아간다 (%s)", async success => {
  await save();
  complete({ data: { rslt: success } });
  await vi.waitFor(() => expect(router.currentRoute.value.name).toBe(success ? "thread-detail" : "thread-edit"));
  await vi.waitFor(() => expect(store.submitting).toBe(false));
  expect(store.registModel?.content).toBe(success ? undefined : FIXTURE_BODY);
});

it("독립 편집 취소는 저장하지 않고 해당 상세로 돌아간다", async () => {
  const cancel = root.querySelector<HTMLButtonElement>(".card-footer .btn-light")!;
  cancel.click(); cancel.click();
  await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("thread-detail"));
  expect(axios.post).not.toHaveBeenCalled();
});
