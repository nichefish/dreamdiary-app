<template>
  <!--begin::결산 상세-->
  <div class="journal-annual-detail-vue">

    <!--begin::로딩-->
    <div v-if="store.detailLoading" class="d-flex justify-content-center py-10">
      <span class="spinner-border text-primary" role="status"></span>
    </div>
    <!--end::로딩-->

    <template v-else-if="store.annualDetail">

      <!--begin::결산 요약 카드-->
      <div id="journal_annual_detail_div" class="card post" style="margin-top: 0 !important;">
        <!--begin::Card header-->
        <div class="card-header py-5">
          <div class="col-2 d-flex align-items-center">
            <i class="bi bi-calendar3 fs-5 me-2"></i>
            <template v-if="store.annualDetail.title">
              <span class="fs-4 me-1">{{ store.annualDetail.title }}</span>
            </template>
            <template v-else>
              <span class="fs-4 fw-bolder me-1">{{ store.annualDetail.yy }}</span>
              <span class="fs-5 me-1">{{ t('journal.closing-by-year') }}</span>
            </template>
          </div>
          <div class="d-flex justify-content-start">
            <div class="d-flex-center text-gray-700 fs-6 me-5">
              <span class="fw-bold me-2">{{ t('journal.annual.diary-count') }}</span>
              <template v-if="store.annualDetail.dreamComptYn === 'Y'">
                <span class="cursor-help">
                  <i class="bi bi-moon-stars-fill fs-4 me-2 text-success"></i>
                  <i class="bi bi-check text-success" style="margin-left:-0.8rem"></i>
                </span>
              </template>
              <template v-else>
                <span><i class="bi bi-moon-stars fs-4 me-2"></i></span>
              </template>
              (<span class="text-info fw-bold mx-1">{{ store.annualDetail.dreamDayCnt }}</span>{{ t('common.unit.day') }}
              /
              <span class="text-info fw-bold mx-1">{{ store.annualDetail.dreamCnt }}</span>{{ t('common.unit.count') }})
            </div>
          </div>
        </div>
        <!--end::Card header-->

        <!--begin::Card body-->
        <div class="card-body py-5">
          <!--begin::SUMMARY-->
          <div class="journal-sumry-item">
            <div class="ms-3 fs-6">{{ t("journal.annual.detail.summary") }}</div>
            <div
              class="journal-content p-2 text-noti"
              v-html="store.annualDetail.markdownContent"
            ></div>
            <!--begin::요약 태그-->
            <!-- 결산 태그 클릭은 결산 타입의 프로필 설정 메뉴를 연다. -->
            <div v-if="hasSummaryTags" class="mt-2 ms-5 mt-3">
              <i class="bi bi-tag"></i>
              <TagChip
                v-for="tag in store.annualDetail.tag?.list"
                :key="String(tag.tagId) + ':' + tag.name"
                :name="tag.name"
                :ctgr="tag.ctgr"
                clickable
                @click="openAnnualTagMenu($event, tag, 'JOURNAL_ANNUAL')"
              />
            </div>
            <!--end::요약 태그-->
          </div>
          <!--end::SUMMARY-->

          <!--begin::REVIEWS-->
          <div class="journal-sumry-review-container mt-8">
            <div class="d-flex-align-center ms-3 fs-6 gap-5">
              <span>{{ t("journal.annual.detail.reviews") }}</span>
              <button
                type="button"
                class="btn btn-sm btn-light-primary btn-outlined ps-2 pe-3 py-1 cursor-pointer"
                @click="openReviewRegist"
              >
                <i class="bi bi-plus fs-4 pe-0"></i>
                {{ t('journal.annual.review.register') }}
              </button>
            </div>
            <!--begin::리뷰 행-->
            <div
              v-for="rev in reviewList"
              :key="'rev-' + rev.id"
              class="journal-sumry-review-item ms-7 me-15 ps-3"
              :data-id="rev.id"
            >
              <div class="col">
                <div class="journal-sumry-review-content p-2 text-noti">
                  <div class="journal-content" v-html="rev.markdownContent"></div>
                  <!--begin::리뷰 태그-->
                  <div v-if="hasReviewTags(rev)" class="tags ms-2 mt-3">
                    <i class="bi bi-tag"></i>
                    <TagChip
                      v-for="tag in rev.tag?.list"
                      :key="String(tag.tagId) + ':' + tag.name"
                      :name="tag.name"
                      :ctgr="tag.ctgr"
                      clickable
                      @click="openAnnualTagMenu($event, tag, 'JOURNAL_ANNUAL_REVIEW')"
                    />
                  </div>
                  <!--end::리뷰 태그-->
                </div>
              </div>
              <!--begin::리뷰 컨텍스트 버튼-->
              <div class="d-flex gap-1 mt-1">
                <button
                  type="button"
                  class="btn btn-sm btn-icon journal-annual-action-btn"
                  :title="t('journal.annual.review.edit.tooltip')"
                  @click="openReviewModify(rev.id!)"
                >
                  <i class="bi bi-pencil fs-6"></i>
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-icon journal-annual-action-btn journal-annual-action-btn--danger"
                  :title="t('journal.annual.review.delete.tooltip')"
                  @click="deleteReview(rev.id!)"
                >
                  <i class="bi bi-trash fs-6"></i>
                </button>
              </div>
              <!--end::리뷰 컨텍스트 버튼-->
            </div>
            <!--end::리뷰 행-->
          </div>
          <!--end::REVIEWS-->
        </div>
        <!--end::Card body-->
      </div>
      <!--end::결산 요약 카드-->

      <!--begin::탭 네비게이션-->
      <div class="card-header min-h-auto mb-7 mt-4">
        <ul class="nav nav-tabs nav-tabs-line ps-5 mt-5">
          <li class="nav-item">
            <a
              class="nav-link px-6"
              :class="{ active: store.activeSection === 'DIARY' }"
              @click.prevent="onTabClick('DIARY')"
              href="#"
            >
              <span class="nav-icon pe-1"><i class="bi bi-book"></i></span>
              <span class="nav-text">{{ t('journal.annual.tab.diary') }}</span>
            </a>
          </li>
          <li class="nav-item">
            <a
              class="nav-link px-6"
              :class="{ active: store.activeSection === 'DREAM' }"
              @click.prevent="onTabClick('DREAM')"
              href="#"
            >
              <span class="nav-icon pe-1"><i class="bi bi-moon-stars"></i></span>
              <span class="nav-text">{{ t('journal.annual.tab.dream') }}</span>
            </a>
          </li>
        </ul>
      </div>
      <!--end::탭 네비게이션-->

      <!--begin::태그 헤더-->
      <div v-if="store.showTagCloud" class="card-header">
        <div id="journal_tag_header" class="mb-6 ms-4 w-100">
          <template v-for="row in tagCloudRows" :key="row.id">
            <div class="mb-4 ms-8">
              <TagCloud
                :tags="row.tags.map((tg) => ({ ...tg, id: tg.id ?? tg.tagId }))"
                :label="row.label"
                :loading="!!store.tagRowsLoading[row.type] && row.tags.length === 0"
                :loading-text="t('journal.annual.detail.loading')"
                :tag-title="t('journal.annual.tag.menu.tooltip')"
                :key-prefix="`${row.id}-`"
                @tag-click="(tag, event) => openTagContextMenu(event, tag, row.contentType)"
              />
              <div v-if="store.tagRowsFailed[row.type]" class="text-danger fs-7">
                {{ t("journal.annual.tags.load.failure") }}
                <button type="button" :data-tag-retry="row.type" class="btn btn-sm btn-light ms-2" @click="store.retryTagRow(yy, row.type)">
                  {{ t("journal.annual.tags.retry") }}
                </button>
              </div>
            </div>
            <div v-if="row.hasSeparator" class="separator"></div>
          </template>
        </div>
      </div>
      <!--end::태그 헤더-->

      <!--begin::연간 스레드 요약 (월간/주간 기간 요약과 동일)-->
      <div v-if="annualThreadQuery" class="card-header">
        <div class="ms-4 w-100">
          <JournalPeriodThreadSummary :query="annualThreadQuery" />
        </div>
      </div>
      <!--end::연간 스레드 요약-->

      <hr class="my-6 text-muted" />

      <!--begin::토글 체크박스-->
      <div class="d-flex align-items-end justify-content-end mb-2">
        <div class="mx-3">
          <label for="toggleImprtc" class="me-2 text-muted cursor-help">{{ t("journal.annual.filter.important") }}</label>
          <input
            type="checkbox"
            id="toggleImprtc"
            class="form-check-input cursor-pointer"
            :checked="store.showImprtc"
            @change="onToggleImprtc"
          />
        </div>
        <div class="mx-3">
          <label for="toggleRefrnc" class="me-2 text-muted cursor-help">{{ t("journal.annual.filter.reference") }}</label>
          <input
            type="checkbox"
            id="toggleRefrnc"
            class="form-check-input cursor-pointer"
            :checked="store.showRefrnc"
            @change="onToggleRefrnc"
          />
        </div>
      </div>
      <!--end::토글 체크박스-->

      <!--begin::엔트리 목록-->
      <div class="card-post p-10">

        <!--begin::로딩-->
        <div v-if="store.entriesLoading" class="d-flex justify-content-center py-6">
          <span class="spinner-border text-primary" role="status"></span>
        </div>
        <!--end::로딩-->

        <template v-else>
          <!--begin::DIARY 목록-->
          <div v-if="store.activeSection === 'DIARY'" id="journal_annual_diary_list_div">
            <div v-if="store.entriesError" class="text-center text-danger py-6 fs-7">
              {{ store.entriesError }}
              <button type="button" class="btn btn-sm btn-light ms-2" @click="store.retryEntries(yy)">
                {{ t("journal.annual.entries.retry") }}
              </button>
            </div>
            <div v-else-if="!store.diaryEntries.length" class="text-center text-muted py-6 fs-7">
              {{ t('journal.annual.diary.empty') }}
            </div>
            <template v-for="group in diaryEntryGroups" :key="'diary-group-' + group.stdrdDt">
              <!--begin::날짜 헤더-->
              <div class="journal-day-header mt-4 mb-1" :data-date="group.stdrdDt">
                <div class="d-flex flex-wrap align-items-center fs-5 fw-bold">
                  <i class="bi bi-calendar3 fs-6 me-1"></i>
                  <span>{{ group.stdrdDt }}</span>
                  <span v-if="group.stdrdDt" class="fs-8 text-gray-600">
                    ({{ getWeekDayStr(group.stdrdDt, t) }})
                  </span>
                </div>
              </div>
              <!--end::날짜 헤더-->
              <!-- data-imprtc/data-refrnc 는 journal.scss 의 $journal-paired-states 셀렉터
                   (.journal-diary-item[data-imprtc="Y"] 등)와 연동해 중요=빨강·참조=노랑 좌측선을 낸다.
                   일자 엔트리(JournalEntryItem)와 동일 계약. -->
              <div
                v-for="entry in group.entries"
                :key="entry.id"
                class="journal-diary-item d-flex gap-2 py-1"
                :data-id="entry.id"
                :data-imprtc="hasEntryState(entry, 'IMPRTC') ? 'Y' : 'N'"
                :data-refrnc="hasEntryState(entry, 'REFRNC') ? 'Y' : 'N'"
                :data-stdrd-dt="entry.stdrdDt"
              >
                <!--begin::본문-->
                <div class="journal-diary-content flex-grow-1 p-2">
                  <!-- 제목 크기는 일자 엔트리(JournalEntryItem)와 동일 계약: 본문 1rem 대비 한 단계 위 fs-5 (변경 전 fs-7).
                       Prefix 소비 후 제목 앞 색상 배지를 표시하며 제목이 없어도 말머리만 남긴다. -->
                  <div v-if="entry.prefix || entry.title" class="d-flex align-items-center flex-wrap fw-bold fs-5 mb-1">
                    <span
                      v-if="entry.prefix"
                      class="badge me-2 fs-8"
                      :class="entry.prefix.textClass" :style="{ borderColor: 'currentColor' }"
                    >{{ entry.prefix.name }}</span>
                    <span v-if="entry.title">{{ entry.title }}</span>
                  </div>
                  <div
                    class="journal-content p-2 text-noti"
                    v-html="entry.markdownContent"
                  ></div>
                  <!--begin::엔트리 태그 — 저널 일자 JournalEntryItem 과 동일(밑줄 primary, bi-tag 없음, 클릭 메뉴)-->
                  <div v-if="hasEntryTags(entry)" class="d-flex flex-wrap gap-1 mt-1 ps-2">
                    <TagChip
                      v-for="tag in entry.tag?.list"
                      :key="String(tag.tagId)"
                      :name="tag.name"
                      :ctgr="tag.ctgr"
                      clickable
                      @click="openTagContextMenu($event, tag, 'JOURNAL_DIARY')"
                    />
                  </div>
                  <!--end::엔트리 태그-->
                </div>
                <!--end::본문-->
              </div>
            </template>
          </div>
          <!--end::DIARY 목록-->

          <!--begin::DREAM 목록-->
          <div v-else id="journal_annual_imprtc_dream_list_div">
            <div v-if="store.entriesError" class="text-center text-danger py-6 fs-7">
              {{ store.entriesError }}
              <button type="button" class="btn btn-sm btn-light ms-2" @click="store.retryEntries(yy)">
                {{ t("journal.annual.entries.retry") }}
              </button>
            </div>
            <div v-else-if="!store.dreamEntries.length" class="text-center text-muted py-6 fs-7">
              {{ t('journal.annual.dream.empty') }}
            </div>
            <template v-for="group in dreamEntryGroups" :key="'dream-group-' + group.stdrdDt">
              <!--begin::날짜 헤더-->
              <div class="journal-day-header mt-4 mb-1" :data-date="group.stdrdDt">
                <div class="d-flex flex-wrap align-items-center fs-5 fw-bold">
                  <i class="bi bi-calendar3 fs-6 me-1"></i>
                  <span>{{ group.stdrdDt }}</span>
                  <span v-if="group.stdrdDt" class="fs-8 text-gray-600">
                    ({{ getWeekDayStr(group.stdrdDt, t) }})
                  </span>
                </div>
              </div>
              <!--end::날짜 헤더-->
              <!-- 중요=빨강·참조=노랑 좌측선 (journal.scss $journal-paired-states 연동).
                   꿈은 꿈꾼 이름이 있을 때 data-else-dream="Y"를 파생해 별도 팔레트를 쓴다. -->
              <div
                v-for="entry in group.entries"
                :key="entry.id"
                class="journal-dream-item d-flex gap-2 py-1"
                :data-id="entry.id"
                :data-imprtc="hasEntryState(entry, 'IMPRTC') ? 'Y' : 'N'"
                :data-refrnc="hasEntryState(entry, 'REFRNC') ? 'Y' : 'N'"
                :data-else-dream="hasDreamerName(entry) ? 'Y' : 'N'"
                :data-stdrd-dt="entry.stdrdDt"
              >
                <!--begin::본문-->
                <div class="journal-dream-content flex-grow-1 p-2">
                  <!-- 제목 크기는 일자 엔트리(JournalEntryItem)와 동일 계약: 본문 1rem 대비 한 단계 위 fs-5 (변경 전 fs-7).
                       Prefix 소비 후 제목 앞 색상 배지를 표시하며 제목이 없어도 말머리만 남긴다. -->
                  <div v-if="entry.prefix || entry.title" class="d-flex align-items-center flex-wrap fw-bold fs-5 mb-1">
                    <span
                      v-if="entry.prefix"
                      class="badge me-2 fs-8"
                      :class="entry.prefix.textClass" :style="{ borderColor: 'currentColor' }"
                    >{{ entry.prefix.name }}</span>
                    <span v-if="entry.title">{{ entry.title }}</span>
                  </div>
                  <div
                    class="journal-content p-2 text-noti"
                    v-html="entry.markdownContent"
                  ></div>
                  <!--begin::엔트리 태그 — 저널 일자 JournalEntryItem 과 동일(밑줄 primary, bi-tag 없음, 클릭 메뉴)-->
                  <div v-if="hasEntryTags(entry)" class="d-flex flex-wrap gap-1 mt-1 ps-2">
                    <TagChip
                      v-for="tag in entry.tag?.list"
                      :key="String(tag.tagId)"
                      :name="tag.name"
                      :ctgr="tag.ctgr"
                      clickable
                      @click="openTagContextMenu($event, tag, 'JOURNAL_DREAM')"
                    />
                  </div>
                  <!--end::엔트리 태그-->
                </div>
                <!--end::본문-->
              </div>
            </template>
          </div>
          <!--end::DREAM 목록-->
        </template>

      </div>
      <!--end::엔트리 목록-->

    </template>

    <!--begin::상세 오류·미등록-->
    <div v-else-if="store.detailOutcome === 'failed'" class="text-center text-muted py-10 fs-6">
      <p role="alert">{{ t('journal.annual.detail.load.failure') }}</p>
      <button type="button" class="btn btn-sm btn-light-primary" @click="store.retryDetail(yy)">
        {{ t('journal.annual.detail.retry') }}
      </button>
    </div>
    <div v-else-if="store.detailOutcome === 'empty'" class="text-center text-muted py-10 fs-6">
      {{ t('journal.annual.detail.empty') }}
    </div>
    <!--end::상세 오류·미등록-->

  </div>
  <!--end::결산 상세-->
