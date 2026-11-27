import { ref } from "vue";
import axios from "axios";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalAlert, swalConfirm, swalRequestError } from "@/shared/utils/swal";
import type { TagCloudTag } from "@/shared/ui/tag/TagCloud.vue";
import type { KeepItem } from "./useKeepProjection";
/** 웹 Keep 원본 조회·쓰기와 기존 성공 후 재조회 계약을 소유한다. */
export function useKeepData() {
 const { t } = useLocaleStore();


/** 전 범위 항목(미해결+완료) 원본 목록 */
const list = ref<KeepItem[]>([]);

/** 조회 실패 메시지 */
const error = ref<string | null>(null);
let listRequest = 0;


/** 태그클라우드 (PROSPECTIVE_KEEP 전체 태그). 표시 계약은 공통 `TagCloud` 를 따른다. */
const tagCloud = ref<TagCloudTag[]>([]);

const tagCloudLoading = ref(false);

const tagCloudError = ref("");
let tagCloudRequest = 0;


/**
 * 상태 토글 (POST /api/states). 성공 시 목록을 재조회한다.
 * 저널 엔트리와 같은 계약이며 Keep 은 캐시 문맥이 없어 contentType 만 보낸다.
 */
async function toggleState(id: number, stateKey: string): Promise<void> {
  try {
    const res = await axios.post("/api/states", { id, contentType: "PROSPECTIVE_KEEP", stateKey });
    if (res.data?.rslt === true) {
      void fetchList();
    } else {
      void swalAlert(res.data?.message ?? t("common.result.failure"));
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}


/** Keep의 다른 필드는 유지하고 단일 Project 소속만 즉시 이동한다. */
async function moveKeepProject(id: number, projectId: number | null): Promise<void> {
  try {
    const res = await axios.patch(`/api/prospective/keep/${id}/project`, { projectId });
    if (res.data?.rslt === true) {
      void fetchList();
    } else {
      void swalAlert(res.data?.message ?? t("prospective.project.move.failure"));
    }
  } catch (error: unknown) {
    console.error("[keep] project move failed", { id, projectId }, error);
    void swalRequestError(error);
  }
}


/**
 * Keep의 다른 필드는 유지하고 말머리 연결만 즉시 변경한다 (PATCH /api/prospective/keep/:id/prefix).
 * prefixId null 은 말머리 선택 해제다. 성공 시 목록을 재조회한다.
 */
async function changeKeepPrefix(id: number, prefixId: number | null): Promise<void> {
  try {
    const res = await axios.patch(`/api/prospective/keep/${id}/prefix`, { prefixId });
    if (res.data?.rslt === true) {
      void fetchList();
    } else {
      void swalAlert(res.data?.message ?? t("prospective.keep.prefix.change.failure"));
    }
  } catch (error: unknown) {
    console.error("[keep] prefix change failed", { id, prefixId }, error);
    void swalRequestError(error);
  }
}


/**
 * 전 범위 목록 조회 (GET /api/prospective/keeps?scope=all).
 * 미해결·완료를 함께 받아 클라이언트에서 그룹·검색 투영한다.
 */
async function fetchList(): Promise<void> {
  const request = ++listRequest;
  error.value = null;
  try {
    const res = await axios.get("/api/prospective/keeps", { params: { scope: "all" } });
    if (request !== listRequest) return;
    if (!res.data?.rslt) {
      error.value = res.data?.message ?? t("prospective.keep.list.load.failure");
      return;
    }
    list.value = (res.data?.rsltList ?? []) as KeepItem[];
  } catch (e: unknown) {
    if (request !== listRequest) return;
    error.value = t("prospective.keep.list.load.failure");
    console.error("[keep] fetchList failed", e);
  }
}


/**
 * 태그클라우드 조회 (GET /api/tags?contentType=PROSPECTIVE_KEEP).
 * 게시판 목록과 같은 계약이며, 실패는 빈 목록으로 가장하지 않고 별도 문구로 표시한다.
 */
async function fetchTagCloud(): Promise<void> {
  const request = ++tagCloudRequest;
  tagCloudLoading.value = true;
  tagCloudError.value = "";
  try {
    const res = await axios.get("/api/tags", { params: { contentType: "PROSPECTIVE_KEEP" } });
    if (request !== tagCloudRequest) return;
    if (res.data?.rslt === false) {
      tagCloudError.value = t("prospective.keep.tag-cloud.load.failure");
      return;
    }
    tagCloud.value = Array.isArray(res.data?.rsltList) ? res.data.rsltList : [];
  } catch (e: unknown) {
    if (request !== tagCloudRequest) return;
    console.error("[keep] fetchTagCloud failed", e);
    tagCloudError.value = t("prospective.keep.tag-cloud.load.failure");
  } finally {
    if (request === tagCloudRequest) tagCloudLoading.value = false;
  }
}


/**
 * 라이프사이클 전이 (PUT /api/lifecycles). 성공 시 목록을 재조회한다.
 * 아사이드 카드와 동일 계약이며, keep 은 완료(RESOLVED)도 화면에 유지한다.
 */
async function setLifecycle(id: number, lifecycleKey: string): Promise<void> {
  try {
    const res = await axios.put("/api/lifecycles", { id, contentType: "PROSPECTIVE_KEEP", lifecycleKey });
    if (res.data?.rslt === true) {
      void fetchList();
    } else {
      void swalAlert(res.data?.message ?? t("common.result.failure"));
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}

/** 완료 처리 (RESOLVED 전이) — 체크박스 전용 단축. 완료 그룹으로 이동한다. */
function completeKeep(id: number): void { void setLifecycle(id, "RESOLVED"); }


/**
 * 항목 삭제 (DELETE /api/prospective/keep/:id). 확인 후 목록을 재조회한다.
 * 사이드바 Keep 카드와 같은 계약이다.
 */
async function deleteKeep(id: number): Promise<void> {
  if (!await swalConfirm(t("prospective.keep.delete.confirm"), { action: "delete" })) return;
  try {
    const res = await axios.delete(`/api/prospective/keep/${id}`);
    if (res.data?.rslt === true) {
      void fetchList();
    } else {
      void swalAlert(res.data?.message ?? t("common.result.failure"));
    }
  } catch (e: unknown) {
    void swalRequestError(e);
  }
}
 return { list, error, tagCloud, tagCloudLoading, tagCloudError, fetchList, fetchTagCloud, toggleState, moveKeepProject, changeKeepPrefix, setLifecycle, completeKeep, deleteKeep };
}
