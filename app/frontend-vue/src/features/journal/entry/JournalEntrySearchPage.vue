<template>
  <div class="journal-entry-search-page">
    <!--begin::컨트롤 바-->
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      <!--begin::고급 필터 토글-->
      <button
        type="button"
        class="btn btn-sm btn-light-primary d-flex align-items-center text-gray-700 fs-7 fw-bold"
        @click="showAdvanced = !showAdvanced"
      >
        <span class="svg-icon svg-icon-muted svg-icon-2 me-1">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M19.0759 3H4.72777C3.95892 3 3.47768 3.83148 3.86067 4.49814L8.56967 12.6949C9.17923 13.7559 9.5 14.9582 9.5 16.1819V19.5072C9.5 20.2189 10.2223 20.7028 10.8805 20.432L13.8805 19.1977C14.2553 19.0435 14.5 18.6783 14.5 18.273V13.8372C14.5 12.8089 14.8171 11.8056 15.408 10.964L19.8943 4.57465C20.3596 3.912 19.8856 3 19.0759 3Z" fill="rgba(0, 158, 247, 0.5)"/>
          </svg>
        </span>
        {{ t("journal.day.filter.advanced") }}
      </button>
      <!--end::고급 필터 토글-->
      <!--begin::초기화-->
      <button type="button" class="btn btn-sm btn-outline btn-light-secondary text-dark" :disabled="isActionLocked" @click="resetSearch">
        {{ t("common.reset") }}
      </button>
      <!--end::초기화-->
      <!--begin::정렬 기준 (날짜/제목)-->
      <div class="btn-group btn-group-sm" role="group" :aria-label="t('journal.entry.search.sort-field.label')">
        <button
          type="button"
          :class="['btn', sortField === 'date' ? 'btn-primary' : 'btn-light']"
          :disabled="isActionLocked"
          @click="setSortField('date')"
        >{{ t('journal.entry.search.sort-field.date') }}</button>
        <button
          type="button"
          :class="['btn', sortField === 'title' ? 'btn-primary' : 'btn-light']"
          :disabled="isActionLocked"
          @click="setSortField('title')"
        >{{ t('journal.entry.search.sort-field.title') }}</button>
      </div>
      <!--end::정렬 기준-->
      <!--begin::정렬 토글-->
      <button type="button" class="btn btn-sm btn-outline btn-light-primary px-3" :disabled="isActionLocked" :title="t('journal.entry.search.sort.tooltip')" @click="toggleSort">
        <i class="bi" :class="sort === 'asc' ? 'bi-sort-down-alt' : 'bi-sort-up'"></i>
      </button>
      <!--end::정렬 토글-->
      <!--begin::검색-->
      <button type="button" class="btn btn-sm btn-primary" :disabled="isActionLocked" @click="doSearch">
        {{ t("common.search") }}
      </button>
      <!--end::검색-->
      <!--begin::구분선-->
      <div class="border-start border-gray-300 h-25px ms-1"></div>
      <!--end::구분선-->
      <!--begin::결과 전체 복사 (split — 주 버튼=해석 포함, ▾ 드롭다운=해석 제외)-->
      <div class="btn-group" role="group">
        <!--begin::주 버튼 (해석 포함)-->
        <button type="button" class="btn btn-sm btn-outline btn-light-primary px-3 copy-split-main" :disabled="!canCopyResults" :title="t('journal.entry.search.copy-all.include.tooltip')" @click="copyAll('full')">
          <i class="bi bi-copy"></i>
        </button>
        <!--end::주 버튼-->
        <!--begin::해석 제외 드롭다운-->
        <button type="button" class="btn btn-sm btn-outline btn-light-primary copy-split-caret" :disabled="!canCopyResults" data-kt-menu-trigger="click" data-kt-menu-placement="bottom-end" :title="t('common.menu')">
          <i class="bi bi-caret-down-fill fs-9 pe-0"></i>
        </button>
        <div class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-2" data-kt-menu="true">
          <div class="menu-item px-3 my-1 cursor-pointer">
            <div class="menu-link flex-stack px-3" @click="copyAll('no-pending')">
              {{ t('journal.copy.no-pending.label') }}
              <i class="bi bi-copy fs-8"></i>
            </div>
          </div>
          <div class="menu-item px-3 my-1 cursor-pointer">
            <div class="menu-link flex-stack px-3" @click="copyAll('body')">
              {{ t('journal.entry.search.copy-all.exclude.tooltip') }}
              <i class="bi bi-clipboard fs-8"></i>
            </div>
          </div>
        </div>
        <!--end::해석 제외 드롭다운-->
      </div>
      <!--end::결과 전체 복사 (split)-->
      <!--begin::TXT 내보내기 (split — 주 버튼=해석 포함, ▾ 드롭다운=본문만/해석 제외)-->
      <div class="btn-group" role="group">
        <button type="button" class="btn btn-sm btn-outline btn-light-primary px-3 copy-split-main" :disabled="!canExportResults" :title="t('journal.entry.search.export-txt.tooltip')" @click="exportTxt(true)">
          <i class="fas fa-download"></i>
        </button>
        <button type="button" class="btn btn-sm btn-outline btn-light-primary copy-split-caret" :disabled="!canExportResults" data-kt-menu-trigger="click" data-kt-menu-placement="bottom-end" :title="t('common.menu')">
          <i class="bi bi-caret-down-fill fs-9 pe-0"></i>
        </button>
        <div class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-2" data-kt-menu="true">
          <div class="menu-item px-3 my-1 cursor-pointer">
            <div class="menu-link flex-stack px-3" @click="exportTxt(false)">
              {{ t('journal.download.body.label') }}
              <i class="fas fa-download fs-8"></i>
            </div>
          </div>
        </div>
      </div>
      <!--end::TXT 내보내기 (split)-->
      <!--begin::키워드 배지 목록 (회색 — 텍스트 검색어)-->
      <div v-if="searchKeywords.length > 0" class="d-flex flex-wrap gap-2 ms-1">
        <span
          v-for="kw in searchKeywords"
          :key="kw"
          class="badge badge-light-secondary fw-lighter d-flex align-items-center gap-2 px-3 py-2 text-gray-700 cursor-pointer"
          :title="t('journal.entry.search.keyword.remove.tooltip')"
          @click="removeKeyword(kw)"
        >
          {{ kw }}
          <i class="bi bi-x"></i>
        </span>
      </div>
      <!--end::키워드 배지 목록-->
      <!--begin::제목 조건 배지 (제목만 매칭)-->
      <div v-if="title" class="d-flex align-items-center ms-1">
        <span
          class="badge badge-light-info fw-lighter d-flex align-items-center gap-2 px-3 py-2 text-info cursor-pointer"
          :title="t('journal.entry.search.title.remove.tooltip')"
          @click="removeTitle"
        >
          {{ t('journal.entry.search.title.badge-prefix') }} {{ title }}
          <i class="bi bi-x"></i>
        </span>
      </div>
      <!--end::제목 조건 배지-->
      <!--begin::태그 배지 목록 (파란색 — #태그명)-->
      <div v-if="tagIds.length > 0" class="d-flex flex-wrap gap-2 border-start border-gray-300 ps-3">
        <span
          v-for="tagId in tagIds"
          :key="tagId"
          class="badge badge-light-primary fw-lighter d-flex align-items-center gap-2 px-3 py-2 text-primary cursor-pointer"
          :title="t('journal.entry.search.tag.remove.tooltip')"
          @click="removeTag(tagId)"
        >
<span v-if="tagCategoryLabelMap[tagId]" class="fs-9 text-muted me-1">[{{ tagCategoryLabelMap[tagId] }}]</span>#{{ tagLabelMap[tagId] ?? tagId }}
          <i class="bi bi-x"></i>
        </span>
      </div>
      <!--end::태그 배지 목록-->
      <!--begin::꿈 상태 배지 목록-->
      <div v-if="states.length > 0" class="d-flex flex-wrap gap-2 border-start border-gray-300 ps-3">
        <span
          v-for="state in states"
          :key="state"
          :class="['badge fw-lighter d-flex align-items-center gap-2 px-3 py-2 cursor-pointer', stateBadgeClass(state)]"
          :title="t('journal.entry.search.state.remove.tooltip')"
          @click="removeState(state)"
        >
          {{ getStateLabel(state) }}
          <i class="bi bi-x"></i>
        </span>
      </div>
      <!--end::꿈 상태 배지 목록-->
      <!--begin::결과 건수-->
      <div class="d-flex align-items-center gap-2 ms-auto">
        <span class="text-muted fs-8">{{ conditionSummaryLabel }}</span>
        <span v-if="resultStatusLabel" class="text-muted fs-8">{{ resultStatusLabel }}</span>
        <span class="text-muted fs-7">{{ resultLabel }}</span>
      </div>
      <!--end::결과 건수-->
    </div>
    <!--end::컨트롤 바-->

    <!--begin::고급 필터 아코디언-->
    <div v-if="searchErrorMessage" class="alert alert-warning py-3 px-4 mb-4 fs-7">
      {{ searchErrorMessage }}
    </div>

    <div v-show="showAdvanced" class="mb-4 px-4 py-3 bg-light rounded">
      <!--begin::유형 선택-->
      <div class="d-flex align-items-center gap-2 mb-3">
        <span class="fw-bold fs-7 text-gray-700 min-w-50px">{{ t("journal.entry.search.type") }}</span>
        <div class="btn-group btn-group-sm">
          <button
            type="button"
            :class="['btn', type === 'DIARY' ? 'btn-primary' : 'btn-light']"
            @click="changeType('DIARY')"
          >{{ t("common.diary") }}</button>
          <button
            type="button"
            :class="['btn', type === 'DREAM' ? 'btn-info' : 'btn-light']"
            @click="changeType('DREAM')"
          >{{ t("common.dream") }}</button>
        </div>
      </div>
      <!--end::유형 선택-->
      <!--begin::꿈 상태 선택 (복수 선택은 OR)-->
      <div v-if="type === 'DREAM'" class="d-flex align-items-center gap-2 mb-3">
        <span class="fw-bold fs-7 text-gray-700 min-w-50px">{{ t("journal.entry.search.state") }}</span>
        <div class="btn-group btn-group-sm" role="group" :aria-label="t('journal.entry.search.state')">
          <button
            type="button"
            :class="['btn', states.includes('NHTMR') ? 'btn-danger' : 'btn-light']"
            :aria-pressed="states.includes('NHTMR')"
            @click="toggleState('NHTMR')"
          >{{ t("state.nightmare") }}</button>
          <button
            type="button"
            :class="['btn', states.includes('HALLUC') ? 'btn-secondary' : 'btn-light']"
            :aria-pressed="states.includes('HALLUC')"
            @click="toggleState('HALLUC')"
          >{{ t("state.hallucination") }}</button>
        </div>
        <span class="text-muted fs-8">{{ t("journal.entry.search.state.or-hint") }}</span>
      </div>
      <!--end::꿈 상태 선택-->
      <!--begin::키워드 입력-->
      <div class="d-flex align-items-center gap-2">
        <span class="fw-bold fs-7 text-gray-700 min-w-50px">{{ t("common.keyword") }}</span>
        <input
          ref="keywordInputEl"
          v-model="keywordInput"
          type="text"
          class="form-control form-control-sm journal-entry-search-input"
          :placeholder="t('journal.entry.search.keyword.placeholder')"
          :title="t('journal.entry.search.input.enter-to-add')"
          maxlength="200"
          @keydown.enter.prevent="addKeyword"
        />
        <button type="button" class="btn btn-sm btn-light-primary w-100px" @click="addKeyword">
          + {{ t("common.add") }}
        </button>
      </div>
      <div class="text-muted fs-8 mt-1" style="padding-left: 60px;">
        {{ t("journal.entry.search.input.enter-to-add") }}
      </div>
      <!--end::키워드 입력-->
      <!--begin::제목 검색 입력 (제목만 매칭 — 키워드는 제목+본문)-->
      <div class="d-flex align-items-center gap-2 mt-3">
        <span class="fw-bold fs-7 text-gray-700 min-w-50px">{{ t('journal.entry.search.title.label') }}</span>
        <input
          v-model="titleInput"
          type="text"
          class="form-control form-control-sm journal-entry-search-input"
          :placeholder="t('journal.entry.search.title.placeholder')"
          maxlength="100"
          @keydown.enter.prevent="doSearch"
        />
        <button type="button" class="btn btn-sm btn-light-primary w-100px" @click="doSearch">
          <i class="bi bi-search"></i>
        </button>
      </div>
      <!--end::제목 검색 입력-->
      <!--begin::태그 입력-->
      <div class="d-flex align-items-center gap-2 mt-3">
        <span class="fw-bold fs-7 text-gray-700 min-w-50px">{{ t("common.tag") }}</span>
        <input
          v-model="tagInput"
          type="text"
          class="form-control form-control-sm journal-entry-search-input"
          :placeholder="t('journal.entry.search.tag.placeholder')"
          :title="tagInputTitle"
          maxlength="100"
          list="journal-entry-search-tag-options"
          autocomplete="off"
          :disabled="isTagCategoryChoicePending"
          @focus="ensureTagSelectorData()"
          @keydown.enter.prevent="addTagFromInput"
        />
        <datalist id="journal-entry-search-tag-options">
          <option
            v-for="tagName in tagNameOptions"
            :key="tagName"
            :value="tagName"
          />
        </datalist>
        <button type="button" class="btn btn-sm btn-light-primary w-100px" :disabled="isTagCategoryChoicePending" @click="addTagFromInput">
          + {{ t("common.add") }}
        </button>
      </div>
      <div class="text-muted fs-8 mt-1" style="padding-left: 60px;">
        {{ tagInputHint }}
      </div>
      <div v-if="tagCategoryChoices.length > 0" class="d-flex align-items-center gap-2 mt-2" style="padding-left: 60px;">
        <span class="text-muted fs-8">{{ t("journal.entry.search.category.select") }}</span>
        <button
          v-for="ctgr in tagCategoryChoices"
          :key="ctgr"
          type="button"
          class="btn btn-xs btn-light-primary"
          @click="selectTagCategory(ctgr)"
        >
          {{ ctgr || t("journal.entry.search.category.none") }}
        </button>
        <button type="button" class="btn btn-xs btn-light-secondary" @click="cancelTagCategoryChoice">
          {{ t("common.cancel") }}
        </button>
      </div>
      <div v-if="hasPendingSearchInputs" class="text-primary fs-8 mt-3" style="padding-left: 60px;">
        {{ t("journal.entry.search.pending-inputs") }}
      </div>
      <!--end::태그 입력-->
    </div>
    <!--end::고급 필터 아코디언-->

    <!--begin::결과 목록-->
    <div v-if="!hasSearchConditions" class="text-muted fs-7 py-10">
      <div class="mb-3">{{ t("journal.entry.search.no-condition") }}</div>
      <button type="button" class="btn btn-sm btn-light-primary" @click="openConditionEditor">
        {{ t("journal.entry.search.add-condition") }}
      </button>
    </div>
    <div v-else-if="loading && entries.length === 0" class="text-muted fs-7 py-10">{{ t("journal.entry.search.loading") }}</div>
    <div v-else-if="!loading && !searchErrorMessage && searchAttempted && entries.length === 0" class="text-muted fs-7 py-10">
      <div class="mb-3">{{ t("common.search.rslt.empty") }}</div>
      <button type="button" class="btn btn-sm btn-light-primary" @click="openConditionEditor">
        {{ t("journal.entry.search.refine-condition") }}
      </button>
    </div>
    <div v-else class="d-flex flex-column">
      <div v-if="loading" class="text-muted fs-8 px-2 pb-2">
        {{ t("journal.entry.search.refreshing.keep-previous") }}
      </div>
      <!--begin::일괄 태그 — 전체 선택 + 액션 바 (검색 화면 전용)-->
      <div class="d-flex align-items-center gap-2 px-2 pb-1">
        <input
          type="checkbox"
          class="form-check-input"
          :checked="allSelected"
          :title="t('journal.entry.bulk-tag.select-all')"
          @change="toggleSelectAll"
        />
        <span class="text-muted fs-8">{{ t("journal.entry.bulk-tag.select-all") }}</span>
      </div>
      <div v-if="lastBulkAction" class="d-flex align-items-center gap-2 px-2 pb-1">
        <span class="text-muted fs-8">{{ t("journal.entry.bulk-tag.undo-available") }}</span>
        <button type="button" class="btn btn-sm btn-light-warning py-1" :disabled="bulkActionInProgress" @click="undoLastBulk">
          <i class="bi bi-arrow-counterclockwise pe-1"></i>{{ t("journal.entry.bulk-tag.undo") }}
        </button>
      </div>
      <div
        v-if="selectedCount > 0"
        class="d-flex flex-wrap align-items-center gap-2 border rounded bg-light-primary p-2 mb-2 mx-2 sticky-top"
        style="top: 0; z-index: 5;"
      >
        <span class="fw-bold fs-7 text-nowrap">{{ t("journal.entry.bulk-tag.selected-count").replace("{n}", String(selectedCount)) }}</span>
        <div class="input-group input-group-sm" style="width: 220px;">
          <input
            v-model="bulkTagInput"
            type="text"
            class="form-control form-control-sm"
            :placeholder="t('journal.entry.search.tag.placeholder')"
            list="journal-entry-search-tag-options"
            autocomplete="off"
            :disabled="isBulkTagCategoryChoicePending"
            @focus="ensureTagSelectorData()"
            @keydown.enter.prevent="addBulkTagFromInput"
          />
          <button type="button" class="btn btn-sm btn-light-primary" :disabled="isBulkTagCategoryChoicePending" @click="addBulkTagFromInput">+ {{ t("common.add") }}</button>
        </div>
        <span
          v-for="tid in bulkTagIds"
          :key="tid"
          class="badge badge-light-primary d-inline-flex align-items-center gap-1"
        >
          <span v-if="bulkTagCategory(tid)" class="fs-9 text-muted me-1">[{{ bulkTagCategory(tid) }}]</span>{{ bulkTagLabel(tid) }}
          <button type="button" class="btn-close" style="font-size:.55rem" :aria-label="t('common.delete')" @click="removeBulkTag(tid)"></button>
        </span>
        <div class="ms-auto d-flex gap-1">
          <button type="button" class="btn btn-sm btn-primary" :disabled="!canApplyBulk" @click="applyBulkTag('ADD')">{{ t("journal.entry.bulk-tag.op.add") }}</button>
          <button type="button" class="btn btn-sm btn-light-danger" :disabled="!canApplyBulk" @click="applyBulkTag('REMOVE')">{{ t("journal.entry.bulk-tag.op.remove") }}</button>
        </div>
        <!--begin::일괄 태그 카테고리 선택 (이름이 다중 카테고리일 때만 — 검색 조건 입력과 동일 계약)-->
        <div v-if="isBulkTagCategoryChoicePending" class="d-flex align-items-center flex-wrap gap-2 w-100">
          <span class="text-muted fs-8">{{ t("journal.entry.search.category.select") }}</span>
          <button
            v-for="ctgr in bulkTagCategoryChoices"
            :key="ctgr"
            type="button"
            class="btn btn-xs btn-light-primary"
            @click="selectBulkTagCategory(ctgr)"
          >
            {{ ctgr || t("journal.entry.search.category.none") }}
          </button>
          <button type="button" class="btn btn-xs btn-light-secondary" @click="cancelBulkTagCategoryChoice">
            {{ t("common.cancel") }}
          </button>
        </div>
        <!--end::일괄 태그 카테고리 선택-->
      </div>
      <!--end::일괄 태그-->
      <div class="text-muted fs-8 px-2 pb-2">
        {{ resultSummaryLabel }}
      </div>
      <template v-for="(entry, idx) in entries" :key="entry.id">
        <!--begin::월 구분선 (월이 바뀔 때만)-->
        <div
          v-if="idx === 0 || getYyMm(entry.stdrdDt) !== getYyMm(entries[idx - 1].stdrdDt)"
          class="d-flex align-items-center gap-3 my-4"
        >
          <div class="flex-grow-1 border-bottom border-gray-300"></div>
          <span class="text-muted fs-7 fw-bold text-nowrap">{{ getYyMmLabel(entry.stdrdDt) }}</span>
          <div class="flex-grow-1 border-bottom border-gray-300"></div>
        </div>
        <!--end::월 구분선-->
        <!--begin::날짜 헤더 (날짜가 바뀔 때만)-->
        <div
          v-if="idx === 0 || entry.stdrdDt !== entries[idx - 1].stdrdDt"
          class="d-flex align-items-center gap-2 fw-bold fs-6 ps-2 pt-3 pb-1"
          :class="entry.isHolyday ? 'text-danger' : 'text-gray-700'"
        >
          <span>{{ entry.stdrdDt }}</span>
          <span
            v-if="entry.stdrdDt"
            class="fs-7"
            :class="entry.isHolyday ? 'text-danger' : 'text-muted'"
          >({{ getDisplayWeekDayStr(entry.stdrdDt) }})</span>
          <span v-if="entry.holydayNm" class="fs-7 fw-normal text-muted text-truncate">{{ entry.holydayNm }}</span>
          <span v-if="entry.stdrdDt" class="badge badge-light-secondary fw-lighter">
            {{ getDateEntryCountLabel(entry.stdrdDt) }}
          </span>
          <!--begin::이 날짜 엔트리 복사 (split — 주 버튼=전체/해석 포함, ▾ 드롭다운=본문만/해석 제외)-->
          <div v-if="entry.stdrdDt" class="btn-group" role="group">
            <button
              type="button"
              class="btn btn-xs btn-icon btn-light-primary copy-split-main"
              :title="t('journal.entry.search.copy-date.include.tooltip')"
              @click="copyDate(entry.stdrdDt, 'full')"
            >
              <i class="bi bi-copy fs-8"></i>
            </button>
            <button
              type="button"
              class="btn btn-xs btn-icon btn-light-primary copy-split-caret"
              data-kt-menu-trigger="click"
              data-kt-menu-placement="bottom-end"
              :title="t('common.menu')"
            >
              <i class="bi bi-caret-down-fill fs-9 pe-0"></i>
            </button>
            <div class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-2" data-kt-menu="true">
              <div class="menu-item px-3 my-1 cursor-pointer">
                <div class="menu-link flex-stack px-3" @click="copyDate(entry.stdrdDt, 'no-pending')">
                  {{ t('journal.copy.no-pending.label') }}
                  <i class="bi bi-copy fs-8"></i>
                </div>
              </div>
              <div class="menu-item px-3 my-1 cursor-pointer">
                <div class="menu-link flex-stack px-3" @click="copyDate(entry.stdrdDt, 'body')">
                  {{ t('journal.entry.search.copy-date.exclude.tooltip') }}
                  <i class="bi bi-clipboard fs-8"></i>
                </div>
              </div>
            </div>
          </div>
          <!--end::이 날짜 엔트리 복사 (split)-->
          <button
            v-if="entry.stdrdDt"
            type="button"
            class="btn btn-xs btn-icon btn-light-primary"
            :title="t('journal.entry.search.open-daily.tooltip')"
            @click="openDailyView(entry.stdrdDt)"
          >
            <i class="bi bi-box-arrow-up-right fs-8"></i>
          </button>
          <span v-if="blockedDailyDate === entry.stdrdDt" class="fs-8 fw-normal" role="status">
            {{ t("journal.day.popup-blocked") }}
            <a :href="blockedDailyHref" data-daily-popup-fallback>{{ t("journal.day.open-current-tab") }}</a>
          </span>
        </div>
        <!--end::날짜 헤더-->
        <div class="d-flex align-items-start gap-2">
          <input
            type="checkbox"
            class="form-check-input mt-3 flex-shrink-0"
            :checked="isEntrySelected(entry.id)"
            :title="t('journal.entry.bulk-tag.select-entry')"
            @change="toggleEntrySelection(entry.id)"
          />
          <div class="flex-grow-1 min-w-0">
            <JournalSearchMatchSummary :match="entry.searchMatch" />
            <JournalEntryItem
              :dom-id="entry.id ? 'journal-entry-search-' + entry.id : undefined"
              :entry="entry"
              :is-dream="entry.contentType === 'JOURNAL_DREAM'"
            />
          </div>
        </div>
      </template>
    </div>
    <!--end::결과 목록-->

    <!--begin::모달 컨테이너-->
    <JournalEntryRegistModal
      @prepare-success="onEntrySavePrepare"
      @success="onEntrySaveSuccess"
    />
    <JournalReflectionRegistModal />
    <CommentRegistModal @saved="refreshAfterCommentSaved" />
    <CommentListModal />
    <HistoryModal @success="onHistorySuccess" />
    <RelatedContentAddModal />
    <TagContextMenu />
    <TagProfileModal @success="onTagProfileSuccess" />
    <!--end::모달 컨테이너-->
  </div>
</template>

<script setup lang="ts">
/**
 * JournalEntrySearchPage.vue
 * 저널 엔트리(일기/꿈) 검색 전체 페이지 (팝업 전용).
 * JournalEntryItem 을 그대로 사용해 저널 일자 목록과 동일한 UI·컨텍스트 메뉴 제공.
 * 레거시 journal_entry_search_module.ts 의 멀티키워드·멀티태그 AND 검색을 Vue SPA 로 재현.
 */
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import axios from "axios";
import Swal from "sweetalert2/dist/sweetalert2.js";
import { swalAlert, swalConfirm, swalFire, swalRequestError } from "@/shared/utils/swal";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import type { JournalEntryDto } from "@/features/journal/stores/journal";
import { registerJournalEntrySearchHost } from "@/features/journal/utils/journalEntryHostRefresh";
import { getWeekDayStr } from "@/features/journal/utils/journalDate";
import { htmlToPlainText } from "@/shared/utils/htmlToPlainText";
import {
  appendReflectionsToCopyText,
  type CopyReflectionMode,
} from "@/features/journal/utils/journalCopyReflection";
import { useJournalDailyPopup } from "@/features/journal/utils/useJournalDailyPopup";
import { reinitMetronicAfterDom } from "@/shared/utils/metronicReinit";
import {
  buildEntrySearchParams,
  buildEntrySearchRouteQuery,
  parseEntrySearchQuery,
  type EntrySearchCondition,
} from "@/features/journal/utils/entrySearchQuery";
import JournalEntryItem from "./components/JournalEntryItem.vue";
import JournalSearchMatchSummary from "./components/JournalSearchMatchSummary.vue";
import JournalEntryRegistModal from "./modals/JournalEntryRegistModal.vue";
import JournalReflectionRegistModal from "../reflection/modals/JournalReflectionRegistModal.vue";
import CommentRegistModal from "@/features/attachable/CommentRegistModal.vue";
import { useJournalCommentRefresh } from "@/features/journal/shared/composables/useJournalCommentRefresh";
import CommentListModal from "@/features/attachable/CommentListModal.vue";
import HistoryModal from "@/features/attachable/HistoryModal.vue";
import RelatedContentAddModal from "../shared/modals/RelatedContentAddModal.vue";
import TagContextMenu from "@/shared/ui/tag/TagContextMenu.vue";
import TagProfileModal from "@/features/attachable/TagProfileModal.vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { useEntryBulkTag } from "./composables/useEntryBulkTag";
import { useSearchTagCatalog } from "./composables/useSearchTagCatalog";

interface JournalEntrySaveEvent {
  entryId?: number | string;
  stdrdDt?: string;
  isModify?: boolean;
}

interface JournalEntrySavePrepareEvent extends JournalEntrySaveEvent {
  waitUntil: (task: Promise<void>) => void;
}


const route = useRoute();
const router = useRouter();
const threadStore = useJournalThreadStore();
const { t } = useLocaleStore();

const entries = ref<JournalEntryDto[]>([]);
/** 늦은 이전 조건의 응답은 현재 결과와 검색 근거를 덮어쓰지 않는다. */
let latestEntriesRequest = 0;
let routeEntriesLoad: Promise<void> | undefined;
let searchDisposed = false;
onScopeDispose(() => { latestEntriesRequest++; searchDisposed = true; });
const loading = ref(false);
const actionInProgress = ref(false);
const conditionChangedMessage = ref("");
const keywordInput = ref("");
const keywordInputEl = ref<HTMLInputElement | null>(null);
const tagInput = ref("");
const pendingTagName = ref("");
const tagCategoryChoices = ref<string[]>([]);
type SearchTagChoice = { name: string; category: string };
let resumeAfterTagChoice: ((choice: SearchTagChoice) => void) | undefined;
const showAdvanced = ref(false);

const type = ref("DIARY");
const sort = ref("desc");
/** 정렬 기준 축: "date"(기본) | "title" */
const sortField = ref("date");
const tagIds = ref<string[]>([]);

// ===== 태그 카탈로그·라벨·정규화 데이터층 — 상태·동작은 useSearchTagCatalog 컴포저블로 이관 =====
const {
  tagCatalog,
  tagCategoryMap,
  tagLabelMap,
  tagCategoryLabelMap,
  tagNameOptions,
  cacheTagName,
  cacheTagCategory,
  hydrateTagNamesFromEntries,
  hydrateMissingTagNames,
  ensureTagSelectorData,
  findKnownTagName,
} = useSearchTagCatalog({ type, tagIds });

const searchKeywords = ref<string[]>([]);
/** 꿈 전용 상태 검색 조건. URL에는 NHTMR/HALLUC만 보존하며 복수 선택은 OR로 조회한다. */
const states = ref<string[]>([]);
/** 제목 전용 검색 — 적용된 조건(URL SSOT)과 입력 박스를 분리한다(키워드 패턴과 동일). */
const title = ref("");
const titleInput = ref("");
const searchAttempted = ref(false);
const searchErrorMessage = ref("");

// ===== 일괄 태그 (검색 결과에서 선택한 엔트리에 기존 태그 ADD/REMOVE) — 상태·동작은 useEntryBulkTag 컴포저블로 이관 =====
const {
  selectedCount,
  allSelected,
  canApplyBulk,
  isBulkTagCategoryChoicePending,
  isEntrySelected,
  toggleEntrySelection,
  toggleSelectAll,
  bulkTagInput,
  bulkTagIds,
  bulkTagCategoryChoices,
  bulkActionInProgress,
  lastBulkAction,
  bulkTagLabel,
  bulkTagCategory,
  addBulkTagFromInput,
  selectBulkTagCategory,
  cancelBulkTagCategoryChoice,
  removeBulkTag,
  applyBulkTag,
  undoLastBulk,
} = useEntryBulkTag({
  t,
  entries,
  type,
  tagCatalog,
  tagCategoryMap,
  tagCategoryLabelMap,
  ensureTagSelectorData,
  findKnownTagName,
  cacheTagName,
  cacheTagCategory,
  reloadEntries: loadEntries,
});

const hasSearchConditions = computed(() =>
  searchKeywords.value.length > 0
  || tagIds.value.length > 0
  || states.value.length > 0
  || title.value.trim().length > 0,
);
const hasPendingSearchInputs = computed(() => keywordInput.value.trim().length > 0 || tagInput.value.trim().length > 0
  || titleInput.value.trim() !== title.value);
const isTagCategoryChoicePending = computed(() => tagCategoryChoices.value.length > 0);
const isActionLocked = computed(() => loading.value || actionInProgress.value);
const canCopyResults = computed(() => !isActionLocked.value
  && ((!searchErrorMessage.value && entries.value.length > 0) || hasPendingSearchInputs.value));
const canExportResults = computed(() => !isActionLocked.value && (hasSearchConditions.value || hasPendingSearchInputs.value));
const resultLabel = computed(() => t("journal.entry.search.result-count").replace("{0}", String(entries.value.length)));
const resultSummaryLabel = computed(() =>
  t("journal.entry.search.result-summary")
    .replace("{0}", String(entries.value.length))
    .replace("{1}", String(resultDateCount.value))
    .replace("{2}", String(resultMonthCount.value))
);
const typeLabel = computed(() => type.value === "DREAM" ? t("common.dream") : t("common.diary"));
const sortLabel = computed(() => sort.value === "asc" ? t("journal.entry.search.sort.asc") : t("journal.entry.search.sort.desc"));
const resultStatusLabel = computed(() => {
  if (!hasSearchConditions.value) return "";
  if (loading.value && entries.value.length > 0) return t("journal.entry.search.refreshing");
  if (conditionChangedMessage.value) return conditionChangedMessage.value;
  return t("journal.entry.search.result-basis");
});
const conditionSummaryLabel = computed(() =>
  t("journal.entry.search.condition-summary")
    .replace("{0}", typeLabel.value)
    .replace("{1}", sortLabel.value)
    .replace("{2}", String(searchKeywords.value.length))
    .replace("{3}", String(tagIds.value.length))
    .replace("{4}", String(states.value.length))
);

const resultDateCount = computed(() => new Set(entries.value.map((entry) => entry.stdrdDt).filter(Boolean)).size);
const resultMonthCount = computed(() => new Set(entries.value.map((entry) => getYyMm(entry.stdrdDt)).filter(Boolean)).size);
const tagInputHint = computed(() => isTagCategoryChoicePending.value
  ? t("journal.entry.search.tag.category.pending")
  : t("journal.entry.search.input.enter-to-add"));
const tagInputTitle = computed(() => isTagCategoryChoicePending.value
  ? t("journal.entry.search.tag.category.pending")
  : t("journal.entry.search.input.enter-to-add"));

/** route query 를 파싱해 로컬 ref 에 반영한다. */
function syncFromRoute(): void {
  const cond = parseEntrySearchQuery(route.query);
  type.value = cond.type;
  sort.value = cond.sort;
  sortField.value = cond.sortField;
  tagIds.value = cond.tagIds;
  searchKeywords.value = cond.searchKeywords;
  states.value = cond.states;
  title.value = cond.title;
  titleInput.value = cond.title;
  keywordInput.value = "";
  tagInput.value = "";
  cancelTagCategoryChoice();
  searchErrorMessage.value = "";
}

watch(() => route.fullPath, () => {
  syncFromRoute();
  routeEntriesLoad = loadEntries();
}, { immediate: true });

async function loadEntries(): Promise<void> {
  const requestId = ++latestEntriesRequest;
  if (!hasSearchConditions.value) {
    entries.value = [];
    loading.value = false;
    searchAttempted.value = false;
    searchErrorMessage.value = "";
    conditionChangedMessage.value = "";
    return;
  }

  loading.value = true;
  searchAttempted.value = true;
  searchErrorMessage.value = "";
  try {
    const params = buildEntrySearchParams({
      type: type.value,
      sort: sort.value,
      sortField: sortField.value,
      tagIds: tagIds.value,
      searchKeywords: searchKeywords.value,
      states: states.value,
      title: title.value,
    });

    params.set("includeSearchMatches", "true");
    const res = await axios.get("/api/journal/entries", { params });
    if (requestId !== latestEntriesRequest) return;
    if (!res.data?.rslt) {
      console.error("[JournalEntrySearchPage] entry search soft-fail", { message: res.data?.message });
      searchErrorMessage.value = (res.data?.message as string | undefined)
        ?? t("journal.entry.search.load.failure.keep-previous").replace("{0}", String(entries.value.length));
      return;
    }
    entries.value = res.data?.rsltList ?? [];
    conditionChangedMessage.value = "";
    hydrateTagNamesFromEntries(entries.value);
    void hydrateMissingTagNames();
  } catch (e: unknown) {
    if (requestId !== latestEntriesRequest) return;
    console.error("[JournalEntrySearchPage] entry search failed", e);
    searchErrorMessage.value = t("journal.entry.search.load.failure.keep-previous")
      .replace("{0}", String(entries.value.length));
  } finally {
    if (requestId === latestEntriesRequest) {
      loading.value = false;
      void reinitMetronicAfterDom();
    }
  }
}

let latestDirectTagRequest = 0;
watch([() => route.fullPath, tagInput], () => { latestDirectTagRequest++; }, { flush: "sync" });

async function addTagFromInput(): Promise<boolean> {
  const requestId = ++latestDirectTagRequest;
  const selectedType = type.value;
  const enteredTag = tagInput.value;
  const ready = await ensureTagSelectorData();
  if (searchDisposed || requestId !== latestDirectTagRequest || selectedType !== type.value) return false;
  if (!ready) {
    void swalAlert(t("journal.entry.search.tag.catalog.load.failure"));
    return false;
  }
  const tagName = findKnownTagName(enteredTag);
  const categories = tagCategoryMap.value[tagName] ?? [];
  if (!tagName || categories.length === 0) {
    void swalAlert(t("journal.entry.search.tag.select-existing"));
    return false;
  }
  if (categories.length === 1) {
    return addTagByNameAndCategory(tagName, categories[0]);
  }
  pendingTagName.value = tagName;
  tagCategoryChoices.value = categories;
  return false;
}

function selectTagCategory(ctgr: string): void {
  const name = pendingTagName.value;
  const resume = resumeAfterTagChoice;
  if (resume) {
    cancelTagCategoryChoice();
    resume({ name, category: ctgr });
  } else {
    void addTagByNameAndCategory(name, ctgr);
  }
}

function cancelTagCategoryChoice(): void {
  pendingTagName.value = "";
  tagCategoryChoices.value = [];
  resumeAfterTagChoice = undefined;
}

function findTagId(tagName: string, ctgr: string): string | number | undefined {
  const matchedTag = tagCatalog.value.find((tag) =>
    String(tag.name ?? "") === tagName && String(tag.ctgr ?? "") === ctgr
  );
  return matchedTag?.id ?? matchedTag?.tagId;
}

async function addTagByNameAndCategory(tagName: string, ctgr: string): Promise<boolean> {
  const tagId = findTagId(tagName, ctgr);
  if (tagId === undefined || tagId === null) {
    console.warn("[JournalEntrySearchPage] selected tag id not found.", { tagName, ctgr });
    void swalAlert(t("journal.entry.search.tag.not-found"));
    return false;
  }

  const nextTagId = String(tagId);
  cacheTagName(nextTagId, tagName);
  cacheTagCategory(nextTagId, ctgr);
  tagInput.value = "";
  cancelTagCategoryChoice();
  if (tagIds.value.includes(nextTagId)) {
    void swalAlert(t("journal.entry.search.tag.duplicate"));
    return false;
  }
  await pushQuery({ tagIds: [...tagIds.value, nextTagId] });
  return true;
}

async function scrollToSearchEntry(entryId?: number | string): Promise<void> {
  await nextTick();
  window.requestAnimationFrame(() => {
    const el = entryId
      ? document.getElementById(`journal-entry-search-${entryId}`)
      : null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      console.warn("[JournalEntrySearchPage] saved entry scroll target not found.", { entryId });
    }
  });
}