</template>

<script setup lang="ts">
import { computed, onScopeDispose, watch } from "vue";
import { useRoute } from "vue-router";
import { useJournalAnnualStore } from "@/features/journal/stores/journalAnnual";
import { useJournalTagMenu } from "@/features/journal/shared/composables/useJournalTagMenu";
import type { AnnualSection, AnnualEntryDto, AnnualTagItem, JournalAnnualReviewDto } from "@/features/journal/stores/journalAnnual";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import TagChip from "@/shared/ui/tag/TagChip.vue";
import { useAnnualTagMenu } from "@/features/journal/shared/composables/useAnnualTagMenu";
import { getWeekDayStr } from "@/features/journal/utils/journalDate";
import { hasDreamerName } from "@/features/journal/utils/journalDream";
import JournalPeriodThreadSummary from "@/features/journal/day/components/JournalPeriodThreadSummary.vue";
import TagCloud from "@/shared/ui/tag/TagCloud.vue";

const route = useRoute();
const store = useJournalAnnualStore();
const { t } = useLocaleStore();
const { openAnnualTagMenu } = useAnnualTagMenu();
const { openJournalTagMenu } = useJournalTagMenu();

const yy = computed(() => Number(route.params.yy));

/** 연간 스레드 기간 요약 조회 조건. yy가 유효할 때만 컴포넌트가 조회·렌더한다. */
const annualThreadQuery = computed(() =>
  Number.isFinite(yy.value) && yy.value > 0
    ? { viewType: "ANNUAL" as const, yy: yy.value }
    : null,
);

