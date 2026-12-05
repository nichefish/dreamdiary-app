<template>
  <div v-if="failed" class="alert alert-danger m-4" role="alert">
    {{ t("user.my.journal.load.failure") }}
    <button type="button" class="btn btn-sm btn-light ms-2" @click="resolveEntryView">
      {{ t("user.my.journal.load.retry") }}
    </button>
  </div>
  <div v-else class="d-flex justify-content-center align-items-center py-10 text-muted" role="status">
    <span class="spinner-border spinner-border-sm me-2"></span>
    {{ t("journal.day.home.resolving") }}
  </div>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { reportRuntimeError } from "@/shared/utils/appRuntimeStatus";
import {
  resolveJournalDefaultEntryRouteName,
  type JournalDefaultEntryView,
  useUserJournalSettingStore,
} from "@/features/user/stores/userJournalSetting";

const router = useRouter();
const settingStore = useUserJournalSettingStore();
const { t } = useLocaleStore();
const failed = ref(false);
let busy = false;
let disposed = false;
onBeforeUnmount(() => { disposed = true; });

/** 사용자 설정을 조회해 저널 일자 영역의 확정된 기본 보기로 이동한다. */
async function resolveEntryView(): Promise<void> {
  if (busy || disposed) return;
  busy = true;
  failed.value = false;
  try {
    let defaultEntryView: JournalDefaultEntryView;
    try {
      defaultEntryView = await settingStore.fetchSetting();
    } catch {
      if (!disposed) failed.value = true;
      return;
    }
    if (disposed) return;
    const routeName = resolveJournalDefaultEntryRouteName(defaultEntryView);
    console.info("[journal-day-home] default entry route resolved", { defaultEntryView, routeName });
    await router.replace({ name: routeName });
  } catch (error) {
    reportRuntimeError(error, "journal-day-home", "runtime.error.navigation");
  } finally {
    busy = false;
  }
}

onMounted(resolveEntryView);
</script>
