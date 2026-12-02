import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { getApiGeneration } from "../config/env";
import { isUnauthorizedError } from "../api/client";
import { getKeepList, getKeepProjects } from "../api/keepApi";
import { deleteProject, getProjectDetail, getProjectPrefixOptions, reorderProjects, saveProject, setProjectLifecycle } from "../api/projectApi";
import { keepProjectLifecycleKeyOf, keepProjectTitle, type KeepPrefixOption, type KeepProject } from "../types/prospectiveKeep";
import { projectFormData, projectMoveOrder, type ProjectInput, type ProjectLifecycle } from "../utils/projectManage";

export interface ProjectDraft extends ProjectInput { original: KeepProject | null }
type Confirm = (options: { action: "modify" | "delete"; title: string; message: string }) => Promise<boolean>;
const messageOf = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

/** 관리 화면의 조회·임시 입력·확인·쓰기가 같은 잠금과 화면 방문 수명을 공유한다. */
export function useProjectManage() {
  const [projects, setProjects] = useState<KeepProject[]>([]);
  const [prefixes, setPrefixes] = useState<KeepPrefixOption[]>([]);
  const [keepCounts, setKeepCounts] = useState<Record<number, number>>({});
  const [countsKnown, setCountsKnown] = useState(false);
  const [prefixError, setPrefixError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [listKnown, setListKnown] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [needsReview, setNeedsReview] = useState(false);
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const active = useRef(false);
  const visit = useRef(0);
  const sequence = useRef(0);
  const generation = useRef(getApiGeneration());
  const busyRef = useRef(false);
  const reviewRef = useRef(false);
  const knownRef = useRef(false);
  const projectsRef = useRef<KeepProject[]>([]);
  const prefixesRef = useRef<KeepPrefixOption[]>([]);
  const prefixFailedRef = useRef(false);
  const draftRef = useRef<ProjectDraft | null>(null);

  /** 각 작업은 현재 방문·서버에만 상태를 적용하며 이전 응답은 폐기한다. */
  function currentVisit() {
    const token = visit.current;
    return () => active.current && visit.current === token && generation.current === getApiGeneration();
  }
  function updateDraft(value: ProjectDraft | null) { draftRef.current = value; setDraft(value); }
  function requireReview(value: boolean) { reviewRef.current = value; setNeedsReview(value); }
  function canWrite() { return active.current && !busyRef.current && !reviewRef.current && knownRef.current && generation.current === getApiGeneration(); }

  /** 목록·말머리·연결 건수는 같은 조회 순번으로 확인하며 보조 실패를 정상 빈 값으로 바꾸지 않는다. */
  async function readSnapshot(valid: () => boolean, includePrefixes: boolean): Promise<boolean> {
    const seq = ++sequence.current;
    const [projectResult, keepResult, prefixResult] = await Promise.allSettled([
      getKeepProjects(), getKeepList(), includePrefixes ? getProjectPrefixOptions() : Promise.resolve(null)
    ]);
    if (!valid() || seq !== sequence.current) return false;
    const known = projectResult.status === "fulfilled";
    knownRef.current = known;
    setListKnown(known);
    if (known) {
      projectsRef.current = projectResult.value;
      setProjects(projectResult.value);
      setReadError(null);
    } else if (!isUnauthorizedError(projectResult.reason)) {
      setReadError(messageOf(projectResult.reason, "프로젝트 목록을 불러오지 못했습니다."));
      console.warn("[ProjectManage] list failed");
    }
    setCountsKnown(keepResult.status === "fulfilled");
    if (keepResult.status === "fulfilled") {
      const counts: Record<number, number> = {};
      for (const keep of keepResult.value) if (keep.projectId != null) counts[keep.projectId] = (counts[keep.projectId] ?? 0) + 1;
      setKeepCounts(counts);
    }
    if (includePrefixes) {
      prefixFailedRef.current = prefixResult.status === "rejected";
      setPrefixError(prefixFailedRef.current);
      if (prefixResult.status === "fulfilled" && prefixResult.value !== null) {
        prefixesRef.current = prefixResult.value;
        setPrefixes(prefixResult.value);
      }
    }
    return known;
  }

  /** 확인 재시도는 GET만 실행하고 열린 폼·필터는 보존한다. */
  async function reload() {
    if (busyRef.current || !active.current) return;
    busyRef.current = true; setBusy(true);
    const valid = currentVisit();
    try {
      if (await readSnapshot(valid, true) && valid()) { requireReview(false); setMessage(null); }
    } finally {
      if (valid()) { busyRef.current = false; setBusy(false); setLoading(false); }
    }
  }

  useFocusEffect(useCallback(() => {
    active.current = true;
    ++visit.current;
    generation.current = getApiGeneration();
    busyRef.current = false;
    void reload();
    return () => { active.current = false; ++visit.current; ++sequence.current; };
  }, []));

  /** 성공한 쓰기와 후속 조회의 실패를 구분하고, 응답 없는 쓰기는 목록 확인까지 잠근다. */
  async function perform(operation: () => Promise<void>, prepare?: (valid: () => boolean) => Promise<boolean>): Promise<boolean> {
    if (!canWrite()) return false;
    busyRef.current = true; setBusy(true); setMessage(null);
    ++sequence.current;
    const valid = currentVisit();
    let started = false;
    try {
      if (prepare && !await prepare(valid)) return false;
      if (!valid()) return false;
      started = true;
      await operation();
      if (!valid()) return false;
      requireReview(true);
      const refreshed = await readSnapshot(valid, false);
      if (!valid()) return true;
      requireReview(!refreshed);
      setMessage(refreshed ? "변경 내용을 반영했습니다." : "변경은 저장됐지만 목록을 새로 받지 못했습니다. 목록을 다시 조회하세요.");
      console.info("[ProjectManage] write completed", { refreshed });
      return true;
    } catch (error) {
      if (!valid() || isUnauthorizedError(error)) return false;
      const status = (error as { status?: number } | null)?.status;
      const gatewayUncertain = started && (status === 502 || status === 504);
      const uncertain = gatewayUncertain || (started && (status == null || status === 0));
      if (uncertain) requireReview(true);
      const detail = gatewayUncertain ? "프로젝트 변경 결과를 확인하지 못했습니다." : messageOf(error, "프로젝트를 변경하지 못했습니다.");
      setMessage(detail + (uncertain ? " 처리됐을 수 있으므로 목록을 확인한 뒤 다시 시도하세요." : ""));
      console.warn("[ProjectManage] action failed", { started, uncertain });
      return false;
    } finally {
      if (valid()) { busyRef.current = false; setBusy(false); }
    }
  }

  function beginNew() {
    if (!canWrite() || draftRef.current) return;
    setMessage(null);
    updateDraft({ title: "", description: "", prefixId: null, original: null });
  }

  /** 수정은 목록의 축약값 대신 최신 상세로 시작한다. 늦은 응답은 다른 방문의 입력을 만들지 않는다. */
  async function beginEdit(project: KeepProject) {
    if (!canWrite() || draftRef.current) return;
    busyRef.current = true; setBusy(true); setMessage(null);
    const valid = currentVisit();
    try {
      const fresh = await getProjectDetail(project.id);
      if (valid()) updateDraft({ id: fresh.id, title: fresh.title ?? "", description: fresh.description ?? "",
        prefixId: fresh.prefixId ?? fresh.prefix?.id ?? null, original: fresh });
    } catch (error) {
      if (valid() && !isUnauthorizedError(error)) setMessage(messageOf(error, "프로젝트 상세를 불러오지 못했습니다."));
    } finally {
      if (valid()) { busyRef.current = false; setBusy(false); }
    }
  }

  function changeDraft(patch: Partial<Pick<ProjectInput, "title" | "description" | "prefixId">>) {
    if (draftRef.current && !busyRef.current) updateDraft({ ...draftRef.current, ...patch });
  }
  function cancelDraft() { if (!busyRef.current) updateDraft(null); }

  /** 이름·말머리 검증 뒤 기존 공통 수정 확인을 거쳐 현재 스냅샷만 한 번 저장한다. */
  async function submit(confirm: Confirm) {
    const input = draftRef.current;
    if (!input || !canWrite()) return;
    const valid = currentVisit();
    try {
      if (input.id != null && !projectsRef.current.some((project) => project.id === input.id)) {
        throw new Error("편집하던 프로젝트가 현재 목록에 없습니다. 목록을 확인하세요.");
      }
      projectFormData(input);
      if (prefixFailedRef.current) throw new Error("말머리 목록을 다시 조회한 뒤 저장하세요.");
      const originalPrefixId = input.original?.prefixId ?? input.original?.prefix?.id ?? null;
      if (input.prefixId != null && input.prefixId !== originalPrefixId && !prefixesRef.current.some((p) => p.id === input.prefixId)) {
        throw new Error("선택한 말머리를 확인하지 못했습니다. 목록을 다시 조회하세요.");
      }
    } catch (error) { setMessage(messageOf(error, "입력 내용을 확인하세요.")); return; }
    const saved = await perform(() => saveProject(input), input.id == null ? undefined : async () => confirm({
      action: "modify", title: "프로젝트 수정", message: "프로젝트 변경 내용을 저장할까요?"
    }));
    if (saved && valid() && draftRef.current === input) updateDraft(null);
  }

  /** 삭제 직전 전 범위 Keep을 확인한다. 건수 조회가 실패하면 확인창과 DELETE 모두 실행하지 않는다. */
  async function remove(project: KeepProject, confirm: Confirm) {
    if (draftRef.current) return;
    await perform(() => deleteProject(project.id), async (valid) => {
      const [fresh, keeps] = await Promise.all([getProjectDetail(project.id), getKeepList()]);
      if (!valid()) return false;
      const count = keeps.filter((keep) => keep.projectId === project.id).length;
      return confirm({ action: "delete", title: "프로젝트 삭제",
        message: `'${keepProjectTitle(fresh)}'을(를) 삭제할까요?\n연결된 Keep ${count}건은 삭제되지 않고 프로젝트 미지정으로 남습니다.\n삭제한 프로젝트는 되돌릴 수 없습니다.` });
    });
  }

  async function changeLifecycle(project: KeepProject, key: ProjectLifecycle) {
    if (draftRef.current || key === keepProjectLifecycleKeyOf(project)) return;
    await perform(() => setProjectLifecycle(project.id, key));
  }

  /** 필터된 목록과 편집 중인 행에서는 순서 변경을 요청하지 않는다. */
  async function move(project: KeepProject, delta: -1 | 1, filtersActive: boolean) {
    if (filtersActive || draftRef.current) return;
    const ids = projectMoveOrder(projectsRef.current, project.id, delta);
    if (ids) await perform(() => reorderProjects(ids));
  }

  const original = draft?.original;
  const dirty = draft !== null && (draft.title !== (original?.title ?? "") || (draft.description ?? "") !== (original?.description ?? "")
    || draft.prefixId !== (original?.prefixId ?? original?.prefix?.id ?? null));
  return { projects, prefixes, prefixError, keepCounts, countsKnown, loading, busy, busyRef, listKnown, readError, message,
    needsReview, draft, dirty, reload, beginNew, beginEdit, changeDraft, cancelDraft, submit, remove, changeLifecycle, move };
}
