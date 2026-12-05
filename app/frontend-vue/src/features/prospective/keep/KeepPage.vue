<template>
  <!--begin::Keep 전수관리 화면 (전 범위 prospective_keep projection; 사이드바는 활성 projection으로 별도 유지)-->
  <div class="d-flex flex-column flex-column-fluid p-5">
    <div class="card">
      <div class="card-header d-flex align-items-center justify-content-between flex-wrap gap-2">
        <h2 class="card-title fw-bold fs-2 m-0">
          <i class="bi bi-bookmark-star fs-2 me-2"></i> Keep
        </h2>
        <div class="d-flex align-items-center gap-2">
          <!--활성 말머리가 없으면 선택지가 비므로 select 자체를 숨긴다-->
          <select
            v-if="prefixOptions.length"
            v-model="filterPrefixId"
            class="form-select form-select-sm w-auto flex-shrink-0"
          >
            <option :value="null">{{ t("prospective.keep.filter.all-prefixes") }}</option>
            <option v-for="prefix in prefixOptions" :key="prefix.id" :value="prefix.id">
              {{ prefix.name }}
            </option>
          </select>
          <button
            type="button"
            class="btn btn-sm"
            :class="filterOverdue ? 'btn-warning' : 'btn-light'"
            :title="t('prospective.keep.filter.overdue.tooltip')"
            @click.prevent="filterOverdue = !filterOverdue"
          >
            <i class="bi bi-hourglass-bottom fs-6 pe-1"></i>{{ t("prospective.keep.filter.overdue") }}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="filterImportant ? 'btn-warning' : 'btn-light'"
            :title="t('prospective.keep.filter.important.tooltip')"
            @click.prevent="filterImportant = !filterImportant"
          >
            <i class="bi bi-star-fill fs-6 pe-1"></i>{{ t("prospective.keep.filter.important") }}
          </button>
          <input
            v-model="keyword"
            type="text"
            class="form-control form-control-sm"
            style="width: 220px;"
            :placeholder="t('common.search')"
          />
          <button type="button" class="btn btn-sm btn-primary" @click.prevent="openAdd">
            <i class="bi bi-plus fs-3 pe-0"></i> {{ t("common.add") }}
          </button>
        </div>
      </div>
      <!-- Project는 별도 화면이 아니라 기존 Keep 목록의 선택 범위다. -->
      <div class="d-flex align-items-center gap-2 px-9 pt-4 border-bottom border-gray-200 overflow-auto">
        <ul class="nav nav-tabs nav-line-tabs flex-nowrap border-0 mb-0">
          <li class="nav-item">
            <button type="button" class="nav-link text-nowrap" :class="{ active: selectedProjectScope === 'UNASSIGNED' }" @click="selectedProjectScope = 'UNASSIGNED'">
              {{ t("prospective.project.unassigned") }}
            </button>
          </li>
          <li class="nav-item">
            <button type="button" class="nav-link text-nowrap" :class="{ active: selectedProjectScope === 'ALL' }" @click="selectedProjectScope = 'ALL'">
              {{ t("prospective.project.all") }}
            </button>
          </li>
          <li v-for="project in projectStore.openProjects" :key="project.id" class="nav-item">
            <button type="button" class="nav-link text-nowrap" :class="{ active: selectedProjectScope === project.id }" @click="selectedProjectScope = project.id">
              <ProspectiveProjectTitle :project="project" />
            </button>
          </li>
        </ul>
        <button type="button" class="btn btn-sm btn-light flex-shrink-0 ms-auto mb-2" @click="projectManageOpen = true">
          <i class="bi bi-folder-plus me-1"></i>{{ t("prospective.project.manage.button") }}
        </button>
      </div>
      <div class="card-body">
        <div v-if="error" class="text-danger fs-7 mb-3">{{ error }}</div>
        <div v-if="projectError" class="text-danger fs-7 mb-3">{{ projectError }}</div>

        <!--begin::태그 클라우드
          Keep 태그는 tag_content.ref_content_type = PROSPECTIVE_KEEP 로 저장되므로
          게시판 목록과 같은 /api/tags?contentType=... 계약으로 조회한다.
          태그 클릭은 저널 태그클라우드와 같은 컨텍스트 메뉴를 연다. -->
        <div class="pb-3 mb-5 border-bottom border-gray-200">
          <TagCloud
            :tags="tagCloud"
            :label="t('common.tag')"
            :loading="tagCloudLoading"
            :error-message="tagCloud.length === 0 ? tagCloudError || null : null"
            :tag-title="t('journal.tag-cloud.menu.tooltip')"
            :selected-tag-id="filterTagId"
            key-prefix="keep-tc-"
            @tag-click="openTagContextMenu"
          />
          <p v-if="tagCloudError && tagCloud.length" class="text-danger fs-7 mb-0" role="alert">{{ tagCloudError }}</p>
        </div>
        <!--end::태그 클라우드-->

        <!-- 진행 (OPEN·PENDING) -->
        <h4 class="fw-bold fs-5 text-gray-800 mb-3">
          {{ t("prospective.keep.group.active") }} <span class="text-muted fs-7 ms-1">{{ openItems.length }}</span>
        </h4>
        <div v-if="openItems.length === 0" class="text-muted fs-7 mb-8">{{ t("prospective.keep.group.active.empty") }}</div>
        <div v-else class="mb-8">
          <div
            v-for="item in openItems"
            :key="'keep-open-' + item.id"
            class="d-flex align-items-center py-2 border-bottom border-gray-200"
          >
            <input
              type="checkbox"
              class="form-check-input cursor-pointer me-3"
              :title="t('status.completed')"
              @change.prevent="completeKeep(item.id)"
            />
            <div
              class="flex-grow-1 text-truncate cursor-pointer"
              :class="{ 'fw-bold': hasState(item, 'IMPRTC') }"
              :title="item.title"
              @click.prevent="openKeepEdit(item.id)"
            >
              <i v-if="hasState(item, 'IMPRTC')" class="bi bi-star-fill text-warning fs-7 me-1" :title="t('state.important')"></i>
              <span v-if="isPending(item)" class="badge badge-light-warning fs-9 me-1">{{ t("lifecycle.pending") }}</span>
              <span v-if="hasState(item, 'DEMANDED')" class="badge badge-light-danger fs-9 me-1">{{ t("state.demanded") }}</span>
              <span
                v-if="item.prefix"
                class="fw-bold me-1"
                :class="item.prefix.textClass" :style="{ color: '#287D94' }"
              >[{{ item.prefix.name }}]</span>
              {{ item.title }}
              <TagChip
                v-for="tag in item.tag?.list"
                :key="'keep-open-tag-' + item.id + '-' + tag.tagId"
                class="fs-8"
                :name="tag.name ?? ''"
                :ctgr="tag.ctgr"
                clickable
                @click="openRowTagMenu($event, tag)"
              />
              <span v-if="item.expireDt" class="fs-8 ms-2" :class="expireLabelClass(item)">{{ expireLabel(item) }}</span>
              <span v-if="registeredMonth(item)" class="text-muted fs-8 ms-2">{{ registeredMonth(item) }}</span>
            </div>
            <!--begin::컨텍스트 메뉴
              SSOT: 저널 스레드·엔트리 목록과 동일 Metronic data-kt-menu.
              라이프사이클은 전이 단축 항목이 아니라 OPEN·PENDING·RESOLVED 단계 라디오로 노출한다.
              비동기 목록 렌더 후 reinitMetronicAfterDom() 으로 재바인딩한다.
            -->
            <div class="d-flex justify-content-end">
              <button
                type="button"
                class="btn btn-sm btn-icon btn-active-light-primary py-2 px-2"
                data-kt-menu-trigger="click"
                data-kt-menu-placement="bottom-end"
                :title="t('common.menu')"
              >
                <i class="bi bi-three-dots-vertical p-0"></i>
              </button>
              <div
                class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-3"
                data-kt-menu="true"
                @click.stop
              >
                <div class="menu-item px-3 my-1">
                  <div class="menu-link flex-stack px-3" @click="openKeepEdit(item.id)">
                    {{ t("common.edit") }}
                    <i class="bi bi-pencil-square fs-8"></i>
                  </div>
                </div>
                <div class="separator my-2"></div>
                <!--begin::라이프사이클 서브메뉴-->
                <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="left-start">
                  <a href="#" class="menu-link px-3" @click.prevent>
                    <span class="menu-title">{{ t("common.lifecycle") }}</span>
                    <span class="menu-arrow"></span>
                  </a>
                  <div class="menu-sub menu-sub-dropdown w-175px py-4">
                    <template v-for="lc in lifecycleOptions" :key="'keep-open-lc-' + item.id + '-' + lc.key">
                      <!--진행 2개와 종결 3개 사이 구분선-->
                      <div v-if="lc.key === 'RESOLVED'" class="separator my-2"></div>
                      <div class="menu-item px-3">
                      <div class="menu-content px-3">
                        <label class="form-check form-check-custom form-check-solid cursor-pointer">
                          <input
                            class="form-check-input w-18px h-18px cursor-pointer"
                            type="radio"
                            :name="'keep-open-lc-' + item.id"
                            :value="lc.key"
                            :checked="lifecycleKeyOf(item) === lc.key"
                            @click="setLifecycle(item.id, lc.key)"
                          />
                          <span
                            class="form-check-label fs-7"
                            :class="lifecycleKeyOf(item) === lc.key ? lc.activeClass : 'text-muted'"
                          >{{ lc.label }}</span>
                        </label>
                      </div>
                      </div>
                    </template>
                  </div>
                </div>
                <!--end::라이프사이클 서브메뉴-->
                <div class="separator my-2"></div>
                <!--begin::상태 서브메뉴 (다중 속성 -- lifecycle 과 별개 축)-->
                <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="left-start">
                  <a href="#" class="menu-link px-3" @click.prevent>
                    <span class="menu-title">{{ t("common.status") }}</span>
                    <span class="menu-arrow"></span>
                  </a>
                  <div class="menu-sub menu-sub-dropdown w-175px py-4">
                    <div v-for="st in stateOptions" :key="'keep-open-st-' + item.id + '-' + st.key" class="menu-item px-3">
                      <div class="menu-content px-3">
                        <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                          <input
                            class="form-check-input w-30px h-20px cursor-pointer"
                            type="checkbox"
                            :checked="hasState(item, st.key)"
                            @click="toggleState(item.id, st.key)"
                          />
                          <span
                            class="form-check-label fs-7"
                            :class="hasState(item, st.key) ? st.activeClass : 'text-muted'"
                          >{{ st.label }}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <!--end::상태 서브메뉴-->
                <ProspectiveKeepPrefixMenu
                  :prefix="item.prefix"
                  :options="prefixOptions"
                  @change="changeKeepPrefix(item.id, $event)"
                />
                <ProspectiveKeepProjectMoveMenu
                  :project-id="item.projectId"
                  :projects="projectStore.projects"
                  @move="moveKeepProject(item.id, $event)"
                />
                <div class="menu-item px-3 my-1">
                  <div class="menu-link flex-stack px-3 text-danger" @click="deleteKeep(item.id)">
                    {{ t("common.delete") }}
                    <i class="bi bi-trash text-danger p-0 fs-8"></i>
                  </div>
                </div>
              </div>
            </div>
            <!--end::컨텍스트 메뉴-->
          </div>
        </div>

        <!--begin::종결 (RESOLVED·FAILED·EXPIRED·DROPPED)
          「기한 지남」 필터는 미종결만 남기므로 종결 섹션이 항상 비게 된다.
          빈 섹션과 「종결된 항목이 없습니다」를 띄우는 대신 섹션째 감춘다. -->
        <template v-if="!filterOverdue">
        <template v-for="group in terminalGroups" :key="group.key">
        <h4 class="fw-bold fs-5 text-gray-500 mb-3">
          {{ group.label }} <span class="text-muted fs-7 ms-1">{{ group.count }}</span>
        </h4>
        <div v-if="group.count === 0" class="text-muted fs-7">{{ t("prospective.keep.group.terminal.empty") }}</div>
        <div v-else>
          <div
            v-for="item in group.items"
            :key="'keep-done-' + item.id"
            class="d-flex align-items-center py-2 border-bottom border-gray-200 text-muted"
          >
            <i class="bi fs-4 me-3" :class="terminalIconClass(item)"></i>
            <div
              class="flex-grow-1 text-truncate cursor-pointer text-decoration-line-through"
              :class="{ 'fw-bold': hasState(item, 'IMPRTC') }"
              :title="item.title"
              @click.prevent="openKeepEdit(item.id)"
            >
              <!-- 상태 표시는 진행 행과 같다: 중요 별(경고색)·굵은 제목, 요구 배지 -->
              <i v-if="hasState(item, 'IMPRTC')" class="bi bi-star-fill text-warning fs-7 me-1" :title="t('state.important')"></i>
              <span v-if="hasState(item, 'DEMANDED')" class="badge badge-light-danger fs-9 me-1">{{ t("state.demanded") }}</span>
              <span
                v-if="item.prefix"
                class="fw-bold me-1"
                :class="item.prefix.textClass" :style="{ color: '#287D94' }"
              >[{{ item.prefix.name }}]</span>
              <span
                v-if="terminalBadge(item)"
                class="badge fs-9 me-1"
                :class="terminalBadge(item)!.badgeClass"
              >{{ terminalBadge(item)!.label }}</span>
              {{ item.title }}
              <TagChip
                v-for="tag in item.tag?.list"
                :key="'keep-done-tag-' + item.id + '-' + tag.tagId"
                class="fs-8"
                :name="tag.name ?? ''"
                :ctgr="tag.ctgr"
                clickable
                @click="openRowTagMenu($event, tag)"
              />
              <span v-if="item.expireDt" class="fs-8 ms-2" :class="expireLabelClass(item)">{{ expireLabel(item) }}</span>
            </div>
            <!--begin::컨텍스트 메뉴
              SSOT: 저널 스레드·엔트리 목록과 동일 Metronic data-kt-menu.
              라이프사이클은 전이 단축 항목이 아니라 OPEN·PENDING·RESOLVED 단계 라디오로 노출한다.
              비동기 목록 렌더 후 reinitMetronicAfterDom() 으로 재바인딩한다.
            -->
            <div class="d-flex justify-content-end">
              <button
                type="button"
                class="btn btn-sm btn-icon btn-active-light-primary py-2 px-2"
                data-kt-menu-trigger="click"
                data-kt-menu-placement="bottom-end"
                :title="t('common.menu')"
              >
                <i class="bi bi-three-dots-vertical p-0"></i>
              </button>
              <div
                class="menu menu-sub menu-sub-dropdown menu-column menu-rounded menu-gray-800 menu-state-bg-light-primary fw-semibold w-200px py-3"
                data-kt-menu="true"
                @click.stop
              >
                <div class="menu-item px-3 my-1">
                  <div class="menu-link flex-stack px-3" @click="openKeepEdit(item.id)">
                    {{ t("common.edit") }}
                    <i class="bi bi-pencil-square fs-8"></i>
                  </div>
                </div>
                <div class="separator my-2"></div>
                <!--begin::라이프사이클 서브메뉴-->
                <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="left-start">
                  <a href="#" class="menu-link px-3" @click.prevent>
                    <span class="menu-title">{{ t("common.lifecycle") }}</span>
                    <span class="menu-arrow"></span>
                  </a>
                  <div class="menu-sub menu-sub-dropdown w-175px py-4">
                    <template v-for="lc in lifecycleOptions" :key="'keep-done-lc-' + item.id + '-' + lc.key">
                      <!--진행 2개와 종결 3개 사이 구분선-->
                      <div v-if="lc.key === 'RESOLVED'" class="separator my-2"></div>
                      <div class="menu-item px-3">
                      <div class="menu-content px-3">
                        <label class="form-check form-check-custom form-check-solid cursor-pointer">
                          <input
                            class="form-check-input w-18px h-18px cursor-pointer"
                            type="radio"
                            :name="'keep-done-lc-' + item.id"
                            :value="lc.key"
                            :checked="lifecycleKeyOf(item) === lc.key"
                            @click="setLifecycle(item.id, lc.key)"
                          />
                          <span
                            class="form-check-label fs-7"
                            :class="lifecycleKeyOf(item) === lc.key ? lc.activeClass : 'text-muted'"
                          >{{ lc.label }}</span>
                        </label>
                      </div>
                      </div>
                    </template>
                  </div>
                </div>
                <!--end::라이프사이클 서브메뉴-->
                <div class="separator my-2"></div>
                <!--begin::상태 서브메뉴 (다중 속성 -- lifecycle 과 별개 축)-->
                <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="left-start">
                  <a href="#" class="menu-link px-3" @click.prevent>
                    <span class="menu-title">{{ t("common.status") }}</span>
                    <span class="menu-arrow"></span>
                  </a>
                  <div class="menu-sub menu-sub-dropdown w-175px py-4">
                    <div v-for="st in stateOptions" :key="'keep-done-st-' + item.id + '-' + st.key" class="menu-item px-3">
                      <div class="menu-content px-3">
                        <label class="form-check form-switch form-check-custom form-check-solid cursor-pointer">
                          <input
                            class="form-check-input w-30px h-20px cursor-pointer"
                            type="checkbox"
                            :checked="hasState(item, st.key)"
                            @click="toggleState(item.id, st.key)"
                          />
                          <span
                            class="form-check-label fs-7"
                            :class="hasState(item, st.key) ? st.activeClass : 'text-muted'"
                          >{{ st.label }}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <!--end::상태 서브메뉴-->
                <ProspectiveKeepPrefixMenu
                  :prefix="item.prefix"
                  :options="prefixOptions"
                  @change="changeKeepPrefix(item.id, $event)"
                />
                <ProspectiveKeepProjectMoveMenu
                  :project-id="item.projectId"
                  :projects="projectStore.projects"
                  @move="moveKeepProject(item.id, $event)"
                />
                <div class="menu-item px-3 my-1">
                  <div class="menu-link flex-stack px-3 text-danger" @click="deleteKeep(item.id)">
                    {{ t("common.delete") }}
                    <i class="bi bi-trash text-danger p-0 fs-8"></i>
                  </div>
                </div>
              </div>
            </div>
            <!--end::컨텍스트 메뉴-->
          </div>
        </div>
        <button
          v-if="group.key === 'recent' && recentItems.length > KEEP_RECENT_PREVIEW_SIZE"
          type="button"
          class="btn btn-sm btn-light mb-5 mt-2"
          :aria-expanded="showAllRecent"
          @click="showAllRecent = !showAllRecent"
        >{{ t(showAllRecent ? "prospective.keep.recent.less" : "prospective.keep.recent.more") }}</button>
        <!-- 7일보다 오래전에 끝난 종결은 접어 두고 요청 시에만 펼친다. -->
        <button
          v-if="group.key === 'terminal' && terminalSplit.older.length > 0"
          type="button"
          class="btn btn-sm btn-light mb-5 mt-2"
          :aria-expanded="showOlderTerminal"
          @click="showOlderTerminal = !showOlderTerminal"
        >{{ showOlderTerminal ? t("common.collapse") : olderTerminalMoreLabel }}</button>
        </template>
        </template>
        <!--end::종결-->
      </div>
    </div>
  </div>
  <ProspectiveKeepRegistModal />
  <TagContextMenu />
  <TagProfileModal @success="fetchTagCloud" />
  <ProspectiveProjectManageModal
    v-if="projectManageOpen"
    ref="projectManageModalRef"
    :keep-counts="projectKeepCounts"
    :suspended="projectPrefixManageOpen"
    @close="projectManageOpen = false"
    @changed="handleProjectsChanged"
    @manage-prefixes="openProjectPrefixManage"
  />
  <!--
    Project 말머리 관리: Project 관리 모달 안에 중첩하지 않고 형제로 렌더링한다.
    레이어를 모달 스택(6100)보다 위, SweetAlert(6200)보다 아래에 두어 확인창이 가려지지 않게 한다.
  -->
  <div
    v-if="projectManageOpen && projectPrefixManageOpen"
    ref="projectPrefixLayerRef"
    class="keep-project-prefix-layer"
    :style="{ position: 'relative', zIndex: PROJECT_PREFIX_LAYER_Z }"
  >
    <PersonalPrefixManageModal
      :content-type="PROJECT_PREFIX_CONTENT_TYPE"
      :title="t('prospective.project.prefix.manage.title')"
      :description="t('prospective.project.prefix.manage.description')"
      @close="closeProjectPrefixManage"
      @changed="handleProjectPrefixesChanged"
    />
  </div>
  <!--end::Keep 전수관리 화면-->
