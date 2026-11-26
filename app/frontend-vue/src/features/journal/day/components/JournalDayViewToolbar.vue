<template>
  <!--begin::저널 일자 뷰 툴바 (탭 + 일자 등록)-->
  <div class="journal-day-view-toolbar d-flex flex-column-fluid justify-content-between align-items-start align-items-xl-center gap-4 w-100">
    <!--begin::보기 타입 탭-->
    <ul class="nav nav-tabs nav-tabs-line ps-5 mt-5 mb-0 flex-grow-1">
      <li class="nav-item">
        <router-link
          :to="dailyRoute"
          class="nav-link px-6 cursor-pointer"
          exact-active-class="active"
        >
          <span class="nav-icon"><i class="bi bi-calendar-day"></i></span>
          <span class="nav-text">{{ t('journal.day.toolbar.view.daily') }}</span>
        </router-link>
      </li>
      <li class="nav-item">
        <router-link
          :to="weeklyRoute"
          class="nav-link px-6 cursor-pointer"
          exact-active-class="active"
        >
          <span class="nav-icon"><i class="bi bi-calendar-week"></i></span>
          <span class="nav-text">{{ t('journal.day.toolbar.view.weekly') }}</span>
        </router-link>
      </li>
      <li class="nav-item">
        <router-link
          :to="monthlyRoute"
          class="nav-link px-6 cursor-pointer"
          exact-active-class="active"
        >
          <span class="nav-icon"><i class="bi bi-view-stacked"></i></span>
          <span class="nav-text">{{ t('journal.day.toolbar.view.monthly') }}</span>
        </router-link>
      </li>
      <li class="nav-item">
        <router-link
          :to="calendarRoute"
          class="nav-link px-6 cursor-pointer"
          exact-active-class="active"
        >
          <span class="nav-icon"><i class="bi bi-calendar3"></i></span>
          <span class="nav-text">{{ t('journal.day.toolbar.view.calendar') }}</span>
        </router-link>
      </li>
      <li class="nav-item">
        <router-link
          :to="metaRoute"
          class="nav-link px-6 cursor-pointer"
          exact-active-class="active"
        >
          <span class="nav-icon"><i class="bi bi-bar-chart-line"></i></span>
          <span class="nav-text">{{ t('journal.day.toolbar.view.meta') }}</span>
        </router-link>
      </li>
    </ul>
    <!--end::보기 타입 탭-->

    <!--begin::키워드 검색 + 등록 버튼-->
    <div class="d-none d-md-flex align-items-center flex-shrink-0 pe-5 mt-3 gap-2">
      <!--begin::일기 키워드 전체검색 (새 탭) — store와 무관한 로컬 ref 사용-->
      <div class="input-group input-group-sm">
        <input
          v-model="localDiaryKw"
          type="text"
          class="form-control form-control-sm form-control-solid"
          :placeholder="t('journal.diary.keyword.search')"
          maxlength="200"
          style="min-width: 130px;"
          @keyup.enter="openSearchTab('DIARY', localDiaryKw)"
        />
        <button
          type="button"
          class="btn btn-sm btn-icon btn-light"
          :title="t('journal.day.toolbar.search.diary.tooltip')"
          @click="openSearchTab('DIARY', localDiaryKw)"
        >
          <i class="bi bi-search fs-7"></i>
        </button>
      </div>
      <!--end::일기 키워드 전체검색-->
      <!--begin::꿈 키워드 전체검색 (새 탭) — store와 무관한 로컬 ref 사용-->
      <div class="input-group input-group-sm">
        <input
          v-model="localDreamKw"
          type="text"
          class="form-control form-control-sm form-control-solid"
          :placeholder="t('journal.dream.keyword.search')"
          maxlength="200"
          style="min-width: 130px;"
          @keyup.enter="openSearchTab('DREAM', localDreamKw)"
        />
        <button
          type="button"
          class="btn btn-sm btn-icon btn-light"
          :title="t('journal.day.toolbar.search.dream.tooltip')"
          @click="openSearchTab('DREAM', localDreamKw)"
        >
          <i class="bi bi-search fs-7"></i>
        </button>
      </div>
      <!--end::꿈 키워드 전체검색-->
      <!--begin::고급 필터 (사이드 패널 토글)-->
      <button
        type="button"
        class="btn btn-sm btn-icon btn-light"
        :title="t('journal.day.toolbar.filter.advanced.tooltip')"
        @click="toggleAdvancedFilter"
      >
        <i class="bi bi-funnel fs-7"></i>
      </button>
      <!--end::고급 필터-->
      <!--begin::일정 등록
          변경 전: 저널 날짜·엔트리 맥락을 넘기지 않고 일정 화면의 등록 모달로만 이동하는 일정 등록·개인 일정 버튼을 제공했다.
          변경 후: 저널 도메인 액션에 집중하도록 두 버튼을 제거하고 일정 등록은 일정 화면에서만 제공한다.
          end::일정 등록-->
      <!--begin::태그 카테고리 동기화-->
      <button
        type="button"
        class="btn btn-sm btn-icon btn-light"
        :title="t('journal.day.toolbar.tag-category-sync.tooltip')"
        @click="syncTagCategories"
      >
        <i class="bi bi-arrow-repeat fs-7"></i>
      </button>
      <!--end::태그 카테고리 동기화-->
      <!--begin::구분자-->
      <div class="vr mx-1 opacity-25"></div>
      <!--end::구분자-->
      <!--begin::저널 일자 등록 버튼 (레거시 _journal_day_page_header 등록 모달)-->
      <button
        type="button"
        class="btn btn-sm btn-light-primary btn-outlined ps-4 pe-3 py-2 cursor-pointer text-nowrap"
        :title="t('journal.day.toolbar.register')"
        @click="openDayRegist"
      >
        <i class="bi bi-calendar-plus fs-4 pe-1"></i>
        {{ t('journal.day.toolbar.register') }}
      </button>
      <!--end::저널 일자 등록 버튼-->
      <!--begin::aside 열기 버튼 — 일정 툴바와 동일하게 액션 행 맨 오른쪽에 배치-->
      <template v-if="!asideStore.visible">
        <div class="vr mx-1 opacity-25"></div>
        <button
          type="button"
          class="btn btn-sm btn-icon btn-light"
          :title="t('journal.aside.open.tooltip')"
          @click="asideStore.show()"
        >
          <i class="bi bi-layout-sidebar-inset-reverse"></i>
        </button>
      </template>
      <!--end::aside 열기 버튼-->
    </div>
    <!--end::키워드 검색 + 등록 버튼-->
  </div>
  <!--end::저널 일자 뷰 툴바-->
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalAsideStore } from "@/features/journal/stores/journalAside";
import { syncCategoryMaps, useJournalModalStore } from "@/features/journal/stores/journalModal";
import { resolveWeekStartDt } from "@/features/journal/utils/journalDate";
import { assertAuthenticatedBeforePopup } from "@/shared/auth/popupAuth";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { joinAppBasePath } from "@/shared/utils/appPath";
import { swalFire, swalRequestError } from "@/shared/utils/swal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

