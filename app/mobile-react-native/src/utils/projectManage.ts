import { keepProjectLifecycleKeyOf, type KeepProject } from "../types/prospectiveKeep";

/** Project는 Keep의 실패·만료 단계와 구분되는 네 라이프사이클을 사용한다. */
export const PROJECT_LIFECYCLES = ["OPEN", "PENDING", "RESOLVED", "DROPPED"] as const;
export type ProjectLifecycle = typeof PROJECT_LIFECYCLES[number];
export type ProjectPrefixScope = "ALL" | "NONE" | number;
export type ProjectLifecycleScope = "ALL" | ProjectLifecycle;
export interface ProjectInput { id?: number; title: string; description?: string | null; prefixId: number | null }

/** 웹과 같은 multipart 필드. prefixId 누락은 서버에서 해제이므로 현재값·빈 값을 모두 명시한다. */
export function projectFormData(input: ProjectInput): FormData {
  const title = input.title.trim();
  if (!title) throw new Error("프로젝트 이름을 입력하세요.");
  if (title.length > 200) throw new Error("프로젝트 이름은 200자까지 입력할 수 있습니다.");
  if (input.prefixId != null && (!Number.isSafeInteger(input.prefixId) || input.prefixId <= 0)) {
    throw new Error("유효하지 않은 말머리입니다.");
  }
  const body = new FormData();
  body.append("title", title);
  body.append("description", input.description ?? "");
  body.append("prefixId", input.prefixId == null ? "" : String(input.prefixId));
  return body;
}

/** 관리 목록 필터는 전역 정렬을 보존하고 비활성 말머리가 붙은 Project도 전체에 포함한다. */
export function filterProjects(projects: KeepProject[], prefix: ProjectPrefixScope, lifecycle: ProjectLifecycleScope): KeepProject[] {
  return projects.filter((project) => {
    const prefixId = project.prefixId ?? project.prefix?.id ?? null;
    return (prefix === "ALL" || (prefix === "NONE" ? prefixId == null : prefixId === prefix))
      && (lifecycle === "ALL" || keepProjectLifecycleKeyOf(project) === lifecycle);
  });
}

/** 위·아래 즉시 이동은 숨겨진 항목까지 포함한 전체 ID 순서로 보낸다. 경계에서는 요청하지 않는다. */
export function projectMoveOrder(projects: KeepProject[], id: number, delta: -1 | 1): number[] | null {
  const index = projects.findIndex((project) => project.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= projects.length) return null;
  const ids = projects.map((project) => project.id);
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return ids;
}