</template>

<script setup lang="ts">
import { useKeepData } from "./composables/useKeepData";
import { useKeepProjects } from "./composables/useKeepProjects";

import { KEEP_RECENT_PREVIEW_SIZE } from "./utils/recentCompletion";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import { useKeepProjection, type KeepItem } from "./composables/useKeepProjection";
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import axios from "axios";
import { swalAlert, swalRequestError } from "@/shared/utils/swal";
import { reinitMetronicAfterDom } from "@/shared/utils/metronicReinit";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { useProspectiveKeepModalStore } from "@/features/prospective/keep/stores/prospectiveKeepModal";
import TagCloud, { type TagCloudTag } from "@/shared/ui/tag/TagCloud.vue";
import TagChip from "@/shared/ui/tag/TagChip.vue";
import ProspectiveKeepRegistModal from "@/features/prospective/keep/modals/ProspectiveKeepRegistModal.vue";
import { daysUntilExpire, formatExpireDt } from "@/features/prospective/keep/utils/expireDt";
import TagContextMenu from "@/shared/ui/tag/TagContextMenu.vue";
import TagProfileModal from "@/features/attachable/TagProfileModal.vue";
import { useTagContextMenuStore } from "@/shared/ui/tag/tagContextMenu";
import { useTagProfileAction } from "@/features/attachable/composables/useTagProfileAction";
import { PROJECT_PREFIX_CONTENT_TYPE } from "@/features/prospective/project/stores/prospectiveProject";
import ProspectiveProjectManageModal from "@/features/prospective/project/modals/ProspectiveProjectManageModal.vue";
import ProspectiveProjectTitle from "@/features/prospective/project/components/ProspectiveProjectTitle.vue";
import PersonalPrefixManageModal from "@/features/user/components/PersonalPrefixManageModal.vue";
import { MODAL_BASE_Z, MODAL_STEP } from "@/shared/utils/overlayZIndex";
import ProspectiveKeepProjectMoveMenu from "@/features/prospective/project/components/ProspectiveKeepProjectMoveMenu.vue";
import ProspectiveKeepPrefixMenu from "@/features/prospective/keep/components/ProspectiveKeepPrefixMenu.vue";

