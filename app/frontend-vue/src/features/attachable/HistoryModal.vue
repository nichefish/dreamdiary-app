<template>
  <!--begin::이력 모달-->
  <div ref="modalEl" class="modal fade" id="attachable_history_modal" tabindex="-1" aria-hidden="true">
    <div class="modal-dialog modal-xl modal-dialog-centered">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title">{{ t('history.modal.title') }}</h5>
          <button type="button" class="btn-close" @click="close"></button>
        </div>
        <!--end::Modal Header-->

        <!--begin::Modal Body-->
        <div class="modal-body modal-mbl-body my-5">
          <!--begin::로딩-->
          <div v-if="historyStore.historyLoading" class="d-flex justify-content-center my-5">
            <span class="spinner-border text-primary" role="status"></span>
          </div>
          <!--end::로딩-->
          <div v-else-if="historyStore.historyLoadFailed" class="d-flex flex-column align-items-center gap-3 py-6">
            <div class="text-muted" role="status">{{ t('history.load.failure') }}</div>
            <button type="button" class="btn btn-sm btn-light-primary" data-history-retry @click="historyStore.retryHistory()">
              {{ t('history.load.retry') }}
            </button>
          </div>
          <template v-else>
            <!--begin::헤더 (최종 수정일자 + 전체 삭제)-->
            <div class="d-flex justify-content-between align-items-center mb-5">
              <div class="fs-7 text-muted">
                {{ t('history.last-modified') }}
                <span class="text-gray-700">{{ historyStore.historyTriggeredAt || '-' }}</span>
              </div>
              <button
                v-if="historyStore.historyList.length > 0 && !historyStore.historyWriteLocked"
                type="button"
                class="btn btn-sm btn-light-danger"
                :title="t('history.delete-all.tooltip')"
                @click="onClear"
              >
                <i class="bi bi-trash3"></i>
                {{ t('history.delete-all') }}
              </button>
            </div>
            <!--end::헤더-->

            <!--begin::이력 목록-->
            <div class="d-flex flex-column gap-4">
              <template v-if="historyStore.historyList.length > 0">
                <div
                  v-for="item in historyStore.historyList"
                  :key="item.id"
                  class="card card-bordered shadow-sm"
                >
                  <div class="card-body py-4 px-5">
                    <div class="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                      <div class="flex-grow-1">
                        <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                          <span
                            v-if="item.historyType === 'RESTORE'"
                            class="badge badge-light-warning text-warning"
                          >{{ t('history.badge.restore') }}</span>
                          <span v-else class="badge badge-light-primary text-primary">{{ t('history.badge.change') }}</span>
                          <span class="badge badge-light-dark text-dark"># {{ item.id }}</span>
                          <span v-if="item.fromHistoryId" class="fs-8 text-muted">
                            {{ t('history.from') }} {{ item.fromHistoryId }}
                          </span>
                        </div>
                        <div class="d-flex flex-wrap gap-4 fs-7">
                          <div>
                            <span class="text-muted">{{ t('history.created-at') }}</span>
                            <span class="fw-semibold text-dark ms-1">{{ item.createdAt || '-' }}</span>
                          </div>
                          <div>
                            <span class="text-muted">{{ t('history.author') }}</span>
                            <span class="fw-semibold text-dark ms-1">{{ item.createdByNm || '-' }}</span>
                          </div>
                        </div>
                      </div>
                      <div class="d-flex gap-2 align-items-center">
                        <!--begin::복사 버튼-->
                        <button
                          type="button"
                          class="btn btn-xs btn-icon btn-bg-light btn-active-color-primary"
                          :title="t('history.copy.tooltip')"
                          @click="copyHistory(item)"
                        >
                          <i class="bi bi-copy fs-8"></i>
                        </button>
                        <!--end::복사 버튼-->
                        <button
                          v-if="!historyStore.historyWriteLocked"
                          type="button"
                          class="btn btn-sm btn-light-primary"
                          :title="t('history.restore.tooltip')"
                          @click="onRestore(item.id)"
                        >
                          <i class="bi bi-arrow-counterclockwise"></i>
                          {{ t('history.restore.btn') }}
                        </button>
                        <button
                          v-if="!historyStore.historyWriteLocked"
                          type="button"
                          class="btn btn-sm btn-light-danger"
                          :title="t('history.delete.tooltip')"
                          @click="onDelete(item.id)"
                        >
                          <i class="bi bi-trash"></i>
                          {{ t('history.delete.btn') }}
                        </button>
                      </div>
                    </div>
                    <!--begin::요약-->
                    <div class="journal-history-preview fs-7 text-gray-700">
                      <div class="fw-semibold text-muted mb-2">{{ t('history.summary') }}</div>
                      {{ item.previewContent || '-' }}
                    </div>
                    <!--end::요약-->
                    <!--begin::상세 (접힘/펼침)-->
                    <div class="mt-3">
                      <button
                        type="button"
                        class="btn btn-sm btn-light"
                        data-bs-toggle="collapse"
                        :data-bs-target="'#attachable_history_detail_' + item.id"
                        aria-expanded="false"
                        :aria-controls="'attachable_history_detail_' + item.id"
                      >
                        <i class="bi bi-layout-text-window"></i>
                        {{ t('history.detail') }}
                      </button>
                    </div>
                    <div :id="'attachable_history_detail_' + item.id" class="collapse mt-3">
                      <div class="border rounded bg-light px-4 py-4 fs-7 text-gray-800 journal-history-detail">
                        <div class="fw-semibold text-muted mb-3">{{ t('history.detail') }}</div>
                        <span v-if="item.markdownContent" v-html="item.markdownContent"></span>
                        <span v-else>-</span>
                      </div>
                    </div>
                    <!--end::상세-->
                  </div>
                </div>
              </template>
              <div v-else class="d-flex-center min-h-150px text-muted">
                {{ t('history.empty') }}
              </div>
            </div>
            <!--end::이력 목록-->
          </template>
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end">
            <button type="button" class="btn btn-sm btn-light" @click="close">{{ t('common.close') }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::이력 모달-->
</template>

<script setup lang="ts">
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalConfirm, swalAlert, swalFire } from "@/shared/utils/swal";
import { ref, watch, onMounted, onBeforeUnmount } from "vue";
import { Modal } from "bootstrap";
import { useHistoryModalStore, type HistoryItem } from "@/features/attachable/stores/historyModal";
import { htmlToPlainText } from "@/shared/utils/htmlToPlainText";

