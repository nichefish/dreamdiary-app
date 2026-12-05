<template>
  <!--begin::저널 스레드 등록/수정 공용 폼-->
  <div v-if="store.registLoading" class="d-flex justify-content-center py-10">
    <span class="spinner-border text-primary" role="status"></span>
  </div>

  <form v-else-if="model" id="journalThreadRegistForm" class="form" @submit.prevent>
    <input type="hidden" name="id" :value="model.id ?? ''" />
    <input type="hidden" name="contentType" value="JOURNAL_THREAD" />

    <!--begin::말머리 — 선택과 관리 진입을 제공하며 관리 후에도 작성 중인 모델을 유지한다.-->
    <div class="row d-flex mb-8">
      <div class="col-12">
        <label class="d-flex align-items-center mb-2">
          <span class="text-gray-700 fs-6 fw-bolder">{{ t("journal.thread.prefix.label") }}</span>
        </label>
        <div class="d-flex align-items-center gap-3">
          <select v-model="model.prefixId" class="form-select form-select-solid" :aria-label="t('journal.thread.prefix.label')">
            <option :value="null">{{ t("journal.thread.prefix.select") }}</option>
            <option v-if="retainedSelection" :value="retainedSelection.id" disabled>
              {{ retainedSelection.name }}{{ retainedSelection.activeYn === 'N' ? ` (${t('status.unuse')})` : '' }}
            </option>
            <option v-for="prefix in store.prefixOptions" :key="prefix.id" :value="prefix.id">{{ prefix.name }}</option>
          </select>
          <button
            ref="prefixManageButton"
            type="button"
            class="btn btn-sm btn-light-primary text-nowrap flex-shrink-0"
            aria-haspopup="dialog"
            :disabled="store.submitting"
            @click="openPrefixManage"
          >
            {{ t("journal.thread.prefix.manage.button") }}
          </button>
        </div>
        <div v-if="store.prefixError" class="text-danger fs-8 mt-2">
          {{ store.prefixError }}
        </div>
      </div>
    </div>
    <!--end::말머리-->

    <!--begin::제목-->
    <div class="row d-flex mb-8">
      <div class="col-12">
        <label class="d-flex align-items-center mb-2">
          <span class="text-gray-700 fs-6 fw-bolder">{{ t("common.title") }}</span>
        </label>
        <input
          name="title"
          v-model="model.title"
          class="form-control form-control-solid"
          :placeholder="t('journal.thread.title.placeholder')"
          maxlength="100"
          autocomplete="off"
        />
      </div>
    </div>
    <!--end::제목-->

    <!--begin::본문-->
    <div class="row d-flex mb-8">
      <div class="col-12">
        <label class="d-flex align-items-center mb-2">
          <span class="text-gray-700 fs-6 fw-bolder">{{ t("common.content") }}</span>
        </label>
        <RichEditor :upload-session="model" :model-value="model.content" @update:model-value="model && (model.content = $event)" />
      </div>
    </div>
    <!--end::본문-->
  </form>
  <div v-if="prefixManageOpen && model" ref="prefixManageHost" @keydown.esc.stop @keydown.tab="keepPrefixManageFocus">
    <PersonalPrefixManageModal
      content-type="JOURNAL_THREAD"
      :title="t('journal.thread.prefix.manage.title')"
      :description="t('journal.thread.prefix.manage.description')"
      @close="closePrefixManage"
      @changed="onPrefixManaged"
    />
  </div>
  <!--end::저널 스레드 등록/수정 공용 폼-->
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import RichEditor from "@/shared/ui/editor/RichEditor.vue";
import { useJournalThreadStore, type ThreadPrefix } from "@/features/journal/stores/journalThread";
import PersonalPrefixManageModal from "@/features/user/components/PersonalPrefixManageModal.vue";
import { useUserPrefixesStore } from "@/features/user/stores/userPrefixes";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";

