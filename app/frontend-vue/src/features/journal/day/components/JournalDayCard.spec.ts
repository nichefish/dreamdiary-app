/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import JournalDayCard from "./JournalDayCard.vue";

vi.mock("vue-router", () => ({ useRoute: () => ({ name: "journal-weekly" }), useRouter: () => ({}) }));
vi.mock("@/features/journal/stores/journal", () => ({ useJournalStore: () => ({}) }));
vi.mock("@/features/journal/stores/journalModal", () => ({ useJournalModalStore: () => ({}) }));
vi.mock("@/features/journal/shared/composables/useJournalTagMenu", () => ({ useJournalTagMenu: () => ({}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("../../chapter/components/JournalChapterItem.vue", () => ({ default: { template: "<div />" } }));
vi.mock("../../dream/components/JournalDreamVirtualSection.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/shared/ui/tag/TagChip.vue", () => ({ default: { template: "<div />" } }));

afterEach(() => { vi.restoreAllMocks(); });

it("DD-182 일자 카드에서 새 창이 차단되면 같은 탭 링크를 표시하고 성공하면 없앤다", async () => {
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(JournalDayCard, { day: { id: 1, stdrdDt: "2026-01-06" } });
  const open = vi.spyOn(window, "open").mockReturnValueOnce(null).mockReturnValueOnce({} as Window);
  app.mount(root);
  try {
    const trigger = Array.from(root.querySelectorAll<HTMLElement>(".menu-link")).find((el) => el.textContent?.includes("journal.day.open-daily-window"))!;
    trigger.click(); await nextTick();
    const link = root.querySelector<HTMLAnchorElement>("a[data-daily-popup-fallback]");
    expect(link?.getAttribute("href")).toContain("/journal/daily-popup?stdrdDt=2026-01-06");
    expect(link?.getAttribute("target")).toBeNull();
    trigger.click(); await nextTick();
    expect(root.querySelector("a[data-daily-popup-fallback]")).toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  } finally { app.unmount(); root.remove(); }
});
