<template>
  <!--begin::저널 사이드 패널 (년월 이동 + 필터)-->
  <div class="journal-aside card card-reset card-p-0 p-5" style="width:280px; min-width:280px; max-width:280px;">
    <div class="d-flex justify-content-end mb-2">
      <button
        type="button"
        class="btn btn-sm btn-icon btn-light"
        :title="t('journal.aside.close.tooltip')"
        @click="asideStore.hide()"
      >
        <i class="bi bi-x-lg"></i>
      </button>
    </div>

    <!--begin::필터 카드 헤더 (레거시 journal_aside_header)-->
    <div id="journal_aside_header" class="card-header min-h-auto mb-5 px-0 border-0">
      <h3 class="card-title text-gray-900 fw-bold fs-3 mb-0">
        <i class="bi bi-filter fs-2 me-1"></i> {{ t("journal.aside.title.filter") }}
      </h3>
      <div class="card-toolbar">
        <button
          type="button"
          class="btn btn-sm btn-icon btn-color-gray-500 btn-light"
          :title="t('journal.aside.sort.tooltip.short')"
          @click="store.toggleSort()"
        >
          <i :class="sortIconClass" id="sortIcon" class="fs-2 pe-0"></i>
        </button>
      </div>
    </div>
    <!--end::필터 카드 헤더-->

    <!--begin::내비게이션 (월간/주간 분기)-->
    <div class="card-body p-0 d-flex flex-column gap-3">
      <!--begin::연도 선택 (공통)-->
      <select
        class="form-select form-select-sm"
        :value="asideStore.calendarYy"
        @change="onYyChange"
      >
        <option v-for="y in yyOptions" :key="y" :value="y">{{ y }}</option>
      </select>
      <!--end::연도 선택-->

      <!--begin::일간 미니 달력 (DAILY)-->
      <template v-if="store.viewType === 'DAILY'">
        <!--begin::월 이동 컨트롤 (월 라벨 클릭 → 네이티브 날짜 선택기, 주간 범위 라벨과 동일 패턴)-->
        <div class="d-flex align-items-center justify-content-between position-relative">
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(-1)">
            <i class="bi bi-chevron-left"></i>
          </button>
          <span
            class="fw-bold fs-6 text-hover-primary cursor-pointer"
            :title="t('journal.aside.date-select.tooltip')"
            @click="openDayMonthPicker"
          >{{ asideStore.calendarMnth }}{{ t("date.suffix.after-month-number") }}</span>
          <input
            ref="dayPickerRef"
            type="date"
            :value="dailySelectedDate || defaultMonthDate"
            style="position:absolute; opacity:0; width:0; height:0; pointer-events:none;"
            tabindex="-1"
            @change="onDayPickerChange"
          />
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(1)">
            <i class="bi bi-chevron-right"></i>
          </button>
        </div>
        <!--end::월 이동 컨트롤-->

        <!--begin::미니 달력 그리드-->
        <JournalAsideMiniCalendar
          :year="asideStore.calendarYy"
          :month="asideStore.calendarMnth"
          :selected-date="dailySelectedDate"
          :holidays="miniCalHolidays"
          @select="onMiniCalendarSelect"
        />
        <!--end::미니 달력 그리드-->
      </template>
      <!--end::일간 미니 달력-->

      <!--begin::월간 날짜 달력과 월 제목 드롭다운 (LIST)-->
      <template v-else-if="store.viewType === 'LIST'">
        <div class="d-flex align-items-center justify-content-between position-relative dropdown">
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(-1)">
            <i class="bi bi-chevron-left"></i>
          </button>
          <button
            ref="monthlyMonthTrigger"
            type="button"
            class="btn btn-sm px-0 fw-bold fs-6 text-hover-primary"
            data-bs-toggle="dropdown"
            data-bs-display="static"
            aria-expanded="false"
            aria-controls="journal-aside-month-options"
            :title="t('journal.aside.month-select.tooltip')"
          >
            {{ asideStore.calendarMnth }}{{ t("date.suffix.after-month-number") }}
            <i class="bi bi-chevron-down fs-9 ms-1 p-0"></i>
          </button>
          <div
            id="journal-aside-month-options"
            class="dropdown-menu shadow p-2"
            style="top:100%; left:0; right:0; min-width:0;"
          >
            <div class="d-grid gap-1" style="grid-template-columns: repeat(3, 1fr);">
              <button
                v-for="m in 12"
                :key="m"
                type="button"
                :value="m"
                :class="['dropdown-item rounded text-center px-2 py-2 fs-7', m === asideStore.calendarMnth ? 'active bg-primary text-white' : '']"
                :aria-pressed="m === asideStore.calendarMnth"
                @click="gotoYyMnth(asideStore.calendarYy, m)"
              >{{ m }}{{ t("date.suffix.after-month-number") }}</button>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(1)">
            <i class="bi bi-chevron-right"></i>
          </button>
        </div>
        <JournalAsideMiniCalendar
          :year="asideStore.calendarYy"
          :month="asideStore.calendarMnth"
          :selected-date="monthlySelectedDate"
          :holidays="miniCalHolidays"
          :disabled="store.loading"
          :aria-busy="store.loading"
          @select="onMonthlyMiniCalendarSelect"
        />
      </template>
      <!--end::월간 날짜 달력-->

      <!--begin::월 내비게이션 (CAL/META)-->
      <template v-else-if="store.viewType !== 'WEEKLY'">
        <!--begin::월 이동 컨트롤 (월 라벨 클릭 → 네이티브 날짜 선택기, 주간 범위 라벨과 동일 패턴)-->
        <div class="d-flex align-items-center justify-content-between position-relative">
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(-1)">
            <i class="bi bi-chevron-left"></i>
          </button>
          <span
            class="fw-bold fs-6 text-hover-primary cursor-pointer"
            :title="t('journal.aside.date-select.tooltip')"
            @click="openMonthPicker"
          >{{ asideStore.calendarMnth }}{{ t("date.suffix.after-month-number") }}</span>
          <input
            ref="monthPickerRef"
            type="date"
            :value="defaultMonthDate"
            style="position:absolute; opacity:0; width:0; height:0; pointer-events:none;"
            tabindex="-1"
            @change="onMonthPickerChange"
          />
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateMonth(1)">
            <i class="bi bi-chevron-right"></i>
          </button>
        </div>
        <!--end::월 이동 컨트롤-->

        <!--begin::월 그리드-->
        <div class="d-grid gap-1" style="grid-template-columns: repeat(3, 1fr);">
          <button
            v-for="m in 12"
            :key="m"
            type="button"
            :class="['btn btn-sm', m === asideStore.calendarMnth ? 'btn-primary' : 'btn-light']"
            @click="gotoYyMnth(asideStore.calendarYy, m)"
          >
            {{ m }}{{ t("date.suffix.after-month-number") }}
          </button>
        </div>
        <!--end::월 그리드-->
      </template>
      <!--end::월 내비게이션-->

      <!--begin::주 내비게이션 (WEEKLY)-->
      <template v-else>
        <!--begin::주간 범위 + 이동-->
        <div class="d-flex align-items-center justify-content-between position-relative">
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateWeek(-1)">
            <i class="bi bi-chevron-left"></i>
          </button>
          <span
            class="fw-bold fs-7 text-center text-hover-primary cursor-pointer"
            :title="t('journal.aside.date-select.tooltip')"
            @click="openWeekPicker"
          >{{ weekRangeLabel }}</span>
          <input
            ref="weekPickerRef"
            type="date"
            :value="store.weekStartDt || ''"
            style="position:absolute; opacity:0; width:0; height:0; pointer-events:none;"
            tabindex="-1"
            @change="onWeekPickerChange"
          />
          <button type="button" class="btn btn-sm btn-icon btn-light" @click="navigateWeek(1)">
            <i class="bi bi-chevron-right"></i>
          </button>
        </div>
        <!--end::주간 범위-->

        <!--begin::미니 달력 (주 범위 하이라이트 — 월~토 한 줄 + 다음 줄 일요일)-->
        <JournalAsideMiniCalendar
          :year="asideStore.calendarYy"
          :month="asideStore.calendarMnth"
          :selected-date="selectedDt"
          :week-start="store.weekStartDt || ''"
          :holidays="miniCalHolidays"
          @select="onWeekMiniCalendarSelect"
        />
        <!--end::미니 달력-->
      </template>
      <!--end::주 내비게이션-->

      <!--begin::TODAY 버튼-->
      <button type="button" class="btn btn-sm btn-light-primary w-100" @click="gotoToday">
        {{ t("journal.aside.today") }}
      </button>
      <!--end::TODAY 버튼-->

      <!--begin::Pinpoint (현재 년월 고정 → 되돌리기)-->
      <div>
        <div class="text-gray-900 fs-6 fw-bold d-inline-block mb-2">{{ t("journal.aside.pinpoint") }}</div>
        <div class="d-flex align-items-center justify-content-between px-1 mb-2 gap-1">
          <button
            type="button"
            class="btn btn-sm btn-outline btn-light-primary px-2 pt-1"
            :title="t('journal.aside.pin.tooltip.short')"
            @click="pinpoint"
          >
            <i class="bi bi-bookmarks pe-0"></i>
          </button>
          <span class="mx-1">|</span>
          <span class="px-1 text-center">
            <span class="fs-6 text-muted">{{ asideStore.pinnedLabel || '----' }}</span>
            <i class="bi bi-pin-map fs-7 ms-1 text-muted"></i>
          </span>
          <span class="mx-1">|</span>
          <button
            type="button"
            class="btn btn-sm btn-outline btn-light-primary px-2 pt-1"
            :title="t('journal.aside.turnback.tooltip.short')"
            :disabled="asideStore.pinnedYy == null"
            @click="turnback"
          >
            <i class="bi bi-reply-all pe-0"></i>
          </button>
        </div>
      </div>
      <!--end::Pinpoint-->

      <div class="separator"></div>

      <!--begin::표시 필터 접이 토글 (기본 접힘 — 필터가 TODO 카드를 짓누르지 않도록)-->
      <button
        type="button"
        class="btn btn-sm btn-light w-100 d-flex align-items-center justify-content-between"
        :aria-expanded="filterExpanded"
        @click="filterExpanded = !filterExpanded"
      >
        <span class="d-flex align-items-center gap-1 fs-7 fw-bold text-muted">
          <i class="bi bi-funnel fs-7"></i> {{ t("journal.aside.filter.toggle") }}
        </span>
        <i :class="filterExpanded ? 'bi bi-chevron-up' : 'bi bi-chevron-down'"></i>
      </button>
      <!--end::표시 필터 접이 토글-->

      <div v-show="filterExpanded">
      <div class="d-flex flex-column gap-3">
      <!--begin::표시 필터 토글-->
      <div class="d-flex flex-column gap-2">
        <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
          <input
            id="toggleTagCloud"
            class="form-check-input w-30px h-20px"
            type="checkbox"
            :checked="store.showTagCloud"
            @change="toggleTagCloud"
          />
          <span class="form-check-label text-muted fs-7">{{ t("journal.aside.tagcloud") }}</span>
        </label>
      </div>
      <!--end::표시 필터 토글-->

      <!--begin::ENTRY 필터-->
      <div class="d-flex flex-column gap-2">
        <div class="d-flex flex-column gap-2">
          <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
            <input
              id="toggleDiaries"
              class="form-check-input w-30px h-20px"
              type="checkbox"
              :checked="store.showDiaries"
              @change="toggleDiaries"
            />
            <span class="form-check-label text-muted fs-7">{{ t("journal.aside.diaries") }}</span>
          </label>

          <div v-if="store.showDiaries" class="d-flex flex-column gap-2 ps-3">
            <div>
              <div class="text-muted fs-8 fw-bold mb-1">- {{ t("journal.aside.chapter-prefixes") }}</div>
              <div v-if="chapterPrefixLoading" class="text-muted fs-8 px-1">{{ t("journal.aside.loading") }}</div>
              <div v-else-if="modalStore.chapterPrefixLoadFailedFor('DIARY')" class="text-muted fs-8 px-1">{{ t("journal.aside.prefix-load-failure") }}</div>
              <div v-else-if="chapterPrefixOptions.length === 0" class="text-muted fs-8 px-1">{{ t("journal.aside.prefix-empty") }}</div>
              <div v-else class="journal-aside-chapter-categories d-flex flex-column gap-1">
                <label
                  v-for="prefix in chapterPrefixOptions"
                  :key="prefix.id"
                  class="form-check form-check-sm form-check-custom form-check-solid cursor-pointer"
                >
                  <input
                    class="form-check-input w-16px h-16px"
                    type="checkbox"
                    :checked="isChapterPrefixSelected(prefix.id)"
                    @change="toggleChapterPrefix(prefix.id)"
                  />
                  <span class="form-check-label fs-8" :class="prefix.textClass" :style="{ color: 'var(--bs-gray-600)' }">[{{ prefix.name }}]</span>
                </label>
              </div>
            </div>

            <div>
              <div class="text-muted fs-8 fw-bold mb-1">- {{ t("journal.aside.diary-lifecycle") }}</div>
              <select
                id="diaryLifecycleFilter"
                v-model="store.diaryLifecycleKey"
                class="form-select form-select-sm"
                @change="store.fetchDays()"
              >
                <option value="">{{ t("journal.aside.filter.all") }}</option>
                <option
                  v-for="option in lifecycleOptions"
                  :key="'diary-lifecycle-' + option.key"
                  :value="option.key"
                >{{ option.label }}</option>
              </select>
            </div>

            <div>
              <div class="text-muted fs-8 fw-bold mb-1">- {{ t("journal.aside.diary-keywords") }}</div>
              <div class="input-group input-group-sm">
                <input
                  v-model="store.diaryKeyword"
                  type="text"
                  class="form-control form-control-sm"
                  :placeholder="t('journal.aside.diary-keyword.placeholder')"
                  maxlength="200"
                  @keyup.enter="store.fetchDays()"
                />
                <button
                  type="button"
                  class="btn btn-sm btn-icon btn-light"
                  :title="t('journal.aside.diary-keyword.apply.tooltip')"
                  @click="store.fetchDays()"
                >
                  <i class="bi bi-funnel fs-7"></i>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="d-flex flex-column gap-2">
          <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
            <input
              id="toggleDreams"
              class="form-check-input w-30px h-20px"
              type="checkbox"
              :checked="store.showDreams"
              @change="toggleDreams"
            />
            <span class="form-check-label text-muted fs-7">{{ t("journal.aside.dreams") }}</span>
          </label>

          <div v-if="store.showDreams" class="d-flex flex-column gap-2 ps-3">
            <div>
              <div class="text-muted fs-8 fw-bold mb-1">- {{ t("journal.aside.dream-lifecycle") }}</div>
              <select
                id="dreamLifecycleFilter"
                v-model="store.dreamLifecycleKey"
                class="form-select form-select-sm"
                @change="store.fetchDays()"
              >
                <option value="">{{ t("journal.aside.filter.all") }}</option>
                <option
                  v-for="option in lifecycleOptions"
                  :key="'dream-lifecycle-' + option.key"
                  :value="option.key"
                >{{ option.label }}</option>
              </select>
            </div>

            <div>
              <div class="text-muted fs-8 fw-bold mb-1">- {{ t("journal.aside.dream-keywords") }}</div>
              <div class="input-group input-group-sm">
                <input
                  v-model="store.dreamKeyword"
                  type="text"
                  class="form-control form-control-sm"
                  :placeholder="t('journal.aside.dream-keyword.placeholder')"
                  maxlength="200"
                  @keyup.enter="store.fetchDays()"
                />
                <button
                  type="button"
                  class="btn btn-sm btn-icon btn-light"
                  :title="t('journal.aside.dream-keyword.apply.tooltip')"
                  @click="store.fetchDays()"
                >
                  <i class="bi bi-funnel fs-7"></i>
                </button>
              </div>
            </div>
          </div>
        </div>

        <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer mt-2"
          :title="t('journal.aside.reflection-default-collapsed.tooltip')">
          <input
            id="toggleReflectionDefaultCollapsed"
            class="form-check-input w-30px h-20px"
            type="checkbox"
            :checked="store.reflectionDefaultCollapsed"
            @change="toggleReflectionDefaultCollapsed"
          />
          <span class="form-check-label text-muted fs-7">{{ t("journal.aside.reflection-default-collapsed") }}</span>
        </label>

        <div class="text-gray-900 fs-6 fw-bold mt-1">{{ t("journal.aside.entry-filter") }}</div>
      </div>
      <!--end::ENTRY 필터-->

      <!--begin::필터 초기화 버튼-->
      <button
        type="button"
        class="btn btn-sm btn-light-secondary w-100"
        :disabled="!hasActiveFilters"
        @click="resetFilters"
      >
        <i class="bi bi-arrow-counterclockwise me-1"></i>
        {{ t("journal.aside.filter.reset") }}
      </button>
      <!--end::필터 초기화 버튼-->
      </div>
      </div>
      <!--end::표시 필터 접이 영역-->


    </div>
    <!--end::년월 네비게이션-->
  </div>

  <!--begin::TODO 카드 (레거시 aside 구조 동일 — 필터 카드 밖 별도 카드. 변경 전: 카드 내 '할일 등록' 단독 버튼 → 변경 후: 레거시 TODO List 카드(등록 + 목록·삭제)로 복원)-->
  <JournalAsideKeepCard />
  <!--end::TODO 카드-->
  <!--end::저널 사이드 패널-->
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch } from "vue";
import { Dropdown } from "bootstrap";
import { useRoute, useRouter } from "vue-router";
import axios from "axios";
import { applyJournalPeriod, dailyPeriod, journalPeriodRoute, resolveJournalPeriod } from "@/features/journal/utils/journalPeriod";
import { formatLocalDateStr, getWeekStartDateStr } from "@/features/journal/utils/journalDate";
import { useJournalStore } from "@/features/journal/stores/journal";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import { useJournalAsideStore } from "@/features/journal/stores/journalAside";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import JournalAsideMiniCalendar from "@/features/journal/day/components/JournalAsideMiniCalendar.vue";
import JournalAsideKeepCard from "@/features/journal/day/components/JournalAsideKeepCard.vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalAlert } from "@/shared/utils/swal";

