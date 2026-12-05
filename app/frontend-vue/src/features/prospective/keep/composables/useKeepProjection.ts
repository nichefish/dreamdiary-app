import { computed, ref, watch, onScopeDispose, type Ref } from "vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import { daysUntilExpire } from "../utils/expireDt";
import { isRecentKeep, recentKeeps, nextKeepCompletionExpiry, KEEP_RECENT_PREVIEW_SIZE } from "../utils/recentCompletion";
import { byTerminalRecentDesc, splitTerminalByWindow } from "../utils/terminalWindow";



/** Keep 전 범위 항목 — 백엔드 ProspectiveKeepDto 직렬화(scope=all) 중 화면 표시·검색분. */
export interface KeepItem {
  id: number;
  title?: string;
  content?: string;
  /** 등록 일시 (`yyyy-MM-dd HH:mm:ss`). 목록의 시점 표기에 쓴다. */
  createdAt?: string;
  /** 선택된 개인 말머리(표시용). 선택이 없으면 null. */
  prefix?: JournalPrefixDto | null;
  /** 부착된 태그(표시·필터용). `tag_content` 연결에서 조립된다. */
  tag?: { list?: Array<{ tagId?: number; name?: string; ctgr?: string | null }> } | null;
  /** 부착된 상태(다중). 진행 단계(lifecycle)와 별개 축이다. */
  state?: { list?: Array<{ stateKey?: string }> } | null;
  /** 라이프사이클 현재값(백엔드 enrich). 부재 시 OPEN. */
  lifecycle?: { lifecycleKey?: string | null; resolvedAt?: string | null; changedAt?: string | null } | null;
  /** 수정 일시 (서버 로컬 `yyyy-MM-dd HH:mm:ss`). 종결 시각 fallback 에 쓴다. */
  updatedAt?: string | null;
  /** 유효 기한 (ISO `yyyy-MM-dd`). 일시 원문에서 파생한 값이며 없을 수 있다. */
  expireDt?: string | null;
  /** 선택한 Project ID. null이면 Project 미지정이다. */
  projectId?: number | null;
}
/** 웹 Keep 목록의 필터·정렬·그룹과 최근 완료 시계를 소유한다. HTTP와 모달은 호출자가 담당한다. */
export function useKeepProjection(list: Ref<KeepItem[]>) {
 const { t } = useLocaleStore();

/** 기본 범위는 아직 Project에 배치하지 않은 Keep이다. */
const selectedProjectScope = ref<"UNASSIGNED" | "ALL" | number>("UNASSIGNED");

/** 제목·본문 검색어 (클라이언트 필터) */
const keyword = ref("");

/** 말머리 필터 (클라이언트 필터). null 이면 전체. */
const filterPrefixId = ref<number | null>(null);

/** 태그 필터 (클라이언트 필터). null 이면 전체. */
const filterTagId = ref<number | null>(null);

/**
 * 기한 지남 필터 (클라이언트 필터).
 * 켜면 「유효 기한이 지났는데 아직 종결되지 않은」 항목만 남긴다 -- 처리하지 않고 쌓인 것을 모아 본다.
 * 종결된 항목은 이미 처리가 끝났으므로 기한이 지났어도 대상이 아니다.
 */
const filterOverdue = ref(false);


/**
 * 중요 필터 (클라이언트 필터).
 * 켜면 중요(IMPRTC) 상태를 가진 항목만 남긴다. 라이프사이클과 무관하므로 종결 섹션도 그대로 투영한다.
 */
const filterImportant = ref(false);


/**
 * 말머리·태그·검색어로 거른 목록.
 * 말머리와 태그는 선택 일치(AND), 검색어는 제목·본문 부분일치다.
 * 전 범위 목록을 이미 받아 두므로 세 필터 모두 클라이언트에서 투영한다.
 */
const filtered = computed<KeepItem[]>(() => {
  const k = keyword.value.trim().toLowerCase();
  const prefixId = filterPrefixId.value;
  const tagId = filterTagId.value;
  return list.value.filter((it) => {
    if (selectedProjectScope.value === "UNASSIGNED" && it.projectId != null) return false;
    if (typeof selectedProjectScope.value === "number" && it.projectId !== selectedProjectScope.value) return false;
    if (prefixId != null && it.prefix?.id !== prefixId) return false;
    if (tagId != null && !(it.tag?.list ?? []).some((tag) => tag.tagId === tagId)) return false;
    if (filterOverdue.value && !isOverdueOpen(it)) return false;
    if (filterImportant.value && !hasState(it, "IMPRTC")) return false;
    if (!k) return true;
    return (it.title ?? "").toLowerCase().includes(k)
      || (it.content ?? "").toLowerCase().includes(k);
  });
});

/**
 * 기한 오름차순 비교자. 기한이 없는 항목은 뒤로 보낸다.
 * ISO `yyyy-MM-dd` 는 사전순이 곧 날짜순이라 문자열 비교로 충분하다.
 */
function byExpireDtAsc(a: KeepItem, b: KeepItem): number {
  const left = a.expireDt ?? "";
  const right = b.expireDt ?? "";
  if (left === right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left < right ? -1 : 1;
}


/**
 * 진행 투영 = OPEN·PENDING (종결 4종 제외). 임박한 것이 위로 오도록 기한 오름차순으로 정렬한다.
 *
 * 기한이 없는 항목은 맨 아래에 모으고, 그 안에서는 서버가 준 순서(sortOrder → id)를 그대로 둔다.
 * `Array.prototype.sort` 가 안정 정렬이라 기한이 같은 항목들의 상대 순서도 보존된다.
 * 즉 사용자가 손으로 맞춰 둔 순번은 기한이 붙지 않은 항목 사이에서 그대로 유지되고,
 * 기한이 붙은 항목만 그 위로 끌어올려진다. 지난 기한이 가장 이른 날짜라 자연히 맨 위에 선다.
 */
const openItems = computed<KeepItem[]>(() =>
  filtered.value
    .filter((it) => !TERMINAL_KEYS.includes(lifecycleKeyOf(it)))
    .slice()
    .sort(byExpireDtAsc)
);

const completionNow = ref(Date.now());

const showAllRecent = ref(false);

const recentItems = computed(() => recentKeeps(filtered.value, completionNow.value));

const visibleRecentItems = computed(() => showAllRecent.value ? recentItems.value : recentItems.value.slice(0, KEEP_RECENT_PREVIEW_SIZE));

/** 종결 투영 = RESOLVED·FAILED·EXPIRED·DROPPED. 끝난 이유는 행 배지로 구분하고 최근 종결 순으로 정렬한다. */
const resolvedItems = computed<KeepItem[]>(() =>
  filtered.value
    .filter((it) => TERMINAL_KEYS.includes(lifecycleKeyOf(it)) && !isRecentKeep(it, completionNow.value))
    .sort(byTerminalRecentDesc)
);

/** 종결을 최근 7일(7×24시간)과 그 이전으로 나눈다. 검색·필터는 filtered 에서 이미 적용됐다. */
const terminalSplit = computed(() => splitTerminalByWindow(resolvedItems.value, completionNow.value));

/** 이전 종결 펼침 여부. Project·필터·검색이 바뀌면 접는다. */
const showOlderTerminal = ref(false);

const visibleTerminalItems = computed(() => showOlderTerminal.value
  ? [...terminalSplit.value.recent, ...terminalSplit.value.older]
  : terminalSplit.value.recent);

/** `이전 종결 N개 더 보기` 문구. 서버 catalog 에 키가 아직 없으면 한국어 기본 문구를 쓴다. */
const olderTerminalMoreLabel = computed(() => {
  const key = "prospective.keep.terminal.older.more";
  const count = String(terminalSplit.value.older.length);
  const message = t(key);
  return message === key ? `이전 종결 ${count}개 더 보기` : message.replace("{0}", count);
});


/** 종결 행 렌더를 공유하는 최근 완료·나머지 종결 그룹. */
const terminalGroups = computed(() => [
  ...(recentItems.value.length ? [{ key: "recent", label: t("prospective.keep.group.recent"), count: recentItems.value.length, items: visibleRecentItems.value }] : []),
  { key: "terminal", label: t("prospective.keep.group.terminal"), count: resolvedItems.value.length, items: visibleTerminalItems.value },
]);


watch(
  [selectedProjectScope, keyword, filterPrefixId, filterTagId, filterOverdue, filterImportant],
  () => { showOlderTerminal.value = false; },
);


/** API 재호출 없이 첫 만료 경계에서 그룹을 갱신한다. */
let completionTimer: ReturnType<typeof setTimeout> | undefined;

watch(filtered, refreshCompletionClock, { flush: "sync" });

watch([filtered, completionNow], () => {
  if (completionTimer != null) clearTimeout(completionTimer);
  const expiry = nextKeepCompletionExpiry(filtered.value, completionNow.value);
  if (expiry != null) completionTimer = setTimeout(() => {
    console.info("[KeepPage] recent completion expiry reached");
    completionNow.value = Date.now();
  }, Math.max(1, expiry - Date.now()));
}, { immediate: true });


/** 브라우저 백그라운드 복귀 시 현재 시각으로 그룹을 맞춘다. */
function refreshCompletionClock(): void {
  completionNow.value = Date.now();
}


/**
 * 기한이 지났는데 아직 종결되지 않은 항목인지 여부.
 * 종결 어휘가 붙은 항목은 이미 처리가 끝났으므로 기한이 지났어도 제외한다.
 */
function isOverdueOpen(item: KeepItem): boolean {
  if (!item.expireDt) return false;
  if (TERMINAL_KEYS.includes(lifecycleKeyOf(item))) return false;
  return daysUntilExpire(item.expireDt) < 0;
}


/** 항목의 현재 라이프사이클 키. 저장 row 가 없으면 OPEN 이 기본값이다. */
function lifecycleKeyOf(item: KeepItem): string {
  return item.lifecycle?.lifecycleKey ?? "OPEN";
}


/** 종결(RESOLVED·FAILED·EXPIRED·DROPPED) 키 집합. 진행 투영은 이들을 제외한다. */
const TERMINAL_KEYS = ["RESOLVED", "FAILED", "EXPIRED", "DROPPED"];


/** 항목이 해당 상태를 갖고 있는지. */
function hasState(item: KeepItem, stateKey: string): boolean {
  return (item.state?.list ?? []).some((st) => st.stateKey === stateKey);
}
 onScopeDispose(() => { if (completionTimer != null) clearTimeout(completionTimer); });
 return { selectedProjectScope, keyword, filterPrefixId, filterTagId, filterOverdue, filterImportant, filtered, byExpireDtAsc, openItems, completionNow, showAllRecent, recentItems, visibleRecentItems, resolvedItems, terminalSplit, showOlderTerminal, visibleTerminalItems, olderTerminalMoreLabel, terminalGroups, refreshCompletionClock, isOverdueOpen, lifecycleKeyOf, TERMINAL_KEYS, hasState };
}