const hasSummaryTags = computed(() =>
  Array.isArray(store.annualDetail?.tag?.list) && store.annualDetail!.tag!.list!.length > 0
);

const reviewList = computed<JournalAnnualReviewDto[]>(() =>
  Array.isArray(store.annualDetail?.journalAnnualReviewList)
    ? store.annualDetail!.journalAnnualReviewList!
    : []
);

interface AnnualEntryGroup {
  stdrdDt: string;
  entries: AnnualEntryDto[];
}

function groupAnnualEntriesByDate(entries: AnnualEntryDto[]): AnnualEntryGroup[] {
  const groups: AnnualEntryGroup[] = [];
  const groupMap = new Map<string, AnnualEntryGroup>();

  entries.forEach((entry) => {
    const stdrdDt = entry.stdrdDt ?? "";
    let group = groupMap.get(stdrdDt);
    if (!group) {
      group = { stdrdDt, entries: [] };
      groupMap.set(stdrdDt, group);
      groups.push(group);
    }
    group.entries.push(entry);
  });

  return groups;
}

const diaryEntryGroups = computed(() => groupAnnualEntriesByDate(store.diaryEntries));
const dreamEntryGroups = computed(() => groupAnnualEntriesByDate(store.dreamEntries));

const tagCloudRows = computed(() =>
  store.activeSection === "DIARY"
    ? [
        {
          id: "journal_annual_day_tag_header",
          label: t("journal.annual.tag.day"),
          type: "DAY" as const,
          tags: store.tagRows.DAY,
          hasSeparator: true,
          contentType: "JOURNAL_DAY",
        },
        {
          id: "journal_annual_diary_tag_header",
          label: t("journal.annual.tag.diary"),
          type: "DIARY" as const,
          tags: store.tagRows.DIARY,
          hasSeparator: false,
          contentType: "JOURNAL_DIARY",
        },
      ]
    : [
        {
          id: "journal_annual_dream_tag_header",
          label: t("journal.annual.tag.dream"),
          type: "DREAM" as const,
          tags: store.tagRows.DREAM,
          hasSeparator: false,
          contentType: "JOURNAL_DREAM",
        },
      ]
);

