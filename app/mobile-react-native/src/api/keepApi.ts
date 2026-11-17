import { normalizeKeepTagCategoryMap } from "../utils/keepTags";
import { toKeepEditFormData, toKeepFormData, type KeepCreateInput, type KeepEditInput } from "../utils/keepFormData";
import { ApiError, request } from "./client";
import type { AjaxResponse } from "../types/auth";
import type { KeepItem, KeepLifecycleKey, KeepStateKey, KeepPrefix, KeepPrefixOption, KeepProject, KeepTagOption } from "../types/prospectiveKeep";

// ─── Keep 전수관리 (읽기 전용, 모바일 2-0) ───────────────

/**
 * 읽기 응답의 rslt 를 확인한다. 서버가 HTTP 200 + rslt=false(+message)로 실패를 알리는 경우를 오류로 바꾼다.
 * (쓰기용 rslt 래퍼는 2-1 에서 따로 둔다.)
 */
function assertReadOk<R extends { rslt?: boolean; message?: string | null }>(res: R | null | undefined, fallback: string): R {
  if (res == null || res.rslt !== true) {
    const message = typeof res?.message === "string" && res.message.trim() ? res.message.trim() : fallback;
    throw new ApiError(message, 200, res);
  }
  return res;
}

function isKeepItem(item: KeepItem | null | undefined): item is KeepItem {
  return item != null && Number.isFinite(Number(item.id));
}

/**
 * Keep 전 범위 목록 — 웹 KeepPage(fetchList)와 같은 요청. 진행·종결을 함께, 페이징 없이 sortOrder → id 순으로 받는다.
 * 항목마다 lifecycle(없으면 OPEN)·state·tag·prefix 가 붙어 온다. Project 는 projectId 만.
 * GET /api/prospective/keeps?scope=all → rsltList: ProspectiveKeepDto[]
 */
export async function getKeepList(): Promise<KeepItem[]> {
  const res = assertReadOk(
    await request<AjaxResponse<unknown, KeepItem | null>>("/api/prospective/keeps", { query: { scope: "all" } }),
    "Keep 목록을 불러오지 못했습니다."
  );
  return Array.isArray(res.rsltList) ? res.rsltList.filter(isKeepItem) : [];
}

/**
 * Keep 현재 라이프사이클을 서버에 설정한다. 완료 시각은 서버가 관리한다.
 * HTTP 성공이어도 rslt=false이면 서버 메시지를 오류로 전달한다.
 *
 * @param id 변경할 Keep ID
 * @param lifecycleKey 현재값으로 설정할 라이프사이클 키
 */
export async function setKeepLifecycle(id: number, lifecycleKey: KeepLifecycleKey): Promise<void> {
  const result = await request<AjaxResponse>("/api/lifecycles", {
    method: "PUT", body: JSON.stringify({ id, contentType: "PROSPECTIVE_KEEP", lifecycleKey })
  });
  if (result?.rslt !== true) {
    throw new ApiError(result?.message?.trim() || "Keep 상태를 변경하지 못했습니다.", 200, result);
  }
}

/**
 * Keep 상세 — 웹 수정 모달 진입과 같은 요청(서버 캐시, 소유자 확인).
 * lifecycle 은 목록과 같은 방식으로 붙어 온다(서버 applyKeepLifecycles, 행이 없으면 OPEN — 본문 캐시와 별도로 매 조회 부착).
 * GET /api/prospective/keep/{id} → rsltObj: ProspectiveKeepDto (없으면 rslt=false)
 */
export async function getKeepDetail(id: number): Promise<KeepItem> {
  if (!Number.isFinite(id)) throw new Error("유효하지 않은 Keep ID입니다.");
  const res = assertReadOk(
    await request<AjaxResponse<KeepItem | null>>(`/api/prospective/keep/${id}`),
    "Keep을 찾을 수 없습니다."
  );
  if (!isKeepItem(res.rsltObj)) throw new ApiError("Keep을 찾을 수 없습니다.", 200, res);
  return res.rsltObj;
}

