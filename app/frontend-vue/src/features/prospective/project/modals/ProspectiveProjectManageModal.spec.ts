/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios, { type AxiosResponse } from "axios";
import ProspectiveProjectManageModal from "./ProspectiveProjectManageModal.vue";
import { usePersonalPrefixOptionsStore } from "@/features/attachable/stores/personalPrefixOptions";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@metronic/assets/ts/components", () => ({ MenuComponent: { hideDropdowns: vi.fn() } }));
vi.mock("@/features/prospective/project/stores/prospectiveProject", () => ({
  PROJECT_PREFIX_CONTENT_TYPE: "PROSPECTIVE_PROJECT",
  useProspectiveProjectStore: () => ({
    projects: [
      { id: 31, title: "선택 가상 Project", prefixId: 11, lifecycleKey: "OPEN" },
      { id: 32, title: "다른 가상 Project", prefixId: 22, lifecycleKey: "OPEN" },
    ],
    loading: false,
    saving: false,
    lifecycleKeyOf: (project: { lifecycleKey: string }) => project.lifecycleKey,
  }),
}));

const FIXTURE_TYPE = "PROSPECTIVE_PROJECT";
const FIXTURE_PREFIX = { id: 11, name: "가상 말머리" };
const FIXTURE_RENAMED = { id: 11, name: "바뀐 가상 말머리" };
const FIXTURE_OTHER = { id: 22, name: "다른 가상 말머리" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function options(...prefixes: Array<typeof FIXTURE_PREFIX>) {
  return { data: { rsltList: prefixes } } as AxiosResponse;
}

async function flushRender() {
  for (let i = 0; i < 8; i++) await nextTick();
}

describe("Project 관리 모달의 선택 말머리", () => {
  let app: App;
  let el: HTMLDivElement;
  let prefixStore: ReturnType<typeof usePersonalPrefixOptionsStore>;
  const get = vi.mocked(axios.get);
  const rowText = () => el.textContent ?? "";
  const activeTab = () => el.querySelector(".nav-link.active")?.textContent?.trim();

  beforeEach(async () => {
    get.mockReset();
    get.mockResolvedValueOnce(options(FIXTURE_PREFIX, FIXTURE_OTHER));
    const pinia = createPinia();
    prefixStore = usePersonalPrefixOptionsStore(pinia);
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(ProspectiveProjectManageModal, { keepCounts: {} }) });
    app.use(pinia);
    app.mount(el);
    await flushRender();
    const tab = Array.from(el.querySelectorAll<HTMLButtonElement>(".nav-link"))
      .find((button) => button.textContent?.trim() === FIXTURE_PREFIX.name);
    expect(tab).toBeDefined();
    tab!.click();
    await flushRender();
  });

  afterEach(() => { app.unmount(); el.remove(); });

  it("이름 갱신이 대기하거나 실패해도 현재 범위와 편집값을 보존한다", async () => {
    expect(activeTab()).toBe(FIXTURE_PREFIX.name);
    expect(rowText()).not.toContain("다른 가상 Project");
    const edit = Array.from(el.querySelectorAll<HTMLElement>(".menu-link"))
      .find((link) => link.textContent?.trim() === "common.edit");
    edit!.click();
    await flushRender();
    const input = el.querySelector<HTMLInputElement>('input[aria-label="common.name"]')!;
    input.value = "가상 미저장 편집";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const renamed = deferred<ReturnType<typeof options>>();
    get.mockReturnValueOnce(renamed.promise);
    const refresh = prefixStore.fetchOptions(FIXTURE_TYPE, true);
    await flushRender();
    expect(rowText()).not.toContain("다른 가상 Project");
    expect((el.querySelector('button[title="prospective.project.move-down"]') as HTMLButtonElement).disabled).toBe(true);
    renamed.resolve(options(FIXTURE_RENAMED, FIXTURE_OTHER));
    await refresh; await flushRender();
    expect(activeTab()).toBe(FIXTURE_RENAMED.name);
    expect(input.value).toBe("가상 미저장 편집");

    get.mockRejectedValueOnce(new Error("가상 조회 실패"));
    await prefixStore.fetchOptions(FIXTURE_TYPE, true);
    await flushRender();
    expect(rowText()).not.toContain("다른 가상 Project");
    expect(rowText()).toContain("prospective.project.prefix.options.failure");
    expect(input.value).toBe("가상 미저장 편집");
  });

  it("오래된 응답은 무시하고 최신 성공에서 선택 말머리가 없을 때만 전체로 이동한다", async () => {
    const old = deferred<ReturnType<typeof options>>();
    const latest = deferred<ReturnType<typeof options>>();
    get.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const stale = prefixStore.fetchOptions(FIXTURE_TYPE, true);
    const current = prefixStore.fetchOptions(FIXTURE_TYPE, true);
    old.resolve(options(FIXTURE_OTHER));
    await stale; await flushRender();
    expect(rowText()).not.toContain("다른 가상 Project");
    latest.resolve(options(FIXTURE_OTHER));
    await current; await flushRender();
    expect(activeTab()).toBe("journal.thread.prefix.tab.all");
    expect(rowText()).toContain("다른 가상 Project");
  });
});
