import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { apiGet, apiPost, apiDelete } from "@/shared/api/client";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalConfirm, swalAlert, swalRequestError, swalAjaxResult } from "@/shared/utils/swal";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import { isAuthExpiredError } from "@/shared/utils/authError";

// ---- 타입 정의 ----

/** TagItem — 태그 항목 */
export interface AnnualTagItem {
  id?: number | string;
  tagId: number | string;
  name: string;
  ctgr?: string;
  contentSize?: number;
  tagClass?: string;
  textClass?: string;
}

/** TagCmpstn — 태그 컴포지션 */
export interface AnnualTagCmpstn {
  list?: AnnualTagItem[];
  /** 태그 문자열 (tagify 초기값) */
  tagListStrWithCtgr?: string;
}

/** 결산 리뷰 Dto */
export interface JournalAnnualReviewDto {
  id?: number;
  contentType?: string;
  journalAnnualId?: number;
  yy?: number;
  categoryCode?: string;
  title?: string;
  content?: string;
  markdownContent?: string;
  tag?: AnnualTagCmpstn;
  comment?: { list?: Array<{ id?: number; markdownContent?: string }> };
}

/** 저널 결산 Dto */
export interface JournalAnnualDto {
  id?: number;
  /** 컨텐츠 타입 */
  contentType?: string;
  /** 결산 연도 */
  yy?: number;
  /** 제목 */
  title?: string;
  /** 내용 (raw) */
  content?: string;
  /** 마크다운 변환 내용 */
  markdownContent?: string;
  /** 꿈 일수 */
  dreamDayCnt?: number;
  /** 꿈 갯수 */
  dreamCnt?: number;
  /** 꿈 기록 완료 여부 (Y/N) */
  dreamComptYn?: string;
  tag?: AnnualTagCmpstn;
  journalAnnualReviewList?: JournalAnnualReviewDto[];
}

/** 결산 엔트리 항목 (DIARY / DREAM) */
export interface AnnualEntryDto {
  id?: number;
  contentType?: string;
  title?: string;
  content?: string;
  markdownContent?: string;
  stdrdDt?: string;
  sortOrder?: number;
  prefix?: JournalPrefixDto | null;
  prefixId?: number | null;
  prefixContentType?: "JOURNAL_DIARY" | "JOURNAL_DREAM" | "JOURNAL_NOTE";
  /** 지정 꿈꾼 이름. 값이 있으면 타인의 꿈으로 분류한다. */
  dreamerName?: string;
  tag?: AnnualTagCmpstn;
  state?: { list?: Array<{ stateKey?: string }> };
}

/** 결산 등록/수정 폼 모델 */
export interface JournalAnnualRegistModel {
  id?: number;
  yy?: number;
  title?: string;
  content?: string;
  tag?: { tagListStrWithCtgr?: string };
}

/** 결산 리뷰 등록/수정 폼 모델 */
export interface JournalAnnualReviewRegistModel {
  id?: number;
  journalAnnualId?: number;
  yy?: number;
  categoryCode?: string;
  content?: string;
  tag?: { tagListStrWithCtgr?: string };
}

/** 상세 탭 섹션 */
export type AnnualSection = "DIARY" | "DREAM";

// ---- 스토어 ----