/**
 * 신규 Keep을 한 번 등록하고 서버가 반환한 새 ID를 확인한다.
 * 입력 검사 후 FormData를 보내며 비멱등 POST를 자동 재전송하지 않는다. 중요 토글·목록 조회는 호출자가 관리한다.
 */
export async function createKeep(input: KeepCreateInput): Promise<KeepItem> {
  const body = toKeepFormData(input);
  const result = await request<AjaxResponse<KeepItem | null>>("/api/prospective/keeps", { method: "POST", body });
  if (result?.rslt !== true) {
    console.warn("[KeepCreate] business failure");
    throw new ApiError(result?.message?.trim() || "Keep을 등록하지 못했습니다.", 200, result);
  }
  const item = result.rsltObj;
  if (!item || !Number.isSafeInteger(item.id) || item.id <= 0) {
    console.error("[KeepCreate] successful response missing valid ID");
    throw new ApiError("등록 결과의 Keep ID를 확인하지 못했습니다. 목록을 확인하세요.", 200, result);
  }
  console.info("[KeepCreate] created", { id: item.id });
  return item;
}

/**
 * Keep을 한 번 수정한다 — 웹 수정 모달과 같은 `POST /api/prospective/keep/{id}` multipart.
 * 서버는 받은 필드로 덮어쓰므로 `toKeepEditFormData`가 상세 응답에서 위치·본문·태그·순번을 그대로 옮긴다
 * (옮길 수 없으면 요청 전에 KeepEditPreserveError). 비멱등 취급: 자동 재전송하지 않는다.
 */
export async function modifyKeep(detail: KeepItem, edit: KeepEditInput): Promise<void> {
  const body = toKeepEditFormData(detail, edit);
  const result = await request<AjaxResponse<KeepItem | null>>(`/api/prospective/keep/${detail.id}`, { method: "POST", body });
  if (result?.rslt !== true) {
    console.warn("[KeepEdit] business failure", { id: detail.id });
    throw new ApiError(result?.message?.trim() || "Keep을 수정하지 못했습니다.", 200, result);
  }
  console.info("[KeepEdit] modified", { id: detail.id });
}

/**
 * Keep 태그 자동완성 맵 — 웹 Keep 폼(prospectiveKeepCategoryMap)과 같은 요청. 빠른 추가·수정 시트의 기존 태그 후보.
 * GET /api/prospective/keep/tag/categories → rsltMap: { 태그명: 카테고리[] }
 */
export async function getKeepTagCategoryMap(): Promise<Record<string, string[]>> {
  const res = await request<AjaxResponse<unknown> & { rsltMap?: unknown }>("/api/prospective/keep/tag/categories");
  if (res?.rslt !== true) throw new ApiError(res?.message?.trim() || "Keep 태그 후보를 불러오지 못했습니다.", 200, res);
  return normalizeKeepTagCategoryMap(res.rsltMap ?? (res as { rsltObj?: unknown }).rsltObj);
}

/**
 * Keep을 삭제한다 — 웹 KeepPage `deleteKeep`과 같은 `DELETE /api/prospective/keep/{id}`(본문 없음, 서버가 소유자 확인).
 * HTTP 200 + rslt=false 는 서버 메시지로 실패. 호출자가 확인·중복 전송 잠금을 맡는다.
 */
export async function deleteKeep(id: number): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("유효하지 않은 Keep ID입니다.");
  const result = await request<AjaxResponse>(`/api/prospective/keep/${id}`, { method: "DELETE" });
  if (result?.rslt !== true) {
    console.warn("[KeepDelete] business failure", { id });
    throw new ApiError(result?.message?.trim() || "Keep을 삭제하지 못했습니다.", 200, result);
  }
  console.info("[KeepDelete] deleted", { id });
}

/**
 * Keep의 Project 소속만 옮긴다 — 웹 `moveKeepProject`와 같은 `PATCH /api/prospective/keep/{id}/project`,
 * JSON 본문 `{ projectId }`(ProspectiveKeepProjectRequest, null = 미지정). 다른 필드는 서버가 건드리지 않는다.
 */