const { list, error, tagCloud, tagCloudLoading, tagCloudError, fetchList, fetchTagCloud, toggleState, moveKeepProject, changeKeepPrefix, setLifecycle, completeKeep, deleteKeep } = useKeepData();
const { selectedProjectScope, keyword, filterPrefixId, filterTagId, filterOverdue, filterImportant, filtered, byExpireDtAsc, openItems, completionNow, showAllRecent, recentItems, visibleRecentItems, resolvedItems, terminalSplit, showOlderTerminal, visibleTerminalItems, olderTerminalMoreLabel, terminalGroups, refreshCompletionClock, isOverdueOpen, lifecycleKeyOf, TERMINAL_KEYS, hasState } = useKeepProjection(list);
const { projectStore, personalPrefixOptionsStore, projectError, projectKeepCounts, loadProjects, refreshProjectPrefixes, handleProjectPrefixesChanged, handleProjectsChanged } = useKeepProjects(list, selectedProjectScope, fetchList);
const { t } = useLocaleStore();
const modalStore = useProspectiveKeepModalStore();
const tagContextMenuStore = useTagContextMenuStore();
const { tagProfileAction } = useTagProfileAction();
const projectManageOpen = ref(false);
/** Project 말머리 관리 모달 (Project 관리 모달 위 별도 레이어). */
const projectPrefixManageOpen = ref(false);
const projectManageModalRef = ref<{ focus: () => void } | null>(null);
const projectPrefixLayerRef = ref<HTMLElement | null>(null);
/** 모달 스택 기준(6100) 위, TinyMCE 보조(6190)·SweetAlert(6200) 아래. */
const PROJECT_PREFIX_LAYER_Z = MODAL_BASE_Z + MODAL_STEP * 5;