/** 현재 로컬 ref 상태를 URL query 로 replace한다. */
async function pushQuery(overrides: Partial<{ type: string; sort: string; sortField: string; tagIds: string[]; searchKeywords: string[]; states: string[]; title: string }> = {}, statusMessage = ""): Promise<void> {
  conditionChangedMessage.value = statusMessage;
  const t = overrides.type ?? type.value;
  const s = overrides.sort ?? sort.value;
  const sf = overrides.sortField ?? sortField.value;
  const ids = overrides.tagIds ?? tagIds.value;
  const kws = overrides.searchKeywords ?? searchKeywords.value;
  const sts = overrides.states ?? states.value;
  const ttl = overrides.title ?? title.value;
  const query = buildEntrySearchRouteQuery({ type: t, sort: s, sortField: sf, tagIds: ids, searchKeywords: kws, states: sts, title: ttl });
  await router.replace({ name: "journal-entry-search", query });
}

/** 키워드 추가. 중복 입력은 사용자에게 알려 검색 조건 변화가 없음을 명시한다. */
async function addKeyword(): Promise<boolean> {
  const kw = keywordInput.value.trim();
  if (!kw) return false;
  if (searchKeywords.value.map((k) => k.toLowerCase()).includes(kw.toLowerCase())) {
    keywordInput.value = "";
    void swalAlert(t("journal.entry.search.keyword.duplicate"));
    return false;
  }
  const next = [...searchKeywords.value, kw];
  keywordInput.value = "";
  await pushQuery({ searchKeywords: next });
  return true;
}