export async function moveKeepProject(id: number, projectId: number | null): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("유효하지 않은 Keep ID입니다.");
  if (projectId != null && (!Number.isSafeInteger(projectId) || projectId <= 0)) throw new Error("유효한 Project를 선택하세요.");
  const result = await request<AjaxResponse>(`/api/prospective/keep/${id}/project`, {
    method: "PATCH", body: JSON.stringify({ projectId })
  });
  if (result?.rslt !== true) {
    console.warn("[KeepMove] business failure", { id, projectId });
    throw new ApiError(result?.message?.trim() || "Project를 옮기지 못했습니다.", 200, result);
  }
  console.info("[KeepMove] moved", { id, projectId });
}

/** Keep의 중요·요구 속성을 한 번 토글한다. 비멱등 요청이므로 호출자가 중복 전송을 잠근다. */
export async function toggleKeepState(id: number, stateKey: KeepStateKey): Promise<void> {
  const res = await request<AjaxResponse>("/api/states", {
    method: "POST",
    body: JSON.stringify({ id, contentType: "PROSPECTIVE_KEEP", stateKey })
  });
  if (res.rslt !== true) throw new ApiError(res.message || "Keep 속성을 변경하지 못했습니다.", 200, res);
}
/**
 * 내 Project 목록 (전 라이프사이클, sortOrder → id). 화면은 OPEN 만 칩으로 쓰고 나머지는 이름 표시에만 쓴다.
 * GET /api/prospective/projects → rsltList: ProspectiveProjectDto[]
 */
export async function getKeepProjects(): Promise<KeepProject[]> {
  const res = assertReadOk(
    await request<AjaxResponse<unknown, KeepProject | null>>("/api/prospective/projects"),
    "Project 목록을 불러오지 못했습니다."
  );
  return Array.isArray(res.rsltList)
    ? res.rsltList.filter((p): p is KeepProject => p != null && Number.isFinite(Number(p.id)))
    : [];
}

/**
 * Keep 태그 목록 (웹 Keep 태그 클라우드와 같은 요청) — 태그 필터 선택지의 순서에 쓴다.
 * 화면 건수는 목록에서 직접 센다(mergeKeepTagOptions) — 서버 contentSize 의 집계 범위가 Keep 전용인지 보장되지 않기 때문.
 * GET /api/tags?contentType=PROSPECTIVE_KEEP → rsltList: TagDto[] (id·name·ctgr·contentSize)
 */
export async function getKeepTags(): Promise<KeepTagOption[]> {
  const res = assertReadOk(
    await request<AjaxResponse<unknown, Record<string, unknown> | null>>("/api/tags", {
      query: { contentType: "PROSPECTIVE_KEEP" }
    }),
    "Keep 태그를 불러오지 못했습니다."
  );
  if (!Array.isArray(res.rsltList)) return [];
  return res.rsltList.flatMap((raw): KeepTagOption[] => {
    if (raw == null) return [];
    const id = Number(raw.id);
    const name = String(raw.name ?? "").trim();
    if (!Number.isFinite(id) || !name) return [];
    const ctgr = String(raw.ctgr ?? "").trim();
    return [{ id, name, ctgr: ctgr || null, contentSize: Number(raw.contentSize ?? 0) || 0 }];
  });
}

/**
 * Keep 활성 개인 말머리 (웹 personalPrefixOptions 와 같은 요청) — 말머리 필터 선택지.
 * GET /api/my/prefixes/options?contentType=PROSPECTIVE_KEEP → rsltList: PrefixDto[]
 */
export async function getKeepPrefixOptions(): Promise<KeepPrefixOption[]> {
  const res = assertReadOk(
    await request<AjaxResponse<unknown, KeepPrefix | null>>("/api/my/prefixes/options", {
      query: { contentType: "PROSPECTIVE_KEEP" }
    }),
    "말머리 목록을 불러오지 못했습니다."
  );
  if (!Array.isArray(res.rsltList)) return [];
  return res.rsltList.flatMap((p, index): KeepPrefixOption[] => {
    const id = Number(p?.id);
    const name = p?.name?.trim();
    if (p == null || !Number.isFinite(id) || !name) return [];
    return [{ id, name, sortOrder: p.sortOrder ?? index, textClass: p.textClass ?? null }];
  });
}

