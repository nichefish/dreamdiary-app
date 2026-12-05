<template>
  <!--begin::댓글 등록/수정 모달-->
  <div ref="modalEl" class="modal fade" id="comment_reg_modal" tabindex="-1" aria-hidden="true" data-bs-backdrop="static" data-bs-keyboard="false">
    <div class="modal-dialog modal-xl modal-dialog-centered">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title">{{ t("comment.save.modal.title") }}</h5>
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
          <!--begin::로딩-->
          <div v-if="commentStore.commentRegistLoading" class="d-flex justify-content-center py-10">
            <span class="spinner-border text-primary" role="status"></span>
          </div>
          <!--end::로딩-->
          <template v-else>
            <label class="mb-2 text-gray-700 fs-6 fw-bolder" for="comment_reg_content">{{ t("common.content") }}</label>
            <!--begin::본문-->
            <RichEditor :upload-session="commentStore.commentEditSession" v-model="commentStore.commentContent" :height="300" />
            <!--end::본문-->
          </template>
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="submitting"
              @click="submit"
            >
              <span v-if="submitting" class="spinner-border spinner-border-sm me-1" role="status"></span>
              {{ t("common.save") }}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="closeArmed ? 'btn-light-warning' : 'btn-light'"
              :title="closeArmed ? t('common.modal.close-armed.tooltip') : t('common.close')"
              @click="requestSafeClose"
            >{{ t("common.close") }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::댓글 등록/수정 모달-->
</template>

<script setup lang="ts">
import { swalConfirm, swalAlert, swalRequestError, swalAjaxResult } from "@/shared/utils/swal";
import { useSafeModalClose } from "@/shared/utils/safeModalClose";
import { ref, watch, onMounted } from "vue";
import RichEditor from "@/shared/ui/editor/RichEditor.vue";
import { Modal } from "bootstrap";
import axios from "axios";
import { useCommentModalStore, type CommentSavedTarget } from "@/features/attachable/stores/commentModal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

/** 저장 성공 후 대상 화면의 재조회는 호스트가 담당한다. */
const emit = defineEmits<{ saved: [target: CommentSavedTarget] }>();

const commentStore = useCommentModalStore();
const { t } = useLocaleStore();

const modalEl = ref<HTMLElement | null>(null);
const submitting = ref(false);
let bsModal: InstanceType<typeof Modal> | null = null;
const { closeArmed, requestSafeClose, resetSafeClose } = useSafeModalClose(() => {
  commentStore.closeCommentRegist();
});

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value, { backdrop: "static", keyboard: false });
    /* Bootstrap의 닫기 시작과 이전 전환 완료를 분리해 최신 댓글 창을 유지한다. */
    modalEl.value.addEventListener("hide.bs.modal", () => {
      if (commentStore.commentRegistOpen) commentStore.closeCommentRegist();
    });
    modalEl.value.addEventListener("hidden.bs.modal", () => {
      resetSafeClose();
      if (commentStore.commentRegistOpen) bsModal?.show();
    });
    modalEl.value.addEventListener("shown.bs.modal", () => {
      if (!commentStore.commentRegistOpen) bsModal?.hide();
    });
  }
});

watch(
  () => commentStore.commentRegistOpen,
  (isOpen) => {
    if (isOpen) {
      resetSafeClose();
      bsModal?.show();
    } else bsModal?.hide();
  }
);

function close() {
  resetSafeClose();
  commentStore.closeCommentRegist();
}

/** 댓글 등록/수정 처리. 신규 시 /api/comments, 수정 시 /api/comment/{id} 로 multipart POST. */
async function submit() {
  if (!commentStore.commentContent.trim()) {
    void swalAlert(t("comment.content.required"));
    return;
  }
  const isModify = !!commentStore.commentId;
  const confirmed = await swalConfirm(isModify ? t("common.confirm.mdf") : t("common.confirm.reg"), { action: isModify ? "modify" : undefined });
  if (!confirmed) return;

  submitting.value = true;
  try {
    const savedTarget: CommentSavedTarget = {
      refId: commentStore.commentRefId,
      refContentType: commentStore.commentRefContentType,
    };
    const fd = new FormData();
    if (commentStore.commentId) fd.append("id", String(commentStore.commentId));
    fd.append("refId", String(commentStore.commentRefId));
    fd.append("refContentType", commentStore.commentRefContentType);
    fd.append("content", commentStore.commentContent);

    const url = isModify ? `/api/comment/${commentStore.commentId}` : "/api/comments";
    const res = await axios.post(url, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    if (res.data?.rslt) {
      close();
      await swalAjaxResult({
        rslt: true,
        message: res.data?.message,
        successFallback: isModify ? t("common.result.modified") : t("common.result.registered"),
      });
      emit("saved", savedTarget);
    } else {
      void swalAjaxResult({
        rslt: false,
        message: res.data?.message,
        failureFallback: t("common.result.failure"),
      });
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  } finally {
    submitting.value = false;
  }
}
</script>