/** 성공 시 상위 컴포넌트에 알린다 (목록 갱신 등 후속 처리 위임). */
const { t } = useLocaleStore();
const emit = defineEmits<{ success: [] }>();

const historyStore = useHistoryModalStore();

const modalEl = ref<HTMLElement | null>(null);
let bsModal: InstanceType<typeof Modal> | null = null;

// Bootstrap이 닫기 시작한 이력만 취소한다. 이전 숨김 완료는 새 이력을 닫지 않는다.
function onHistoryHide() {
  if (historyStore.historyOpen) historyStore.closeHistory();
}
function onHistoryShown() {
  if (!historyStore.historyOpen) bsModal?.hide();
}
function onHistoryHidden() {
  if (historyStore.historyOpen) bsModal?.show();
}

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value);
    modalEl.value.addEventListener("hide.bs.modal", onHistoryHide);
    modalEl.value.addEventListener("shown.bs.modal", onHistoryShown);
    modalEl.value.addEventListener("hidden.bs.modal", onHistoryHidden);
  }
});

onBeforeUnmount(() => {
  historyStore.closeHistory();
  modalEl.value?.removeEventListener("hide.bs.modal", onHistoryHide);
  modalEl.value?.removeEventListener("shown.bs.modal", onHistoryShown);
  modalEl.value?.removeEventListener("hidden.bs.modal", onHistoryHidden);
});

watch(
  () => historyStore.historyOpen,
  (isOpen) => {
    if (isOpen) bsModal?.show();
    else bsModal?.hide();
  }
);

function close() {
  historyStore.closeHistory();
}

/** 이력 복원 처리. 성공 시 상위 컴포넌트에 알린다. */
async function onRestore(historyId: number | string) {
  const action = historyStore.currentHistoryAction(historyId);
  if (action == null || !await swalConfirm(t("history.restore.confirm"), { action: "modify" })
      || action !== historyStore.currentHistoryAction(historyId)) return;
  const ok = await historyStore.restoreHistory(historyId);
  const stillCurrent = action === historyStore.currentHistoryAction(historyId);
  if (ok) {
    if (stillCurrent) close();
    emit("success");
  } else if (stillCurrent) {
    void swalFire({ icon: "error", text: t("history.restore.failure") });
  }
}

/** 이력 단건 삭제 처리. store 에서 목록을 직접 갱신하므로 모달을 닫지 않는다. */
async function onDelete(historyId: number | string) {
  const action = historyStore.currentHistoryAction(historyId);
  if (action == null || !await swalConfirm(t("history.delete.confirm"), { action: "delete" })
      || action !== historyStore.currentHistoryAction(historyId)) return;
  const ok = await historyStore.deleteHistory(historyId);
  if (!ok && action === historyStore.currentHistoryAction(historyId)) void swalFire({ icon: "error", text: t("history.delete.failure") });
}

/** 원문 없는 이전 이력 응답의 렌더·미리보기 복사 방식. */
function legacyHistoryText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, String.fromCharCode(34))
    .trim();
}

/** 히스토리 내용을 클립보드에 복사한다. */
async function copyHistory(item: HistoryItem): Promise<void> {
  const plain = typeof item.content === "string"
    ? htmlToPlainText(item.content)
    : legacyHistoryText(item.markdownContent ?? item.previewContent ?? "");
  try {
    await navigator.clipboard.writeText(plain);
    void swalFire({ icon: "success", text: t("history.copy.success") });
  } catch {
    void swalFire({ icon: "error", text: t("history.copy.failure") });
  }
}

/** 이력 전체 삭제 처리. 성공 시 상위 컴포넌트에 알린다. */
async function onClear() {
  const action = historyStore.currentHistoryAction();
  if (action == null || !await swalConfirm(t("history.delete-all.confirm"), { action: "delete" })
      || action !== historyStore.currentHistoryAction()) return;
  const ok = await historyStore.clearHistory();
  const stillCurrent = action === historyStore.currentHistoryAction();
  if (ok) {
    if (stillCurrent) close();
    emit("success");
  } else if (stillCurrent) {
    void swalFire({ icon: "error", text: t("history.delete-all.failure") });
  }
}
</script>