const store = useJournalStore();
const asideStore = useJournalAsideStore();
const modalStore = useJournalModalStore();
const { t } = useLocaleStore();
const route = useRoute();
const router = useRouter();

/** 표시 필터 섹션 접힘 상태. 기본 접힘 — 필터가 길어 TODO 카드를 짓누르지 않도록 접어 둔다. 활성 필터 값은 접혀도 v-show 로 유지된다. */
const filterExpanded = ref(false);

const currentYear = new Date().getFullYear();
const yyOptions = Array.from({ length: currentYear - 2009 }, (_, i) => currentYear - i);

/** 일간(DAILY) view에서 route query.stdrdDt → 미니 달력 선택 날짜 */
const dailySelectedDate = computed(() => (route.query.stdrdDt as string) || "");

/** 일간·CAL/META 월 라벨 날짜 선택기 표시 기준일 — 현재 asideStore.calendarYy/calendarMnth 의 1일 (YYYY-MM-DD) */
const defaultMonthDate = computed(() => `${asideStore.calendarYy}-${String(asideStore.calendarMnth).padStart(2, "0")}-01`);

/** 월간 선택일은 현재 화면의 스크롤 대상이며 조회 기간·URL과 독립적이다. */
const monthlySelectedDate = ref("");
let monthlySelectionSeq = 0;
watch([() => store.viewType, () => store.yy, () => store.mnth], () => {
  monthlySelectedDate.value = "";
  monthlySelectionSeq++;
}, { flush: "sync" });

