<template>
  <aside v-if="match" class="journal-search-match mb-2 p-2 rounded border border-gray-200 bg-light" :aria-label="t('journal.entry.search.match.title')">
    <div class="d-flex align-items-center flex-wrap gap-2 fs-8">
      <span class="fw-semibold text-muted">{{ t('journal.entry.search.match.title') }}</span>
      <span v-for="keyword in match.keywords" :key="keyword.value" class="d-inline-flex align-items-center flex-wrap gap-1">
        <span class="fw-semibold">{{ keyword.value }}</span>
        <span v-for="field in keyword.fields" :key="field" class="badge badge-light-primary">{{ fieldLabel(field) }}</span>
      </span>
    </div>
    <div v-for="field in match.snippets" :key="field.field" class="d-flex align-items-baseline gap-2 mt-1 fs-8">
      <span class="text-muted flex-shrink-0">{{ fieldLabel(field.field) }}</span>
      <div class="min-w-0">
        <p v-if="field.snippets.length === 0" class="text-muted mb-0">{{ t('journal.entry.search.match.snippet-unavailable') }}</p>
        <p v-for="(snippet, index) in field.snippets" :key="index" class="mb-0">
          <template v-for="(segment, segmentIndex) in snippet.segments" :key="segmentIndex"><mark v-if="segment.matched">{{ segment.text }}</mark><span v-else>{{ segment.text }}</span></template>
        </p>
      </div>
    </div>
  </aside>
</template>
<script setup lang="ts">
/** 응답 당시의 검색 근거만 표시하며 현재 URL이나 원문 HTML로 다시 판정하지 않는다. */
import type { JournalSearchMatch, JournalSearchMatchField } from "@/features/journal/stores/journal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
defineProps<{ match?: JournalSearchMatch | null }>();
const { t } = useLocaleStore();
const FIELD_LABELS: Record<JournalSearchMatchField, string> = {
  TITLE: "journal.entry.search.match.field.title",
  CONTENT: "journal.entry.search.match.field.content",
  REFLECTION: "journal.entry.search.match.field.reflection",
};
/** 표시 레이블만 locale로 해석한다. 필드 매칭 판정은 서버가 소유한다. */
function fieldLabel(field: JournalSearchMatchField): string { return t(FIELD_LABELS[field]); }
</script>
<style scoped>
.journal-search-match { overflow-wrap: anywhere; }
/* 기존 검색 강조의 색·가독성을 검색 전용 구절 영역에서 유지한다. */
mark {
  background-color: #fff3cd;
  border-radius: 0.25rem;
  box-shadow: inset 0 -0.35em 0 rgba(255, 193, 7, 0.35);
  color: inherit;
  font-weight: 700;
  padding: 0 0.12em;
}
</style>