/** Keep 말머리 Scope content_type. 등록/수정 모달과 같은 목록을 쓴다. */
const PREFIX_CONTENT_TYPE = "PROSPECTIVE_KEEP";

/** 필터 선택지로 쓰는 활성 개인 말머리 목록. */
const prefixOptions = computed(() => personalPrefixOptionsStore.optionsFor(PREFIX_CONTENT_TYPE));
/**
 * 화면에 실제 렌더되는 Keep 행 구성.
 * Project 탭·말머리·태그·검색어·기한 필터와 라이프사이클 그룹 이동이 행 DOM을 교체하므로,
 * 이 구성을 기준으로 Metronic 메뉴를 재바인딩한다.
 * 말머리 변경 서브메뉴는 선택지 유무에 따라 렌더되므로, 목록보다 늦게 도착하는 선택지 구성도 포함한다.
 */
const renderedKeepRowSignature = computed(() => [
  openItems.value.map((item) => item.id).join(","),
  visibleRecentItems.value.map((item) => item.id).join(","),
  resolvedItems.value.map((item) => item.id).join(","),
  prefixOptions.value.map((prefix) => prefix.id).join(","),
].join("|"));

/**
 * 목록 행에 붙일 유효 기한 표기.
 *
 * 진행 행에서는 지난 기한에 남은 일수를 덧붙여 눈에 띄게 한다.
 * 종결 행에서는 날짜만 보인다 -- 끝난 이유가 EXPIRED 인지 DROPPED 인지는 기한을 근거로 갈리므로,
 * 나중에 그 판단을 다시 읽으려면 기한 자체는 남아 있어야 한다.
 */