/** 월 선택 메뉴는 Bootstrap이 열기·외부 클릭·Escape·키보드 이동을 담당한다. */
const monthlyMonthTrigger = ref<HTMLButtonElement | null>(null);
watch(monthlyMonthTrigger, (_current, previous) => {
  if (previous) Dropdown.getInstance(previous)?.dispose();
});
onBeforeUnmount(() => {
  if (monthlyMonthTrigger.value) Dropdown.getInstance(monthlyMonthTrigger.value)?.dispose();
});

/** 미니 달력에 표시할 공휴일 날짜 목록 */
const miniCalHolidays = ref<string[]>([]);
/** 표시 중인 월의 마지막 요청만 공휴일을 반영한다. */
let miniCalHolidaysRequestSeq = 0;
const showsMiniCalendar = (view: typeof store.viewType) => view === "DAILY" || view === "WEEKLY" || view === "LIST";
onBeforeUnmount(() => { ++miniCalHolidaysRequestSeq; });

/** 해당 년/월의 공휴일 목록을 서버에서 조회한다. */
async function fetchMiniCalHolidays(yy: number, mnth: number): Promise<void> {
  const requestSeq = ++miniCalHolidaysRequestSeq;
  try {
    const res = await axios.get("/api/schedule/holidays", { params: { yy, mnth } });
    if (requestSeq !== miniCalHolidaysRequestSeq) {
      console.info("[JournalAside] stale holiday response discarded", { yy, mnth, requestSeq });
      return;
    }
    miniCalHolidays.value = res.data?.rsltObj ?? [];
  } catch {
    if (requestSeq !== miniCalHolidaysRequestSeq) {
      console.info("[JournalAside] stale holiday failure discarded", { yy, mnth, requestSeq });
      return;
    }
    console.error("[JournalAside] holiday load failed", { yy, mnth, requestSeq });
    miniCalHolidays.value = [];
  }
}

