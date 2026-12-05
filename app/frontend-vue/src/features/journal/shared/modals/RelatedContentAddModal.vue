<template>
  <!--begin::관련 글 추가 모달-->
  <div ref="modalEl" class="modal fade" id="related_content_add_modal" tabindex="-1" aria-hidden="true" data-bs-backdrop="static" data-bs-keyboard="false">
    <div class="modal-dialog modal-lg modal-dialog-centered">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title fw-bold">{{ modalTitle }}</h5>
          <button
            type="button"
            class="btn-close"
            :title="closeArmed ? t('common.modal.close-armed.tooltip') : t('common.close')"
            @click="requestSafeClose"
          ></button>
        </div>
        <!--end::Modal Header-->

        <!--begin::Modal Body-->
        <div class="modal-body px-5 py-6">
          <!--begin::출처 표시-->
          <div class="rounded bg-light-primary text-primary px-4 py-3 fs-7 mb-4">
            {{ t("related-content.current-post") }}: {{ srcLabel }} #{{ relatedContentStore.relatedSrcId }}
          </div>
          <!--end::출처-->


          <!--begin::관련 유형 + 대상 유형 + 검색-->
          <div class="row g-3 mb-4">
            <div class="col-md-4">
              <label class="form-label fw-semibold text-gray-700">{{ t("related-content.relation-type") }}</label>
              <select
                v-model="relatedContentStore.relatedRelationType"
                class="form-select form-select-solid"
              >
                <option value="REFERENCE">{{ t("enum.relation-type.reference") }}</option>
                <option value="EXTENSION">{{ t("enum.relation-type.extension") }}</option>
                <option value="PARALLEL">{{ t("enum.relation-type.parallel") }}</option>
                <option value="CAUSE">{{ t("enum.relation-type.cause") }}</option>
              </select>
            </div>
            <div class="col-md-4">
              <label class="form-label fw-semibold text-gray-700">{{ t("related-content.target-content-type") }}</label>
              <select
                v-model="relatedContentStore.relatedTargetContentType"
                class="form-select form-select-solid"
                @change="relatedContentStore.onRelatedTargetTypeChange()"
              >
                <option value="JOURNAL_DIARY">{{ t("related-content.content-type.diary") }}</option>
                <option value="JOURNAL_DREAM">{{ t("related-content.content-type.dream") }}</option>
              </select>
            </div>
            <div class="col-md-4 d-flex align-items-end">
              <button type="button" class="btn btn-light-info w-100" @click="search">{{ t("common.search") }}</button>
            </div>
          </div>
          <!--end::관련 유형 + 대상 유형 + 검색-->

          <!--begin::키워드 입력-->
          <div class="mb-4">
            <label class="form-label fw-semibold text-gray-700">{{ t("related-content.search.keyword") }}</label>
            <input
              type="text"
              v-model="relatedContentStore.relatedKeyword"
              class="form-control form-control-solid"
              maxlength="100"
              :placeholder="t('related-content.search.placeholder')"
              @keydown="onKeydown"
            />
            <div class="text-muted fs-8 mt-2">{{ t("related-content.search.guide") }}</div>
          </div>
          <!--end::키워드 입력-->

          <!--begin::선택된 대상-->
          <div
            v-if="relatedContentStore.relatedSelectedTarget"
            class="rounded border border-primary bg-light-primary px-4 py-3 text-start mb-4"
          >
            <div class="fw-semibold text-primary mb-1">
              {{ relatedContentStore.relatedSelectedTarget.title || '#' + relatedContentStore.relatedSelectedTarget.id }}
            </div>
            <div class="text-muted fs-7">
              {{ contentTypeLabel(relatedContentStore.relatedSelectedTarget.contentType) }}
              #{{ relatedContentStore.relatedSelectedTarget.id }}
              <span v-if="relatedContentStore.relatedSelectedTarget.stdrdDt">
                | {{ relatedContentStore.relatedSelectedTarget.stdrdDt }}
              </span>
            </div>
          </div>
          <div v-else class="rounded border border-dashed border-gray-300 px-4 py-3 text-muted fs-7 mb-4">
            {{ t("related-content.selected.empty") }}
          </div>
          <!--end::선택된 대상-->

          <!--begin::유효성 메시지-->
          <div
            v-if="relatedContentStore.relatedValidationMsg"
            class="rounded border border-dashed border-warning px-4 py-3 text-warning fs-7 mb-4"
          >
            {{ relatedContentStore.relatedValidationMsg }}
          </div>
          <!--end::유효성 메시지-->

          <!--begin::검색 실패 메시지-->
          <div
            v-if="relatedContentStore.relatedSearchErrorMsg"
            class="rounded border border-danger bg-light-danger px-4 py-3 text-danger fs-7 mb-4"
          >
            {{ relatedContentStore.relatedSearchErrorMsg }}
          </div>
          <!--end::검색 실패 메시지-->

          <!--begin::검색 중-->
          <div
            v-if="relatedContentStore.relatedSearching"
            class="rounded border border-dashed border-gray-300 px-4 py-3 text-muted fs-7 mb-4"
          >
            <span class="spinner-border spinner-border-sm me-2"></span>{{ t("related-content.search.loading") }}
          </div>
          <!--end::검색 중-->

          <!--begin::검색 결과-->
          <template v-else-if="relatedContentStore.relatedSearchAttempted">
            <div
              v-if="!relatedContentStore.relatedSearchErrorMsg && relatedContentStore.relatedSearchResults.length === 0"
              class="rounded border border-dashed border-gray-300 px-4 py-3 text-muted fs-7 mb-4"
            >
              {{ t("common.search.rslt.empty") }}
            </div>
            <div v-for="item in relatedContentStore.relatedSearchResults" :key="item.id" class="mb-3">
              <button
                type="button"
                :class="[
                  'btn w-100 text-start rounded border px-4 py-3',
                  relatedContentStore.relatedSelectedTarget?.id === item.id
                    ? 'border-primary bg-light-primary'
                    : 'border-gray-300'
                ]"
                @click="relatedContentStore.selectRelatedTarget(item)"
              >
                <div class="d-flex align-items-center justify-content-between gap-3 flex-wrap mb-2">
                  <span class="fw-semibold text-gray-900">{{ item.title || '#' + item.id }}</span>
                  <span class="text-muted fs-8">
                    #{{ item.id }}<span v-if="item.stdrdDt"> | {{ item.stdrdDt }}</span>
                  </span>
                </div>
                <div class="text-muted fs-7">{{ toPreviewText(item.content) || t("related-content.preview.empty") }}</div>
              </button>
            </div>
          </template>
          <!--end::검색 결과-->

          <!--begin::메모-->
          <div>
            <label class="form-label fw-semibold text-gray-700">{{ t("related-content.memo") }}</label>
            <textarea
              v-model="relatedContentStore.relatedReason"
              class="form-control form-control-solid"
              rows="3"
              maxlength="255"
              :placeholder="t('related-content.memo.placeholder')"
            ></textarea>
          </div>
          <!--end::메모-->
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="saving"
              @click="save"
            >
              <span v-if="saving" class="spinner-border spinner-border-sm me-1" role="status"></span>
              {{ t("common.save") }}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="closeArmed ? 'btn-light-warning' : 'btn-light'"
              :title="closeArmed ? t('common.modal.close-armed.tooltip') : t('common.cancel')"
              @click="requestSafeClose"
            >{{ t("common.cancel") }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::관련 글 추가 모달-->
</template>

<script setup lang="ts">
import { swalConfirm, swalAlert, swalAjaxResult } from "@/shared/utils/swal";
import { useSafeModalClose } from "@/shared/utils/safeModalClose";
import { ref, computed, watch, onMounted, onScopeDispose } from "vue";
import { Modal } from "bootstrap";
import { useRelatedContentModalStore } from "@/features/attachable/stores/relatedContentModal";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { useRoute } from "vue-router";
import { refreshJournalEntryHostForRoute } from "@/features/journal/utils/journalEntryHostRefresh";

const relatedContentStore = useRelatedContentModalStore();
const journalStore = useJournalStore();
const threadStore = useJournalThreadStore();
const { t } = useLocaleStore();
const route = useRoute();

const modalEl = ref<HTMLElement | null>(null);
const saving = computed(() => relatedContentStore.relatedSaving);
let disposed = false;
onScopeDispose(() => { disposed = true; });
let bsModal: InstanceType<typeof Modal> | null = null;
const { closeArmed, requestSafeClose, resetSafeClose } = useSafeModalClose(() => {
  relatedContentStore.closeRelated();
});

/** 모달 제목 */
const modalTitle = computed(() => t("related-content.modal.title"));

/** 콘텐츠 타입 → 한글 레이블 */
/** 변경: 위 기존 한글 전용 계약을 현재 locale catalog 레이블로 확장한다. */
const srcLabel = computed(() =>
  contentTypeLabel(relatedContentStore.relatedSrcContentType)
);

function contentTypeLabel(contentType: string): string {
  if (contentType === "JOURNAL_DIARY") return t("related-content.content-type.diary");
  if (contentType === "JOURNAL_DREAM") return t("related-content.content-type.dream");
  return contentType;
}

/**
 * 본문 미리보기 텍스트 생성 (HTML 제거 + 120자 절단)
 * @param value - 원본 텍스트
 */
function toPreviewText(value: string): string {
  const text = String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= 120 ? text : text.substring(0, 120) + "...";
}

/**
 * 키워드 입력 keydown 핸들러 — Enter 시 검색
 * @param e - 키보드 이벤트
 */
function onKeydown(e: KeyboardEvent): void {
  if (e.key === "Enter") {
    e.preventDefault();
    void search();
  }
}

async function search() {
  await relatedContentStore.searchRelatedTargets();
}

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value, { backdrop: "static", keyboard: false });
    /* 닫기 시작의 검색만 취소하고, 이전 hidden은 새 요청을 취소하지 않는다. */
    modalEl.value.addEventListener("hide.bs.modal", () => {
      resetSafeClose();
      if (relatedContentStore.relatedOpen) relatedContentStore.closeRelated();
    });
    modalEl.value.addEventListener("shown.bs.modal", () => {
      if (!relatedContentStore.relatedOpen) bsModal?.hide();
    });
    modalEl.value.addEventListener("hidden.bs.modal", () => {
      if (relatedContentStore.relatedOpen) bsModal?.show();
    });
  }
});