function expireLabel(item: KeepItem): string {
  if (!item.expireDt) return "";
  const short = formatExpireDt(item.expireDt);
  // 종결 항목에는 남은 일수를 붙이지 않는다 -- 이미 끝나 행동을 재촉할 값이 아니다.
  if (TERMINAL_KEYS.includes(lifecycleKeyOf(item))) return short;
  const days = daysUntilExpire(item.expireDt);
  if (Number.isNaN(days) || days >= 0) return short;
  return `${short} · ${t("prospective.keep.expire-dt.relative.past").replace("{0}", String(-days))}`;
}

/** 기한 표기 색. 미종결인 채 지난 기한만 경고색으로 가른다. */
function expireLabelClass(item: KeepItem): string {
  return isOverdueOpen(item) ? "text-warning fw-bold" : "text-muted";
}

/** 현재 보류(PENDING) 상태 여부. */
function isPending(item: KeepItem): boolean {
  return item.lifecycle?.lifecycleKey === "PENDING";
}

/**
 * 라이프사이클 단계.
 * <pre>
 *  Keep 은 저널과 종결 어휘가 다르다. 저널 기록은 시간이 지나도 사라지지 않지만 Keep 항목은
 *  기회가 만료되고(EXPIRED), 의미를 잃어 내려놓기도 한다(DROPPED). 메뉴에서 진행 2개와 종결
 *  3개를 구분선으로 가른다.
 * </pre>
 */
