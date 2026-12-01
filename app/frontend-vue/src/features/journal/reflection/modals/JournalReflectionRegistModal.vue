<template>
  <div v-if="previousSaveNotice && !model" class="alert reflection-save-notice py-2 mt-3" :class="previousSaveNoticeClass" role="status">
    {{ t(previousSaveNotice) }}
    <button type="button" class="btn-close ms-2" :aria-label="t('common.close')" @click="previousSaveNotice = null"></button>
  </div>
  <!--begin::저널 Reflection 등록/수정 모달-->
  <div ref="modalEl" class="modal fade" id="journal_reflection_regist_modal" tabindex="-1" aria-hidden="true" data-bs-backdrop="static" data-bs-keyboard="false">
    <div class="modal-dialog modal-xl">
      <div class="modal-content">

        <!--begin::Modal Header-->
        <div class="modal-header">
          <h5 class="modal-title">{{ t('journal.reflection.modal.title') }}</h5>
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
          <div v-if="previousSaveNotice && model" class="alert reflection-save-notice py-2 mb-3" :class="previousSaveNoticeClass" role="status">
            {{ t(previousSaveNotice) }}
            <button type="button" class="btn-close ms-2" :aria-label="t('common.close')" @click="previousSaveNotice = null"></button>
          </div>
          <form v-if="model" id="journalReflectionRegistForm" class="form" @submit.prevent>

            <!--begin::날짜-->
            <div class="row d-flex mb-8">
              <div class="col-2">
                <label class="d-flex align-items-center mb-2">
                  <span class="text-gray-700 fs-6 fw-bolder">{{ t('journal.day.field.date') }}</span>
                </label>
              </div>
              <div class="col-4 fs-6">
                <i class="bi bi-calendar3"></i>
                {{ model.stdrdDt ?? '' }}
                <span v-if="model.stdrdDt" class="fs-8 text-gray-600">({{ getWeekDayStr(model.stdrdDt, t) }})</span>
              </div>
            </div>
            <!--end::날짜-->

            <!--begin::제목-->
            <div class="row d-flex mb-8">
              <div class="col-12">
                <label class="d-flex align-items-center mb-2">
                  <span class="text-gray-700 fs-6 fw-bolder">{{ t('common.title') }}</span>
                  <span class="text-gray-500 fs-9 ms-2">{{ t('journal.field.title-max-100') }}</span>
                </label>
              </div>
              <div :class="titleColClass">
                <input
                  type="text"
                  name="title"
                  class="form-control"
                  v-model="model.title"
                  :placeholder="t('common.title')"
                  maxlength="100"
                />
              </div>
              <div v-if="isModify" class="col-1 d-flex ps-0">
                <div class="d-flex-center p-2 fw-bold fs-5 text-gray-600">#</div>
                <input
                  type="number"
                  class="form-control form-control-sm"
                  name="sortOrder"
                  min="1"
                  max="99"
                  v-model.number="model.sortOrder"
                  maxlength="3"
                />
              </div>
            </div>
            <!--end::제목-->

            <!--begin::본문-->
            <div class="row d-flex mb-8">
              <div class="col-12">
                <label class="d-flex align-items-center mb-2">
                  <span class="text-gray-700 fs-6 fw-bolder">{{ t('common.body') }}</span>
                </label>
                <RichEditor :upload-session="model" :model-value="model.content" @update:model-value="model && (model.content = $event)" />
              </div>
            </div>
            <!--end::본문-->

          </form>
        </div>
        <!--end::Modal Body-->

        <!--begin::Modal Footer-->
        <div class="modal-footer">
          <div class="d-flex justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-sm btn-light-primary"
              :title="t('journal.entry.preview.tooltip')"
              :disabled="!model || submitting"
              @click="preview"
            >
              <i class="bi bi-eye"></i>{{ t('common.preview') }}
            </button>
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="submitting"
              @click="submit"
            >
              <span v-if="submitting" class="spinner-border spinner-border-sm me-1" role="status"></span>
              {{ t('common.save') }}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="closeArmed ? 'btn-light-warning' : 'btn-light'"
              :title="closeArmed ? t('common.modal.close-armed.tooltip') : t('common.close')"
              @click="requestSafeClose"
            >{{ t('common.close') }}</button>
          </div>
        </div>
        <!--end::Modal Footer-->

      </div>
    </div>
  </div>
  <!--end::저널 Reflection 등록/수정 모달-->
</template>