/** 날짜 달력을 표시하는 일간·주간·월간 목록의 표시 연월로 공휴일을 조회한다. */
watch(
  () => [asideStore.calendarYy, asideStore.calendarMnth, store.viewType] as const,
  ([yy, mnth, viewType]) => {
    if (showsMiniCalendar(viewType)) {
      void fetchMiniCalHolidays(yy, mnth);
    } else {
      ++miniCalHolidaysRequestSeq;
    }
  },
  { immediate: true },
);

/** 미니 달력 날짜 클릭 → 해당 날짜의 일간 view로 이동 */
function onMiniCalendarSelect(dateStr: string): void {
  // 선택된 날짜의 년/월이 현재 aside 년/월과 다르면 aside도 동기화
  const [yStr, mStr] = dateStr.split("-");
  const yy = Number(yStr);
  const mnth = Number(mStr);
  if (yy !== store.yy || mnth !== store.mnth) {
    store.yy = yy;
    store.mnth = mnth;
  }
  asideStore.setCalendarMonth(yy, mnth);
  void router.replace({ query: { stdrdDt: dateStr } });
}

/** 월간 날짜 선택은 목록을 재조회하지 않고 렌더된 일자 카드로 스크롤한다. */
async function onMonthlyMiniCalendarSelect(dateStr: string): Promise<void> {
  if (store.loading || store.viewType !== "LIST") return;
  const selectionSeq = ++monthlySelectionSeq;
  monthlySelectedDate.value = dateStr;
  await nextTick();
  if (selectionSeq !== monthlySelectionSeq) return;
  if (!scrollToDayCard(dateStr, true)) {
    console.debug("[JournalAside] monthly date absent from current list", { dateStr });
    void swalAlert(t("journal.aside.date-not-visible"));
  }
}

