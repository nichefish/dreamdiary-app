/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { AuthExpiredError } from "@/shared/utils/authError";
import { swalFire } from "@/shared/utils/swal";
import { useJournalCategoryMapStore, CATEGORY_MAP_URL_ENTRY_DREAM } from "../../stores/journalCategoryMaps";
import JournalDayViewToolbar from "./JournalDayViewToolbar.vue";

vi.mock("axios", () => ({default: {get: vi.fn()}}));
vi.mock("vue-router", () => ({useRoute: () => ({query: {}}), useRouter: () => ({})}));
vi.mock("@/features/journal/stores/journal", () => ({useJournalStore: () => ({yy: 2030, mnth: 1})}));
vi.mock("@/features/journal/stores/journalAside", () => ({useJournalAsideStore: () => ({})}));
vi.mock("@/features/journal/stores/journalModal", async () => {
  const {syncCategoryMaps} = await import("../../stores/journalCategoryMaps");
  return {syncCategoryMaps, useJournalModalStore: () => ({})};
});
vi.mock("@/shared/auth/popupAuth", () => ({assertAuthenticatedBeforePopup: vi.fn()}));
vi.mock("@/shared/auth/sessionPing", () => ({assertAuthenticatedBeforeModal: vi.fn()}));
vi.mock("@/shared/utils/swal", () => ({swalFire: vi.fn(), swalRequestError: vi.fn()}));
vi.mock("@/shared/i18n/stores/locale", () => ({useLocaleStore: () => ({t: (key: string) => key})}));

const FIXTURE_MAP = {FIXTURE_TAG: ["FIXTURE_CATEGORY"]};
const ok = {data: {rslt: true, rsltMap: FIXTURE_MAP}};

describe("저널 툴바 수동 태그 동기화", () => {
  let host: HTMLDivElement;
  let app: App;
  let store: ReturnType<typeof useJournalCategoryMapStore>;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pinia = createPinia();
    store = useJournalCategoryMapStore(pinia);
    host = document.createElement("div");
    app = createApp(JournalDayViewToolbar).use(pinia);
    app.component("RouterLink", {render: () => null});
    app.mount(host);
  });
  afterEach(() => { app.unmount(); vi.restoreAllMocks(); });
  async function clickSync() {
    host.querySelector<HTMLButtonElement>('button[title="journal.day.toolbar.tag-category-sync.tooltip"]')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  it.each([
    ["partial", "warning", "journal.day.toolbar.tag-category-sync.partial"],
    ["failed", "error", "journal.day.toolbar.tag-category-sync.failed"],
    ["success", "success", "common.result.processed"],
  ])("동기화 결과 %s만 알리고 마지막 추천을 유지한다", async (status, icon, text) => {
    vi.mocked(axios.get).mockResolvedValue(ok);
    await store.preloadAll();
    vi.mocked(axios.get).mockImplementation((url) => Promise.resolve(
      status === "failed" || (status === "partial" && url === CATEGORY_MAP_URL_ENTRY_DREAM)
        ? {data: {rslt: false}} : ok,
    ));
    await clickSync();
    expect(swalFire).toHaveBeenCalledTimes(1);
    expect(swalFire).toHaveBeenCalledWith({icon, text});
    expect(store.entryDreamCategoryMap).toEqual(FIXTURE_MAP);
    expect(axios.get).toHaveBeenCalledTimes(8);
  });
  it("전역 세션 만료 시 별도 동기화 알림을 추가하지 않는다", async () => {
    vi.mocked(axios.get).mockRejectedValue(new AuthExpiredError());
    await clickSync();
    expect(swalFire).not.toHaveBeenCalled();
  });
});
