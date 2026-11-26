import { computed, ref, shallowRef, type Ref } from "vue";
import { apiGet, apiPost, apiDelete } from "@/shared/api/client";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalConfirm, swalAlert, swalRequestError, swalAjaxResult } from "@/shared/utils/swal";
import type { JournalEntryDto, RelatedContentItem } from "@/features/journal/stores/journal";
import { setLifecycle as setAttachableLifecycle } from "@/features/attachable/api/attachableActions";
import type {
  JournalThreadDto,
  JournalThreadRegistModel,
} from "@/features/journal/stores/journalThread.types";

export interface JournalThreadDetailDeps {
  t: (key: string) => string;
  fetchList: (page?: number) => Promise<void>;
  threadList: Ref<JournalThreadDto[]>;
}

export function createJournalThreadDetail(deps: JournalThreadDetailDeps) {
  const { t, fetchList, threadList } = deps;

  // ---- 등록/수정 (모달/독립 페이지 공용) ----

  /** 등록/수정 표면 활성 여부 */
  const registOpen = ref(false);
  /** 등록/수정 표면 종류. null이면 편집기가 닫힌 상태다. */
  const registSurface = ref<"modal" | "page" | null>(null);
  /** 등록/수정 로딩 여부 */
  const registLoading = ref(false);
  /** 등록/수정 폼 모델 */
  const registModel = ref<JournalThreadRegistModel | null>(null);
  /** 편집 시작 시점의 정규화된 폼 값. 독립 페이지 이탈 시 변경 여부를 판정한다. */
  const registInitialSnapshot = ref("");
  /** 편집 시작 뒤 제목·본문·분류 값이 달라졌는지 여부 */
  const registDirty = computed(() => {
    if (!registOpen.value || !registModel.value) return false;
    return snapshotRegistModel(registModel.value) !== registInitialSnapshot.value;
  });
  /** 현재 초안의 등록/수정 처리 중 여부 */
  const writingModel = shallowRef<JournalThreadRegistModel | null>(null);
  const submitting = computed(() => writingModel.value !== null && writingModel.value === registModel.value);
  /** 수정 전환 중 늦게 도착한 이전 응답을 폐기하기 위한 요청 토큰 */
  let registRequestToken = 0;
  /** 문맥형 상세에서 수정에 진입한 동안 보류한 상세 표면 */
  const suspendedDetailSurface = ref<"modal" | "page" | null>(null);
  /** 보류한 상세와 수정 대상이 같은지 검증하기 위한 스레드 ID */
  const suspendedDetailId = ref<number | null>(null);
  /** 수정 종료 뒤 복원할 문맥형 상세가 있는지 여부 */
  const hasSuspendedDetailEdit = computed(() => suspendedDetailSurface.value != null);

  // ---- 상세 (모달/독립 페이지 공용) ----

  /** 상세 표면 활성 여부. 모달과 독립 페이지가 같은 상세 SSOT를 공유한다. */
  const detailOpen = ref(false);
  /** 상세 표면 종류. null이면 상세가 닫힌 상태다. */
  const detailSurface = ref<"modal" | "page" | null>(null);
  /** 상세 로딩 여부 */
  const detailLoading = ref(false);
  /** 상세 DTO */
  const detailModel = ref<JournalThreadDto | null>(null);
  /** 스레드 상세 소속 엔트리 목록 */
  const detailEntries = ref<JournalEntryDto[]>([]);
  const detailEntriesConfirmed = ref(false);
  /** 정상 빈 목록도 복사할 수 있지만 대기·실패한 목록은 복사하지 않는다. */
  const detailCopyReady = computed(() => detailOpen.value && !!detailModel.value?.id && detailEntriesConfirmed.value);
  /** 엔트리 목록 로딩 여부 */
  const detailEntriesLoading = ref(false);
  /** 소속 엔트리 목록 조회 실패 메시지 */
  const detailEntriesError = ref<string | null>(null);
  /** 뷰에 합성 중인 연관 스레드 ID 목록 — 행 단위 토글, 화면 임시 (기본 빈 목록) */
  const detailIncludedRelatedThreadIds = ref<number[]>([]);
  /** 직접 연관된 스레드 목록 */
  const detailRelatedThreads = ref<RelatedContentItem[]>([]);
  /** 연관 스레드 목록 로딩 여부 */
  const detailRelatedThreadsLoading = ref(false);
  /** 연관 스레드 목록 조회 실패 메시지 */
  const detailRelatedError = ref<string | null>(null);
  /** 상세 전환 중 늦게 도착한 이전 응답을 폐기하기 위한 요청 토큰 */
  let detailRequestToken = 0;
  let relatedRequestToken = 0;
  /** 상세 갱신과 행 합성 토글은 같은 엔트리 목록의 최신 요청을 공유한다. */
  let detailEntriesRequest = 0;

  // ---- 등록/수정 액션 ----

  /** 등록/수정 이탈 판정에 필요한 필드만 같은 순서로 직렬화한다. */
  function snapshotRegistModel(model: JournalThreadRegistModel): string {
    return JSON.stringify({
      id: model.id ?? null,
      contentType: model.contentType ?? "JOURNAL_THREAD",
      prefixId: model.prefixId ?? null,
      title: model.title ?? "",
      content: model.content ?? "",
    });
  }

  /** 스레드 등록 모달을 연다 (신규). */
  async function openRegist() {
    if (!await assertAuthenticatedBeforeModal()) return;
    registRequestToken += 1;
    suspendedDetailSurface.value = null;
    suspendedDetailId.value = null;
    registModel.value = {
      contentType: "JOURNAL_THREAD",
      prefixId: null,
      title: "",
      content: "",
    };
    registInitialSnapshot.value = snapshotRegistModel(registModel.value);
    registSurface.value = "modal";
    registOpen.value = true;
  }

  /**
   * 스레드 수정 폼을 지정한 표면으로 열고 API 에서 기존 데이터를 조회한다.
   * 문맥형 상세에서 진입한 경우 상세 표면만 보류하고 상세 데이터는 유지한다.
   *
   * @param id - 스레드 ID
   * @param surface - 수정 렌더 표면
   * @param returnDetailSurface - 수정 종료 뒤 복원할 상세 표면
   * @return 현재 요청이 유효한 수정 모델을 적용했으면 true
   */
  async function loadModify(
    id: number,
    surface: "modal" | "page",
    returnDetailSurface: "modal" | "page" | null = null,
  ): Promise<boolean> {
    if (!await assertAuthenticatedBeforeModal()) return false;
    const requestToken = ++registRequestToken;
    suspendedDetailSurface.value = returnDetailSurface;
    suspendedDetailId.value = returnDetailSurface ? id : null;
    if (returnDetailSurface) detailSurface.value = null;
    registLoading.value = true;
    registModel.value = null;
    try {
      registSurface.value = surface;
      registOpen.value = true;
      const res = await apiGet<JournalThreadDto>(`/api/journal/threads/${id}`);
      if (requestToken !== registRequestToken) {
        console.info("[journalThread] loadModify discarded stale response", {
          id,
          surface,
          requestToken,
          currentToken: registRequestToken,
        });
        return false;
      }
      const dto = res.rsltObj;
      if (!dto?.id || dto.id !== id) {
        console.warn("[journalThread] loadModify rejected invalid detail", {
          requestedId: id,
          responseId: dto?.id,
          surface,
        });
        closeRegist();
        void swalAlert(t("journal.thread.modify.load.failure"));
        return false;
      }
      registModel.value = {
        id: dto.id,
        contentType: dto.contentType ?? "JOURNAL_THREAD",
        prefixId: dto.prefix?.id ?? dto.prefixId ?? null,
        prefix: dto.prefix ?? null,
        title: dto.title ?? "",
        content: dto.content ?? "",
      };
      registInitialSnapshot.value = snapshotRegistModel(registModel.value);
      return true;
    } catch (e: unknown) {
      if (requestToken !== registRequestToken) {
        console.info("[journalThread] loadModify discarded stale failure", {
          id,
          surface,
          requestToken,
          currentToken: registRequestToken,
        });
        return false;
      }
      console.error("[journalThread] loadModify failed", { id, surface }, e);
      closeRegist();
      void swalRequestError(e, t("journal.thread.modify.load.failure"));
      return false;
    } finally {
      if (requestToken === registRequestToken) registLoading.value = false;
    }
  }

  /** 스레드 자체가 주 문맥인 독립 수정 페이지를 연다. */
  async function openModifyPage(id: number): Promise<boolean> {
    return loadModify(id, "page");
  }

  /**
   * 문맥형 상세를 닫지 않고 같은 앱의 수정 모달로 전환한다.
   * 수정 취소·저장 뒤에는 보류한 상세 표면을 같은 ID에만 복원한다.
   */
  async function openModifyFromDetail(id: number): Promise<boolean> {
    if (!detailOpen.value || detailSurface.value !== "modal" || detailModel.value?.id !== id) {
      console.warn("[journalThread] openModifyFromDetail skipped: detail context mismatch", {
        id,
        detailOpen: detailOpen.value,
        detailSurface: detailSurface.value,
        detailId: detailModel.value?.id,
      });
      return false;
    }
    return loadModify(id, "modal", "modal");
  }

  /** 등록/수정 표면을 닫고, 같은 문맥에서 보류한 상세가 있으면 복원한다. */
  function closeRegist() {
    const returnSurface = suspendedDetailSurface.value;
    const returnDetailId = suspendedDetailId.value;
    registRequestToken += 1;
    registOpen.value = false;
    registSurface.value = null;
    registLoading.value = false;
    registModel.value = null;
    registInitialSnapshot.value = "";
    suspendedDetailSurface.value = null;
    suspendedDetailId.value = null;

    if (!returnSurface) return;
    if (detailOpen.value && detailModel.value?.id === returnDetailId) {
      detailSurface.value = returnSurface;
      console.info("[journalThread] restored suspended detail after edit", {
        id: returnDetailId,
        surface: returnSurface,
      });
      return;
    }
    console.warn("[journalThread] suspended detail restore skipped: detail context changed", {
      returnDetailId,
      detailOpen: detailOpen.value,
      currentDetailId: detailModel.value?.id,
    });
  }

  /**
   * 스레드 등록/수정 처리.
   * POST /api/journal/threads (신규) | POST /api/journal/threads/{id} (수정)
   * @param mayClose 저장을 시작한 화면 방문이 아직 현재인지 확인한다.
   */
  async function submitRegist(mayClose?: () => boolean): Promise<boolean> {
    const model = registModel.value;
    if (!model || submitting.value) return false;
    const wasModify = model.id != null;
    const fromModal = registSurface.value === "modal";
    const ownsForm = () => registModel.value === model;
    writingModel.value = model;
    try {
      const fd = new FormData();
      if (model.id != null) fd.append("id", String(model.id));
      fd.append("contentType", model.contentType ?? "JOURNAL_THREAD");
      if (model.prefixId != null) {
        fd.append("prefixId", String(model.prefixId));
      }
      fd.append("title", model.title ?? "");
      fd.append("content", model.content ?? "");

      const url = model.id != null
        ? `/api/journal/threads/${model.id}`
        : "/api/journal/threads";
      const res = await apiPost(url, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.rslt) {
        const closeOrigin = ownsForm() && (!mayClose || mayClose());
        if (closeOrigin) closeRegist();
        if (!fromModal || closeOrigin) {
          await swalAjaxResult({
            rslt: true,
            message: res.message,
            successFallback: wasModify ? t("common.result.modified") : t("common.result.registered"),
          });
        }
        void fetchList(0);
        return true;
      }
      if (!fromModal || ownsForm()) {
        void swalAjaxResult({
          rslt: false,
          message: res.message,
          failureFallback: t("common.result.failure"),
        });
      }
      return false;
    } catch (e: unknown) {
      if (!fromModal || ownsForm()) void swalRequestError(e);
      return false;
    } finally {
      if (writingModel.value === model) writingModel.value = null;
    }
  }

  /**
   * 스레드 라이프사이클을 설정한다.
   * 목록·상세 로컬 모델을 즉시 맞추고, 상세가 열려 있으면 상세를 재조회한다.
   */
  async function setLifecycle(id: number, lifecycleKey: string): Promise<boolean> {
    try {
      const result = await setAttachableLifecycle({
        id,
        contentType: "JOURNAL_THREAD",
        lifecycleKey,
      });
      if (!result.rslt) {
        void swalAjaxResult({
          rslt: false,
          message: result.message,
          failureFallback: t("common.result.failure"),
        });
        return false;
      }
      const patchLifecycle = (thread: JournalThreadDto | null | undefined) => {
        if (!thread || thread.id !== id) return;
        thread.lifecycle = {
          ...(thread.lifecycle ?? {}),
          lifecycleKey,
        };
      };
      threadList.value.forEach((thread) => patchLifecycle(thread));
      patchLifecycle(detailModel.value);
      if (detailOpen.value && detailModel.value?.id === id) {
        const surface = detailSurface.value ?? "modal";
        await loadDetail(id, surface);
      }
      return true;
    } catch (e: unknown) {
      console.error("[journalThread] setLifecycle failed", { id, lifecycleKey }, e);
      void swalRequestError(e);
      return false;
    }
  }

  /**
   * 스레드 삭제.
   * DELETE /api/journal/threads/{id}
   * @param id - 스레드 ID
   */
  async function deleteThread(id: number) {
    const confirmed = await swalConfirm(t("journal.thread.delete.confirm"), { action: "delete" });
    if (!confirmed) return;
    try {
      const res = await apiDelete(`/api/journal/threads/${id}`);
      if (res.rslt) {
        await swalAjaxResult({
          rslt: true,
          message: res.message,
          successFallback: t("common.result.deleted"),
        });
        void fetchList(0);
      } else {
        void swalAjaxResult({
          rslt: false,
          message: res.message,
          failureFallback: t("journal.thread.delete.failure"),
        });
      }
    } catch (e: unknown) {
      void swalRequestError(e);
    }
  }

  /** 조회와 갱신은 같은 반복 쿼리 키로 연관 스레드를 전달한다. */
  function readDetailEntries(id: number, relatedThreadIds: readonly number[]) {
    const path = `/api/journal/threads/${id}/entries`;
    if (relatedThreadIds.length === 0) return apiGet<JournalEntryDto>(path);
    const params = new URLSearchParams();
    for (const relatedId of relatedThreadIds) params.append("relatedThreadIds", String(relatedId));
    return apiGet<JournalEntryDto>(path, { params });
  }

  function ownsDetailEntries(id: number, surfaceToken: number, entryRequest: number): boolean {
    return detailOpen.value && detailModel.value?.id === id
      && surfaceToken === detailRequestToken && entryRequest === detailEntriesRequest;
  }

  /**
   * 스레드 상세 소속 엔트리를 조회한다.
   * relatedThreadIds가 있으면 해당 연관 스레드 엔트리까지 합성하여 조회한다.
   *
   * @param id 스레드 ID
   * @param requestToken 요청 토큰
   * @param relatedThreadIds 뷰에 합성할 연관 스레드 ID 목록
   */
  async function fetchDetailEntries(id: number, requestToken: number, relatedThreadIds: number[] = []) {
    if (requestToken !== detailRequestToken || !detailOpen.value || detailModel.value?.id !== id) return;
    const entryRequest = ++detailEntriesRequest;
    const isCurrent = () => ownsDetailEntries(id, requestToken, entryRequest);
    detailEntriesConfirmed.value = false;
    detailEntriesLoading.value = true;
    detailEntriesError.value = null;
    try {
      const res = await readDetailEntries(id, relatedThreadIds);
      if (!isCurrent()) {
        console.info("[journalThread] fetchDetailEntries discarded stale response", {
          id,
          requestToken,
          currentToken: detailRequestToken,
          currentDetailId: detailModel.value?.id,
        });
        return;
      }
      detailEntries.value = res.rsltList ?? [];
      detailEntriesConfirmed.value = res.rslt === true;
    } catch (e: unknown) {
      if (!isCurrent()) return;
      console.error("[journalThread] fetchDetailEntries failed", { id }, e);
      detailEntriesError.value = t("journal.thread.entries.load.failure");
    } finally {
      if (isCurrent()) detailEntriesLoading.value = false;
    }
  }

  /**
   * 현재 상세 스레드에 직접 연관된 스레드 목록을 조회한다.
   * GET /api/related/JOURNAL_THREAD/{id}
   * 설계 정본: docs/migration/journal/thread-relation.md §3
   *
   * @param id 스레드 ID
   */
  async function fetchRelatedThreads(id: number): Promise<void> {
    if (!detailOpen.value || detailModel.value?.id !== id) return;
    const visit = detailRequestToken;
    const request = ++relatedRequestToken;
    const isCurrent = () => detailOpen.value && detailModel.value?.id === id
      && visit === detailRequestToken && request === relatedRequestToken;
    detailRelatedThreadsLoading.value = true;
    detailRelatedError.value = null;
    try {
      const res = await apiGet<RelatedContentItem>(`/api/related/JOURNAL_THREAD/${id}`);
      if (!isCurrent()) return;
      if (!res.rslt) {
        detailRelatedError.value = t("journal.thread.related.load.failure");
        return;
      }
      detailRelatedThreads.value = res.rsltList ?? [];
      const aliveIds = new Set(
        detailRelatedThreads.value.map((r) => r.targetId).filter((tid): tid is number => tid != null),
      );
      detailIncludedRelatedThreadIds.value = detailIncludedRelatedThreadIds.value.filter((tid) => aliveIds.has(tid));
    } catch (e: unknown) {
      if (!isCurrent()) return;
      console.error("[journalThread] fetchRelatedThreads failed", { id }, e);
      detailRelatedError.value = t("journal.thread.related.load.failure");
    } finally {
      if (isCurrent()) detailRelatedThreadsLoading.value = false;
    }
  }

  /**
   * 연관 스레드를 추가한다. POST /api/related/JOURNAL_THREAD/{id}
   * 성공 시 연관 목록과 엔트리 목록을 갱신한다.
   *
   * @param baseThreadId base 스레드 ID
   * @param targetThreadId 연관시킬 스레드 ID
   * @returns 처리 성공 여부
   */
  async function addRelatedThread(baseThreadId: number, targetThreadId: number): Promise<boolean> {
    try {
      const res = await apiPost(`/api/related/JOURNAL_THREAD/${baseThreadId}`, {
        srcId: baseThreadId,
        srcContentType: "JOURNAL_THREAD",
        targetId: targetThreadId,
        targetContentType: "JOURNAL_THREAD",
        relationType: "REFERENCE",
      });
      if (res.rslt !== true) {
        void swalAjaxResult({ rslt: false, message: res.message, failureFallback: t("common.result.failure") });
        return false;
      }
      await fetchRelatedThreads(baseThreadId);
      await fetchDetailEntries(baseThreadId, detailRequestToken, detailIncludedRelatedThreadIds.value);
      return true;
    } catch (e: unknown) {
      void swalRequestError(e);
      return false;
    }
  }

  /**
   * 연관 스레드를 삭제한다. DELETE /api/related/{relatedContentId}
   * 성공 시 연관 목록과 엔트리 목록을 갱신한다.
   *
   * @param baseThreadId base 스레드 ID (목록 갱신용)
   * @param relatedContentId related_content 행 ID
   * @returns 처리 성공 여부
   */
  async function removeRelatedThread(baseThreadId: number, relatedContentId: number): Promise<boolean> {
    if (!await swalConfirm(t("related-content.unlink.confirm"), { action: "delete" })) return false;
    try {
      const res = await apiDelete(`/api/related/${relatedContentId}`);
      const rslt = res.rslt === true;
      if (!rslt) {
        void swalAjaxResult({ rslt: false, message: res.message, failureFallback: t("common.result.failure") });
        return false;
      }
      // fetchRelatedThreads가 살아 있는 targetId만 남기도록 합성 선택을 prune한다
      await fetchRelatedThreads(baseThreadId);
      await fetchDetailEntries(baseThreadId, detailRequestToken, detailIncludedRelatedThreadIds.value);
      return rslt;
    } catch (e: unknown) {
      void swalRequestError(e);
      return false;
    }
  }

  /**
   * 연관 스레드 행의 뷰 합성 토글을 전환하고 엔트리 목록을 다시 조회한다.
   * 설계 정본: docs/migration/journal/thread-relation.md §2 결정 3 (토글 상태 = 화면 임시, 행 단위)
   *
   * @param relatedThreadId 토글 대상 연관 스레드 ID
   */
  async function toggleRelatedThreadInclude(relatedThreadId: number): Promise<void> {
    const id = detailModel.value?.id;
    if (!id || relatedThreadId == null) return;
    const current = detailIncludedRelatedThreadIds.value;
    if (current.includes(relatedThreadId)) {
      detailIncludedRelatedThreadIds.value = current.filter((tid) => tid !== relatedThreadId);
    } else {
      detailIncludedRelatedThreadIds.value = [...current, relatedThreadId];
    }
    await fetchDetailEntries(id, detailRequestToken, detailIncludedRelatedThreadIds.value);
  }

  /**
   * 스레드 상세의 단일 데이터를 지정한 표면으로 조회한다.
   * 모달과 독립 페이지는 같은 detailModel·detailEntries를 사용하며 렌더 표면만 구분한다.
   *
   * @param id 스레드 ID
   * @param surface 상세 렌더 표면
   * @return 현재 요청이 유효한 상세를 적용했으면 true
   */
  async function loadDetail(id: number, surface: "modal" | "page"): Promise<boolean> {
    if (!await assertAuthenticatedBeforeModal()) return false;
    const requestToken = ++detailRequestToken;
    detailOpen.value = true;
    detailSurface.value = surface;
    detailLoading.value = true;
    detailModel.value = null;
    detailEntriesConfirmed.value = false;
    detailRelatedThreads.value = [];
    detailRelatedThreadsLoading.value = false;
    detailRelatedError.value = null;
    try {
      const res = await apiGet<JournalThreadDto>(`/api/journal/threads/${id}`);
      if (requestToken !== detailRequestToken) {
        console.info("[journalThread] loadDetail discarded stale response", {
          id,
          surface,
          requestToken,
          currentToken: detailRequestToken,
        });
        return false;
      }
      const loadedDetail = res.rsltObj;
      if (!loadedDetail) {
        console.warn("[journalThread] loadDetail rejected empty detail", { id, surface });
        detailModel.value = null;
        detailOpen.value = false;
        detailSurface.value = null;
        void swalAlert(t("journal.thread.detail.load.failure"));
        return false;
      }
      detailModel.value = loadedDetail;
      detailIncludedRelatedThreadIds.value = [];
      void fetchDetailEntries(id, requestToken, detailIncludedRelatedThreadIds.value);
      void fetchRelatedThreads(id);
      return true;
    } catch (e: unknown) {
      console.error("[journalThread] loadDetail failed", { id, surface }, e);
      if (requestToken !== detailRequestToken) return false;
      detailModel.value = null;
      detailOpen.value = false;
      detailSurface.value = null;
      void swalRequestError(e, t("journal.thread.detail.load.failure"));
      return false;
    } finally {
      if (requestToken === detailRequestToken) detailLoading.value = false;
    }
  }

  /** 현재 저널 문맥 위에 스레드 상세 모달을 연다. */
  async function openDetail(id: number): Promise<boolean> {
    return loadDetail(id, "modal");
  }

  /** 스레드 자체를 주 문맥으로 삼는 독립 상세 페이지를 연다. */
  async function openDetailPage(id: number): Promise<boolean> {
    return loadDetail(id, "page");
  }

  /** 활성 상세 표면을 닫고 진행 중인 이전 요청을 무효화한다. */
  function closeDetail() {
    detailRequestToken += 1;
    detailOpen.value = false;
    detailSurface.value = null;
    detailLoading.value = false;
    detailModel.value = null;
    detailEntries.value = [];
    detailEntriesConfirmed.value = false;
    detailEntriesLoading.value = false;
    detailEntriesError.value = null;
    detailRelatedThreads.value = [];
    detailRelatedThreadsLoading.value = false;
    detailRelatedError.value = null;
  }

  /**
   * 열린 스레드 상세의 본문·집계 태그와 소속 엔트리를 원자적으로 다시 조회한다.
   * <p>
   * 엔트리 수정·관계·라이프사이클·상태·소속 변경은 원본 엔트리를 바꾸므로,
   * 저널 일자 목록이 아니라 현재 스레드 상세를 갱신해야 한다. 기존 내용을 먼저 비우지 않아
   * 중첩 액션 모달이 닫힌 뒤 스레드의 읽기 위치와 렌더 맥락을 유지한다.
   *
   * @return 열린 상세를 최신 응답으로 교체했으면 true, 갱신 대상이 없거나 실패하면 false
   */
  async function refreshOpenDetail(): Promise<boolean> {
    const id = detailModel.value?.id;
    if (!detailOpen.value || !id) {
      console.warn("[journalThread] refreshOpenDetail skipped: no open detail", {
        detailOpen: detailOpen.value,
        detailId: id,
      });
      return false;
    }

    const surfaceToken = detailRequestToken;
    const entryRequest = ++detailEntriesRequest;
    detailEntriesConfirmed.value = false;
    const relatedIds = [...detailIncludedRelatedThreadIds.value];
    const ownsRequest = () => ownsDetailEntries(id, surfaceToken, entryRequest);
    const isCurrent = () => {
      const selected = detailIncludedRelatedThreadIds.value;
      return ownsRequest() && selected.length === relatedIds.length
        && selected.every((relatedId, index) => relatedId === relatedIds[index]);
    };
    try {
      const [detailRes, entriesRes] = await Promise.all([
        apiGet<JournalThreadDto>(`/api/journal/threads/${id}`),
        readDetailEntries(id, relatedIds),
      ]);
      if (!isCurrent()) {
        console.info("[journalThread] refreshOpenDetail discarded stale response", {
          requestedId: id,
          currentId: detailModel.value?.id,
          detailOpen: detailOpen.value,
        });
        return false;
      }

      const refreshedDetail = detailRes.rsltObj;
      if (!refreshedDetail) {
        console.warn("[journalThread] refreshOpenDetail rejected empty detail", { id });
        return false;
      }
      detailModel.value = refreshedDetail;
      detailEntries.value = entriesRes.rsltList ?? [];
      detailEntriesConfirmed.value = entriesRes.rslt === true;
      return true;
    } catch (e: unknown) {
      if (!isCurrent()) return false;
      console.error("[journalThread] refreshOpenDetail failed", { id }, e);
      void swalRequestError(e, t("journal.thread.detail.load.failure"));
      return false;
    } finally {
      if (ownsRequest()) detailEntriesLoading.value = false;
    }
  }

  return {
    registOpen,
    registSurface,
    registLoading,
    registModel,
    registDirty,
    submitting,
    hasSuspendedDetailEdit,
    openRegist,
    openModifyPage,
    openModifyFromDetail,
    closeRegist,
    submitRegist,
    setLifecycle,
    deleteThread,
    detailOpen,
    detailSurface,
    detailEntries,
    detailCopyReady,
    detailEntriesLoading,
    detailEntriesError,
    detailLoading,
    detailModel,
    detailIncludedRelatedThreadIds,
    detailRelatedThreads,
    detailRelatedThreadsLoading,
    detailRelatedError,
    openDetail,
    openDetailPage,
    closeDetail,
    refreshOpenDetail,
    fetchRelatedThreads,
    addRelatedThread,
    removeRelatedThread,
    toggleRelatedThreadInclude,
  };
}