/** 키워드 배지 X 클릭 → 제거 후 재검색 */
function removeKeyword(kw: string): void {
  pushQuery(
    { searchKeywords: searchKeywords.value.filter((k) => k !== kw) },
    t("journal.entry.search.condition.keyword-removed"),
  );
}

/** 태그 배지 X 클릭 → 캐시·URL 에서 제거 후 재검색 */
function removeTag(tagId: string): void {
  delete tagLabelMap.value[tagId];
  pushQuery(
    { tagIds: tagIds.value.filter((id) => id !== tagId) },
    t("journal.entry.search.condition.tag-removed"),
  );
}

/** 꿈 상태 배지 X 클릭 → 제거 후 재검색 */
function removeState(state: string): void {
  void pushQuery(
    { states: states.value.filter((key) => key !== state) },
    t("journal.entry.search.condition.state-changed"),
  );
}

/** 꿈 상태 토글. 복수 선택 시 백엔드 state EXISTS/IN 계약에 따라 OR로 검색한다. */
function toggleState(state: "NHTMR" | "HALLUC"): void {
  const nextStates = states.value.includes(state)
    ? states.value.filter((key) => key !== state)
    : [...states.value, state];
  void pushQuery({ states: nextStates }, t("journal.entry.search.condition.state-changed"));
}