const lifecycleOptions = computed(() => [
  { key: "OPEN", label: t("journal.entry.lifecycle.open"), activeClass: "text-gray-800", terminal: false },
  { key: "PENDING", label: t("lifecycle.pending"), activeClass: "text-gray-600", terminal: false },
  { key: "RESOLVED", label: t("status.completed"), activeClass: "text-success", terminal: true },
  { key: "FAILED", label: t("lifecycle.failed"), activeClass: "text-danger", terminal: true },
  { key: "EXPIRED", label: t("lifecycle.expired"), activeClass: "text-warning", terminal: true },
  { key: "DROPPED", label: t("lifecycle.dropped"), activeClass: "text-muted", terminal: true },
]);

/**
 * Keep 상태 옵션 (다중 속성).
 * lifecycle 이 「어디까지 왔나」라면 state 는 「어떤 성격인가」다.
 * 요구(DEMANDED)는 내가 담아둔 것과 외부에서 요구받아 담긴 것을 가른다.
 * 중요(IMPRTC)는 행 제목 앞 별 아이콘과 굵은 제목으로 강조하며 정렬은 바꾸지 않는다.
 */
const stateOptions = computed(() => [
  { key: "DEMANDED", label: t("state.demanded"), activeClass: "text-danger" },
  { key: "IMPRTC", label: t("state.important"), activeClass: "text-warning" },
]);

