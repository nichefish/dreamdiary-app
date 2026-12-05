<template>
  <!--begin::저널 스레드 등록/수정 모달-->
  <div ref="modalEl" class="modal fade" id="journal_thread_regist_modal" tabindex="-1" aria-hidden="true" data-bs-backdrop="static" data-bs-keyboard="false">
    <div class="modal-dialog modal-xl">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title">{{ isModify ? t('journal.thread.modify.modal.title') : t('journal.thread.regist.modal.title') }}</h5>
          <button
            type="button"
            class="btn-close"
            :title="closeArmed ? t('common.modal.close-armed.tooltip') : t('common.close')"
            @click="requestSafeClose"
          ></button>
        </div>
        <!--end::Modal Header-->

        <!--begin::Modal Body-->
        <div class="modal-body modal-mbl-body my-5">
          <JournalThreadEditorForm />
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="store.submitting"
              @click="submit"
            >
              <span v-if="store.submitting" class="spinner-border spinner-border-sm me-1" role="status"></span>
              {{ t('common.save') }}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="closeArmed ? 'btn-warning' : 'btn-light'"
              @click="requestSafeClose"
            >{{ closeArmed ? t('common.modal.close-armed.btn') : t('common.close') }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::저널 스레드 등록/수정 모달-->
</template>

<script setup lang="ts">
import { swalConfirm } from "@/shared/utils/swal";
import { useSafeModalClose } from "@/shared/utils/safeModalClose";
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { useRoute } from "vue-router";
import { Modal } from "bootstrap";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import { useJournalStore } from "@/features/journal/stores/journal";
import { refreshJournalEntryHostForRoute } from "@/features/journal/utils/journalEntryHostRefresh";
import JournalThreadEditorForm from "@/features/journal/thread/components/JournalThreadEditorForm.vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

const store = useJournalThreadStore();
const journalStore = useJournalStore();
const route = useRoute();
const { t } = useLocaleStore();

const modalEl = ref<HTMLElement | null>(null);
let bsModal: InstanceType<typeof Modal> | null = null;
const { closeArmed, requestSafeClose, resetSafeClose } = useSafeModalClose(() => {
  store.closeRegist();
});

const model = computed(() => store.registModel);
const isModify = computed(() => !!model.value?.id);
const isModalOpen = () => store.registOpen && store.registSurface === "modal";
let disposed = false;
onBeforeUnmount(() => { disposed = true; });


onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value, { backdrop: "static", keyboard: false });
    modalEl.value.addEventListener("hide.bs.modal", () => {
      // 실제 닫기 시작만 현재 편집을 종료한다. 이전 닫기의 전환 완료와 분리한다.
      if (isModalOpen()) store.closeRegist();
    });
    modalEl.value.addEventListener("hidden.bs.modal", () => {
      resetSafeClose();
      if (isModalOpen()) bsModal?.show();
    });
    modalEl.value.addEventListener("shown.bs.modal", () => {
      if (!isModalOpen()) bsModal?.hide();
    });
  }
});

watch(
  isModalOpen,
  (isOpen) => {
    if (isOpen) {
      resetSafeClose();
      bsModal?.show();
    } else bsModal?.hide();
  }
);

async function submit() {
  const origin = model.value;
  if (!origin || !isModalOpen() || store.submitting) return;
  const ownsWindow = () => !disposed && isModalOpen() && model.value === origin;
  const confirmed = await swalConfirm(isModify.value ? t("common.confirm.mdf") : t("common.confirm.reg"), { action: isModify.value ? "modify" : undefined });
  if (!confirmed || !ownsWindow() || store.submitting) return;
  const shouldRefreshDetailHost = store.hasSuspendedDetailEdit;
  const hostPath = route.fullPath;
  let closedOrigin = false;
  const succeeded = await store.submitRegist(() => {
    closedOrigin = ownsWindow();
    return closedOrigin;
  });
  if (!succeeded || !closedOrigin || !shouldRefreshDetailHost || disposed || store.registOpen || route.fullPath !== hostPath) return;
  await refreshJournalEntryHostForRoute(journalStore, store, route);
}
</script>