/** 툴바 전체검색 전용 로컬 키워드 — store.diaryKeyword/dreamKeyword(필터)와 분리 */
const localDiaryKw = ref("");
const localDreamKw = ref("");

const modalStore = useJournalModalStore();
const journalStore = useJournalStore();
const asideStore = useJournalAsideStore();
const { t } = useLocaleStore();
const route = useRoute();
const router = useRouter();

const monthlyQuery = computed(() => ({
  yy: String(journalStore.yy),
  mnth: String(journalStore.mnth),
}));
const weeklyQuery = computed(() => ({
  weekStartDt: journalStore.weekStartDt || resolveWeekStartDt({ yy: journalStore.yy, mnth: journalStore.mnth }),
}));
const weeklyRoute = computed(() => ({ name: "journal-weekly", query: weeklyQuery.value }));
const monthlyRoute = computed(() => ({ name: "journal-monthly", query: monthlyQuery.value }));
const calendarRoute = computed(() => ({ name: "journal-calendar", query: monthlyQuery.value }));
const metaRoute = computed(() => ({ name: "journal-meta", query: monthlyQuery.value }));
const dailyRoute = computed(() => ({ name: "journal-daily-tab" }));

/** 전체검색: 새 창으로 /vue-app/journal/entry/search 열기 (base = import.meta.env.BASE_URL) */
async function openSearchTab(type: "DIARY" | "DREAM", keyword: string): Promise<void> {
  if (!await assertAuthenticatedBeforePopup(router, route)) return;
  const params = new URLSearchParams({ type });
  if (keyword.trim()) params.set("searchKeywords", keyword.trim());
  const popup = window.open(joinAppBasePath(`/journal/entry/search?${params.toString()}`), `journal-entry-search-${type}`, "width=1960,height=1440,top=0,left=270");
  if (popup) popup.focus();
}

/** 고급 필터: 사이드 패널(필터 영역) 표시 토글 — 레거시 §4.1 */
function toggleAdvancedFilter(): void {
  asideStore.toggle();
}

/**
 * 일정 등록 화면으로 이동하고 등록 모달을 연다 — 레거시 §4.2 (변경 전 계약).
 * 현재는 저널 날짜·엔트리 맥락을 전달하지 않는 교차 도메인 액션을 제거해 저널 툴바에서 해당 라우팅을 제공하지 않는다.
 */

/** 태그·메타 categoryMap 서버 재조회 — 레거시 §4.3 */
async function syncTagCategories(): Promise<void> {
  if (!await assertAuthenticatedBeforeModal()) return;
  try {
    const status = await syncCategoryMaps();
    if (status === "success") {
      void swalFire({ icon: "success", text: t("common.result.processed") });
    } else if (status === "partial" || status === "failed") {
      void swalFire({ icon: status === "partial" ? "warning" : "error", text: status === "partial"
        ? t("journal.day.toolbar.tag-category-sync.partial") : t("journal.day.toolbar.tag-category-sync.failed") });
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}

/** 신규 저널 일자 등록 모달 */
function openDayRegist(): void {
  // 일간 뷰에서는 현재 보고 있는 날짜(route.query.stdrdDt)를 신규 일자 등록 기본값으로 세팅한다.
  // 주간·월간처럼 stdrdDt 가 없으면 인자를 넘기지 않아 openDayRegist 가 오늘로 fallback 한다.
  const activeDate = route.query.stdrdDt as string | undefined;
  void modalStore.openDayRegist(activeDate ? { journalDate: activeDate } : undefined);
}
</script>