/** 종결 항목의 좌측 아이콘. 끝난 이유를 한눈에 가른다. */
function terminalIconClass(item: KeepItem): string {
  const key = lifecycleKeyOf(item);
  if (key === "FAILED") return "bi-x-circle text-danger";
  if (key === "EXPIRED") return "bi-hourglass-bottom text-warning";
  if (key === "DROPPED") return "bi-slash-circle text-muted";
  return "bi-check2 text-success";
}

/** 종결 항목의 배지 표시 정보. 끝난 이유가 서로 달라 목록에서 구분해야 한다. */
function terminalBadge(item: KeepItem): { label: string; badgeClass: string } | null {
  const key = lifecycleKeyOf(item);
  if (key === "RESOLVED") return { label: t("status.completed"), badgeClass: "badge-light-success" };
  if (key === "FAILED") return { label: t("lifecycle.failed"), badgeClass: "badge-light-danger" };
  if (key === "EXPIRED") return { label: t("lifecycle.expired"), badgeClass: "badge-light-warning" };
  if (key === "DROPPED") return { label: t("lifecycle.dropped"), badgeClass: "badge-light" };
  return null;
}

/**
 * 목록 행 우측의 시점 표기. 등록일(`createdAt`)의 년월을 `2026.09` 로 줄인다.
 * 값이 없거나 형식이 다르면 빈 문자열이라 표기 자체를 숨긴다.
 */
function registeredMonth(item: KeepItem): string {
  const m = /^(\d{4})-(\d{2})/.exec(item.createdAt ?? "");
  return m ? `${m[1]}.${m[2]}` : "";
}

/** 태그 필터 토글 — 같은 태그를 다시 누르면 해제한다. 목록은 클라이언트 투영이라 재조회하지 않는다. */
function toggleTagFilter(tagId: number): void {
  filterTagId.value = filterTagId.value === tagId ? null : tagId;
}

/**
 * 태그 컨텍스트 메뉴를 연다 (저널 태그클라우드와 같은 메뉴·버튼 모양).
 * <pre>
 *  Keep 에는 저널 엔트리 검색 문맥이 없으므로 첫 항목 자리에 이 화면의 주 동작인
 *  목록 필터 토글을 끼운다. 「태그 설정」(프로필)은 저널과 동일하게 동작한다.
 * </pre>
 */
function openTagMenu(event: MouseEvent, tagId: number, name: string, ctgr: string | null): void {
  const on = filterTagId.value === tagId;
  const payload = { tagId, name, ctgr: ctgr ?? "", contentType: "PROSPECTIVE_KEEP" };
  tagContextMenuStore.open(event, payload, [
    {
      label: on ? t("tag.filter.off") : t("tag.filter.on"),
      icon: on ? "bi-funnel" : "bi-funnel-fill",
      variant: "search",
      run: () => toggleTagFilter(tagId),
    },
    tagProfileAction(payload, t("prospective.keep.aside.title")),
  ]);
}

/** 태그클라우드 버튼 클릭. */
function openTagContextMenu(tag: TagCloudTag, event: MouseEvent): void {
  openTagMenu(event, Number(tag.id), tag.name, tag.ctgr ?? null);
}