export const useJournalAnnualStore = defineStore("journalAnnual", () => {
  const { t } = useLocaleStore();

  // ---- 목록 ----

  /** 결산 목록 원본 */
  const annualSourceList = ref<JournalAnnualDto[]>([]);
  /** 결산 목록 */
  const annualList = computed(() => {
    if (filterYy.value != null) {
      return annualSourceList.value.filter((annual) => annual.yy === filterYy.value);
    }

    const keyword = normalizeListKeyword(listKeyword.value);
    if (!keyword) return annualSourceList.value;
    return annualSourceList.value.filter((annual) => annualMatchesKeyword(annual, keyword));
  });
  /** 목록 로딩 상태 */
  const loading = ref(false);
  /** 목록 에러 */
  const error = ref<string | null>(null);

  /** 총 집계 (전체 기간 dreamDayCnt / dreamCnt) */
  const totalAnnual = ref<JournalAnnualDto | null>(null);
  /** 총 집계 로딩 상태 */
  const totalLoading = ref(false);

  /** 연도 필터 (null = 전체) */
  const filterYy = ref<number | null>(null);
  const listKeyword = ref("");

  // ---- 결산 등록/수정 모달 ----

  /** 등록/수정 모달 오픈 여부 */
  const registOpen = ref(false);
  /** 등록/수정 모달 로딩 여부 */
  const registLoading = ref(false);
  /** 등록/수정 폼 모델 */
  const registModel = ref<JournalAnnualRegistModel | null>(null);
  /** 등록/수정 처리 중 여부 */
  const submitting = ref(false);
  /** 전체 결산 갱신 처리 중 여부 */
  const syncing = ref(false);

  // ---- 상세 페이지 ----

  /** 결산 상세 DTO */
  const annualDetail = ref<JournalAnnualDto | null>(null);
  /** 상세 로딩 여부 */
  const detailLoading = ref(false);
  /** 미등록과 일시 조회 실패를 구분한다. */
  const detailOutcome = ref<"idle" | "empty" | "failed">("idle");

  /** 현재 탭 섹션 */
  const activeSection = ref<AnnualSection>("DIARY");
  const showTagCloud = ref(true);
  const diaryKeyword = ref("");
  const dreamKeyword = ref("");

  /** 중요 일기/꿈 토글 */
  const showImprtc = ref(true);
  /** 참조 일기/꿈 토글 */
  const showRefrnc = ref(false);

  /** 태그 종류별 데이터와 조회 상태. */
  type AnnualTagRow = "DAY" | "DIARY" | "DREAM";
  const tagTypes: readonly AnnualTagRow[] = ["DAY", "DIARY", "DREAM"];
  const tagRowsLoading = ref<Partial<Record<AnnualTagRow, boolean>>>({});
  const tagRowsFailed = ref<Partial<Record<AnnualTagRow, boolean>>>({});
  const tagRows = ref<Record<AnnualTagRow, AnnualTagItem[]>>({
    DAY: [],
    DIARY: [],
    DREAM: [],
  });

  /** 요청·성공 조건을 탭별로 구분해 같은 조건의 글만 표시한다. */
  const requestedEntryKeys = ref<Partial<Record<AnnualSection, string>>>({});
  const successfulEntryKeys = ref<Partial<Record<AnnualSection, string>>>({});
  /** DIARY 엔트리 목록 */
  const diaryEntryRows = ref<AnnualEntryDto[]>([]);
  const diaryEntries = computed(() => requestedEntryKeys.value.DIARY === successfulEntryKeys.value.DIARY
    ? diaryEntryRows.value : []);
  /** DREAM 엔트리 목록 */
  const dreamEntryRows = ref<AnnualEntryDto[]>([]);
  const dreamEntries = computed(() => requestedEntryKeys.value.DREAM === successfulEntryKeys.value.DREAM
    ? dreamEntryRows.value : []);
  /** 엔트리 목록 로딩 여부 */
  const entriesLoading = ref(false);
  /** 엔트리 목록 조회 실패 메시지 */
  const entriesError = ref<string | null>(null);

  // ---- 결산 리뷰 등록/수정 모달 ----

  /** 리뷰 등록/수정 모달 오픈 여부 */
  const reviewRegistOpen = ref(false);
  /** 리뷰 등록/수정 모달 로딩 여부 */
  const reviewRegistLoading = ref(false);
  /** 리뷰 등록/수정 폼 모델 */
  const reviewRegistModel = ref<JournalAnnualReviewRegistModel | null>(null);
  /** 리뷰 처리 중 여부 */
  const reviewSubmitting = ref(false);

  // ---- 목록 액션 ----

  /**
   * 결산 목록 조회.
   * GET /api/journal/annuals
   */
  async function fetchList() {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiGet<JournalAnnualDto>("/api/journal/annuals");
      annualSourceList.value = res.rsltList ?? [];
    } catch {
      error.value = t("journal.annual.list.load.failure");
      annualSourceList.value = [];
    } finally {
      loading.value = false;
    }
  }

  /**
   * 총 집계 조회.
   * GET /api/journal/annual/total
   */
  async function fetchTotal() {
    totalLoading.value = true;
    try {
      const res = await apiGet<JournalAnnualDto>("/api/journal/annual/total");
      totalAnnual.value = res.rsltObj ?? null;
    } catch {
      totalAnnual.value = null;
    } finally {
      totalLoading.value = false;
    }
  }

  /**
   * 연도 필터를 변경한다.
   * @param yy - 연도 (null = 전체)
   */
  function setFilterYy(yy: number | null) {
    filterYy.value = yy;
  }

  function applyListFilters() {
    // 목록 필터는 클라이언트에서 즉시 반영된다.
  }

  function clearListFilters() {
    filterYy.value = null;
    listKeyword.value = "";
  }

  function normalizeListKeyword(value?: string) {
    return (value ?? "").trim().toLowerCase();
  }

  function annualMatchesKeyword(annual: JournalAnnualDto, keyword: string) {
    const tagText = annual.tag?.list
      ?.map((tag) => `${tag.ctgr ?? ""} ${tag.name ?? ""}`)
      .join(" ") ?? "";
    const haystack = [
      annual.title,
      annual.content,
      annual.markdownContent,
      tagText,
    ].join(" ").toLowerCase();
    return haystack.includes(keyword);
  }

  // ---- 결산 등록/수정 액션 ----

  /** 결산 등록 모달을 연다 (신규). */
  async function openRegist() {
    if (!await assertAuthenticatedBeforeModal()) return;
    registModel.value = {
      yy: new Date().getFullYear(),
      title: "",
      content: "",
      tag: { tagListStrWithCtgr: "" },
    };
    registOpen.value = true;
  }

  /**
   * 전체 연도 결산 정보를 서버 기준으로 재생성한다.
   * POST /api/journal/annual/make-total
   */
  async function makeTotalAnnual(): Promise<boolean> {
    if (syncing.value) {
      console.warn("[JournalAnnual] makeTotalAnnual skipped because sync is already running");
      return false;
    }
    syncing.value = true;
    try {
      const res = await apiPost("/api/journal/annual/make-total");
      if (res.rslt) {
        await swalAjaxResult({
          rslt: true,
          message: res.message,
          successFallback: t("common.result.processed"),
        });
        await Promise.all([fetchList(), fetchTotal()]);
        return true;
      }
      console.warn("[JournalAnnual] makeTotalAnnual failed", res);
      void swalAjaxResult({
        rslt: false,
        message: res.message,
        failureFallback: t("common.result.failure"),
      });
      return false;
    } catch (e: unknown) {
      console.error("[JournalAnnual] makeTotalAnnual request failed", e);
      void swalRequestError(e);
      return false;
    } finally {
      syncing.value = false;
    }
  }

  /**
   * 결산 수정 모달을 연다. API 에서 기존 데이터를 조회한다.
   * @param yy - 결산 연도
   */
  async function openModify(yy: number) {
    if (!await assertAuthenticatedBeforeModal()) return;
    registLoading.value = true;
    registModel.value = null;
    try {
      registOpen.value = true;
      const res = await apiGet<JournalAnnualDto>(`/api/journal/annual/${yy}`);
      const dto: JournalAnnualDto = res.rsltObj ?? {};
      registModel.value = {
        id: dto.id,
        yy: dto.yy,
        title: dto.title ?? "",
        content: dto.content ?? "",
        tag: { tagListStrWithCtgr: dto.tag?.tagListStrWithCtgr ?? "" },
      };
    } catch {
      registModel.value = null;
      registOpen.value = false;
    } finally {
      registLoading.value = false;
    }
  }

  /** 등록/수정 모달을 닫는다. */
  function closeRegist() {
    registOpen.value = false;
    registModel.value = null;
  }

  /**
   * 결산 등록/수정 처리.
   * POST /api/journal/annual/{yy}
   */
  async function submitRegist(): Promise<boolean> {
    if (!registModel.value?.yy) return false;
    const wasModify = registModel.value.id != null;
    submitting.value = true;
    try {
      const fd = new FormData();
      if (registModel.value.id != null) fd.append("id", String(registModel.value.id));
      fd.append("yy", String(registModel.value.yy));
      fd.append("contentType", "JOURNAL_ANNUAL");
      fd.append("title", registModel.value.title ?? "");
      fd.append("content", registModel.value.content ?? "");
      fd.append("tag.tagListStr", registModel.value.tag?.tagListStrWithCtgr ?? "");

      const res = await apiPost(
        `/api/journal/annual/${registModel.value.yy}`,
        fd,
        { headers: { "Content-Type": "multipart/form-data" } }
      );
      if (res.rslt) {
        closeRegist();
        await swalAjaxResult({
          rslt: true,
          message: res.message,
          successFallback: wasModify ? t("common.result.modified") : t("common.result.registered"),
        });
        void fetchList();
        return true;
      }
      void swalAjaxResult({
        rslt: false,
        message: res.message,
        failureFallback: t("common.result.failure"),
      });
      return false;
    } catch (e: unknown) {
      void swalRequestError(e);
      return false;
    } finally {
      submitting.value = false;
    }
  }

  // ---- 상세 액션 ----

  /** 현재 결산 상세 라우트 방문과 각 조회의 소유권. */
  let detailViewYear: number | null | undefined;
  let detailViewSequence = 0;
  let detailRequest = 0;
  let entriesRequest = 0;
  let failedEntries: { yy: number; section: AnnualSection; params: ReturnType<typeof getEntriesParams> } | undefined;
  let sectionRequest = 0;
  const tagRequests: Record<AnnualTagRow, number> = { DAY: 0, DIARY: 0, DREAM: 0 };
  let tagRowsYear: number | undefined;

  /** 연도나 인증 범위가 바뀌면 기존 행과 진행 중인 요청을 함께 비운다. */
  function resetTagRows() {
    for (const type of tagTypes) ++tagRequests[type];
    tagRows.value = { DAY: [], DIARY: [], DREAM: [] };
    tagRowsLoading.value = {};
    tagRowsFailed.value = {};
    tagRowsYear = undefined;
  }

  function isDetailYear(yy: number): boolean {
    return detailViewYear === undefined || detailViewYear === yy;
  }

  /** 라우트 연도를 바꾸고 새 연도의 요약 처리 후 기본 탭만 시작한다. */
  async function loadDetailView(yy: number): Promise<void> {
    const sequence = ++detailViewSequence;
    detailViewYear = yy;
    filterYy.value = yy;
    diaryEntryRows.value = [];
    dreamEntryRows.value = [];
    requestedEntryKeys.value = {};
    successfulEntryKeys.value = {};
    failedEntries = undefined;
    resetTagRows();
    entriesLoading.value = false;
    entriesError.value = null;
    await fetchDetail(yy);
    if (sequence !== detailViewSequence) return;
    activeSection.value = "DIARY";
    void fetchEntries(yy, "DIARY");
    void fetchTagRows(yy, "DIARY");
  }

  /** 라우트가 닫히면 이전 조회와 이후의 지연된 리뷰 갱신을 폐기한다. */
  function leaveDetailView(): void {
    detailViewYear = null;
    ++detailViewSequence;
    resetTagRows();
    annualDetail.value = null;
    detailLoading.value = false;
    detailOutcome.value = "idle";
    entriesLoading.value = false;
  }

  /**
   * 결산 상세 조회.
   * GET /api/journal/annual/{yy}
   * @param yy - 결산 연도
   */
  async function fetchDetail(yy: number) {
    if (!isDetailYear(yy)) return;
    const visit = detailViewSequence;
    const request = ++detailRequest;
    const current = () => visit === detailViewSequence && request === detailRequest;
    detailLoading.value = true;
    detailOutcome.value = "idle";
    annualDetail.value = null;
    try {
      const res = await apiGet<JournalAnnualDto>(`/api/journal/annual/${yy}`);
      if (!current()) return;
      if (!res.rslt) detailOutcome.value = "failed";
      else if (res.rsltObj == null) detailOutcome.value = "empty";
      else annualDetail.value = res.rsltObj;
    } catch (error) {
      if (current() && !isAuthExpiredError(error)) detailOutcome.value = "failed";
    } finally {
      if (current()) detailLoading.value = false;
    }
  }

  /** 현재 상세의 일시 오류만 해당 연도의 상세 조회로 복구한다. */
  function retryDetail(yy: number): void {
    if (detailOutcome.value === "failed" && !detailLoading.value) void fetchDetail(yy);
  }

  /**
   * 탭 섹션을 변경하고 엔트리 + 태그 행을 재조회한다.
   * @param section - DIARY | DREAM
   * @param yy - 결산 연도
   */
  async function setSection(section: AnnualSection, yy: number) {
    if (!isDetailYear(yy)) return;
    const visit = detailViewSequence;
    const request = ++sectionRequest;
    activeSection.value = section;
    await fetchEntries(yy, section);
    if (visit === detailViewSequence && request === sectionRequest) await fetchTagRows(yy, section);
  }

  /**
   * 엔트리 목록 조회.
   * GET /api/journal/annual/{yy}/diaries or /dreams
   * @param yy - 결산 연도
   * @param section - DIARY | DREAM
   * @param params - 재시도 시 마지막으로 제출한 조회 조건
   */
  async function fetchEntries(yy: number, section: AnnualSection, params = getEntriesParams(section)) {
    if (!isDetailYear(yy)) return;
    const key = JSON.stringify([yy, params]);
    requestedEntryKeys.value[section] = key;
    failedEntries = undefined;
    const visit = detailViewSequence;
    const request = ++entriesRequest;
    const current = () => visit === detailViewSequence && request === entriesRequest;
    entriesLoading.value = true;
    entriesError.value = null;
    try {
      const path = section === "DIARY"
        ? `/api/journal/annual/${yy}/diaries`
        : `/api/journal/annual/${yy}/dreams`;
      const res = await apiGet<AnnualEntryDto>(path, { params });
      if (!current()) return;
      if (section === "DIARY") diaryEntryRows.value = res.rsltList ?? [];
      else dreamEntryRows.value = res.rsltList ?? [];
      successfulEntryKeys.value[section] = key;
    } catch (e: unknown) {
      if (!current()) return;
      console.error("[journalAnnual] fetchEntries failed", { yy, section }, e);
      failedEntries = { yy, section, params };
      entriesError.value = t("journal.annual.entries.load.failure");
    } finally {
      if (current()) entriesLoading.value = false;
    }
  }

  /** 오류 안내는 사용자가 제출한 조회 조건만 다시 실행한다. */
  async function retryEntries(yy: number): Promise<void> {
    const failed = failedEntries;
    if (entriesLoading.value || !failed || failed.yy !== yy || failed.section !== activeSection.value) return;
    await fetchEntries(yy, failed.section, failed.params);
  }

  function getEntriesParams(section: AnnualSection) {
    const keyword = (section === "DIARY" ? diaryKeyword.value : dreamKeyword.value).trim();
    return {
      showImprtc: showImprtc.value,
      showRefrnc: showRefrnc.value,
      ...(keyword ? { searchKeywords: keyword } : {}),
    };
  }

  /**
   * 태그 행 조회.
   * GET /api/journal/annual/{yy}/tags?type=DAY|DIARY|DREAM
   * @param yy - 결산 연도
   * @param section - DIARY (→ DAY + DIARY 행) | DREAM (→ DREAM 행)
   */
  async function fetchTagRows(yy: number, section: AnnualSection) {
    if (!isDetailYear(yy)) return;
    if (tagRowsYear !== yy) {
      resetTagRows();
      tagRowsYear = yy;
    }
    const types: AnnualTagRow[] = section === "DIARY" ? ["DAY", "DIARY"] : ["DREAM"];
    await Promise.all(types.map((type) => fetchTagRow(yy, type)));
  }

  /** 실패한 행만 같은 연도·종류로 재조회한다. */
  async function retryTagRow(yy: number, type: AnnualTagRow) {
    if (!isDetailYear(yy) || tagRowsYear !== yy || !tagRowsFailed.value[type] || tagRowsLoading.value[type]) return;
    if ((type === "DREAM") !== (activeSection.value === "DREAM")) return;
    await fetchTagRow(yy, type);
  }

  async function fetchTagRow(yy: number, type: AnnualTagRow) {
    const visit = detailViewSequence;
    const request = ++tagRequests[type];
    const current = () => visit === detailViewSequence && request === tagRequests[type];
    tagRowsLoading.value[type] = true;
    tagRowsFailed.value[type] = false;
    try {
      const res = await apiGet<AnnualTagItem>(`/api/journal/annual/${yy}/tags`, { params: { type } });
      if (!current()) return;
      if (res.rslt) tagRows.value[type] = res.rsltList ?? [];
      else tagRowsFailed.value[type] = true;
    } catch (error) {
      if (!current()) return;
      if (isAuthExpiredError(error) || (error as { response?: { status?: number } })?.response?.status === 401) {
        resetTagRows();
      } else {
        tagRowsFailed.value[type] = true;
      }
    } finally {
      if (current()) tagRowsLoading.value[type] = false;
    }
  }

  /**
   * 표시 토글(IMPORTANT/REFERENCE)을 변경하고 현재 섹션 엔트리를 재조회한다.
   * @param yy - 결산 연도
   */
  async function toggleImprtc(yy: number) {
    showImprtc.value = !showImprtc.value;
    await fetchEntries(yy, activeSection.value);
  }

  async function toggleRefrnc(yy: number) {
    showRefrnc.value = !showRefrnc.value;
    await fetchEntries(yy, activeSection.value);
  }

  async function toggleTagCloud(yy: number) {
    showTagCloud.value = !showTagCloud.value;
    if (showTagCloud.value) {
      await fetchTagRows(yy, activeSection.value);
    }
  }

  async function applyEntryFilters(yy: number) {
    await fetchEntries(yy, activeSection.value);
  }

  async function clearEntryFilters(yy: number) {
    diaryKeyword.value = "";
    dreamKeyword.value = "";
    await fetchEntries(yy, activeSection.value);
  }

  // ---- 결산 리뷰 액션 ----

  let reviewOpenIntent = 0;

  /**
   * 리뷰 등록 모달을 연다.
   * @param journalAnnualId - 결산 ID
   * @param yy - 결산 연도 (refetch 시 사용)
   */
  async function openReviewRegist(journalAnnualId: number, yy?: number) {
    const intent = ++reviewOpenIntent;
    try {
      const authorized = await assertAuthenticatedBeforeModal();
      if (intent !== reviewOpenIntent) return;
      if (!authorized) {
        if (reviewRegistLoading.value) closeReviewRegist();
        return;
      }
    } catch (error) {
      if (intent === reviewOpenIntent) {
        if (reviewRegistLoading.value) closeReviewRegist();
        throw error;
      }
      return;
    }
    reviewRegistLoading.value = false;
    reviewRegistModel.value = {
      journalAnnualId,
      yy,
      categoryCode: "",
      content: "",
      tag: { tagListStrWithCtgr: "" },
    };
    reviewRegistOpen.value = true;
  }

  /**
   * 리뷰 수정 모달을 연다. API 에서 기존 데이터를 조회한다.
   * @param id - 리뷰 ID
   */
  async function openReviewModify(id: number) {
    const intent = ++reviewOpenIntent;
    try {
      const authorized = await assertAuthenticatedBeforeModal();
      if (intent !== reviewOpenIntent) return;
      if (!authorized) {
        if (reviewRegistLoading.value) closeReviewRegist();
        return;
      }
    } catch (error) {
      if (intent === reviewOpenIntent) {
        if (reviewRegistLoading.value) closeReviewRegist();
        throw error;
      }
      return;
    }
    reviewRegistLoading.value = true;
    reviewRegistModel.value = null;
    try {
      reviewRegistOpen.value = true;
      const res = await apiGet<JournalAnnualReviewDto>(`/api/journal/annual/review/${id}`);
      if (intent !== reviewOpenIntent) return;
      const dto: JournalAnnualReviewDto = res.rsltObj ?? {};
      reviewRegistModel.value = {
        id: dto.id,
        journalAnnualId: dto.journalAnnualId,
        yy: dto.yy,
        categoryCode: dto.categoryCode ?? "",
        content: dto.content ?? "",
        tag: { tagListStrWithCtgr: dto.tag?.tagListStrWithCtgr ?? "" },
      };
    } catch {
      if (intent === reviewOpenIntent) closeReviewRegist();
    } finally {
      if (intent === reviewOpenIntent) reviewRegistLoading.value = false;
    }
  }

  /** 리뷰 등록/수정 모달을 닫는다. */
  function closeReviewRegist() {
    reviewOpenIntent += 1;
    reviewRegistOpen.value = false;
    reviewRegistLoading.value = false;
    reviewRegistModel.value = null;
  }

  /**
   * 리뷰 등록/수정 처리.
   * POST /api/journal/annual/reviews (신규) | POST /api/journal/annual/review/{id} (수정)
   */
  async function submitReviewRegist(): Promise<boolean> {
    if (!reviewRegistModel.value?.journalAnnualId) return false;
    const model = reviewRegistModel.value;
    const ownsForm = () => reviewRegistOpen.value && reviewRegistModel.value === model;
    const savedYear = model.yy;
    reviewSubmitting.value = true;
    try {
      const fd = new FormData();
      if (model.id != null) fd.append("id", String(model.id));
      fd.append("journalAnnualId", String(model.journalAnnualId));
      fd.append("contentType", "JOURNAL_ANNUAL_REVIEW");
      if (model.categoryCode) fd.append("categoryCode", model.categoryCode);
      fd.append("content", model.content ?? "");
      fd.append("tag.tagListStr", model.tag?.tagListStrWithCtgr ?? "");

      const url = model.id != null
        ? `/api/journal/annual/review/${model.id}`
        : "/api/journal/annual/reviews";
      const res = await apiPost(url, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.rslt) {
        if (ownsForm()) closeReviewRegist();
        await swalAjaxResult({
          rslt: true,
          message: res.message,
          successFallback: model.id != null ? t("common.result.modified") : t("common.result.registered"),
        });
        /* 상세 재조회 — 리뷰 목록이 detail DTO 에 포함되어 있어 refetch 로 갱신한다. */
        if (savedYear) void fetchDetail(savedYear);
        return true;
      }
      if (ownsForm()) {
        void swalAjaxResult({
          rslt: false,
          message: res.message,
          failureFallback: t("common.result.failure"),
        });
      }
      return false;
    } catch (e: unknown) {
      if (ownsForm()) void swalRequestError(e);
      return false;
    } finally {
      reviewSubmitting.value = false;
    }
  }

  /**
   * 리뷰 삭제.
   * DELETE /api/journal/annual/review/{id}
   * @param id - 리뷰 ID
   * @param yy - 상세 재조회용 연도
   */
  async function deleteReview(id: number, yy?: number) {
    const confirmed = await swalConfirm(t("journal.annual.review.delete.confirm"), { action: "delete" });
    if (!confirmed) return;
    try {
      const res = await apiDelete(`/api/journal/annual/review/${id}`);
      if (res.rslt) {
        await swalAjaxResult({
          rslt: true,
          message: res.message,
          successFallback: t("common.result.deleted"),
        });
        if (yy) void fetchDetail(yy);
      } else {
        void swalAjaxResult({
          rslt: false,
          message: res.message,
          failureFallback: t("journal.annual.review.delete.failure"),
        });
      }
    } catch (e: unknown) {
      void swalRequestError(e);
    }
  }

  return {
    // 목록
    annualList,
    loading,
    error,
    totalAnnual,
    totalLoading,
    filterYy,
    listKeyword,
    fetchList,
    fetchTotal,
    setFilterYy,
    applyListFilters,
    clearListFilters,
    // 결산 등록/수정
    registOpen,
    registLoading,
    registModel,
    submitting,
    syncing,
    openRegist,
    makeTotalAnnual,
    openModify,
    closeRegist,
    submitRegist,
    // 상세
    annualDetail,
    detailLoading,
    detailOutcome,
    activeSection,
    showTagCloud,
    diaryKeyword,
    dreamKeyword,
    showImprtc,
    showRefrnc,
    tagRows,
    tagRowsLoading,
    tagRowsFailed,
    diaryEntries,
    dreamEntries,
    entriesLoading,
    entriesError,
    loadDetailView,
    leaveDetailView,
    fetchDetail,
    retryDetail,
    setSection,
    fetchEntries,
    fetchTagRows,
    retryTagRow,
    toggleImprtc,
    toggleRefrnc,
    toggleTagCloud,
    applyEntryFilters,
    retryEntries,
    clearEntryFilters,
    // 리뷰 등록/수정
    reviewRegistOpen,
    reviewRegistLoading,
    reviewRegistModel,
    reviewSubmitting,
    openReviewRegist,
    openReviewModify,
    closeReviewRegist,
    submitReviewRegist,
    deleteReview,
  };
});
