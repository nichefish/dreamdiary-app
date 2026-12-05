import { computed, ref } from "vue";
import { joinAppBasePath } from "@/shared/utils/appPath";

function dailyViewHref(date: string): string {
  const query = new URLSearchParams({ stdrdDt: date });
  return joinAppBasePath(`/journal/daily-popup?${query.toString()}`);
}

export function useJournalDailyPopup() {
  const blockedDailyDate = ref<string | null>(null);
  const blockedDailyHref = computed(() => blockedDailyDate.value == null ? undefined : dailyViewHref(blockedDailyDate.value));

  function openDailyView(date: string | undefined): void {
    if (!date) return;
    const w = Math.min(1600, window.screen.availWidth);
    const h = Math.min(1080, window.screen.availHeight);
    const popup = window.open(dailyViewHref(date), "_blank", `width=${w},height=${h}`);
    blockedDailyDate.value = popup === null ? date : null;
  }

  function clearDailyFallback(): void { blockedDailyDate.value = null; }

  return { blockedDailyDate, blockedDailyHref, openDailyView, clearDailyFallback };
}
