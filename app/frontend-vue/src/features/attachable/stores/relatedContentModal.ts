import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { isAuthExpiredError } from "@/shared/utils/authError";

/** 관련 글 검색 결과 항목 */
export interface RelatedTargetItem {
  id: number;
  contentType: string;
  title: string;
  stdrdDt: string;
  content: string;
}


/**
 * 관련 글·흐름 연결 모달의 대상 콘텐츠 유형 선택지.
 * RelatedContentAddModal 의 select 옵션과 같은 집합이어야 한다.
 */
const RELATED_TARGET_CONTENT_TYPES = ["JOURNAL_DIARY", "JOURNAL_DREAM"];

/** 관련 글 연결 모달의 상태·검색·저장을 단일 store가 소유한다. */
export const useRelatedContentModalStore = defineStore("relatedContentModal", () => {
  const { t } = useLocaleStore();

  // ---- 관련 글 추가 모달 ----

  /** 관련 글 추가 모달 오픈 여부 */
  const relatedOpen = ref(false);
  const relatedVisit = ref(0);
  const relatedSaving = ref(false);
  /** 출처 콘텐츠 타입 */
  const relatedSrcContentType = ref<string>("");
  /** 출처 게시물 번호 */
  const relatedSrcId = ref<number>(0);
  /** 관련 유형 */
  const relatedRelationType = ref<string>("REFERENCE");
  /** 대상 콘텐츠 타입 */
  const relatedTargetContentType = ref<string>("");
  /** 검색 키워드 */
  const relatedKeyword = ref<string>("");
  /** 검색 결과 목록 */
  const relatedSearchResults = ref<RelatedTargetItem[]>([]);
  /** 선택한 대상 항목 */
  const relatedSelectedTarget = ref<RelatedTargetItem | null>(null);
  /** 연결 이유/메모 */
  const relatedReason = ref<string>("");
  /** 검색 중 여부 */
  const relatedSearching = ref(false);
  /** 검색 시도 여부 */
  const relatedSearchAttempted = ref(false);
  /** 검색 요청 실패 메시지 — 정상 0건과 구분한다. */
  const relatedSearchErrorMsg = ref<string>("");
  /** 유효성 메시지 */
  const relatedValidationMsg = ref<string>("");
  let openSequence = 0;
  let searchSequence = 0;

  /**
   * 관련 글 추가 모달을 연다.
   * @param contentType - 출처 콘텐츠 타입
   * @param id - 출처 게시물 번호
   */
  async function openRelated(contentType: string, id: number): Promise<void> {
    const opening = ++openSequence;
    ++searchSequence;
    relatedSearching.value = false;
    if (!await assertAuthenticatedBeforeModal() || opening !== openSequence) return;
    ++relatedVisit.value;
    relatedSaving.value = false;
    relatedSrcContentType.value = contentType;
    relatedSrcId.value = id;
    relatedRelationType.value = "REFERENCE";
    /*
     * 대상 유형 기본값은 출발 엔트리와 같은 유형이다.
     * 변경 전: 반대 유형(일기 → 꿈, 꿈 → 일기)을 기본값으로 잡았다. 그러나 같은 성격의
     * 기록을 잇는 쓰임이 많아, 일기에서 열면 꿈이 선택돼 있어 매번 되돌려야 했다.
     * 같은 유형이 기본이어야 자연스럽다.
     * 자기 자신(같은 유형 + 같은 id) 연결은 saveRelated 의 self 검증이 막는다.
     *
     * 대상 유형 select 는 일기/꿈만 제공하므로, 노트 등 그 밖의 출발 유형은
     * 일기로 떨어뜨린다(빈 선택으로 두면 저장 시 검증에 걸려 사용자가 원인을 알기 어렵다).
     */
    relatedTargetContentType.value = RELATED_TARGET_CONTENT_TYPES.includes(contentType)
      ? contentType
      : "JOURNAL_DIARY";
    relatedKeyword.value = "";
    relatedSearchResults.value = [];
    relatedSelectedTarget.value = null;
    relatedReason.value = "";
    relatedSearching.value = false;
    relatedSearchAttempted.value = false;
    relatedSearchErrorMsg.value = "";
    relatedValidationMsg.value = "";
    relatedOpen.value = true;
  }

  /** 관련 글 추가 모달을 닫는다. */
  function closeRelated(): void {
    ++openSequence;
    ++relatedVisit.value;
    ++searchSequence;
    relatedSaving.value = false;
    relatedSearching.value = false;
    relatedOpen.value = false;
  }

  /** 대상 유형 변경 시 검색 상태를 초기화한다. */
  function onRelatedTargetTypeChange(): void {
    ++searchSequence;
    relatedSearching.value = false;
    relatedSearchResults.value = [];
    relatedSelectedTarget.value = null;
    relatedSearchAttempted.value = false;
    relatedSearchErrorMsg.value = "";
  }

  /** 관련 글 검색을 실행한다. */
  async function searchRelatedTargets(): Promise<void> {
    if (!relatedOpen.value) return;
    const sequence = ++searchSequence;
    const contentType = relatedTargetContentType.value;
    const isCurrent = () => sequence === searchSequence && relatedOpen.value && contentType === relatedTargetContentType.value;
    relatedValidationMsg.value = "";
    relatedSearchErrorMsg.value = "";
    if (!relatedKeyword.value.trim()) {
      relatedSearching.value = false;
      relatedSearchResults.value = [];
      relatedSearchAttempted.value = false;
      return;
    }
    relatedSearching.value = true;
    relatedSearchAttempted.value = true;
    try {
      const typeMap: Record<string, string> = {
        JOURNAL_DIARY: "DIARY",
        JOURNAL_DREAM: "DREAM",
      };
      const targetType = typeMap[contentType] ?? "";
      if (!targetType) {
        console.warn("[attachable-modal] unsupported related target content type", {
          targetContentType: relatedTargetContentType.value,
        });
        relatedSearchResults.value = [];
        relatedSearchErrorMsg.value = t("related-content.search.failure");
        return;
      }
      const res = await axios.get("/api/journal/entries", {
        params: {
          type: targetType,
          searchKeywords: relatedKeyword.value.trim(),
          pageSize: 8,
          sort: "DESC",
        },
      });
      if (!isCurrent()) return;
      if (!res.data?.rslt) {
        console.warn("[attachable-modal] related target search rejected", {
          targetContentType: relatedTargetContentType.value,
          message: res.data?.message,
        });
        relatedSearchResults.value = [];
        relatedSearchErrorMsg.value = res.data?.message ?? t("related-content.search.failure");
        return;
      }
      relatedSearchResults.value = (
        Array.isArray(res.data.rsltList) ? res.data.rsltList : []
      )
        .map((item: Record<string, unknown>) => ({
          id: Number(item.id ?? 0),
          contentType: String(item.contentType ?? contentType),
          title: String(item.title ?? "").trim(),
          stdrdDt: String(item.stdrdDt ?? "").trim(),
          content: String(item.content ?? item.markdownContent ?? "").trim(),
        }))
        .filter((item: RelatedTargetItem) => item.contentType === contentType && Number.isInteger(item.id) && item.id > 0);
    } catch (e: unknown) {
      if (!isCurrent()) return;
      if (isAuthExpiredError(e)) throw e;
      console.error("[attachable-modal] related target search failed", {
        targetContentType: relatedTargetContentType.value,
      }, e);
      relatedSearchResults.value = [];
      relatedSearchErrorMsg.value = t("related-content.search.failure");
    } finally {
      if (isCurrent()) relatedSearching.value = false;
    }
  }

  /**
   * 검색 결과 항목을 선택한다.
   * @param item - 선택한 항목
   */
  function selectRelatedTarget(item: RelatedTargetItem): void {
    if (relatedOpen.value && item.contentType === relatedTargetContentType.value) relatedSelectedTarget.value = item;
  }

  /**
   * 관련 글 연결을 저장한다. 성공 여부와 메시지를 반환한다.
   */
  async function saveRelated(): Promise<{ rslt: boolean; message?: string }> {
    if (!relatedOpen.value || relatedSaving.value) return { rslt: false };
    relatedValidationMsg.value = "";
    if (!relatedTargetContentType.value) {
      relatedValidationMsg.value = t("related-content.validate.target-content-type");
      return { rslt: false };
    }
    if (!relatedSelectedTarget.value || relatedSelectedTarget.value.contentType !== relatedTargetContentType.value) {
      relatedValidationMsg.value = t("related-content.validate.target");
      return { rslt: false };
    }
    if (
      relatedTargetContentType.value === relatedSrcContentType.value
      && relatedSelectedTarget.value.id === relatedSrcId.value
    ) {
      relatedValidationMsg.value = t("related-content.validate.self");
      return { rslt: false };
    }
    if (!relatedRelationType.value) {
      relatedValidationMsg.value = t("related-content.validate.relation-type");
      return { rslt: false };
    }
    const visit = relatedVisit.value;
    const payload = {
      srcId: relatedSrcId.value,
      srcContentType: relatedSrcContentType.value,
      targetId: relatedSelectedTarget.value.id,
      targetContentType: relatedTargetContentType.value,
      relationType: relatedRelationType.value,
      reason: relatedReason.value,
    };
    const target = { srcId: payload.srcId, srcContentType: payload.srcContentType,
      targetId: payload.targetId, targetContentType: payload.targetContentType, relationType: payload.relationType };
    relatedSaving.value = true;
    try {
      const res = await axios.post(`/api/related/${payload.srcContentType}/${payload.srcId}`, payload);
      const result = { rslt: res.data?.rslt === true, message: res.data?.message as string | undefined };
      if (!result.rslt) {
        console.warn("[attachable-modal] related content save rejected", { ...target, message: result.message });
      }
      return result;
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      console.error("[attachable-modal] related content save failed", target, e);
      return { rslt: false, message: t("related-content.save.failure") };
    } finally {
      if (visit === relatedVisit.value) relatedSaving.value = false;
    }
  }

  return {
    // 관련 글 추가
    relatedOpen,
    relatedVisit,
    relatedSaving,
    relatedSrcContentType,
    relatedSrcId,
    relatedRelationType,
    relatedTargetContentType,
    relatedKeyword,
    relatedSearchResults,
    relatedSelectedTarget,
    relatedReason,
    relatedSearching,
    relatedSearchAttempted,
    relatedSearchErrorMsg,
    relatedValidationMsg,
    openRelated,
    closeRelated,
    onRelatedTargetTypeChange,
    searchRelatedTargets,
    selectRelatedTarget,
    saveRelated,
  };
});
