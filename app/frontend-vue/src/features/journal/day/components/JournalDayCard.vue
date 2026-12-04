<template>
  <!--begin::저널 일자 카드-->
  <div class="journal-day" :id="'journal-day-' + day.stdrdDt" :data-stdrd-dt="day.stdrdDt">

    <!--begin::헤더-->
    <div class="journal-day-header" :data-date="day.stdrdDt">
      <div class="col-12 col-md-1 d-flex flex-wrap align-items-center fs-5 fw-bold">
        <div :class="{ 'text-danger': isDayOff }" style="column-gap: .25rem">
          <i class="bi bi-calendar3 fs-6 me-1" :class="{ 'text-danger': isDayOff }"></i>
          <!--begin::날짜 (클릭 → 상세 모달)-->
          <span
            v-if="day.id"
            class="cursor-pointer opacity-hover text-decoration-underline"
            @click="openDetail"
          >{{ day.stdrdDt }}</span>
          <span v-else>{{ day.stdrdDt }}</span>
          <!--end::날짜-->
          <span class="fs-8" :class="isDayOff ? 'text-danger' : 'text-gray-600'">({{ getWeekDayStr(day.stdrdDt, t) }})</span>
          <span v-if="day.journalDatePrecision === 'APPROXIMATE'" class="badge badge-light-primary ms-2">{{ t("journal.date-precision.approximate") }}</span>
          <span v-if="day.journalDatePrecision === 'UNKNOWN'" class="badge badge-light-primary ms-2">{{ t("journal.date-precision.unknown") }}</span>
          <span class="fs-7 ms-4 text-muted" v-html="day.weather"></span>
          <div v-if="day.holydayNm" class="w-100 ps-5 fs-6 fw-normal text-truncate">{{ day.holydayNm }}</div>
          <JournalDayVacationIndicator
            :status="day.vacationDayStatus"
            :reason-list="day.vacationReasonList"
            class="w-100 ps-5 mt-1"
          />
        </div>
      </div>
      <div class="col-3 d-none d-md-flex align-items-center gap-2">
        <!--begin::챕터 등록 / 일기 완결 배지 (같은 슬롯, 세로 가운데는 부모 align-items-center)-->
        <button
          v-if="showDiaries && diaryWritable"
          type="button"
          class="btn btn-sm btn-light-primary btn-outlined ps-4 pe-3 py-2 cursor-pointer"
          @click="openChapterRegist"
        >
          <i class="bi bi-list-columns-reverse fs-4 pe-1"></i>
          {{ t('journal.chapter.reg') }}
        </button>
        <span
          v-else-if="isDiaryResolved"
          class="badge badge-light-success"
        >{{ t("journal.day.diary-resolved.badge") }}</span>
        <!--end::챕터 등록 / 일기 완결 배지-->
        <!--begin::꿈 등록 / 꿈 완결 배지 (같은 슬롯)-->
        <button
          v-if="showDreams && dreamWritable"
          type="button"
          class="btn btn-sm btn-light-primary btn-outlined ps-4 pe-3 py-2 cursor-pointer"
          @click="openDreamRegist()"
        >
          <i class="bi bi-moon-stars fs-4 pe-1"></i>
          {{ t('journal.dream.reg') }}
        </button>
        <span
          v-else-if="isDreamResolved"
          class="badge badge-light-info"
        >{{ t("journal.day.dream-resolved.badge") }}</span>
        <!--end::꿈 등록 / 꿈 완결 배지-->
        <!--begin::컨텍스트 메뉴 (⋯)-->
        <div v-if="day.id" class="me-0 d-flex align-items-center">
          <button
            type="button"
            class="btn btn-sm btn-icon btn-bg-light btn-active-color-primary"
            data-kt-menu-trigger="click"
            data-kt-menu-placement="bottom-end"
            :title="t('common.menu')"
          >
            <i class="ki-solid ki-dots-horizontal fs-2x"></i>
          </button>
          <div class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-3" data-kt-menu="true">
            <div class="menu-item px-3">
              <div class="menu-content text-muted pb-2 px-3 fs-7 text-uppercase">{{ t('journal.day.label') }}</div>
            </div>
            <!--begin::주간 뷰로 이동 (월간 등; 주간 화면에서는 미표시)-->
            <div v-if="showGotoWeeklyMenu" class="menu-item px-3 my-1">
              <div class="menu-link flex-stack px-3" @click="gotoWeekly">
                {{ t('common.go-to-weekly-view') }}
                <i class="bi bi-calendar-week fs-8"></i>
              </div>
            </div>
            <!--end::주간 뷰로 이동-->
            <!--begin::새 창으로 열기 (일자 뷰)-->
            <div class="menu-item px-3 my-1">
              <div class="menu-link flex-stack px-3" @click="openDayView">
                {{ t('journal.day.open-daily-window') }}
                <i class="bi bi-box-arrow-up-right fs-8"></i>
              </div>
            </div>
            <!--end::새 창으로 열기 (일자 뷰)-->
            <div class="separator my-2"></div>
            <!--begin::수정-->
            <div class="menu-item px-3 my-1">
              <div class="menu-link flex-stack px-3" @click="openRegist">
                {{ t('common.edit') }}
                <i class="bi bi-pencil-square fs-8"></i>
              </div>
            </div>
            <!--end::수정-->
            <!--begin::상태 서브메뉴-->
            <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="right-end">
              <a href="#" class="menu-link px-3" @click.prevent>
                <span class="menu-title">{{ t('common.status') }}</span>
                <span class="menu-arrow"></span>
              </a>
              <div class="menu-sub menu-sub-dropdown w-175px py-4">
                <div class="menu-item px-3">
                  <div class="menu-content px-3">
                    <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                      <input class="form-check-input w-30px h-20px cursor-pointer" type="checkbox" :checked="hasState('IMPRTC')" />
                      <span class="form-check-label text-muted fs-7">{{ t('state.important') }}</span>
                    </label>
                  </div>
                </div>
                <div class="menu-item px-3">
                  <div class="menu-content px-3">
                    <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                      <input class="form-check-input w-30px h-20px cursor-pointer" type="checkbox" :checked="isDiaryResolved" @click.prevent="toggleDiaryResolved" />
                      <span class="form-check-label text-muted fs-7">{{ t('journal.day.state.diary-resolved') }}</span>
                    </label>
                  </div>
                </div>
                <div class="menu-item px-3">
                  <div class="menu-content px-3">
                    <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                      <input class="form-check-input w-30px h-20px cursor-pointer" type="checkbox" :checked="isDreamResolved" @click.prevent="toggleDreamResolved" />
                      <span class="form-check-label text-muted fs-7">{{ t('journal.day.state.dream-resolved') }}</span>
                    </label>
                  </div>
                </div>
                <div class="menu-item px-3">
                  <div class="menu-content px-3">
                    <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                      <input class="form-check-input w-30px h-20px cursor-pointer" type="checkbox" :checked="hasState('COLLAPSED')" @click.prevent="toggleCollapsed" />
                      <span class="form-check-label text-muted fs-7">{{ t('journal.day.state.collapsed') }}</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
            <!--end::상태 서브메뉴-->
            <div class="separator my-2"></div>
            <!--begin::삭제-->
            <div class="menu-item px-3 my-1">
              <div class="menu-link flex-stack px-3 text-danger" @click="deleteDay">
                {{ t('common.delete') }}
                <i class="bi bi-trash text-danger p-0 fs-8"></i>
              </div>
            </div>
            <!--end::삭제-->
          </div>
        </div>
        <!--end::컨텍스트 메뉴-->
        <!--begin::메타 메뉴 버튼-->
        <div v-if="hasMeta" class="dropup me-0 d-flex align-items-center">
          <button
            type="button"
            class="btn btn-sm btn-icon btn-bg-light btn-active-color-primary"
            data-bs-toggle="dropdown"
            data-bs-auto-close="true"
            :title="t('common.meta')"
          >
            <i class="bi bi-bar-chart"></i>
          </button>
          <ul class="dropdown-menu dropdown-menu-end shadow py-2" style="width: max-content; min-width: 0;">
            <li
              v-for="meta in metaList"
              :key="'meta-menu-' + meta.metaId"
            >
              <button
                type="button"
                class="dropdown-item"
                @click="openMetaModal(meta.metaId, meta.name)"
              >
                <span v-if="meta.ctgr" class="text-noti pe-1">[{{ meta.ctgr }}]</span>
                <span>{{ meta.name }}</span>
                <span class="text-dialog ms-1">: {{ meta.value }}{{ meta.unit }}</span>
              </button>
            </li>
          </ul>
        </div>
        <!--end::메타 메뉴 버튼-->
      </div>
    </div>
    <!--end::헤더-->
    <span v-if="blockedDailyDate === day.stdrdDt" class="fs-8 fw-normal" role="status">
      {{ t("journal.day.popup-blocked") }}
      <a :href="blockedDailyHref" data-daily-popup-fallback>{{ t("journal.day.open-current-tab") }}</a>
    </span>

    <!--begin::태그 행-->
    <div v-if="hasVisibleTags" class="row">
      <div class="col-1 d-none d-md-flex"></div>
      <div class="col">
        <div class="ms-5 mt-3">
          <i class="bi bi-tag"></i>
          <TagChip
            v-for="tag in tagList"
            :key="tag.tagId + ':' + tag.name"
            :name="tag.name"
            :ctgr="tag.ctgr"
            clickable
            @click="openTagContextMenu($event, tag)"
          />
        </div>
      </div>
    </div>
    <!--end::태그 행-->

    <!--begin::본문-->
    <div class="journal-day-content row py-3 p-5">
      <!--begin::일기 챕터 목록-->
      <template v-if="showDiaries">
        <div v-if="hiddenChapterPrefixList.length > 0" class="d-flex align-items-center mb-3">
          <div class="d-flex flex-wrap align-items-center gap-2 ps-1 ps-md-5">
            <span class="badge badge-light-warning text-warning fw-semibold">{{ t("journal.day.list.chapter-filter") }}</span>
            <span class="text-muted fs-7">{{ t('journal.day.list.hidden-chapter-ctgr') }}</span>
            <span
              v-for="prefix in hiddenChapterPrefixList"
              :key="prefix.prefixId"
              class="badge badge-light-secondary"
              :class="prefix.prefixTextClass" :style="{ color: 'var(--bs-gray-600)' }"
            >{{ prefix.prefixName }}</span>
          </div>
        </div>
        <JournalChapterItem
          v-for="chapter in journalChapterList"
          :key="'chapter-' + chapter.id"
          :chapter="chapter"
        />
      </template>
      <!--end::일기 챕터 목록-->

      <!--begin::꿈 목록 (가상 섹션: 내 꿈 + 꿈꾼 이름별)-->
      <template v-if="showDreams && hasDream">
        <JournalDreamVirtualSection
          v-for="(section, sectionIndex) in dreamSections"
          :key="'dream-section-' + section.sectionKey"
          :section="section"
          :collapsed="isDreamSectionCollapsed(section.sectionKey)"
          :show-actions="true"
          :show-copy-export="sectionIndex === 0"
          @open-regist="openDreamRegist"
          @copy-section="copyDreamSection"
          @export-day="exportDreams"
          @toggle-collapse="toggleDreamSection(section.sectionKey)"
        />
      </template>
      <template v-else-if="hasDream">
        <div class="d-flex align-items-center mt-2">
          <div class="col ps-1 ps-md-5">
            <span class="badge badge-light-secondary text-muted fw-normal">
              <i class="bi bi-moon-stars me-1"></i>
              {{ t('journal.day.list.dreams-hidden') }}
            </span>
          </div>
        </div>
      </template>
      <!--end::꿈 목록-->
    </div>
    <!--end::본문-->

  </div>
  <!--end::저널 일자 카드-->