function getStateLabel(state: string): string {
  return state === "HALLUC" ? t("state.hallucination") : t("state.nightmare");
}

function stateBadgeClass(state: string): string {
  return state === "HALLUC" ? "badge-light-secondary text-gray-700" : "badge-light-danger text-danger";
}

/** 검색 실행 (고급 필터 아코디언의 "검색" 버튼) */
function doSearch(): void {
  void runSearch();
}

async function runSearch(choice?: SearchTagChoice): Promise<void> {
  if (isActionLocked.value) return;
  actionInProgress.value = true;
  try {
    const committed = await finalizePendingSearchInputs(c => { void runSearch(c); }, choice);
    if (!committed || committed === "updated") return;
    if (!hasSearchConditions.value) {
      entries.value = [];
      searchAttempted.value = false;
      searchErrorMessage.value = "";
      conditionChangedMessage.value = "";
      return;
    }
    await loadEntries();
  } finally {
    actionInProgress.value = false;
  }
}

/** 실행할 조건을 먼저 하나로 확정하고, 검증을 마친 뒤 주소를 한 번만 바꾼다. */
async function finalizePendingSearchInputs(
  resume: (choice: SearchTagChoice) => void,
  choice?: SearchTagChoice,
): Promise<"unchanged" | "updated" | null> {
  if (!hasPendingSearchInputs.value) return "unchanged";
  const sourcePath = route.fullPath;
  const keyword = keywordInput.value.trim();
  const rawTag = tagInput.value.trim();
  const draftTitle = titleInput.value.trim();
  const next: EntrySearchCondition = parseEntrySearchQuery(route.query);

  if (keyword) {
    if (next.searchKeywords.some(k => k.toLowerCase() === keyword.toLowerCase())) {
      keywordInput.value = "";
      void swalAlert(t("journal.entry.search.keyword.duplicate"));
      return null;
    }
    next.searchKeywords.push(keyword);
  }
  if (rawTag) {
    const ready = await ensureTagSelectorData();
    if (searchDisposed || route.fullPath !== sourcePath || type.value !== next.type
      || tagInput.value.trim() !== rawTag || keywordInput.value.trim() !== keyword
      || titleInput.value.trim() !== draftTitle) return null;
    if (!ready) {
      void swalAlert(t("journal.entry.search.tag.catalog.load.failure"));
      return null;
    }
    const name = findKnownTagName(rawTag);
    const categories = tagCategoryMap.value[name] ?? [];
    if (!name || !categories.length) {
      void swalAlert(t("journal.entry.search.tag.select-existing"));
      return null;
    }
    const category = categories.length === 1 ? categories[0]
      : choice?.name === name && categories.includes(choice.category) ? choice.category : undefined;
    if (category === undefined) {
      pendingTagName.value = name;
      tagCategoryChoices.value = categories;
      resumeAfterTagChoice = resume;
      return null;
    }
    const tagId = findTagId(name, category);
    if (tagId == null) {
      void swalAlert(t("journal.entry.search.tag.not-found"));
      return null;
    }
    const id = String(tagId);
    if (next.tagIds.includes(id)) {
      tagInput.value = "";
      cancelTagCategoryChoice();
      void swalAlert(t("journal.entry.search.tag.duplicate"));
      return null;
    }
    next.tagIds.push(id);
    cacheTagName(id, name);
    cacheTagCategory(id, category);
  }

  next.title = draftTitle;
  const query = buildEntrySearchRouteQuery(next);
  const expected = parseEntrySearchQuery(query);
  await pushQuery(next);
  await nextTick();
  if (searchDisposed || route.fullPath === sourcePath
    || JSON.stringify(parseEntrySearchQuery(route.query)) !== JSON.stringify(expected)) return null;
  return "updated";
}