watch(
  () => relatedContentStore.relatedOpen,
  (isOpen) => {
    if (isOpen) {
      resetSafeClose();
      bsModal?.show();
    } else bsModal?.hide();
  }
);

function close() {
  resetSafeClose();
  relatedContentStore.closeRelated();
}

/** 관련 글 연결 저장 처리. 성공 시 페이지 데이터를 갱신한다. */
async function save() {
  if (saving.value) return;
  const visit = relatedContentStore.relatedVisit;
  const hostPath = route.fullPath;
  const threadId = threadStore.detailModel?.id;
  const sameHost = () => !disposed && route.fullPath === hostPath && threadStore.detailModel?.id === threadId;
  const result = await relatedContentStore.saveRelated();
  if (!sameHost() || !relatedContentStore.relatedOpen || visit !== relatedContentStore.relatedVisit) return;
  if (result.rslt) {
    close();
    const closedVisit = relatedContentStore.relatedVisit;
    await swalAjaxResult({
      rslt: true,
      message: result.message,
      successFallback: t("common.result.saved"),
    });
    if (sameHost() && closedVisit === relatedContentStore.relatedVisit) {
      void refreshJournalEntryHostForRoute(journalStore, threadStore, route);
    }
  } else if (result.message) {
    void swalAjaxResult({ rslt: false, message: result.message });
  }
}
</script>
