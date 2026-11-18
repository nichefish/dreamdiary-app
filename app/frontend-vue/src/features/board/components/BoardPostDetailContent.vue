<template>
  <!--begin::게시판 게시물 상세 본문 — 상세 모달·독립 상세 페이지가 공유한다 (저널 스레드 JournalThreadDetailContent 와 같은 역할)-->
  <div v-if="post" class="board-post-dtl-vue-root">
    <!--begin::헤더 (제목 + 작성자/일시)-->
    <div class="mb-0">
      <div class="d-flex align-items-center flex-wrap gap-2 mb-2">
        <span v-if="post.prefix" class="ctgr-span ctgr-gray">{{ post.prefix.name }}</span>
        <span class="fs-3 fw-bolder text-gray-900">{{ post.title }}</span>
      </div>
      <div class="d-flex align-items-center flex-wrap gap-3 text-muted fs-7">
        <span v-if="post.createdByNm"><i class="bi bi-person pe-1"></i>{{ post.createdByNm }}</span>
        <span v-if="post.createdDt"><i class="bi bi-clock pe-1"></i>{{ post.createdDt }}</span>
      </div>
    </div>
    <!--end::헤더-->

    <div class="separator separator-dashed border-gray-300 my-8"></div>

    <!--begin::본문-->
    <div
      class="fs-4 fw-normal text-gray-800 px-5 py-1 pb-6 min-h-150px"
      v-html="post.markdownContent || post.content || ''"
    ></div>
    <!--end::본문-->

    <!--begin::태그-->
    <div v-if="hasTags" class="mt-4">
      <i class="bi bi-tag me-1"></i>
      <TagChip
        v-for="tag in post.tag?.list"
        :key="'board-dtl-tag-' + String(tag.tagId)"
        :name="tag.name"
        :ctgr="tag.ctgr"
      />
    </div>
    <!--end::태그-->

    <!--begin::댓글 영역 (현재 게시물의 댓글 표시·등록·목록 조회)-->
    <div class="separator separator-dashed border-gray-200 my-6"></div>
    <div class="d-flex align-items-center justify-content-between mb-3">
      <span class="fs-6 fw-bold text-gray-800">{{ t("comment.modal.title") }}</span>
      <div class="d-flex gap-1">
        <button
          type="button"
          class="btn btn-xs btn-icon btn-bg-light btn-active-color-primary"
          :title="t('comment.register')"
          @click="openCommentRegist"
        >
          <i class="bi bi-chat-dots fs-8"></i>
        </button>
        <button
          v-if="commentCount > 0"
          type="button"
          class="btn btn-xs btn-light-primary"
          :title="t('comment.modal.title')"
          @click="openCommentList"
        >
          <i class="bi bi-chat-left-text fs-8 me-1"></i>{{ commentCount }}
        </button>
      </div>
    </div>
    <div v-if="commentList.length === 0" class="text-muted fs-7 py-2">{{ t("comment.modal.empty") }}</div>
    <div v-else class="d-flex flex-column gap-2">
      <div
        v-for="comment in commentList"
        :key="comment.id"
        class="fs-8 text-muted ps-2 border-start border-2 border-gray-300"
        v-html="comment.markdownContent || comment.content || ''"
      ></div>
    </div>
    <!--end::댓글 영역-->
  </div>
  <!--end::게시판 게시물 상세 본문-->
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCommentModalStore } from "@/features/attachable/stores/commentModal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import TagChip from "@/shared/ui/tag/TagChip.vue";
import type { BoardPostDto } from "@/features/board/stores/boardPost";

const props = defineProps<{
  /** 표시할 게시물 상세 DTO */
  post: BoardPostDto | null;
}>();

const { t } = useLocaleStore();
const commentStore = useCommentModalStore();

const hasTags = computed(() =>
  Array.isArray(props.post?.tag?.list) && props.post!.tag!.list!.length > 0
);
/** 상세 DTO의 댓글 목록과 건수를 표시한다. */
const commentList = computed(() => props.post?.comment?.list ?? []);
const commentCount = computed(() => props.post?.comment?.cnt ?? commentList.value.length);

/** 서버 상세의 식별 정보로 댓글 대상을 확정한다. */
function commentTarget(): { id: number; contentType: string } | null {
  const id = props.post?.id;
  const contentType = props.post?.contentType;
  if (!id || !contentType) {
    console.warn("[boardPost] comment modal blocked: detail target is missing", { id, contentType });
    return null;
  }
  return { id, contentType };
}

/** 현재 게시물의 신규 댓글 모달을 연다. */
function openCommentRegist(): void {
  const target = commentTarget();
  if (target) void commentStore.openCommentRegist(target.id, target.contentType);
}

/** 현재 게시물의 전체 댓글 목록 모달을 연다. */
function openCommentList(): void {
  const target = commentTarget();
  if (target) void commentStore.openCommentList(target.id, target.contentType);
}
</script>