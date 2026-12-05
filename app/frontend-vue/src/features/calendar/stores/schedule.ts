import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { apiGet, apiPost, getObj, getPage, unwrapOk } from "@/shared/api/client";

export interface ScheduleCodeOption {
  code: string;
  codeName: string;
}

export interface ScheduleUserOption {
  username: string;
  userNm: string;
}

export interface ScheduleBootstrap {
  vcatnCd?: string;
  brthdyCd?: string;
  holyDayCode?: string;
  codeOptions?: ScheduleCodeOption[];
  vcatnCodeOptions?: ScheduleCodeOption[];
  jandiTopicOptions?: ScheduleCodeOption[];
  userOptions?: ScheduleUserOption[];
}

export interface ScheduleFilter {
  myPaprChk: boolean;
  vcatnChk: boolean;
  indtChk: boolean;
  outdtChk: boolean;
  tlcmmtChk: boolean;
  prvtChk: boolean;
}

export interface ScheduleCalendarEvent {
  id: string | number;
  title: string;
  start: string;
  end?: string;
  groupId?: string;
  color?: string;
  display?: string;
  [key: string]: unknown;
}

export interface ScheduleParticipant {
  username: string;
  userNm?: string;
}

export interface ScheduleForm {
  id?: string | number;
  scheduleCd: string;
  vcatnCd?: string;
  title: string;
  content?: string;
  bgnDt: string;
  endDt?: string;
  privateYn: "Y" | "N";
  prtcpntList: ScheduleParticipant[];
}

export interface ScheduleDetail extends ScheduleForm {
  scheduleNm?: string;
  prtcpnt?: string;
  isCreatedBy?: boolean;
}

/** 달력·목록 API 공통 조회 구간 (bgnDt/endDt → 서버 searchStartDt/searchEndDt) */
export interface ScheduleQueryRange {
  bgnDt: string;
  endDt: string;
  yy: number;
}

/** 목록 VIEW 행 (GET /api/schedule/list) */
export interface ScheduleListRow {
  id: number;
  scheduleCd: string;
  scheduleNm?: string;
  title: string;
  bgnDt: string;
  endDt?: string;
  privateYn: "Y" | "N";
  prtcpntListStr?: string;
}

const DEFAULT_FILTER: ScheduleFilter = {
  myPaprChk: false,
  vcatnChk: true,
  indtChk: true,
  outdtChk: true,
  tlcmmtChk: true,
  prvtChk: true,
};

const FILTER_STORAGE_KEY = "schedule_calendar_filter";

function toDateString(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * FullCalendar datesSet 구간 → API 조회 범위.
 * end는 FC 규약상 exclusive 이므로 하루 빼서 inclusive endDt 로 맞춘다.
 */
export function queryRangeFromVisible(start: Date, endExclusive: Date): ScheduleQueryRange {
  const endInclusive = addDays(endExclusive, -1);
  return {
    yy: start.getFullYear(),
    bgnDt: toDateString(start),
    endDt: toDateString(endInclusive),
  };
}

/** 목록 VIEW: 이동일 기준 해당 연도 전체 */
export function queryRangeForYear(anchor: Date): ScheduleQueryRange {
  const yyyy = anchor.getFullYear();
  return { yy: yyyy, bgnDt: `${yyyy}-01-01`, endDt: `${yyyy}-12-31` };
}

/** 초기 로드·달력 미마운트 시 당월 1일~말일 */
export function queryRangeForMonth(anchor: Date): ScheduleQueryRange {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const endExclusive = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  return queryRangeFromVisible(start, endExclusive);
}

function readFilter(): ScheduleFilter {
  try {
    const raw = window.localStorage.getItem(FILTER_STORAGE_KEY);
    return raw ? { ...DEFAULT_FILTER, ...JSON.parse(raw) } : { ...DEFAULT_FILTER };
  } catch {
    return { ...DEFAULT_FILTER };
  }
}

function writeFilter(filter: ScheduleFilter) {
  try {
    window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filter));
  } catch {
    // 현재 선택은 저장소 쓰기와 독립적으로 동작한다.
  }
}