const store = useJournalThreadStore();
const { t } = useLocaleStore();
const prefixManageStore = useUserPrefixesStore();
const prefixManageOpen = ref(false);
const prefixManageButton = ref<HTMLButtonElement | null>(null);
const prefixManageHost = ref<HTMLElement | null>(null);
/** 부모 Bootstrap 모달의 지연된 autofocus 뒤에도 관리창의 포커스를 유지한다. */
let prefixManageParent: HTMLElement | null = null;
/** 실제 조회한 현재 선택을 보관해 옵션 무효화·비활성화 중에도 선택 표시를 유지한다. */
const selectedPrefix = ref<ThreadPrefix | null>(null);

/** 모달과 독립 편집 페이지는 같은 등록/수정 모델을 직접 편집한다. */
const model = computed(() => store.registModel);

watch(model, () => {
  releasePrefixManageParent();
  prefixManageOpen.value = false;
  selectedPrefix.value = model.value?.prefix ?? null;
}, { immediate: true, flush: "sync" });

watch([() => model.value?.prefixId, () => store.prefixOptions], ([id, options]) => {
  const option = options.find((prefix) => prefix.id === id);
  if (option) selectedPrefix.value = { ...option };
  else if (selectedPrefix.value?.id !== id) selectedPrefix.value = null;
}, { immediate: true, flush: "sync" });

/** 활성 목록에서 빠진 현재 선택만 읽기 전용 옵션으로 표시한다. */
const retainedSelection = computed(() => selectedPrefix.value?.id === model.value?.prefixId
  && !store.prefixOptions.some((prefix) => prefix.id === model.value?.prefixId) ? selectedPrefix.value : null);

/** 편집 모델과 에디터를 마운트한 채 같은 화면에서 관리 모달을 연다. */
async function openPrefixManage(): Promise<void> {
  if (!await assertAuthenticatedBeforeModal() || !model.value) return;
  releasePrefixManageParent();
  prefixManageParent = prefixManageButton.value?.closest<HTMLElement>(".modal") ?? null;
  prefixManageParent?.addEventListener("shown.bs.modal", focusPrefixManage);
  prefixManageOpen.value = true;
  await nextTick();
  focusPrefixManage();
}

/** 부모의 shown 이벤트와 최초 표시 시 활성 관리창으로 포커스를 옮긴다. */
function focusPrefixManage(event?: Event): void {
  if (event && event.target !== prefixManageParent) return;
  if (prefixManageOpen.value) prefixManageHost.value?.querySelector<HTMLElement>(".modal")?.focus();
}

/** 닫기·모델 전환·언마운트 시 부모 이벤트 구독을 정리한다. */
function releasePrefixManageParent(): void {
  prefixManageParent?.removeEventListener("shown.bs.modal", focusPrefixManage);
  prefixManageParent = null;
}

onBeforeUnmount(releasePrefixManageParent);

/** 관리 모달만 닫고 진입 버튼으로 포커스를 돌린다. */
async function closePrefixManage(): Promise<void> {
  releasePrefixManageParent();
  prefixManageOpen.value = false;
  await nextTick();
  prefixManageButton.value?.focus();
}

/** 서버에서 확정한 선택지·표시 이름만 갱신하며 prefixId·제목·본문은 보존한다. */
async function onPrefixManaged(): Promise<void> {
  const selected = prefixManageStore.prefixes.find((prefix) => prefix.id === model.value?.prefixId);
  if (selected?.id != null) selectedPrefix.value = { ...selected, id: selected.id };
  await store.fetchPrefixOptions();
}

/** 관리 모달의 Tab 순환을 유지해 배경 편집 폼으로 포커스가 빠지지 않게 한다. */
function keepPrefixManageFocus(event: KeyboardEvent): void {
  const controls = prefixManageHost.value?.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex="0"]',
  );
  if (!controls?.length) return;
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === prefixManageHost.value?.querySelector(".modal"))) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
}
</script>
