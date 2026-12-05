<template>
  <!--begin::저널 일자 상세 모달-->
  <div ref="modalEl" class="modal fade" id="journal_day_detail_modal" tabindex="-1" aria-hidden="true">
    <div class="modal-dialog modal-xxl" style="--bs-modal-width: min(95vw, 1400px);">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title">{{ t("journal.day.detail.modal.title") }}</h5>
          <button type="button" class="btn-close" @click="close"></button>
        </div>
        <!--end::Modal Header-->

        <!--begin::Modal Body-->
        <div class="modal-body modal-mbl-body my-5">

          <!--begin::로딩-->
          <div v-if="modalStore.dayDetailLoading" class="d-flex justify-content-center py-10">
            <span class="spinner-border text-primary" role="status"></span>
          </div>
          <!--end::로딩-->

          <!--begin::내용-->
          <template v-else-if="day">
            <!--begin::날짜 헤더-->
            <div class="journal-day-header mb-4">
              <span class="fs-5 fw-bold" :class="{ 'text-danger': isDayOff }">
                <i class="bi bi-calendar3 fs-6 me-1"></i>
                {{ day.stdrdDt }}
                <span class="fs-8" :class="isDayOff ? 'text-danger' : 'text-gray-600'">
                  ({{ getWeekDayStr(day.stdrdDt, t) }})
                </span>
                <span v-if="day.journalDatePrecision === 'APPROXIMATE'" class="badge badge-light-primary ms-2">{{ t("journal.date-precision.approximate") }}</span>
                <span v-if="day.journalDatePrecision === 'UNKNOWN'" class="badge badge-light-primary ms-2">{{ t("journal.date-precision.unknown") }}</span>
                <span v-if="isDiaryResolved" class="badge badge-light-success ms-2">{{ t("journal.day.diary-resolved.badge") }}</span>
                <span v-if="isDreamResolved" class="badge badge-light-info ms-2">{{ t("journal.day.dream-resolved.badge") }}</span>
                <span class="fs-7 ms-4 text-muted" v-html="day.weather"></span>
              </span>
              <span v-if="day.holydayNm" class="ms-3 fs-6 fw-normal text-muted">{{ day.holydayNm }}</span>
              <JournalDayVacationIndicator
                :status="day.vacationDayStatus"
                :reason-list="day.vacationReasonList"
                class="ms-3"
              />
            </div>
            <!--end::날짜 헤더-->

            <!--begin::태그-->
            <div v-if="tagList.length > 0" class="mb-3 ms-2">
              <i class="bi bi-tag"></i>
              <TagChip
                v-for="tag in tagList"
                :key="tag.tagId + ':' + tag.name"
                :name="tag.name"
                :ctgr="tag.ctgr"
              />
            </div>
            <!--end::태그-->

            <!--begin::챕터 목록-->
            <div class="journal-day-content row p-3">
              <template v-if="journalChapterList.length > 0">
                <JournalChapterItem
                  v-for="chapter in journalChapterList"
                  :key="'dtl-chapter-' + chapter.id"
                  :chapter="chapter"
                  entry-dom-id-prefix="journal-day-dtl-entry-"
                />
              </template>
              <!--begin::꿈 목록 (API journalDreamSectionList)-->
              <JournalDreamVirtualSection
                v-for="section in journalDreamSectionList"
                :key="'dtl-dream-section-' + section.sectionKey"
                :section="section"
                :collapsed="false"
                :show-actions="false"
                entry-dom-id-prefix="journal-day-dtl-entry-"
              />
              <!--end::꿈 목록-->
              <div v-if="journalChapterList.length === 0 && journalDreamSectionList.length === 0"
                   class="text-muted py-5 text-center">
                {{ t("common.content.empty") }}
              </div>
            </div>
            <!--end::챕터 목록-->
          </template>
          <!--end::내용-->

          <div v-else class="text-muted py-10 text-center">{{ t("common.data.load-failure") }}</div>
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end">
            <button type="button" class="btn btn-sm btn-light" @click="close">{{ t("common.close") }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::저널 일자 상세 모달-->
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from "vue";
import { Modal } from "bootstrap";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import TagChip from "@/shared/ui/tag/TagChip.vue";
import { getWeekDayStr } from "@/features/journal/utils/journalDate";
import JournalChapterItem from "../../chapter/components/JournalChapterItem.vue";
import JournalDreamVirtualSection from "../../dream/components/JournalDreamVirtualSection.vue";
import JournalDayVacationIndicator from "../components/JournalDayVacationIndicator.vue";
import { isJournalDayOff } from "@/features/journal/utils/journalVacation";
import {
  provideJournalDayResolved,
  isResolvedYn,
} from "@/features/journal/utils/journalDayResolved";

const modalStore = useJournalModalStore();
const { t } = useLocaleStore();

const modalEl = ref<HTMLElement | null>(null);
let bsModal: InstanceType<typeof Modal> | null = null;

const day = computed(() => modalStore.dayDetailData);
provideJournalDayResolved(day);
const isDiaryResolved = computed(() => isResolvedYn(day.value?.diaryResolvedYn));
const isDreamResolved = computed(() => isResolvedYn(day.value?.dreamResolvedYn));
const isDayOff = computed(() => day.value ? isJournalDayOff(day.value) : false);
const tagList = computed(() => day.value?.tag?.list ?? []);
const journalChapterList = computed(() => day.value?.journalChapterList ?? []);
const journalDreamSectionList = computed(() => day.value?.journalDreamSectionList ?? []);

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value);
    modalEl.value.addEventListener("hide.bs.modal", () => {
      if (modalStore.dayDetailOpen) modalStore.closeDayDetail();
    });
    /** Bootstrap은 전환 중 show/hide 요청을 무시하므로 완료 시 현재 상태를 적용한다. */
    modalEl.value.addEventListener("shown.bs.modal", () => {
      if (!modalStore.dayDetailOpen) bsModal?.hide();
    });
    modalEl.value.addEventListener("hidden.bs.modal", () => {
      if (modalStore.dayDetailOpen) bsModal?.show();
    });
  }
});

watch(
  () => modalStore.dayDetailOpen,
  (isOpen) => {
    if (isOpen) bsModal?.show();
    else bsModal?.hide();
  }
);

function close() {
  modalStore.closeDayDetail();
}
</script>
