<template>
  <!--
    Keep 행 컨텍스트 메뉴의 말머리 변경 서브메뉴.
    말머리는 0..1 선택이므로 「말머리 없음」과 활성 개인 말머리 중 하나로 교체한다.
    현재 붙은 비활성 말머리는 체크 표시만 하고 다시 고를 대상으로 쓰지 않는다.
    선택지와 현재 비활성 말머리가 모두 없으면 서브메뉴 자체를 렌더링하지 않는다.
  -->
  <template v-if="presentation.visible">
    <div class="separator my-2"></div>
    <div class="menu-item px-3" data-kt-menu-trigger="hover" data-kt-menu-placement="left-start">
      <a href="#" class="menu-link px-3" @click.prevent>
        <span class="menu-title">{{ t("prospective.keep.prefix.change") }}</span>
        <span class="menu-arrow"></span>
      </a>
      <div class="menu-sub menu-sub-dropdown w-200px py-4">
        <div class="menu-item px-3">
          <a href="#" class="menu-link px-3" :class="{ active: currentPrefixId == null }" @click.prevent="select(null)">
            <i v-if="currentPrefixId == null" class="bi bi-check2 me-2"></i>{{ t("prospective.keep.prefix.none") }}
          </a>
        </div>
        <div v-for="option in options" :key="option.id" class="menu-item px-3">
          <a href="#" class="menu-link px-3" :class="{ active: currentPrefixId === option.id }" @click.prevent="select(option.id)">
            <i v-if="currentPrefixId === option.id" class="bi bi-check2 me-2"></i>
            <span class="fw-bold" :class="option.textClass">[{{ option.name }}]</span>
          </a>
        </div>
        <div v-if="presentation.inactivePrefix" class="menu-item px-3">
          <a href="#" class="menu-link px-3 active disabled" @click.prevent>
            <i class="bi bi-check2 me-2"></i>
            <span class="fw-bold" :class="presentation.inactivePrefix.textClass">[{{ presentation.inactivePrefix.name }}]</span>
            <span class="text-muted fs-8 ms-1">({{ t("status.unuse") }})</span>
          </a>
        </div>
      </div>
    </div>
  </template>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import type { PersonalPrefixOption } from "@/features/attachable/stores/personalPrefixOptions";
import { resolveJournalPrefixField } from "@/features/journal/utils/journalPrefixField";

const props = defineProps<{
  /** Keep에 현재 붙은 말머리 (서버 확정 상태). 없으면 null. */
  prefix?: JournalPrefixDto | null;
  /** PROSPECTIVE_KEEP 활성 개인 말머리 선택지. */
  options: PersonalPrefixOption[];
}>();
const emit = defineEmits<{ change: [prefixId: number | null] }>();
const { t } = useLocaleStore();

/** 현재 말머리 ID. 연결이 없으면 null. */
const currentPrefixId = computed(() => props.prefix?.id ?? null);

/** 등록·수정 모달과 같은 규칙으로 표시 여부와 비활성 현재 말머리를 계산한다. */
const presentation = computed(() => resolveJournalPrefixField(props.options, props.prefix ?? null));

/** 현재 선택과 다를 때만 변경을 알린다. 같은 항목 재선택은 요청을 보내지 않는다. */
function select(prefixId: number | null): void {
  if (prefixId === currentPrefixId.value) return;
  emit("change", prefixId);
}
</script>