async function openConditionEditor(): Promise<void> {
  showAdvanced.value = true;
  await nextTick();
  keywordInputEl.value?.focus();
}

/** 정렬 토글 */
function toggleSort(): void {
  pushQuery({ sort: sort.value === "desc" ? "asc" : "desc" }, t("journal.entry.search.condition.sort-changed"));
}

/** 정렬 기준 변경 (날짜/제목) */
function setSortField(field: string): void {
  if (sortField.value === field) return;
  pushQuery({ sortField: field }, t("journal.entry.search.condition.sort-changed"));
}

/** 제목 조건 제거 → 재검색 */
function removeTitle(): void {
  titleInput.value = "";
  void pushQuery({ title: "" }, t("journal.entry.search.condition.title-changed"));
}

/** 유형 변경 (키워드·태그 유지) */
function changeType(newType: string): void {
  tagInput.value = "";
  cancelTagCategoryChoice();
  pushQuery(
    { type: newType, states: newType === "DREAM" ? states.value : [] },
    t("journal.entry.search.condition.type-changed"),
  );
}

/** 초기화 */
function resetSearch(): void {
  tagLabelMap.value = {};
  entries.value = [];
  searchAttempted.value = false;
  searchErrorMessage.value = "";
  conditionChangedMessage.value = "";
  void router.replace({ name: "journal-entry-search", query: { type: type.value } });
}