/**
 * 현재 DOM의 일자 카드로 스크롤한다. 월간은 sticky 툴바의 실제 높이와 top으로 날짜 헤더 가림을 방지한다.
 *
 * @param dateStr 대상 날짜(YYYY-MM-DD)
 * @param belowMonthlyToolbar 월간 툴바 아래에 일자 헤더를 표시할지 여부
 * @returns 대상 카드를 찾아 스크롤했으면 true
 */
function scrollToDayCard(dateStr: string, belowMonthlyToolbar = false): boolean {
  const el = document.getElementById(`journal-day-${dateStr}`);
  if (!el) return false;
  if (belowMonthlyToolbar) {
    const toolbar = document.querySelector<HTMLElement>(".journal-day-monthly-page .journal-day-view-toolbar");
    if (toolbar) {
      const top = Number.parseFloat(getComputedStyle(toolbar).top) || 0;
      el.style.scrollMarginTop = `${top + toolbar.getBoundingClientRect().height}px`;
    }
  }
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
}

/**
 * 주간 미니 달력 날짜 클릭 → 그 날이 속한 주로 이동한 뒤 그 날 일자 카드로 스크롤한다.
 * 주 범위 밖(다른 주)을 클릭하면 band 가 해당 주로 이동한다.
 */
async function onWeekMiniCalendarSelect(dateStr: string): Promise<void> {
  const weekStart = getWeekStartDateStr(dateStr);
  // 같은 주 재클릭(중복 네비게이션)이어도 스크롤은 수행해야 하므로 synced 게이트로 조기 반환하지 않는다.
  await syncWeeklyRouteOrFetch(weekStart);
  selectedDt.value = dateStr;
  // 다른 주 이동 시 fetch·재렌더가 비동기라, 대상 카드가 렌더될 때까지 재시도 후 스크롤한다.
  await scrollToDayCardWhenReady(dateStr);
}

