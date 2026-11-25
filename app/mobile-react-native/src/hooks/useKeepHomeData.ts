import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { createKeep, getKeepList, getKeepTagCategoryMap, getKeepPrefixOptions, getKeepProjects, getKeepTags, setKeepLifecycle, toggleKeepState } from "../api/keepApi";
import { getKeepReminderList } from "../api/keepReminderApi";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";
import { keepLifecycleKeyOf, type KeepItem, type KeepProject, type KeepTagOption, type KeepPrefixOption, type KeepLifecycleKey, type KeepStateKey } from "../types/prospectiveKeep";
import { normalizeExpireDt } from "../utils/keepExpire";
import { notifyBrief } from "../components/journal/JournalCopyShareBar";
import { quickAddFailureMessage, type KeepQuickAddSubmit, type KeepQuickAddResult } from "../utils/keepQuickAdd";
import type { KeepReminderWindow } from "../notifications/keepPushTap";


function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
/** 목록 조회와 모든 쓰기가 요청 순번·잠금·재조회 상태를 공유한다. 화면 표시와 이동은 호출자가 담당한다. */
export function useKeepHomeData(reminder: KeepReminderWindow | undefined, setLifecycleItem: Dispatch<SetStateAction<KeepItem | null>>, setQuickAddOpen: Dispatch<SetStateAction<boolean>>) {

  /** 알림 진입도 같은 목록 UI를 사용하며 대상 판정은 서버가 소유한다. */
  const fetchList = useCallback(() => reminder
    ? getKeepReminderList(reminder.localDate, reminder.slot) : getKeepList(), [reminder?.localDate, reminder?.slot]);

  const [list, setList] = useState<KeepItem[]>([]);

  const [projects, setProjects] = useState<KeepProject[]>([]);

  const [projectError, setProjectError] = useState(false);
  const [projectsKnown, setProjectsKnown] = useState(false);
  // 미확인(undefined)과 첫 조회 실패(null)를 구분한다.

  const [serverTags, setServerTags] = useState<KeepTagOption[] | null | undefined>(undefined);

  const [serverPrefixes, setServerPrefixes] = useState<KeepPrefixOption[] | null | undefined>(undefined);

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [loadedAt, setLoadedAt] = useState<Date>(() => new Date());

  /** 빠른 추가 태그 후보 (웹 자동완성 맵). 시트를 열 때와 등록 성공 뒤 다시 받는다 */
  const [tagMap, setTagMap] = useState<Record<string, string[]>>({});

  const tagMapSeqRef = useRef(0);
  const reloadTagMap = useCallback(() => {
    const seq = ++tagMapSeqRef.current;
    const isCurrent = () => mountedRef.current && seq === tagMapSeqRef.current;
    getKeepTagCategoryMap()
      .then((map) => { if (isCurrent()) setTagMap(map); })
      .catch((e: unknown) => {
        if (isCurrent() && !isUnauthorizedError(e)) console.warn("[KeepHomeScreen] tag category map load failed", httpLogContext(e));
      });
  }, []);

  const seqRef = useRef(0);
  const optionsSeqRef = useRef(0);

  const loadedRef = useRef(false);

  const [savingId, setSavingId] = useState<number | null>(null);


  /** 목록 ⋯ 수정은 같은 Keep 통합 화면을 연다. 상세를 기준으로 수정하고 목록은 복귀 시 다시 받는다. */
  const [actionError, setActionError] = useState<{ id: number; message: string; saved: boolean } | null>(null);

  const savingRef = useRef(false);

  const awaitingListRef = useRef(false);
  const quickAddUncertainRef = useRef(false);
  const [quickAddUncertain, setQuickAddUncertain] = useState(false);

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; ++seqRef.current; ++optionsSeqRef.current; ++tagMapSeqRef.current; };
  }, []);


  /**
   * 목록 + 보조 목록(Project · 태그 · 말머리) 조회. 보조 목록 실패는 목록 표시를 막지 않는다.
   * initial: 전체 로딩 표시 / refresh: 당겨서 새로고침 / silent: 화면 복귀 시 조용히 갱신(실패해도 기존 목록 유지)
   */
  const load = useCallback(async (mode: "initial" | "refresh" | "silent") => {
    if (savingRef.current) {
      console.info("[KeepHomeScreen] refresh waits for lifecycle request");
      setRefreshing(false);
      return;
    }
    const seq = ++seqRef.current;
    if (mode === "initial") {
      setLoading(true);
      setError(null);
    }
    const isCurrent = () => mountedRef.current && seq === seqRef.current;
    const listRequest = fetchList();
    // 보조 조회는 별도 순번에 속하며 Keep 행 전용 갱신·오류·스피너와 독립적이다.
    const optionsSeq = ++optionsSeqRef.current;
    const optionsCurrent = () => mountedRef.current && optionsSeq === optionsSeqRef.current;
    void getKeepProjects().then((result) => {
      if (!optionsCurrent()) return;
      setProjects(result);
      setProjectError(false);
      setProjectsKnown(true);
    }, (e: unknown) => {
      if (!optionsCurrent()) return;
      if (!isUnauthorizedError(e)) console.warn("[KeepHomeScreen] project list load failed", httpLogContext(e));
      setProjectError(true);
      setProjectsKnown(true);
    });
    void getKeepTags().then((result) => {
      if (optionsCurrent()) setServerTags(result);
    }, (e: unknown) => {
      if (!optionsCurrent()) return;
      if (!isUnauthorizedError(e)) console.warn("[KeepHomeScreen] keep tag list load failed", httpLogContext(e));
      setServerTags((previous) => previous ?? null);
    });
    void getKeepPrefixOptions().then((result) => {
      if (optionsCurrent()) setServerPrefixes(result);
    }, (e: unknown) => {
      if (!optionsCurrent()) return;
      if (!isUnauthorizedError(e)) console.warn("[KeepHomeScreen] keep prefix options load failed", httpLogContext(e));
      setServerPrefixes((previous) => previous ?? null);
    });
    const [listRes] = await Promise.allSettled([listRequest]);
    if (!isCurrent()) return;

    if (listRes.status === "fulfilled") {
      setList(listRes.value);
      /** 목록은 현재 서버 응답을 표시한다. 알림 권한·예약 정합은 인증 연결에서 처리한다. */
      awaitingListRef.current = false;
      setActionError(null);
      setError(null);
      setLoadedAt(new Date());
      loadedRef.current = true;
    } else {
      const e: unknown = listRes.reason;
      if (!isUnauthorizedError(e)) {
        console.error("[KeepHomeScreen] keep list load failed", httpLogContext(e));
        if (loadedRef.current) {
          if (mode === "refresh") notifyBrief("Keep 목록을 새로 고치지 못했습니다.");
        } else {
          setError(errorMessage(e, "Keep 목록을 불러오지 못했습니다."));
        }
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, [fetchList]);


  // 처음 들어올 때 전체 로딩, 상세에서 돌아오는 등 다시 포커스되면 조용히 갱신 (웹에서 바뀐 내용 반영)
  useFocusEffect(
    useCallback(() => {
      void load(loadedRef.current ? "silent" : "initial");
    }, [load])
  );


  /** Keep만 재조회해 서버 상태·완료 시각을 표시하고 이전 목록 응답을 무효화한다. */
  async function reloadKeepListOnly(): Promise<void> {
    ++seqRef.current;
    const fresh = await fetchList();
    if (!mountedRef.current) return;
    awaitingListRef.current = false;
    setActionError(null);
    setList(fresh);
    setLoadedAt(new Date());
    setError(null);
    loadedRef.current = true;
  }


  /** 서버 확정 상태를 반영한다. 저장 실패와 저장 후 조회 실패를 구분하며 전체 요청 동안 중복 쓰기를 잠근다. */
  async function changeLifecycle(item: KeepItem, key: KeepLifecycleKey): Promise<void> {
    if (savingRef.current || awaitingListRef.current || key === keepLifecycleKeyOf(item)) {
      console.info("[KeepHomeScreen] lifecycle request skipped", { id: item.id, key, busy: savingRef.current });
      return;
    }
    if (key === "EXPIRED" && !normalizeExpireDt(item.expireDt)) {
      console.warn("[KeepHomeScreen] expiry requires a due date", { id: item.id });
      return;
    }
    savingRef.current = true;
    ++seqRef.current;
    setSavingId(item.id);
    setRefreshing(false);
    setActionError(null);
    let saved = false;
    try {
      await setKeepLifecycle(item.id, key);
      saved = true;
      awaitingListRef.current = true;
      if (!mountedRef.current) return;
      setLifecycleItem(null);
      await reloadKeepListOnly();
      if (mountedRef.current) console.info("[KeepHomeScreen] lifecycle saved and list refreshed", { id: item.id, key });
    } catch (e) {
      if (!mountedRef.current || isUnauthorizedError(e)) return;
      console.error("[KeepHomeScreen] lifecycle action failed", { id: item.id, key, saved }, e);
      setActionError({ id: item.id, saved, message: saved
        ? "상태는 저장됐지만 목록을 새로 받지 못했습니다. 목록을 다시 조회하세요."
        : errorMessage(e, "Keep 상태를 변경하지 못했습니다.") });
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSavingId(null);
    }
  }



  /** 비멱등 토글은 한 번 전송하고 오류에도 서버 목록을 확인한다. 조회 실패 뒤 재시도는 GET만 실행한다. */
  async function changeState(item: KeepItem, key: KeepStateKey): Promise<void> {
    if (savingRef.current || awaitingListRef.current) {
      console.info("[KeepHomeScreen] state toggle skipped", { id: item.id, key });
      return;
    }
    savingRef.current = true;
    awaitingListRef.current = true;
    ++seqRef.current;
    setSavingId(item.id);
    setRefreshing(false);
    setActionError(null);
    setLifecycleItem(null);
    let writeError: string | null = null;
    try {
      try {
        await toggleKeepState(item.id, key);
      } catch (e) {
        if (!mountedRef.current || isUnauthorizedError(e)) return;
        console.error("[KeepHomeScreen] state toggle failed; checking list", { id: item.id, key }, e);
        writeError = errorMessage(e, "Keep 속성 변경 결과를 확인하지 못했습니다.");
      }
      if (!mountedRef.current) return;
      await reloadKeepListOnly();
      if (!mountedRef.current) return;
      if (writeError) setActionError({ id: item.id, saved: false, message: writeError });
      console.info("[KeepHomeScreen] state toggle list checked", { id: item.id, key, writeFailed: writeError != null });
    } catch (e) {
      if (!mountedRef.current || isUnauthorizedError(e)) return;
      console.error("[KeepHomeScreen] state toggle list check failed", { id: item.id, key }, e);
      setActionError({ id: item.id, saved: true, message: writeError
        ? `${writeError} 목록을 다시 조회해 현재 상태를 확인하세요.`
        : "속성은 저장됐지만 목록을 새로 받지 못했습니다. 목록을 다시 조회하세요." });
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSavingId(null);
    }
  }

  /**
   * 저장 성공 뒤 조회만 실패한 경우 쓰기를 재전송하지 않고 목록만 다시 받는다.
   * 비멱등 토글의 결과가 미확인인 경우에도 같은 조회 전용 재시도를 사용한다.
   */
  async function retryActionRefresh(): Promise<void> {
    if (savingRef.current) return;
    savingRef.current = true;
    setSavingId(actionError?.id ?? null);
    try {
      await reloadKeepListOnly();
      if (mountedRef.current) setActionError(null);
    } catch (e) {
      if (mountedRef.current && !isUnauthorizedError(e)) {
        console.error("[KeepHomeScreen] lifecycle list refresh retry failed", e);
        setActionError((previous) => previous ? { ...previous, message: errorMessage(e, "목록을 다시 조회하지 못했습니다.") } : previous);
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSavingId(null);
        setRefreshing(false);
      }
    }
  }


  /**
   * 빠른 추가 저장 — 등록 POST를 한 번 보내고, 중요를 켰으면 새 ID로 IMPRTC 토글을 한 번 보낸 뒤 Keep 목록만 재조회한다.
   * 다른 쓰기와 같은 요청 잠금을 쓰며 비멱등 요청은 자동 재전송하지 않는다.
   * 등록 실패는 시트에 메시지로 돌려주고(응답을 못 받은 전송 오류는 목록 확인 안내), 등록 후 단계의 실패는 notice로 알린다.
   */
  async function submitQuickAdd(input: KeepQuickAddSubmit): Promise<KeepQuickAddResult> {
    if (quickAddUncertainRef.current) return { ok: false, message: "Keep 등록 결과를 확인하지 못했습니다. 먼저 목록을 다시 조회하세요." };
    if (savingRef.current || awaitingListRef.current) {
      console.info("[KeepHomeScreen] quick add skipped while another request is pending");
      return { ok: false, message: "다른 요청을 처리하는 중입니다. 잠시 후 다시 저장하세요." };
    }
    savingRef.current = true;
    ++seqRef.current;
    setSavingId(0);
    setRefreshing(false);
    setActionError(null);
    try {
      let createdId: number;
      try {
        createdId = (await createKeep(input)).id;
      } catch (e) {
        if (!mountedRef.current || isUnauthorizedError(e)) return { ok: false, message: null };
        const status = (e as { status?: unknown } | null)?.status;
        if (status === 502 || status === 504) {
          quickAddUncertainRef.current = true;
          setQuickAddUncertain(true);
          return { ok: false, message: "Keep 등록 결과를 확인하지 못했습니다. 먼저 목록을 다시 조회하세요." };
        }
        console.error("[KeepHomeScreen] quick add create failed", e);
        const message = quickAddFailureMessage(e);
        // 응답을 받지 못했으면 실제로 등록됐을 수 있으므로 목록으로 서버 상태를 확인한다(실패해도 원래 오류만 보인다).
        if (typeof (e as { status?: unknown } | null)?.status !== "number") {
          try { await reloadKeepListOnly(); } catch (reloadError) { console.warn("[KeepHomeScreen] quick add list check failed", reloadError); }
          // 등록 여부를 모르므로 같은 입력으로 다시 저장해 중복되지 않게 시트를 닫고 목록에서 확인하게 한다.
          if (!mountedRef.current) return { ok: false, message: null };
          setQuickAddOpen(false);
          notifyBrief(message);
          return { ok: false, message: null };
        }
        // 서버가 응답한 실패는 시트를 열어 둔 채 입력을 보존하고 메시지를 보인다.
        return { ok: false, message };
      }
      const notices: string[] = [];
      if (input.important) {
        try {
          await toggleKeepState(createdId, "IMPRTC");
        } catch (e) {
          if (!mountedRef.current) return { ok: true, id: createdId, notice: null };
          if (!isUnauthorizedError(e)) {
            console.error("[KeepHomeScreen] quick add important toggle failed", { id: createdId }, e);
            notices.push("Keep은 등록됐지만 중요 표시를 하지 못했습니다. 목록의 ⋯에서 다시 설정하세요.");
          }
        }
      }
      if (!mountedRef.current) return { ok: true, id: createdId, notice: null };
      awaitingListRef.current = true;
      try {
        await reloadKeepListOnly();
      } catch (e) {
        if (mountedRef.current && !isUnauthorizedError(e)) {
          console.error("[KeepHomeScreen] quick add list refresh failed", { id: createdId }, e);
          setActionError({ id: createdId, saved: true, message: "Keep은 등록됐지만 목록을 새로 받지 못했습니다. 목록을 다시 조회하세요." });
          notices.push("목록을 새로 받지 못했습니다. 시트를 닫고 목록 다시 조회를 누르세요.");
        }
      }
      console.info("[KeepHomeScreen] quick add saved", { id: createdId, important: input.important });
      const notice = notices.length ? notices.join(" ") : null;
      // 연속 입력 없음: 등록되면(후속 단계가 실패해도) 시트를 닫고 목록에서 짧게 알린다.
      if (mountedRef.current) {
        setQuickAddOpen(false);
        reloadTagMap();
        notifyBrief(notice ? `Keep을 등록했습니다. ${notice}` : "Keep을 등록했습니다.");
      }
      return { ok: true, id: createdId, notice };
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSavingId(null);
    }
  }
  async function checkQuickAddList(): Promise<boolean> {
    if (!quickAddUncertainRef.current || savingRef.current) return false;
    savingRef.current = true;
    try {
      await reloadKeepListOnly();
      if (!mountedRef.current) return false;
      quickAddUncertainRef.current = false;
      setQuickAddUncertain(false);
      return true;
    } catch {
      return false;
    } finally {
      savingRef.current = false;
    }
  }
 /** 상태 메뉴를 열기 전 이전 액션 오류를 초기화한다. */
 function clearActionError(): void { setActionError(null); }
 return { clearActionError, list, projects, projectError, projectsKnown, serverTags, serverPrefixes, loading, refreshing, setRefreshing, error, loadedAt, tagMap, reloadTagMap, savingId, actionError, savingRef, awaitingListRef, load, changeLifecycle, changeState, retryActionRefresh, submitQuickAdd, quickAddUncertain, checkQuickAddList };
}
