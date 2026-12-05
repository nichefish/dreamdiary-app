import { ApiError, request } from "./client";
import type { AjaxResponse } from "../types/auth";
import type { KeepProject, KeepPrefixOption } from "../types/prospectiveKeep";
import { PROJECT_LIFECYCLES, projectFormData, type ProjectInput, type ProjectLifecycle } from "../utils/projectManage";

/** Project ID는 양의 안전한 정수만 API 경로에 사용한다. */
function assertId(id: number): void {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("유효하지 않은 프로젝트 ID입니다.");
}

/** HTTP 200 업무 실패도 기존 클라이언트의 API 오류로 처리한다. */
function assertOk<T extends AjaxResponse>(result: T, fallback: string): T {
  if (result?.rslt !== true) throw new ApiError(result?.message?.trim() || fallback, 200, result);
  return result;
}

/** 수정·삭제 직전 최신 본문·말머리·라이프사이클은 소유자 확인이 있는 상세 응답으로 읽는다. */
export async function getProjectDetail(id: number): Promise<KeepProject> {
  assertId(id);
  const result = assertOk(await request<AjaxResponse<KeepProject>>(`/api/prospective/project/${id}`), "프로젝트를 불러오지 못했습니다.");
  if (!result.rsltObj || result.rsltObj.id !== id || typeof result.rsltObj.title !== "string") {
    throw new ApiError("프로젝트 상세를 확인하지 못했습니다.", 200, result);
  }
  return result.rsltObj;
}

/** Project 개인 Scope의 활성 말머리만 신규 선택지로 읽는다. 기존 비활성 선택은 상세가 보존한다. */
export async function getProjectPrefixOptions(): Promise<KeepPrefixOption[]> {
  const result = assertOk(await request<AjaxResponse<unknown, KeepPrefixOption>>("/api/my/prefixes/options", {
    query: { contentType: "PROSPECTIVE_PROJECT" }
  }), "프로젝트 말머리를 불러오지 못했습니다.");
  if (!Array.isArray(result.rsltList)) throw new ApiError("프로젝트 말머리 응답을 확인하지 못했습니다.", 200, result);
  return result.rsltList.filter((prefix) => prefix != null && Number.isSafeInteger(prefix.id) && prefix.id > 0 && typeof prefix.name === "string");
}

/** 등록·수정은 웹과 같은 multipart POST 한 번이며 일반 수정은 전역 순서를 바꾸지 않는다. */
export async function saveProject(input: ProjectInput): Promise<void> {
  if (input.id != null) assertId(input.id);
  const body = projectFormData(input);
  const url = input.id == null ? "/api/prospective/projects" : `/api/prospective/project/${input.id}`;
  assertOk(await request<AjaxResponse>(url, { method: "POST", body }), "프로젝트를 저장하지 못했습니다.");
}

/** 서버가 소속 Keep을 미지정으로 보존하고 Project만 soft-delete한다. */
export async function deleteProject(id: number): Promise<void> {
  assertId(id);
  assertOk(await request<AjaxResponse>(`/api/prospective/project/${id}`, { method: "DELETE" }), "프로젝트를 삭제하지 못했습니다.");
}

/** 부분 목록 검증은 서버가 소유하고, 모바일은 전체 순서·중복 없는 ID를 한 번 보낸다. */
export async function reorderProjects(ids: number[]): Promise<void> {
  ids.forEach(assertId);
  if (ids.length === 0 || new Set(ids).size !== ids.length) throw new Error("프로젝트 전체 순서를 확인하세요.");
  assertOk(await request<AjaxResponse>("/api/prospective/projects/sort-orders", { method: "PUT", body: JSON.stringify(ids) }), "순서를 변경하지 못했습니다.");
}

/** Project의 네 진행 단계만 바꾸며 연결된 Keep에는 요청하지 않는다. */
export async function setProjectLifecycle(id: number, lifecycleKey: ProjectLifecycle): Promise<void> {
  assertId(id);
  if (!PROJECT_LIFECYCLES.includes(lifecycleKey)) throw new Error("유효하지 않은 프로젝트 상태입니다.");
  assertOk(await request<AjaxResponse>("/api/lifecycles", {
    method: "PUT", body: JSON.stringify({ id, contentType: "PROSPECTIVE_PROJECT", lifecycleKey })
  }), "프로젝트 상태를 변경하지 못했습니다.");
}