export const useScheduleStore = defineStore("schedule", () => {
  const { t } = useLocaleStore();
  const bootstrap = ref<ScheduleBootstrap>({});
  const events = ref<ScheduleCalendarEvent[]>([]);
  const listRows = ref<ScheduleListRow[]>([]);
  const listCurrentPage = ref(0);
  const listPageSize = ref(25);
  const listTotalElements = ref(0);
  const listTotalPages = ref(0);
  const filter = ref<ScheduleFilter>(readFilter());
  const loading = ref(false);
  let successfulEventsQuery: string | undefined;
  let pendingEvents: { key: string; result?: Promise<void> } | undefined;
  const listLoading = ref(false);
  let listRequestId = 0;
  /** 달력 이벤트 조회 실패 메시지 */
  const eventsError = ref<string | null>(null);
  /** 목록 VIEW 조회 실패 메시지 */
  const listError = ref<string | null>(null);

  const codeOptions = computed(() => bootstrap.value.codeOptions ?? []);
  const vcatnCodeOptions = computed(() => bootstrap.value.vcatnCodeOptions ?? []);
  const userOptions = computed(() => bootstrap.value.userOptions ?? []);
  const holyDayCode = computed(() => bootstrap.value.holyDayCode ?? "HOLYDAY");

  async function fetchBootstrap() {
    const res = await apiGet<ScheduleBootstrap>("/api/schedule/bootstrap");
    bootstrap.value = res.rsltObj ?? {};
  }

  function buildQueryParams(range: ScheduleQueryRange, searchKeyword = "") {
    return {
      yy: range.yy,
      bgnDt: range.bgnDt,
      endDt: range.endDt,
      myPaprChked: filter.value.myPaprChk ? "Y" : "N",
      vcatnChked: filter.value.vcatnChk ? "Y" : "N",
      indtChked: filter.value.indtChk ? "Y" : "N",
      outdtChked: filter.value.outdtChk ? "Y" : "N",
      tlcmmtChked: filter.value.tlcmmtChk ? "Y" : "N",
      prvtChked: filter.value.prvtChk ? "Y" : "N",
      searchKeyword,
    };
  }

  type EventsParams = ReturnType<typeof buildQueryParams>;

  /** 달력 재진입에서는 같은 조회의 진행 중 요청 또는 성공 결과(빈 결과 포함)를 재사용한다. */
  function fetchEvents(range: ScheduleQueryRange, searchKeyword = "", reuseSuccess = false): Promise<void> {
    const params = buildQueryParams(range, searchKeyword);
    const key = JSON.stringify(params);
    if (pendingEvents?.key === key && pendingEvents.result) return pendingEvents.result;
    if (reuseSuccess && !pendingEvents && !eventsError.value && successfulEventsQuery === key) {
      return Promise.resolve();
    }
    const request: NonNullable<typeof pendingEvents> = { key };
    pendingEvents = request;
    request.result = loadEvents(params, range, request);
    return request.result;
  }

  async function loadEvents(
    params: EventsParams,
    range: ScheduleQueryRange,
    request: NonNullable<typeof pendingEvents>,
  ) {
    loading.value = true;
    eventsError.value = null;
    try {
      const res = await apiGet<ScheduleCalendarEvent>("/api/schedule/cal-list", {
        params,
      });
      if (pendingEvents !== request) return;
      if (!res.rslt) {
        console.error("[schedule] fetchEvents soft-fail", { range, message: res.message });
        eventsError.value = res.message ?? t("schedule.list.load.failure");
        return;
      }
      successfulEventsQuery = request.key;
      events.value = res.rsltList ?? [];
    } catch (e: unknown) {
      if (pendingEvents !== request) return;
      console.error("[schedule] fetchEvents failed", { range }, e);
      eventsError.value = e instanceof Error ? e.message : t("schedule.list.load.failure");
    } finally {
      if (pendingEvents === request) {
        pendingEvents = undefined;
        loading.value = false;
      }
    }
  }

  /**
   * 목록 VIEW 조회. 달력과 동일한 기간·필터를 사용한다.
   */
  async function fetchList(
    range: ScheduleQueryRange,
    searchKeyword = "",
    page?: number,
    onCurrentFailure?: (message: string) => void,
  ) {
    const requestId = ++listRequestId;
    listLoading.value = true;
    listError.value = null;
    const targetPage = page ?? listCurrentPage.value;
    try {
      const pageResult = await getPage<ScheduleListRow>("/api/schedule/list", {
        config: {
          params: {
            ...buildQueryParams(range, searchKeyword),
            page: targetPage,
            size: listPageSize.value,
          },
        },
        failureMessage: t("schedule.list.load.failure"),
      });
      if (requestId !== listRequestId) return;
      listRows.value = pageResult.content;
      listTotalElements.value = pageResult.totalElements;
      listTotalPages.value = pageResult.totalPages;
      listCurrentPage.value = pageResult.number;
      listPageSize.value = pageResult.size;
    } catch (error) {
      if (requestId !== listRequestId) return;
      const message = error instanceof Error ? error.message : t("schedule.list.load.failure");
      listError.value = message;
      if (!onCurrentFailure) throw error;
      // 호출자 경고도 최신 요청의 실패를 처리하는 시점에만 표시한다.
      onCurrentFailure(message);
    } finally {
      if (requestId === listRequestId) listLoading.value = false;
    }
  }

  async function changeListPageSize(size: number) {
    listPageSize.value = size;
    listCurrentPage.value = 0;
  }

  function setFilter(next: Partial<ScheduleFilter>) {
    filter.value = { ...filter.value, ...next };
    writeFilter(filter.value);
  }

  async function fetchDetail(id: string | number): Promise<ScheduleDetail> {
    return await getObj<ScheduleDetail>("/api/schedule/cal-dtl", { config: { params: { id } }, failureMessage: t("schedule.detail.load.failure") });
  }

  /**
   * 일정 등록/수정 처리.
   * 변경 전에는 화면에서 성공 직후 달력을 갱신했다.
   * 변경 후에는 성공 메시지를 반환하고 화면에서 OK 이후 달력을 갱신한다.
   */
  async function saveSchedule(form: ScheduleForm) {
    const fd = new FormData();
    if (form.id) fd.append("id", String(form.id));
    fd.append("scheduleCd", form.scheduleCd);
    if (form.vcatnCd) fd.append("vcatnCd", form.vcatnCd);
    fd.append("title", form.title);
    fd.append("content", form.content ?? "");
    fd.append("bgnDt", form.bgnDt);
    fd.append("endDt", form.endDt || form.bgnDt);
    fd.append("privateYn", form.privateYn);
    form.prtcpntList.forEach((participant, index) => {
      fd.append(`prtcpntList[${index}].username`, participant.username);
    });

    const res = await apiPost("/api/schedule/cal-reg", fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return unwrapOk(res, t("schedule.save.failure")) || t("schedule.save.success");
  }

  /**
   * 일정 삭제 처리.
   * 변경 전에는 화면에서 성공 직후 달력을 갱신했다.
   * 변경 후에는 성공 메시지를 반환하고 화면에서 OK 이후 달력을 갱신한다.
   */
  async function deleteSchedule(id: string | number) {
    const fd = new FormData();
    fd.append("id", String(id));
    const res = await apiPost("/api/schedule/cal-del", fd);
    return unwrapOk(res, t("schedule.delete.failure")) || t("schedule.delete.success");
  }

  return {
    bootstrap,
    events,
    listRows,
    listCurrentPage,
    listPageSize,
    listTotalElements,
    listTotalPages,
    filter,
    loading,
    listLoading,
    eventsError,
    listError,
    codeOptions,
    vcatnCodeOptions,
    userOptions,
    holyDayCode,
    fetchBootstrap,
    fetchEvents,
    fetchList,
    changeListPageSize,
    setFilter,
    fetchDetail,
    saveSchedule,
    deleteSchedule,
  };
});
