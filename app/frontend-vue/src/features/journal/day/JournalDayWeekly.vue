<template>
  <!--begin::저널 주간 페이지-->
  <div class="journal-day-weekly-page">
    <JournalDayViewToolbar />

    <!--begin::카드-->
    <div class="card post" style="margin-top: 0 !important;">
      <!--begin::태그 클라우드 헤더-->
      <div v-if="store.showTagCloud" class="card-header">
        <JournalTagCloudHeader />
      </div>
      <!--end::태그 클라우드 헤더-->
      <div class="card-body">
        <!--begin::로딩-->
        <div v-if="store.loading && store.dayList.length === 0" class="d-flex justify-content-center py-10">
          <span class="spinner-border text-primary" role="status"></span>
        </div>
        <!--end::로딩-->

        <!--begin::에러-->
        <div v-else-if="store.error" class="text-danger py-10 text-center">
          {{ store.error }}
        </div>
        <!--end::에러-->

        <!--begin::일자 목록-->
        <template v-else>
          <template v-if="store.dayList.length > 0">
            <JournalDayCard
              v-for="day in store.dayList"
              :key="day.id || day.stdrdDt"
              :day="day"
              :show-diaries="store.showDiaries"
              :show-dreams="store.showDreams"
            />
          </template>
          <div v-else class="d-flex-center py-10 text-muted">
            {{ t("journal.day.list.empty") }}
          </div>
        </template>
        <!--end::일자 목록-->
      </div>
    </div>
    <!--end::카드-->

  </div>
  <!--end::저널 주간 페이지-->
</template>

<script setup lang="ts">
import { onMounted, watch } from "vue";
import { useRoute } from "vue-router";
import { refreshJournalDaysForRoute } from "@/features/journal/utils/journalDayRefresh";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import JournalDayCard from "./components/JournalDayCard.vue";
import JournalDayViewToolbar from "./components/JournalDayViewToolbar.vue";
import JournalTagCloudHeader from "./components/JournalTagCloudHeader.vue";

const store = useJournalStore();
const modalStore = useJournalModalStore();
const { t } = useLocaleStore();
const route = useRoute();

function loadWeeklyView(): void {
/** 기간 없는 첫 진입은 목록 조회와 같은 연월 기준으로 주 시작일을 확정한다. */
  void refreshJournalDaysForRoute(store, route);
  if (store.showTagCloud) {
    void store.fetchTagCloud();
  }
}


onMounted(() => {
  /* 챕터 개인 Prefix를 화면 로드 시점에 미리 캐시해 모달 오픈 시 로딩 없이 사용한다. */
  void modalStore.prefetchChapterPrefixes();
});

watch(
  () => route.fullPath,
  () => {
    if (route.name === "journal-weekly") {
      loadWeeklyView();
    }
  },
  { immediate: true },
);
</script>
