<template>
  <div class="modal-backdrop fade show"></div>
  <div ref="dialog" class="modal fade show d-block" role="dialog" aria-modal="true"
    aria-labelledby="chapter-date-move-title" tabindex="-1" @keydown.esc.stop="escape" @keydown.tab="keepFocus">
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header">
          <h5 id="chapter-date-move-title" class="modal-title">{{ t('journal.chapter.move.btn') }}</h5>
          <button type="button" class="btn-close" :aria-label="t('common.close')" :disabled="busy" @click="cancel"></button>
        </div>
        <form @submit.prevent="emit('confirm', targetDate)">
          <div class="modal-body">
            <label for="chapter-move-date" class="form-label">{{ t('common.date') }}</label>
            <div ref="calendarHost">
              <input ref="dateInput" id="chapter-move-date" type="text" class="form-control" readonly
                :disabled="busy" :value="targetDate" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-sm btn-primary" :disabled="busy || !targetDate || targetDate === currentDate">
              <span v-if="busy" class="spinner-border spinner-border-sm me-1" role="status"></span>
              {{ t('journal.chapter.move.btn') }}
            </button>
            <button type="button" class="btn btn-sm btn-light" :disabled="busy" @click="cancel">{{ t('common.cancel') }}</button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Instance } from "flatpickr/dist/types/instance";
import { bindSingleDatePicker, destroySingleDatePicker } from "@/shared/utils/flatpickrSingleDate";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

const props = defineProps<{ currentDate: string; busy: boolean }>();
const emit = defineEmits<{ close: []; confirm: [date: string] }>();
const { t } = useLocaleStore();
const dialog = ref<HTMLElement | null>(null);
const dateInput = ref<HTMLInputElement | null>(null);
const calendarHost = ref<HTMLElement | null>(null);
const targetDate = ref(props.currentDate);
let picker: Instance | null = null;
let parentModal: HTMLElement | null = null;

/** 부모 Bootstrap 전환이 끝나도 날짜 모달 안에 포커스를 유지한다. */
function focusDialog(event?: Event): void {
  if (event && event.target !== parentModal) return;
  dialog.value?.focus();
}

onMounted(() => {
  parentModal = dialog.value?.parentElement?.closest<HTMLElement>(".modal") ?? null;
  parentModal?.addEventListener("shown.bs.modal", focusDialog);
  if (dateInput.value && calendarHost.value) {
    picker = bindSingleDatePicker(dateInput.value, {
      initial: props.currentDate, appendTo: calendarHost.value, static: true,
      onValue: (date) => { targetDate.value = date; },
    });
  }
  focusDialog();
});
watch(() => props.busy, (busy) => { if (busy) picker?.close(); });
onBeforeUnmount(() => {
  parentModal?.removeEventListener("shown.bs.modal", focusDialog);
  destroySingleDatePicker(picker);
});

/** 취소·닫기 버튼은 날짜 변경 없이 전용 모달을 닫는다. */
function cancel(): void {
  if (props.busy) return;
  emit("close");
}

/** Escape는 열린 달력부터 닫고, 다음 조작에서 날짜 모달을 닫는다. */
function escape(): void {
  if (props.busy) return;
  if (picker?.isOpen) picker.close();
  else cancel();
}

/** Tab 순환은 최상위 날짜 모달 안에서 유지한다. 달력 자체의 키보드 처리는 flatpickr가 맡는다. */
function keepFocus(event: KeyboardEvent): void {
  const controls = Array.from(dialog.value?.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]',
  ) ?? []).filter((el) => !el.closest(".flatpickr-calendar") || picker?.isOpen);
  const first = controls[0]; const last = controls.at(-1);
  if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.value)) {
    event.preventDefault(); last?.focus();
  } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.value)) {
    event.preventDefault(); first?.focus();
  }
}
</script>

<style scoped>
/** static 달력의 기준 입력 폭을 모달 폼에 맞춘다. */
:deep(.flatpickr-wrapper) { width: 100%; }
</style>
