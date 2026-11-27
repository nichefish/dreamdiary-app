import { computed, ref, type Ref } from "vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { usePersonalPrefixOptionsStore } from "@/features/attachable/stores/personalPrefixOptions";
import { PROJECT_PREFIX_CONTENT_TYPE, useProspectiveProjectStore } from "@/features/prospective/project/stores/prospectiveProject";
import type { KeepItem } from "./useKeepProjection";
/** Project 목록·말머리 재조회와 Keep 투영 범위의 연결을 소유한다. DOM·포커스는 화면이 담당한다. */
export function useKeepProjects(list: Ref<KeepItem[]>, selectedProjectScope: Ref<"UNASSIGNED" | "ALL" | number>, fetchList: () => Promise<void>) {
 const { t } = useLocaleStore();
 const projectStore = useProspectiveProjectStore();
 const personalPrefixOptionsStore = usePersonalPrefixOptionsStore();


/** Project 삭제 확인에 표시할 현재 전 범위 Keep 연결 개수. */
const projectKeepCounts = computed<Record<number, number>>(() => {
  const counts: Record<number, number> = {};
  for (const item of list.value) {
    if (item.projectId != null) counts[item.projectId] = (counts[item.projectId] ?? 0) + 1;
  }
  return counts;
});

/** Project 탭 목록 조회 실패 메시지. Keep 목록 실패와 구분한다. */
const projectError = ref<string | null>(null);


/** 말머리 저장·활성 변경 직후: 이름·색·활성 상태가 Project 표시와 선택지에 바로 반영되게 다시 조회한다. */
function handleProjectPrefixesChanged(): void {
  void refreshProjectPrefixes();
}


let projectLoadSequence = 0;

async function loadProjects(refreshPrefixes = false): Promise<void> {
  const request = ++projectLoadSequence;
  try {
    await Promise.all([
      refreshPrefixes ? personalPrefixOptionsStore.fetchOptions(PROJECT_PREFIX_CONTENT_TYPE, true) : undefined,
      projectStore.fetchProjects(),
    ]);
    if (request === projectLoadSequence) projectError.value = null;
  } catch (error) {
    if (request !== projectLoadSequence) return;
    console.error("[keep] project list load failed", error);
    projectError.value = t("prospective.project.list.failure");
  }
}

function refreshProjectPrefixes(): Promise<void> {
  return loadProjects(true);
}


/** Project 변경 뒤 삭제된 선택을 전체로 되돌리고 탭 목록을 현재 store와 맞춘다. */
function handleProjectsChanged(): void {
  if (typeof selectedProjectScope.value === "number"
      && !projectStore.openProjects.some((project) => project.id === selectedProjectScope.value)) {
    selectedProjectScope.value = "UNASSIGNED";
  }
  void fetchList();
}
 return { projectStore, personalPrefixOptionsStore, projectError, projectKeepCounts, loadProjects, refreshProjectPrefixes, handleProjectPrefixesChanged, handleProjectsChanged };
}