/**
 * 주간 목록에서 해당 일자 카드(`#journal-day-{dateStr}`)가 렌더될 때까지 재시도한 뒤 스크롤한다.
 * 다른 주 이동은 fetch·재렌더가 비동기라 한 tick 뒤에는 카드가 아직 없을 수 있다. 최대 약 1초.
 *
 * @param dateStr 스크롤 대상 일자(YYYY-MM-DD)
 */
async function scrollToDayCardWhenReady(dateStr: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await nextTick();
    if (scrollToDayCard(dateStr)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const sortIconClass = computed(() =>
  store.sortOrder === "DESC"
    ? "bi bi-sort-numeric-down-alt"
    : "bi bi-sort-numeric-up-alt"
);

/** 주간 범위 레이블 (예: "05-12 ~ 05-18") */
const weekRangeLabel = computed(() => {
  if (!store.weekStartDt) return "----";
  const start = store.weekStartDt.substring(5);
  const d = new Date(store.weekStartDt + "T12:00:00");
  d.setDate(d.getDate() + 6);
  const end = formatLocalDateStr(d).substring(5);
  return `${start} ~ ${end}`;
});

/** 주간 날짜 선택기 inputRef */
const weekPickerRef = ref<HTMLInputElement | null>(null);

/** 요일 버튼에서 선택된 날짜 (기본: 오늘) */
const selectedDt = ref<string>(formatLocalDateStr(new Date()));

/** 주간 복원 시 선택일이 해당 주 밖이면 주 시작일을 선택한다. 같은 주의 사용자 선택은 유지한다. */
watch(
  () => [store.viewType, store.weekStartDt] as const,
  ([viewType, weekStartDt]) => {
    if (viewType !== "WEEKLY" || !weekStartDt) return;
    if (getWeekStartDateStr(selectedDt.value) !== weekStartDt) {
      selectedDt.value = weekStartDt;
      console.debug("[JournalAside] weekly selection restored", { weekStartDt });
    }
  },
  { immediate: true, flush: "sync" },
);

const chapterPrefixOptions = ref<JournalPrefixDto[]>([]);
const chapterPrefixLoading = ref(false);
const lifecycleOptions = computed(() => [
  { key: "OPEN", label: t("journal.entry.lifecycle.open") },
  { key: "PENDING", label: t("lifecycle.pending") },
  { key: "RESOLVED", label: t("status.completed") },
]);

const hasActiveFilters = computed(() =>
  !store.showDiaries ||
  !store.showDreams ||
  !store.showTagCloud ||
  store.diaryKeyword.trim() !== "" ||
  store.dreamKeyword.trim() !== "" ||
  store.diaryLifecycleKey !== "" ||
  store.dreamLifecycleKey !== "" ||
  store.chapterPrefixIds.length > 0
);

/** 주간 범위 레이블 클릭 → 날짜 선택기 열기 (표시 기준일 = store.weekStartDt) */
async function openWeekPicker(): Promise<void> {
  const el = weekPickerRef.value;
  if (el && store.weekStartDt) {
    el.value = store.weekStartDt;
  }
  await nextTick();
  (el as HTMLInputElement & { showPicker?: () => void } | null)?.showPicker?.();
}

/** 날짜 선택 → 해당 날짜가 포함된 주로 이동 후 해당 일자 카드로 스크롤 */
async function onWeekPickerChange(e: Event): Promise<void> {
  const val = (e.target as HTMLInputElement).value;
  if (!val) return;
  const newWeekStart = getWeekStartDateStr(val);
  const synced = await syncWeeklyRouteOrFetch(newWeekStart);
  if (!synced) return;
  selectedDt.value = val;
  await nextTick();
  scrollToDayCard(val);
}

/** 일간 월 라벨 날짜 선택기 inputRef */
const dayPickerRef = ref<HTMLInputElement | null>(null);
/** CAL/META 월 라벨 날짜 선택기 inputRef */
const monthPickerRef = ref<HTMLInputElement | null>(null);

/** 일간: 월 라벨 클릭 → 날짜 선택기 열기 (표시 기준일 = 현재 선택 날짜, 없으면 해당 월 1일) */
async function openDayMonthPicker(): Promise<void> {
  const el = dayPickerRef.value;
  if (el) el.value = dailySelectedDate.value || defaultMonthDate.value;
  await nextTick();
  (el as HTMLInputElement & { showPicker?: () => void } | null)?.showPicker?.();
}

/** 일간: 날짜 선택 → 해당 날짜 일간 view로 이동 (onMiniCalendarSelect 와 동일 계약) */
function onDayPickerChange(e: Event): void {
  const val = (e.target as HTMLInputElement).value;
  if (!val) return;
  onMiniCalendarSelect(val);
}

/** CAL/META: 월 라벨 클릭 → 날짜 선택기 열기 (표시 기준일 = 해당 월 1일) */
async function openMonthPicker(): Promise<void> {
  const el = monthPickerRef.value;
  if (el) el.value = defaultMonthDate.value;
  await nextTick();
  (el as HTMLInputElement & { showPicker?: () => void } | null)?.showPicker?.();
}

/** CAL/META: 날짜 선택 → 선택 날짜가 속한 달로 이동 (navigateMonth 와 동일하게 syncMonthlyRouteOrFetch) */
async function onMonthPickerChange(e: Event): Promise<void> {
  const val = (e.target as HTMLInputElement).value;
  if (!val) return;
  const [yStr, mStr] = val.split("-");
  await syncMonthlyRouteOrFetch(Number(yStr), Number(mStr));
}

/** 현재 조회 중인 기간을 Pinpoint로 고정 (viewType 별 복원 기준 포함, localStorage `journal_day_pinpoint`) */
function pinpoint(): void {
  if (store.viewType === "DAILY") {
    asideStore.setPinpoint({ viewType: "DAILY", yy: store.yy, mnth: store.mnth, stdrdDt: store.dailyStdrdDt });
  } else if (store.viewType === "WEEKLY") {
    asideStore.setPinpoint({ viewType: "WEEKLY", yy: store.yy, mnth: store.mnth, weekStartDt: store.weekStartDt });
  } else {
    asideStore.setPinpoint({ viewType: store.viewType, yy: store.yy, mnth: store.mnth });
  }
}

/** 고정한 기간으로 되돌리기 (viewType 별: 일간 stdrdDt·주간 weekStartDt·월간 yy/mnth) */
function turnback(): void {
  if (asideStore.pinnedYy == null || asideStore.pinnedMnth == null) return;
  /** 같은 URL로 복귀해도 독립적으로 이동한 aside 표시 월을 저장 기간에 맞춘다. */
  asideStore.setCalendarMonth(asideStore.pinnedYy, asideStore.pinnedMnth);
  store.yy = asideStore.pinnedYy;
  store.mnth = asideStore.pinnedMnth;
  console.debug("[JournalAside] pinpoint period restored", {
    viewType: asideStore.pinnedViewType, yy: store.yy, mnth: store.mnth,
  });
  if (asideStore.pinnedViewType === "DAILY" && asideStore.pinnedStdrdDt) {
    void router.replace(journalPeriodRoute(dailyPeriod(asideStore.pinnedStdrdDt)));
    return;
  }
  if (asideStore.pinnedViewType === "WEEKLY" && asideStore.pinnedWeekStartDt) {
    void router.replace(journalPeriodRoute({ viewType: "WEEKLY", weekStartDt: asideStore.pinnedWeekStartDt }));
    return;
  }
  void router.replace({
    name: "journal-monthly",
    query: journalPeriodRoute({ viewType: "LIST", yy: asideStore.pinnedYy, mnth: asideStore.pinnedMnth }).query,
  });
}

function onYyChange(e: Event) {
  const val = Number((e.target as HTMLSelectElement).value);
  void gotoYyMnth(val, asideStore.calendarMnth);
}

/** 월간 기간 상태를 URL query 에 반영한다. */
async function syncMonthlyRouteOrFetch(yy: number, mnth: number): Promise<boolean> {
  if (store.viewType === "DAILY") {
    asideStore.setCalendarMonth(yy, mnth);
    return true;
  }
  if (route.name === "journal-monthly") {
    const failure = await router.replace(journalPeriodRoute({ viewType: "LIST", yy, mnth }));
    return !failure;
  }
  applyJournalPeriod(store, { viewType: store.viewType, yy, mnth });
  // DAILY view에서는 aside 월 이동이 미니 달력 표시 월만 변경한다.
  // 데이터 재조회는 날짜 클릭(route query.stdrdDt 변경) 시에만 발생한다.
  // 일간 달력 탐색은 함수 진입부에서 표시 연월에 반영한다.
  await store.fetchDays();
  return true;
}

/** 주간 기간 상태를 URL query 에 반영한다. */
async function syncWeeklyRouteOrFetch(weekStartDt: string): Promise<boolean> {
  if (route.name === "journal-weekly") {
    const failure = await router.replace(journalPeriodRoute({ viewType: "WEEKLY", weekStartDt }));
    return !failure;
  }
  const period = resolveJournalPeriod({ name: "journal-weekly", query: { weekStartDt } }, store)!;
  applyJournalPeriod(store, period);
  await store.fetchDays();
  return true;
}

async function navigateMonth(delta: number): Promise<void> {
  let nextMnth = asideStore.calendarMnth + delta;
  let nextYy = asideStore.calendarYy;
  if (nextMnth < 1) { nextMnth = 12; nextYy -= 1; }
  if (nextMnth > 12) { nextMnth = 1; nextYy += 1; }
  await syncMonthlyRouteOrFetch(nextYy, nextMnth);
}

async function gotoYyMnth(yy: number, mnth: number): Promise<void> {
  await syncMonthlyRouteOrFetch(yy, mnth);
}

async function navigateWeek(delta: number): Promise<void> {
  const base = new Date((store.weekStartDt || formatLocalDateStr(new Date())) + "T12:00:00");
  base.setDate(base.getDate() + delta * 7);
  const weekStartDt = formatLocalDateStr(base);
  const synced = await syncWeeklyRouteOrFetch(weekStartDt);
  if (synced) selectedDt.value = weekStartDt;
}

async function gotoToday(): Promise<void> {
  const today = new Date();
  if (store.viewType === "WEEKLY") {
    const weekStartDt = getWeekStartDateStr(formatLocalDateStr(today));
    const synced = await syncWeeklyRouteOrFetch(weekStartDt);
    if (synced) selectedDt.value = formatLocalDateStr(today);
    return;
  }
  if (store.viewType === "DAILY") {
    const todayStr = formatLocalDateStr(today);
    asideStore.setCalendarMonth(today.getFullYear(), today.getMonth() + 1);
    store.yy = today.getFullYear();
    store.mnth = today.getMonth() + 1;
    void router.replace({ query: { stdrdDt: todayStr } });
    return;
  }
  await syncMonthlyRouteOrFetch(today.getFullYear(), today.getMonth() + 1);
}

function toggleReflectionDefaultCollapsed() {
  store.toggleReflectionDefaultCollapsed();
}

function toggleDiaries() {
  store.showDiaries = !store.showDiaries;
  store.fetchDays();
}

function toggleDreams() {
  store.showDreams = !store.showDreams;
  store.fetchDays();
}

onMounted(() => {
  void fetchChapterPrefixes();
});

async function fetchChapterPrefixes(): Promise<void> {
  if (chapterPrefixOptions.value.length > 0) return;
  chapterPrefixLoading.value = true;
  try {
    await modalStore.prefetchChapterPrefixes("DIARY");
    chapterPrefixOptions.value = [...modalStore.chapterPrefixOptionsFor("DIARY")];
  } catch {
    chapterPrefixOptions.value = [];
  } finally {
    chapterPrefixLoading.value = false;
  }
}

function isChapterPrefixSelected(prefixId: number): boolean {
  return store.chapterPrefixIds.includes(prefixId);
}

function toggleChapterPrefix(prefixId: number): void {
  store.chapterPrefixIds = isChapterPrefixSelected(prefixId)
    ? store.chapterPrefixIds.filter((item) => item !== prefixId)
    : [...store.chapterPrefixIds, prefixId];
  void store.fetchDays();
}

async function resetFilters(): Promise<void> {
  const shouldRefreshTagCloud = !store.showTagCloud;
  store.showDiaries = true;
  store.showDreams = true;
  store.showTagCloud = true;
  store.diaryKeyword = "";
  store.dreamKeyword = "";
  store.diaryLifecycleKey = "";
  store.dreamLifecycleKey = "";
  store.chapterPrefixIds = [];
  if (shouldRefreshTagCloud) {
    void store.fetchTagCloud();
  }
  await store.fetchDays();
}


function toggleTagCloud() {
  store.showTagCloud = !store.showTagCloud;
  if (store.showTagCloud) {
    void store.fetchTagCloud();
  }
  void store.fetchDays();
}

</script>