<script setup lang="ts">
import { swalConfirm, swalAlert, swalRequestError, swalAjaxResult } from "@/shared/utils/swal";
import { isAuthExpiredError } from "@/shared/utils/authError";
import { useSafeModalClose } from "@/shared/utils/safeModalClose";
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { storeToRefs } from "pinia";
import RichEditor from "@/shared/ui/editor/RichEditor.vue";
import { Modal } from "bootstrap";
import axios from "axios";
import { useJournalModalStore } from "@/features/journal/stores/journalModal";
import { useJournalStore } from "@/features/journal/stores/journal";
import { useJournalThreadStore } from "@/features/journal/stores/journalThread";
import { useRoute } from "vue-router";
import { refreshJournalEntryHostForRoute } from "@/features/journal/utils/journalEntryHostRefresh";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { getWeekDayStr } from "@/features/journal/utils/journalDate";
import { openJournalEntryPreview } from "@/features/journal/utils/journalEntryPreview";

const modalStore = useJournalModalStore();
const { reflectionRegistModel, reflectionRegistOpen } = storeToRefs(modalStore);
const journalStore = useJournalStore();
const threadStore = useJournalThreadStore();
const { t } = useLocaleStore();
const route = useRoute();

const modalEl = ref<HTMLElement | null>(null);
const submitting = ref(false);
let bsModal: InstanceType<typeof Modal> | null = null;
const { closeArmed, requestSafeClose, resetSafeClose } = useSafeModalClose(() => {
  modalStore.closeReflectionRegist();
});

const model = reflectionRegistModel;

/** 수정 모드 여부 */
const isModify = computed(() => !!model.value?.id);

/** 제목 컬럼 폭: 수정 모드는 순번(#) 칸을 확보한다. */
const titleColClass = computed(() => (isModify.value ? "col-lg-11" : "col-lg-12"));

// 닫기 시작에서 이전 조회를 취소한다. 늦은 hidden은 새 선택을 취소하지 않는다.
function onModalHide() {
  resetSafeClose();
  if (reflectionRegistOpen.value) modalStore.closeReflectionRegist();
}

function onModalShown() {
  if (!reflectionRegistOpen.value) bsModal?.hide();
}

function onModalHidden() {
  if (reflectionRegistOpen.value) bsModal?.show();
}

onMounted(() => {
  if (modalEl.value) {
    bsModal = new Modal(modalEl.value, { backdrop: "static", keyboard: false });
    modalEl.value.addEventListener("hide.bs.modal", onModalHide);
    modalEl.value.addEventListener("shown.bs.modal", onModalShown);
    modalEl.value.addEventListener("hidden.bs.modal", onModalHidden);
  }
});

onBeforeUnmount(() => {
  modalEl.value?.removeEventListener("hide.bs.modal", onModalHide);
  modalEl.value?.removeEventListener("shown.bs.modal", onModalShown);
  modalEl.value?.removeEventListener("hidden.bs.modal", onModalHidden);
  modalStore.closeReflectionRegist();
});

watch(
  reflectionRegistOpen,
  (isOpen) => {
    if (isOpen) {
      resetSafeClose();
      bsModal?.show();
    } else bsModal?.hide();
  }
);

/** 작성 중 본문을 목록과 같은 markdownContent로 새 창에 띄운다. */
async function preview(): Promise<void> {
  if (!model.value) return;
  try {
    const result = await openJournalEntryPreview({
      contentType: "JOURNAL_REFLECTION",
      title: model.value.title,
      sortOrder: model.value.sortOrder,
      content: model.value.content,
    }, t("journal.entry.preview.failure"));
    if (result === "blocked") {
      void swalAlert(t("common.error.popup"));
    }
  } catch (error) {
    console.error("[JournalReflectionRegistModal] preview failed", error);
    void swalAlert(error instanceof Error ? error.message : t("journal.entry.preview.failure"));
  }
}

function close() {
  resetSafeClose();
  modalStore.closeReflectionRegist();
}

function parseSavedReflectionId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  return /^\d+$/.test(raw) ? raw : null;
}

/** 등록 응답에서 신규 Reflection ID를 해석한다. */
function resolveSavedReflectionId(responseData: Record<string, unknown>): string | undefined {
  const rsltObj = responseData.rsltObj as Record<string, unknown> | undefined;
  const list = (responseData.rsltMap as { targetReflectionList?: { id?: number }[] } | undefined)
    ?.targetReflectionList;
  const fromList = Array.isArray(list)
    ? list.map((row) => row?.id).filter((id): id is number => id != null).sort((a, b) => b - a)[0]
    : undefined;
  const candidates = [responseData.id, responseData.rsltId, rsltObj?.id, fromList];
  for (const value of candidates) {
    const id = parseSavedReflectionId(value);
    if (id) return id;
  }
  return undefined;
}