/**
 * 목록 행에 붙은 태그 클릭. 태그클라우드와 같은 메뉴를 연다.
 * 두 자리의 태그가 같은 대상을 가리키므로 조작도 같아야 한다.
 * 태그 ID 가 없는 표시 전용 항목은 메뉴를 열지 않는다.
 */
function openRowTagMenu(event: MouseEvent, tag: { tagId?: number; name?: string; ctgr?: string | null }): void {
  if (tag.tagId == null) return;
  openTagMenu(event, tag.tagId, tag.name ?? "", tag.ctgr ?? null);
}

/** 신규 추가 모달 열기. 현재 Project 탭을 초기 선택으로 넘기며 전체 탭은 미지정이다. */
function openAdd(): void {
  void modalStore.openRegist({
    projectId: typeof selectedProjectScope.value === "number" ? selectedProjectScope.value : null,
  });
}

/**
 * 수정 모달 열기 — 상세(GET /api/prospective/keep/:id)를 조회해 기존 데이터로 modify 모드로 연다.
 * 저장 성공 시 모달 close 를 watch 하여 목록을 재조회한다.
 */
async function openKeepEdit(id: number): Promise<void> {
  const sequence = modalStore.beginRegistOpening();
  try {
    const res = await axios.get(`/api/prospective/keep/${id}`);
    if (!modalStore.isRegistOpeningCurrent(sequence)) return;
    const dto = (res.data?.rsltObj ?? res.data?.obj) as {
      id?: number;
      title?: string;
      sortOrder?: number;
      content?: string;
      location?: string;
      dateText?: string;
      expireDt?: string;
      projectId?: number | null;
      prefixId?: number | null;
      prefix?: JournalPrefixDto | null;
      tag?: { tagListStrWithCtgr?: string };
      state?: { list?: Array<{ stateKey?: string }> } | null;
    } | undefined;
    if (res.data?.rslt !== true || dto?.id == null) {
      void swalAlert(res.data?.message ?? t("common.result.failure"));
      return;
    }
    void modalStore.openRegist({
      id: dto.id,
      title: dto.title,
      sortOrder: dto.sortOrder,
      content: dto.content,
      prefixId: dto.prefixId ?? null,
      prefix: dto.prefix ?? null,
      location: dto.location ?? "",
      dateText: dto.dateText ?? "",
      expireDt: dto.expireDt ?? "",
      projectId: dto.projectId ?? null,
      tag: { tagListStrWithCtgr: dto.tag?.tagListStrWithCtgr ?? "" },
      important: (dto.state?.list ?? []).some((st) => st.stateKey === "IMPRTC"),
    }, sequence);
  } catch (e: unknown) {
    if (modalStore.isRegistOpeningCurrent(sequence)) void swalRequestError(e);
  }
}

// 등록/수정 모달이 닫히면(저장 포함) 전 범위 목록을 재조회한다.
// 모달 submit 은 journalStore.fetchKeeps(활성)만 갱신하므로 keep 은 여기서 별도 재조회한다.
watch(
  () => modalStore.registOpen,
  (open, prev) => {
    if (prev && !open) {
      void fetchList();
      // 저장으로 태그가 추가·제거됐을 수 있어 클라우드도 다시 조회한다.
      void fetchTagCloud();
    }
  }
);

// 서버 재조회와 클라이언트 필터 모두 행 DOM을 바꾼다. DOM 반영 뒤 단일 경로로 KTMenu를 재바인딩한다.
watch(
  renderedKeepRowSignature,
  () => { void reinitMetronicAfterDom(); },
  { flush: "post" },
);

onMounted(() => {
  document.addEventListener("visibilitychange", refreshCompletionClock);
  void personalPrefixOptionsStore.fetchOptions(PREFIX_CONTENT_TYPE);
  void fetchTagCloud();
  void fetchList();
  void loadProjects();
});

/** Project 관리 모달 위에 말머리 관리 모달을 열고 포커스를 옮긴다. 아래 모달은 suspended(inert)가 된다. */
async function openProjectPrefixManage(): Promise<void> {
  projectPrefixManageOpen.value = true;
  await nextTick();
  projectPrefixLayerRef.value?.querySelector<HTMLElement>(".modal")?.focus();
}

/** 말머리 관리 모달을 닫고 선택지·Project 목록을 서버 확정 상태로 맞춘 뒤 포커스를 Project 모달로 되돌린다. */
async function closeProjectPrefixManage(): Promise<void> {
  projectPrefixManageOpen.value = false;
  await nextTick();
  projectManageModalRef.value?.focus();
  void refreshProjectPrefixes();
}

onBeforeUnmount(() => {
  modalStore.beginRegistOpening();
  document.removeEventListener("visibilitychange", refreshCompletionClock);
});
</script>