/** TXT 내보내기. 레거시 exportUrl = /api/journal/entries/export */
async function exportTxt(includeReflection = true, choice?: SearchTagChoice): Promise<void> {
  if (isActionLocked.value) return;
  actionInProgress.value = true;
  try {
    if (!await finalizePendingSearchInputs(c => { void exportTxt(includeReflection, c); }, choice)) return;
    if (!hasSearchConditions.value) {
      void swalAlert(t("journal.entry.search.condition.required"));
      return;
    }
    const params = buildEntrySearchParams({
      type: type.value,
      sort: sort.value,
      sortField: sortField.value,
      tagIds: tagIds.value,
      searchKeywords: searchKeywords.value,
      states: states.value,
      title: title.value,
    });
    window.location.href = `/api/journal/entries/export?${params.toString()}&includeReflection=${includeReflection}`;
  } finally {
    actionInProgress.value = false;
  }
}

/** 일자 뷰를 새 창으로 연다. */
const { blockedDailyDate, blockedDailyHref, openDailyView } = useJournalDailyPopup();

/**
 * 검색 팝업에서 엔트리 저장(등록·수정) 성공 시 검색 결과를 재조회한다.
 * <p>
 * 변경 전에는 수정 대상 엔트리를 상세 조회해 자리에서 부분 교체(splice)했다. 그 방식은
 * 목록에 남아 있는 엔트리의 내용만 갱신할 뿐, 검색 조건(`tagIds` AND) 기준 소속 변화를
 * 반영하지 못했다. 예: 검색 필터로 걸린 태그를 수정으로 제거해도 결과 목록에서 빠지지 않았다.
 * 변경 후에는 서버 검색 쿼리를 소속(결과 포함 여부)의 단일 진실 원천으로 보고 `loadEntries()`로
 * 재조회해 빠짐/들어옴을 항상 서버 기준으로 반영한다. 저장 위치 스크롤은 `onEntrySaveSuccess`가
 * 담당하며, 재조회로 엔트리가 빠지면 스크롤 타깃 미발견으로 자연히 넘어간다.
 */