const previousSaveNotice = ref<"journal.reflection.previous.save.success" | "journal.reflection.previous.save.rejected" | "journal.reflection.previous.save.unknown" | null>(null);
const previousSaveNoticeClass = computed(() => previousSaveNotice.value === "journal.reflection.previous.save.success" ? "alert-success" : "alert-warning");

/** 등록/수정 처리. Reflection 은 Entry 이므로 entry 등록/수정 API(POST)를 쓴다. */
async function submit() {
  const target = model.value;
  const intent = modalStore.currentReflectionRegistIntent();
  if (!target || intent == null || submitting.value) return;
  const modifying = !!target.id;
  const stillCurrent = () => model.value === target && modalStore.currentReflectionRegistIntent() === intent;
  const confirmed = await swalConfirm(modifying ? t("common.confirm.mdf") : t("common.confirm.reg"), { action: modifying ? "modify" : undefined });
  if (!confirmed || !stillCurrent() || submitting.value) return;
  // 서버에 보내는 대상과 이후 부분 갱신의 대상은 같은 폼에서 고정한다.
  const saved = { ...target };

  submitting.value = true;
  try {
    const formData = new FormData();
    if (saved.id) formData.append("id", String(saved.id));
    formData.append("contentType", "JOURNAL_REFLECTION");
    /* Reflection 은 대상 필수(About-A) — refId/refContentType 을 반드시 싣는다. */
    if (saved.refId != null) formData.append("refId", String(saved.refId));
    if (saved.refContentType) formData.append("refContentType", saved.refContentType);
    formData.append("title", saved.title ?? "");
    if (saved.sortOrder != null) formData.append("sortOrder", String(saved.sortOrder));
    formData.append("content", saved.content ?? "");

    /* Reflection 은 별도 Aggregate(journal_reflection) 전용 등록/수정 API(POST)를 쓴다. */
    const url = modifying
      ? `/api/journal/reflection/${saved.id}`
      : "/api/journal/reflections";
    const res = await axios.post(url, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }).catch((error: unknown) => {
      if (stillCurrent()) void swalRequestError(error);
      else if (!isAuthExpiredError(error)) previousSaveNotice.value = "journal.reflection.previous.save.unknown";
      return undefined;
    });
    if (!res) return;

    if (res.data?.rslt) {
      const createdChapterId = !modifying ? saved.journalChapterId : null;
      // 일회성 접힘 ID는 챕터 펼침·부분 패치(마운트)보다 먼저 심어 expand signal 경합을 막는다.
      if (!modifying) {
        const createdReflectionId = resolveSavedReflectionId(res.data as Record<string, unknown>);
        if (createdReflectionId) {
          modalStore.requestReflectionCreatedCollapse(createdReflectionId);
        } else {
          console.warn("[JournalReflectionRegistModal] 등록 응답에서 Reflection ID를 해석하지 못함");
        }
      }
      if (createdChapterId != null) {
        modalStore.requestEntryCreatedChapterExpand(createdChapterId);
      }
      const { refId, refContentType } = saved;
      if (stillCurrent()) {
        close();
        await swalAjaxResult({
          rslt: true,
          message: res.data?.message,
          successFallback: modifying ? t("common.result.modified") : t("common.result.registered"),
        });
      } else {
        previousSaveNotice.value = "journal.reflection.previous.save.success";
      }
      // 부분 갱신: 응답에 target reflectionList 가 있으면 dayList in-place 교체로 fetchDays() 생략
      const rsltMap = res.data?.rsltMap;
      if (rsltMap?.targetReflectionList && refId && refContentType) {
        journalStore.patchEntryReflections(
          refId,
          refContentType,
          rsltMap.targetReflectionList,
          rsltMap.targetLifecycleKey,
        );
        // 스레드 상세 모달이 열려 있으면 dayList 전용 부분 패치로는 상세가 갱신되지 않으므로 상세도 재조회한다.
        if (threadStore.detailOpen) void threadStore.refreshOpenDetail();
      } else {
        // enrichment 실패 fallback: 전체 재조회
        void refreshJournalEntryHostForRoute(journalStore, threadStore, route);
      }
    } else if (stillCurrent()) {
      void swalAjaxResult({
        rslt: false,
        message: res.data?.message,
        failureFallback: t("common.result.failure"),
        response: res,
      });
    } else {
      previousSaveNotice.value = res.data?.rslt === false
        ? "journal.reflection.previous.save.rejected"
        : "journal.reflection.previous.save.unknown";
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  } finally {
    submitting.value = false;
  }
}
</script>
