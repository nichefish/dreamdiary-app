import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { getApiGeneration } from "../config/env";
import { ApiServerChangedError, isUnauthorizedError } from "../api/client";
import { downloadPersonalFile, FileTransferCancelledError, getPersonalFiles, uploadPersonalFile, type FileTransferContext, type PersonalFile, type PersonalFilesListing } from "../api/personalFilesApi";

interface Operation { controller: AbortController; owner: string; generation: number }
interface Progress { bytes: number; total: number; phase: "upload" | "download" | "export" }

/** 목록·단일 전송 잠금과 화면/계정 소유권을 함께 관리한다. 업로드를 자동 재시도하지 않는다. */
export function usePersonalFiles(owner: string | undefined) {
  const [listing, setListing] = useState<PersonalFilesListing | null>(null);
  const [busy, setBusy] = useState<"list" | "upload" | "download" | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);
  const operation = useRef<Operation | null>(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const generation = getApiGeneration();

  const current = (op: Operation) => active.current && operation.current === op
    && op.owner === ownerRef.current && op.generation === getApiGeneration();
  function cancel() { operation.current?.controller.abort(); }

  async function run(kind: "list" | "upload" | "download", file?: PersonalFile) {
    if (!active.current || !owner || operation.current) return;
    if (kind === "upload" && !listing) return;
    const op: Operation = { controller: new AbortController(), owner, generation: getApiGeneration() };
    operation.current = op;
    setBusy(kind); setProgress(null); setError(""); setMessage("");
    const context: FileTransferContext = {
      signal: op.controller.signal, isCurrent: () => current(op),
      onProgress: (bytes, total, phase) => { if (current(op)) setProgress({ bytes, total, phase }); }
    };
    try {
      if (kind === "list") {
        const result = await getPersonalFiles(op.controller.signal);
        if (current(op) && !op.controller.signal.aborted) setListing(result);
      } else {
        const completed = kind === "upload"
          ? await uploadPersonalFile(listing!.maxRequestBytes, context)
          : await downloadPersonalFile(file!, context);
        if (!current(op) || op.controller.signal.aborted || !completed) return;
        setMessage(kind === "upload" ? "파일을 업로드했습니다." : "선택한 폴더에 파일을 저장했습니다.");
        if (kind === "upload") {
          // 쓰기 완료와 재조회 실패를 구분한다. 실패 후 버튼은 GET만 다시 수행한다.
          try {
            const result = await getPersonalFiles(op.controller.signal);
            if (current(op) && !op.controller.signal.aborted) setListing(result);
          } catch (e) {
            if (current(op) && !op.controller.signal.aborted && !isUnauthorizedError(e)) {
              setError("업로드는 완료됐지만 목록을 갱신하지 못했습니다. 새로고침해 주세요.");
            }
          }
        }
      }
    } catch (e) {
      if (!current(op) || isUnauthorizedError(e) || e instanceof ApiServerChangedError) return;
      if (op.controller.signal.aborted || e instanceof FileTransferCancelledError) {
        setMessage(kind === "upload" ? "업로드를 중단했습니다. 서버에 등록됐을 수 있으므로 목록을 확인하세요." : "파일 전송을 취소했습니다.");
      } else {
        console.warn("[PersonalFiles] operation failed", { operation: kind });
        setError(e instanceof Error ? e.message : "개인 보관함 요청을 완료하지 못했습니다.");
      }
    } finally {
      if (current(op)) { setBusy(null); setProgress(null); }
      if (operation.current === op) operation.current = null;
    }
  }
  const runRef = useRef(run);
  runRef.current = run;
  useFocusEffect(useCallback(() => {
    active.current = true;
    setListing(null); setError(""); setMessage(""); setBusy(null); setProgress(null);
    void runRef.current("list");
    return () => {
      active.current = false;
      operation.current?.controller.abort();
      operation.current = null;
    };
  }, [owner, generation]));
  return { listing, busy, progress, message, error, cancel,
    refresh: () => run("list"), upload: () => run("upload"), download: (file: PersonalFile) => run("download", file) };
}
