<template>
  <div ref="modalEl" class="modal fade" id="comment_list_modal" tabindex="-1" aria-hidden="true">
    <div class="modal-dialog modal-xl modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">{{ t('comment.modal.title') }}</h5>
          <button type="button" class="btn-close" @click="close"></button>
        </div>

        <div class="modal-body modal-mbl-body my-5">
          <div v-if="commentStore.commentListLoading" class="d-flex justify-content-center py-10">
            <span class="spinner-border text-primary" role="status"></span>
          </div>
          <div v-else-if="commentStore.commentList.length === 0" class="d-flex-center min-h-150px text-muted">
            {{ t('comment.modal.empty') }}
          </div>
          <div v-else class="table-responsive-sm">
            <table class="table align-middle table-row-dashed fs-small gy-3 table-fixed mb-3">
              <tbody>
                <tr v-for="comment in commentStore.commentList" :key="comment.id">
                  <td class="col-lg-2 col-3 text-start wb-keepall ps-6">
                    <div class="text-gray-800 fs-6 fw-bold lh-1 mb-2">
                      <div
                        v-if="comment.createdByInfo?.profileImageUrl"
                        class="btn btn-icon btn-active-light-primary position-relative w-15px h-15px w-md-20px h-md-20px me-1"
                      >
                        <img
                          :src="resolveProfileImageUrl(comment.createdByInfo.profileImageUrl)"
                          class="img-thumbnail p-0 w-100"
                          alt=""
                          @error="handleProfileImageError"
                        />
                      </div>
                      {{ comment.createdByNm || '-' }}
                    </div>
                    <div class="text-muted fs-7 lh-1">
                      {{ comment.createdAt || '-' }}
                    </div>
                  </td>
                  <td class="col-lg-10 col-9 text-start fs-small border-bottom-0">
                    <div class="div-textarea-smp" v-html="comment.markdownContent || comment.content || ''"></div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-sm btn-light" @click="close">{{ t('common.close') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { ref, watch, onMounted, onBeforeUnmount } from "vue";
import { Modal } from "bootstrap";
import { useCommentModalStore } from "@/features/attachable/stores/commentModal";
import {
  handleProfileImageError,
  resolveProfileImageUrl,
} from "@/shared/utils/profileImage";

const { t } = useLocaleStore();
const commentStore = useCommentModalStore();

const modalEl = ref<HTMLElement | null>(null);
let bsModal: InstanceType<typeof Modal> | null = null;

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value);
    // Escape·배경 클릭의 닫기 의도는 전환 시작 시 반영한다.
    modalEl.value.addEventListener("hide.bs.modal", () => {
      if (commentStore.commentListOpen) commentStore.closeCommentList();
    });
    // 전환 중 Bootstrap이 무시한 최신 열기·닫기 요청을 전환 완료 때 맞춘다.
    modalEl.value.addEventListener("hidden.bs.modal", () => {
      if (commentStore.commentListOpen) bsModal?.show();
    });
    modalEl.value.addEventListener("shown.bs.modal", () => {
      if (!commentStore.commentListOpen) bsModal?.hide();
    });
    if (commentStore.commentListOpen) bsModal.show();
  }
});

watch(
  () => commentStore.commentListOpen,
  (isOpen) => {
    if (isOpen) bsModal?.show();
    else bsModal?.hide();
  }
);

onBeforeUnmount(() => commentStore.closeCommentList());

function close() {
  commentStore.closeCommentList();
}
</script>