async function prepareEntrySaveDom(): Promise<void> {
  await loadEntries();
}

function onEntrySavePrepare(payload: JournalEntrySavePrepareEvent): void {
  payload.waitUntil(prepareEntrySaveDom());
}

async function onEntrySaveSuccess(payload?: JournalEntrySaveEvent): Promise<void> {
  const entryId = payload?.entryId;
  if (!entryId) return;
  await scrollToSearchEntry(entryId);
}

/**
 * 이력 복원/삭제 성공 시 검색 결과를 갱신한다.
 * 검색 결과 위에 스레드 상세가 열려 있으면 전경 상세도 함께 갱신한다.
 */
function onHistorySuccess(): void {
  const tasks: Promise<unknown>[] = [loadEntries()];
  if (threadStore.detailOpen) tasks.push(threadStore.refreshOpenDetail());
  void Promise.all(tasks);
}

/** 태그 프로필 저장·삭제 후 검색 결과(프로필 본문 등)를 다시 조회한다. */
function onTagProfileSuccess(): void {
  void loadEntries();
}

/**
 * 현재 검색 결과 전체를 클립보드에 복사.
 * 레거시 JournalEntrySearch.copy() 와 동일 포맷:
 *   날짜(요일)\n#순번\n본문 — 날짜가 바뀔 때만 날짜 헤더 삽입, 엔트리 간 빈 줄.
 */