/** 현재 라우트만 상세 방문을 소유한다. */
watch(yy, (nextYy) => {
  if (Number.isFinite(nextYy) && nextYy > 0) void store.loadDetailView(nextYy);
  else store.leaveDetailView();
}, { immediate: true, flush: "sync" });
onScopeDispose(store.leaveDetailView);

/** 탭 클릭 시 섹션 전환 + 엔트리/태그 재조회 */

async function onTabClick(section: AnnualSection) {
  if (store.activeSection === section) return;
  await store.setSection(section, yy.value);
}

/** IMPORTANT 토글 */
async function onToggleImprtc() {
  await store.toggleImprtc(yy.value);
}

/** REFERENCE 토글 */
async function onToggleRefrnc() {
  await store.toggleRefrnc(yy.value);
}

/** 리뷰 등록 모달 열기 */
function openReviewRegist() {
  const annualId = store.annualDetail?.id;
  if (!annualId) return;
  store.openReviewRegist(annualId, yy.value);
}

/** 리뷰 수정 모달 열기 */
function openReviewModify(id: number) {
  void store.openReviewModify(id);
}

/** 리뷰 삭제 */
function deleteReview(id: number) {
  void store.deleteReview(id, yy.value);
}

/**
 * 태그 컨텍스트 메뉴를 연다.
 * 태그 클라우드(공통 `TagCloud`)와 본문 인라인 태그(`AnnualTagItem`)가 함께 호출하므로
 * 두 형태를 모두 받는 구조 타입으로 받고, 식별자는 `id` -> `tagId` 순으로 확정한다.
 */
function openTagContextMenu(
  event: MouseEvent,
  tag: { id?: number | string; tagId?: number | string; name: string; ctgr?: string | null },
  contentType: string,
) {
  openJournalTagMenu(event, {
    tagId: tag.id ?? tag.tagId ?? "",
    name: tag.name,
    ctgr: tag.ctgr ?? "",
    contentType,
  });
}

/** 리뷰 태그 보유 여부 */
function hasReviewTags(rev: JournalAnnualReviewDto): boolean {
  return Array.isArray(rev.tag?.list) && rev.tag!.list!.length > 0;
}

/** 엔트리 태그 보유 여부 */
function hasEntryTags(entry: AnnualEntryDto): boolean {
  return Array.isArray(entry.tag?.list) && entry.tag!.list!.length > 0;
}

/**
 * 엔트리 상태 보유 여부 (IMPRTC=중요, REFRNC=참조).
 * 일자 엔트리(JournalEntryItem.hasState)와 같은 판정으로, journal.scss 의
 * data-imprtc/data-refrnc 셀렉터에 넘길 값을 만든다.
 */
function hasEntryState(entry: AnnualEntryDto, stateKey: string): boolean {
  return (entry.state?.list ?? []).some((s) => s?.stateKey === stateKey);
}
</script>