</template>

<script setup lang="ts">
import { swalConfirm, swalAlert, swalRequestError, swalFire, swalAjaxResult } from "@/shared/utils/swal";
import { ref, computed, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import axios from "axios";
import type { JournalDayDto } from "@/features/journal/stores/journal";
import { getWeekDayStr } from "@/features/journal/utils/journalDate";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import { useJournalStore } from "@/features/journal/stores/journal";
import { refreshJournalDaysForRoute } from "@/features/journal/utils/journalDayRefresh";
import { useJournalTagMenu } from "@/features/journal/shared/composables/useJournalTagMenu";
import JournalChapterItem from "../../chapter/components/JournalChapterItem.vue";
import JournalDreamVirtualSection from "../../dream/components/JournalDreamVirtualSection.vue";
import { hasDreamSections } from "@/features/journal/utils/journalDream";
import type { JournalEntryDto } from "@/features/journal/stores/journal";
import { useJournalDailyPopup } from "@/features/journal/utils/useJournalDailyPopup";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import TagChip from "@/shared/ui/tag/TagChip.vue";
import { htmlToPlainText } from "@/shared/utils/htmlToPlainText";
import { isJournalDayOff } from "@/features/journal/utils/journalVacation";
import JournalDayVacationIndicator from "./JournalDayVacationIndicator.vue";
import {
  provideJournalDayResolved,
  isResolvedYn,
} from "@/features/journal/utils/journalDayResolved";

const props = defineProps<{
  day: JournalDayDto;
  showDiaries?: boolean;
  showDreams?: boolean;
}>();

provideJournalDayResolved(() => props.day);

const diaryWritable = computed(() => !isResolvedYn(props.day.diaryResolvedYn));
const dreamWritable = computed(() => !isResolvedYn(props.day.dreamResolvedYn));
const isDiaryResolved = computed(() => isResolvedYn(props.day.diaryResolvedYn));
const isDreamResolved = computed(() => isResolvedYn(props.day.dreamResolvedYn));
const isDayOff = computed(() => isJournalDayOff(props.day));

const route = useRoute();
const router = useRouter();
const modalStore = useJournalModalStore();
const journalStore = useJournalStore();
const { openJournalTagMenu } = useJournalTagMenu();
const { t } = useLocaleStore();

const tagList = computed(() => props.day.tag?.list ?? []);
const metaList = computed(() => props.day.meta?.list ?? []);
const journalChapterList = computed(() => props.day.journalChapterList ?? []);
const journalDreamSectionList = computed(() => props.day.journalDreamSectionList ?? []);
const hiddenChapterPrefixList = computed(() => props.day.hiddenChapterPrefixList ?? []);

const hasVisibleTags = computed(() => tagList.value.length > 0);
const hasMeta = computed(() => metaList.value.length > 0);
const hasDream = computed(() =>
  props.day.hasDream === true || hasDreamSections(journalDreamSectionList.value),
);

const dreamSections = computed(() => journalDreamSectionList.value);

/** 월간·캘린더 등에서만 표시. 주간 화면(`journal-weekly`)에서는 이미 주간 뷰이므로 숨긴다. */
const showGotoWeeklyMenu = computed(() => route.name !== "journal-weekly");

/** 일자 상태 보유 여부 확인 */
function hasState(stateKey: string): boolean {
  return (props.day.state?.list ?? []).some((s: { stateKey?: string }) => s.stateKey === stateKey);
}

/** 주간 뷰로 이동 */
function gotoWeekly(): void {
  void router.push({ name: "journal-weekly", query: { stdrdDt: props.day.stdrdDt } });
}

/** 일자 뷰(daily) 새 창으로 열기 — features 지정으로 탭이 아닌 새 창 강제 */
const { blockedDailyDate, blockedDailyHref, openDailyView } = useJournalDailyPopup();
function openDayView(): void {
  openDailyView(props.day.stdrdDt);
}

/** fetchDays 완료 후 해당 일자로 스크롤 */
function scrollAfterFetch(): void {
  const dt = props.day.stdrdDt;
  if (!dt) return;
  const afterFetch = () => {
    void nextTick(() => {
      const el = document.getElementById(`journal-day-${dt}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  void refreshJournalDaysForRoute(journalStore, route, dt).then(afterFetch);
}

/** 접힘 상태 토글 (서버 반영 후 목록 갱신) */
async function toggleCollapsed(): Promise<void> {
  if (!props.day.id) return;
  try {
    await axios.post("/api/states", {
      id: props.day.id,
      contentType: "JOURNAL_DAY",
      stateKey: "COLLAPSED",
    });
    scrollAfterFetch();
  } catch {
    console.error("[JournalDayCard] toggleCollapsed 실패");
  }
}

/** 일기 축 완결 토글 (POST /api/journal/day/{id}/resolved) */
async function toggleDiaryResolved(): Promise<void> {
  if (!props.day.id) return;
  const nextYn = isDiaryResolved.value ? "N" : "Y";
  try {
    await axios.post(`/api/journal/day/${props.day.id}/resolved`, null, {
      params: { diaryResolvedYn: nextYn },
    });
    scrollAfterFetch();
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}

/** 꿈 축 완결 토글 (POST /api/journal/day/{id}/resolved) */
async function toggleDreamResolved(): Promise<void> {
  if (!props.day.id) return;
  const nextYn = isDreamResolved.value ? "N" : "Y";
  try {
    await axios.post(`/api/journal/day/${props.day.id}/resolved`, null, {
      params: { dreamResolvedYn: nextYn },
    });
    scrollAfterFetch();
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}

/** 일자 삭제 */
async function deleteDay(): Promise<void> {
  if (!props.day.id) return;
  if (isDiaryResolved.value || isDreamResolved.value) {
    void swalAlert(t("journal.day.resolved-delete-locked"));
    return;
  }
  if (!await swalConfirm(t("common.confirm.del"), { action: "delete" })) return;
  try {
    const res = await axios.delete(`/api/journal/day/${props.day.id}`);
    if (res.data?.rslt) {
      await swalAjaxResult({
        rslt: true,
        message: res.data?.message,
        successFallback: t("common.result.deleted"),
      });
      scrollAfterFetch();
    } else {
      void swalAjaxResult({
        rslt: false,
        message: res.data?.message,
        failureFallback: t("journal.day.delete.failure"),
      });
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}

/** 상세 모달 열기 */
function openDetail() {
  if (props.day.id) void modalStore.openDayDetail(props.day.id);
}

/** 수정 모달 열기 */
function openRegist() {
  modalStore.openDayRegist({
    id: props.day.id,
    journalDate: props.day.journalDate ?? props.day.stdrdDt,
    journalDatePrecision: props.day.journalDatePrecision,
    weather: props.day.weather,
  });
}


/** 챕터 등록 모달 열기 */
function openChapterRegist() {
  if (!props.day.id) return;
  modalStore.openChapterRegist({
    journalDayId: props.day.id,
    stdrdDt: props.day.stdrdDt,
  });
}

/** 꿈 가상 섹션별 접힘 (클라이언트 DOM만) */
const dreamSectionCollapsed = ref<Record<string, boolean>>({});

function isDreamSectionCollapsed(sectionKey: string): boolean {
  return dreamSectionCollapsed.value[sectionKey] === true;
}

function toggleDreamSection(sectionKey: string): void {
  dreamSectionCollapsed.value = {
    ...dreamSectionCollapsed.value,
    [sectionKey]: !isDreamSectionCollapsed(sectionKey),
  };
}

/** HTML을 일반 텍스트로 변환한다 (클립보드 복사용). */
/** 꿈 엔트리 목록을 클립보드에 복사한다. 레거시 형식: 날짜(요일)\n#순번\n본문 */
async function copyDreamSection(entries: JournalEntryDto[]): Promise<void> {
  const lines: string[] = [];
  const weekDay = getWeekDayStr(props.day.stdrdDt, t);
  const dateLine = weekDay
    ? `${props.day.stdrdDt} (${weekDay})`
    : (props.day.stdrdDt ?? "");
  if (dateLine) lines.push(dateLine);
  for (const entry of entries) {
    const sortNum = entry.sortOrder != null ? "#" + String(entry.sortOrder) : "";
    /* content = TinyMCE HTML 원문(마크다운 재처리 이전); markdownContent = MarkdownUtils 처리 후 HTML */
    const raw = htmlToPlainText(entry.content ?? entry.markdownContent ?? "");
    if (sortNum) lines.push(sortNum);
    if (raw) lines.push(raw);
    lines.push("");
  }
  const text = lines.join("\n").trim();
  try {
    await navigator.clipboard.writeText(text);
    void swalFire({ icon: "success", text: t("common.copy.success") });
  } catch (error: unknown) {
    console.error("[journal-dream-section] clipboard copy failed", error);
    void swalFire({ icon: "error", text: t("common.copy.failure") });
  }
}

/** 꿈 엔트리를 TXT로 내보낸다. */
function exportDreams(): void {
  if (!props.day.id) return;
  window.location.href = `/api/journal/entries/export?journalDayId=${props.day.id}&type=DREAM`;
}

/** 꿈 엔트리 등록 모달 열기 (가상 섹션별 꿈꾼 이름 초기값) */
function openDreamRegist(dreamerName = "") {
  if (!props.day.id) return;
  void modalStore.openDreamEntryRegist({
    journalDayId: props.day.id,
    stdrdDt: props.day.stdrdDt ?? "",
    dreamerName,
  });
}

/** 일자 태그 컨텍스트 메뉴 열기 */
function openTagContextMenu(event: MouseEvent, tag: { tagId: number | string; name: string; ctgr?: string }) {
  openJournalTagMenu(event, {
    tagId: tag.tagId,
    name: tag.name,
    ctgr: tag.ctgr ?? "",
    contentType: "JOURNAL_DAY",
  });
}

/** 메타 컨텐츠 목록 모달 열기 */
function openMetaModal(metaId?: number | string, metaName?: string): void {
  if (!metaId) return;
  void modalStore.openDayFilterModal({ type: "meta", id: metaId, name: metaName ?? "" });
}
</script>