async function copyAll(mode: CopyReflectionMode, choice?: SearchTagChoice): Promise<void> {
  if (isActionLocked.value) return;
  actionInProgress.value = true;
  try {
    const committed = await finalizePendingSearchInputs(c => { void copyAll(mode, c); }, choice);
    if (!committed) return;
    const hasPendingInput = committed === "updated";
    if (hasPendingInput) {
      const path = route.fullPath;
      const request = latestEntriesRequest;
      await routeEntriesLoad;
      if (searchDisposed || route.fullPath !== path || request !== latestEntriesRequest || searchErrorMessage.value) return;
    }
    if (searchErrorMessage.value) return;
    if (entries.value.length === 0) {
      void swalAlert(t("journal.entry.search.copy.empty"));
      return;
    }
    let prevDate: string | null = null;
    const blocks = entries.value.map((entry) => {
      const dt = entry.stdrdDt ?? "";
      const weekDay = getWeekDayStr(dt, t);
      const dateLabel = dt ? (weekDay ? `${dt} (${weekDay})` : dt) : "";
      const content = htmlToPlainText(entry.content ?? entry.markdownContent ?? "");
      let block = "";
      if (dateLabel !== prevDate) {
        block += `\r\n${dateLabel}\r\n`;
        prevDate = dateLabel;
      }
      block += [`#${entry.sortOrder ?? ""}`, content].join("\r\n");
      /* 공통 formatter가 모드별 리플렉션 포함 여부와 본문 사이의 CRLF 빈 줄 경계를 함께 보장한다. */
      return appendReflectionsToCopyText(block, entry.reflectionList, mode);
    });
    const text = blocks.join("\r\n\r\n").trim();
    try {
      await navigator.clipboard.writeText(text);
      void Swal.fire({
        text: t(hasPendingInput ? "journal.entry.search.copy.success-with-pending" : "journal.entry.search.copy.success-count")
          .replace("{0}", String(entries.value.length)),
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (error: unknown) {
      console.error("[journal-entry-search] clipboard copy failed", error);
      void swalAlert(t("common.copy.failure"));
    }
  } finally {
    actionInProgress.value = false;
  }
}

/**
 * 검색 결과 중 특정 날짜에 속한 엔트리만 클립보드에 복사한다.
 * copyAll 과 동일 포맷(날짜(요일) 헤더 1회 + #순번\n본문, 엔트리 간 빈 줄)을 그 날짜 한정으로 적용한다.
 * 복사 계약: 소스는 저작 원문 content 우선(→ htmlToPlainText). 해석 포함 시 target 리플렉션 본문을 빈 줄로 이어 붙인다.
 *
 * @param stdrdDt 대상 일자(YYYY-MM-DD)
 * @param mode 복사 모드(full=전체·no-pending=보류 제외·body=본문만)
 */
async function copyDate(stdrdDt: string | undefined, mode: CopyReflectionMode): Promise<void> {
  if (!stdrdDt || isActionLocked.value) return;
  actionInProgress.value = true;
  try {
    const dateEntries = entries.value.filter((entry) => entry.stdrdDt === stdrdDt);
    if (dateEntries.length === 0) {
      void swalAlert(t("journal.entry.search.copy.empty"));
      return;
    }
    const weekDay = getWeekDayStr(stdrdDt, t);
    const dateLabel = weekDay ? `${stdrdDt} (${weekDay})` : stdrdDt;
    const blocks = dateEntries.map((entry) => {
      const content = htmlToPlainText(entry.content ?? entry.markdownContent ?? "");
      let block = [`#${entry.sortOrder ?? ""}`, content].join("\r\n");
      /* 공통 formatter가 모드별 리플렉션 포함 여부와 본문 사이의 CRLF 빈 줄 경계를 함께 보장한다. */
      block = appendReflectionsToCopyText(block, entry.reflectionList, mode);
      return block;
    });
    const text = `${dateLabel}\r\n${blocks.join("\r\n\r\n")}`.trim();
    try {
      await navigator.clipboard.writeText(text);
      void Swal.fire({
        text: t("journal.entry.search.copy-date.success")
          .replace("{0}", stdrdDt)
          .replace("{1}", String(dateEntries.length)),
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (error: unknown) {
      console.error("[journal-entry-search] clipboard date copy failed", error);
      void swalAlert(t("common.copy.failure"));
    }
  } finally {
    actionInProgress.value = false;
  }
}

/** HTML 태그 제거 후 일반 텍스트로 변환 (줄바꿈 보존). 레거시 cF.util.htmlToText 와 동일 동작. */
/** YYYY-MM-DD → "YYYY-MM" (월 변경 감지용) */
function getYyMm(stdrdDt?: string | null): string {
  return stdrdDt?.slice(0, 7) ?? "";
}

/** YYYY-MM-DD → "YYYY년 M월" 표시 레이블 */
function getYyMmLabel(stdrdDt?: string | null): string {
  if (!stdrdDt) return "";
  const [yy, mm] = stdrdDt.split("-");
  return t("journal.entry.search.year-month")
    .replace("{0}", yy)
    .replace("{1}", String(Number(mm)));
}

function getDisplayWeekDayStr(stdrdDt?: string | null): string {
  return getWeekDayStr(stdrdDt, t);
}

function getDateEntryCountLabel(stdrdDt?: string | null): string {
  const count = entries.value.filter((entry) => entry.stdrdDt === stdrdDt).length;
  return t("journal.entry.search.date-entry-count").replace("{0}", String(count));
}

/**
 * 엔트리 액션 후 `refreshJournalEntryHostForRoute`가 호출할 검색 로컬 갱신 경로.
 * 변경 전: journalStore.loading watch로 fetchDays 부수효과에 의존해 스레드 소속 칩이 빠질 수 있었다.
 * 변경 후: 호스트 갱신이 이 콜백으로 loadEntries를 직접 호출한다.
 */
const unregisterSearchHost = registerJournalEntrySearchHost(() => loadEntries());
onScopeDispose(unregisterSearchHost);

/**
 * 팝업 최초 오픈 시 검색 조건이 없으면 고급 필터를 펼치고 키워드 입력창에 포커스를 준다.
 * Shift 더블탭 진입(useJournalSearchShortcut) 직후 바로 키워드를 입력·검색할 수 있게 하는 진입 편의다.
 * 최초 마운트 1회만 적용한다. 이후 조건 제거·초기화로 다시 조건이 비어도 자동 펼침/포커스를 하지 않아
 * 사용자가 다른 요소를 조작하는 중 포커스를 빼앗기는 상황을 막는다.
 */
onMounted(() => {
  if (!hasSearchConditions.value) void openConditionEditor();
});

const { refreshAfterCommentSaved } = useJournalCommentRefresh();
</script>

<style scoped>
.journal-entry-search-page {
  padding: 1.5rem 2rem;
}

.journal-entry-search-input {
  max-width: 28rem;
}
</style>
