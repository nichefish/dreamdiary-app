import { computed, ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalAlert } from "@/shared/utils/swal";

export interface LogListRow {
  id: number;
  rnum?: number;
  logDt?: string;
  logUserNm?: string;
  username?: string;
  traceId?: string;
  httpMethod?: string;
  httpStatus?: number;
  durationMs?: number;
  logType?: string;
  signature?: string;
  ipAddr?: string;
  actionTyNm?: string;
  actvtyCtgrNm?: string;
  requestUri?: string;
  rsltMsg?: string;
  rslt?: string | boolean;
  success?: boolean;
  exceptionNm?: string;
  exceptionMsg?: string;
}

export interface LogDetail extends LogListRow {
  title?: string;
  url?: string;
  referer?: string;
  param?: string;
  content?: string;
}

export interface LogStatsUserRow {
  rnum?: number;
  userNm?: string;
  username?: string;
  userProflYn?: string;
  retireYn?: string;
  roleKey?: string;
  roleName?: string;
  actvtyCnt?: number;
  url?: string;
  param?: string;
  content?: string;
  rslt?: string | boolean;
}

export const useLogAdminStore = defineStore("logAdmin", () => {
  const { t } = useLocaleStore();
  const rows = ref<LogListRow[]>([]);
  const totalElements = ref(0);
  const totalPages = ref(0);
  const currentPage = ref(0);
  const pageSize = ref(10);
  const keyword = ref("");
  const searchType = ref("requestUri");
  const resultFilter = ref("");
  const slowOnly = ref(false);
  const exceptionOnly = ref(false);
  const selectedTraceId = ref("");
  const loading = ref(false);
  const error = ref("");
  /** 목록과 통계는 각각 마지막으로 시작한 조회가 결과를 소유한다. */
  let listRequestToken = 0;
  let statsRequestToken = 0;
  const statsLoading = ref(false);
  const statsError = ref("");

  const detailOpen = ref(false);
  const detailLoading = ref(false);
  const detail = ref<LogDetail | null>(null);

  const statsUserRows = ref<LogStatsUserRow[]>([]);
  const statsAnonymousRows = ref<LogStatsUserRow[]>([]);
  const statsRows = computed(() => [...statsUserRows.value, ...statsAnonymousRows.value]);
  const pageFailureCount = computed(() => rows.value.filter((row) => !isSuccess(row.rslt, row.success)).length);
  const pageSlowCount = computed(() => rows.value.filter((row) => Number(row.durationMs ?? 0) >= 1000).length);
  const pageAvgDurationMs = computed(() => {
    if (!rows.value.length) return 0;
    const total = rows.value.reduce((sum, row) => sum + Number(row.durationMs ?? 0), 0);
    return Math.round(total / rows.value.length);
  });
  const selectedTraceRows = computed(() => {
    if (!selectedTraceId.value) return [];
    return rows.value.filter((row) => row.traceId === selectedTraceId.value);
  });

  function isSuccess(value: string | boolean | undefined, fallback?: boolean): boolean {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") return value.toLowerCase() === "true" || value === "Y";
    return Boolean(fallback);
  }

  async function fetchLogs(page?: number) {
    const token = ++listRequestToken;
    loading.value = true;
    error.value = "";
    const targetPage = page ?? currentPage.value;
    try {
      const params: Record<string, unknown> = {
        page: targetPage,
        size: pageSize.value,
      };
      if (keyword.value.trim()) {
        params.searchType = searchType.value;
        params.searchKeyword = keyword.value.trim();
      }
      if (resultFilter.value) params.rslt = resultFilter.value;
      if (slowOnly.value) params.minDurationMs = 1000;
      if (exceptionOnly.value) params.hasException = true;

      const res = await axios.get("/api/logs", { params });
      if (token !== listRequestToken) return;
      if (!res.data?.rslt) throw new Error(res.data?.message ?? t("admin.log.list.load.failure"));

      const pageResult = res.data?.rsltObj ?? {};
      rows.value = Array.isArray(pageResult.content) ? pageResult.content : [];
      totalElements.value = Number(pageResult.totalElements ?? 0);
      totalPages.value = Number(pageResult.totalPages ?? 0);
      currentPage.value = Number(pageResult.number ?? targetPage);
      pageSize.value = Number(pageResult.size ?? pageSize.value);
      if (!rows.value.some((row) => row.traceId === selectedTraceId.value)) {
        selectedTraceId.value = rows.value[0]?.traceId ?? "";
      }
    } catch (e) {
      if (token === listRequestToken) error.value = e instanceof Error ? e.message : t("admin.log.list.load.failure");
    } finally {
      if (token === listRequestToken) loading.value = false;
    }
  }

  async function changePageSize(size: number) {
    pageSize.value = size;
    await fetchLogs(0);
  }

  function selectTrace(traceId?: string) {
    selectedTraceId.value = traceId ?? "";
  }

  /**
   * 사용자별 로그 통계 조회 — 로그인 사용자/비로그인 구분 목록을 함께 받는다.
   * (기간 미지정 시 백엔드 기본값 = 오늘 통계, 레거시 log_stats_user_list 동일)
   */
  async function fetchStatsUser(searchStartDt?: string, searchEndDt?: string) {
    const token = ++statsRequestToken;
    statsLoading.value = true;
    statsError.value = "";
    try {
      const params: Record<string, unknown> = {};
      if (searchStartDt) params.searchStartDt = searchStartDt;
      if (searchEndDt) params.searchEndDt = searchEndDt;
      const res = await axios.get("/api/logs/stats-user", { params });
      if (token !== statsRequestToken) return;
      if (!res.data?.rslt) throw new Error(res.data?.message ?? t("admin.log.list.load.failure"));
      const statsObj = res.data?.rsltObj ?? {};
      statsUserRows.value = Array.isArray(statsObj.userList) ? statsObj.userList : [];
      statsAnonymousRows.value = Array.isArray(statsObj.anonymousList) ? statsObj.anonymousList : [];
    } catch (e) {
      if (token === statsRequestToken) statsError.value = e instanceof Error ? e.message : t("admin.log.list.load.failure");
    } finally {
      if (token === statsRequestToken) statsLoading.value = false;
    }
  }

  async function filterByTrace(traceId?: string) {
    if (!traceId) return;
    searchType.value = "traceId";
    keyword.value = traceId;
    selectedTraceId.value = traceId;
    await fetchLogs(0);
  }

  async function clearFilters() {
    keyword.value = "";
    searchType.value = "requestUri";
    resultFilter.value = "";
    slowOnly.value = false;
    exceptionOnly.value = false;
    await fetchLogs(0);
  }

  /** 마지막 상세 열기만 인증 결과·상세 데이터·오류 알림을 반영한다. */
  let detailRequestToken = 0;

  async function openDetail(id: number) {
    const token = ++detailRequestToken;
    try {
      if (!await assertAuthenticatedBeforeModal() || token !== detailRequestToken) return;
      detailOpen.value = true;
      detailLoading.value = true;
      detail.value = null;
      const res = await axios.get(`/api/logs/${id}`);
      if (token !== detailRequestToken) return;
      if (!res.data?.rslt) throw new Error(res.data?.message ?? t("admin.log.detail.load.failure"));
      detail.value = res.data?.rsltObj ?? null;
    } catch (e) {
      if (token === detailRequestToken) void swalAlert(e instanceof Error ? e.message : t("log.detail.load.failure"));
    } finally {
      if (token === detailRequestToken) detailLoading.value = false;
    }
  }

  function closeDetail() {
    detailRequestToken += 1;
    detailOpen.value = false;
    detailLoading.value = false;
    detail.value = null;
  }

  return {
    rows,
    totalElements,
    totalPages,
    currentPage,
    pageSize,
    keyword,
    searchType,
    resultFilter,
    slowOnly,
    exceptionOnly,
    selectedTraceId,
    loading,
    error,
    detailOpen,
    detailLoading,
    detail,
    statsLoading,
    statsError,
    statsUserRows,
    statsAnonymousRows,
    statsRows,
    fetchStatsUser,
    pageFailureCount,
    pageSlowCount,
    pageAvgDurationMs,
    selectedTraceRows,
    fetchLogs,
    changePageSize,
    selectTrace,
    filterByTrace,
    clearFilters,
    openDetail,
    closeDetail,
  };
});
