import * as DocumentPicker from "expo-document-picker";
import { Directory, File, FileMode, Paths, UploadType } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";
import { API_BASE_URL, getApiGeneration } from "../config/env";
import { getAccessToken } from "../auth/accessToken";
import { refreshAccessToken } from "./authApi";
import { ApiError, ApiServerChangedError, getAuthenticatedHeaders, handleUnauthorizedResponse, registerRequestCancellation, request } from "./client";
import type { AjaxResponse } from "../types/auth";

export interface PersonalFile { name: string; size: number; modifiedAt: string }
export interface PersonalFilesListing { folder: string; maxRequestBytes: number; files: PersonalFile[] }
export interface FileTransferContext {
  signal: AbortSignal;
  /** 화면·로그인 사용자의 소유권은 화면 컨트롤러가 판단한다. */
  isCurrent: () => boolean;
  onProgress: (bytes: number, total: number, phase: "upload" | "download" | "export") => void;
}
export class FileTransferCancelledError extends Error {
  constructor() { super("파일 전송이 취소됐습니다."); this.name = "FileTransferCancelledError"; }
}
/** 파일 경로를 포함할 수 있는 네이티브 예외와 표시 가능한 안내를 구분한다. */
class PersonalFileError extends Error {}

/** 서버가 확정한 사용자 폴더와 요청 한도를 조회한다. */
export async function getPersonalFiles(signal?: AbortSignal): Promise<PersonalFilesListing> {
  const result = await request<AjaxResponse<PersonalFilesListing>>("/api/my/files", { signal });
  const listing = result.rsltObj;
  if (!result.rslt || !listing || !Array.isArray(listing.files) || !(listing.maxRequestBytes > 0)) {
    throw new ApiError("개인 보관함 목록을 확인하지 못했습니다.", 200);
  }
  return listing;
}

/** 임시 경로 구성에는 단일 파일명만 허용한다. 최종 업로드 이름 규칙은 서버가 검증한다. */
function checkName(name: string): void {
  if (!name || name === "." || name === ".." || /[\/\\:\x00-\x1f\x7f]/.test(name)) {
    throw new PersonalFileError("파일 이름을 확인해 주세요.");
  }
}
function removeOwned(item?: File | Directory): void {
  if (!item) return;
  try { if (item.exists) item.delete(); }
  catch { console.warn("[PersonalFiles] temporary file cleanup failed"); }
}
function pickerCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ERR_PICKER_CANCELLED";
}

/** 파일 전송의 취소·서버/계정 경계·15분 제한을 소유하며 자동 재전송하지 않는다. */
function transferScope(context: FileTransferContext) {
  const generation = getApiGeneration();
  const baseUrl = API_BASE_URL;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const unregister = registerRequestCancellation(cancel);
  context.signal.addEventListener("abort", cancel, { once: true });
  if (context.signal.aborted) cancel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const check = () => {
    if (generation !== getApiGeneration()) throw new ApiServerChangedError();
    if (timedOut) throw new Error("전송 시간이 15분을 초과했습니다. 목록을 확인한 뒤 다시 시도하세요.");
    if (controller.signal.aborted || !context.isCurrent()) throw new FileTransferCancelledError();
  };
  return {
    baseUrl, signal: controller.signal, check,
    startDeadline() { timer = setTimeout(() => { timedOut = true; cancel(); }, 15 * 60 * 1000); },
    async headers() {
      check();
      if (!getAccessToken()) await refreshAccessToken(controller.signal);
      check();
      if (!getAccessToken()) throw new PersonalFileError("파일 전송 인증을 확인하지 못했습니다. 다시 로그인해 주세요.");
      return { ...getAuthenticatedHeaders(), "X-Requested-With": "XMLHttpRequest" };
    },
    finish() { unregister(); clearTimeout(timer); context.signal.removeEventListener("abort", cancel); controller.abort(); }
  };
}
type TransferScope = ReturnType<typeof transferScope>;

/** HTTP 상태와 업무 성공을 함께 검사하고, 유효한 현재 요청의 401만 전역 처리한다. */
function checkResult(status: number, body: unknown, scope: TransferScope): void {
  scope.check();
  if (status === 401) handleUnauthorizedResponse();
  const result = body && typeof body === "object" ? body as { rslt?: boolean; message?: string } : null;
  if (status < 200 || status >= 300 || result?.rslt === false) {
    console.info("[PersonalFiles] request rejected", { status });
    throw new ApiError(typeof result?.message === "string" ? result.message : `파일 요청을 처리하지 못했습니다. (${status})`, status, body);
  }
}
function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/** 시스템 선택기의 앱 캐시 사본만 사용해 원본 이름으로 multipart 업로드한다. */
export async function uploadPersonalFile(maxRequestBytes: number, context: FileTransferContext): Promise<boolean> {
  const scope = transferScope(context);
  let picked: File | undefined;
  let directory: Directory | undefined;
  let task: ReturnType<File["createUploadTask"]> | undefined;
  try {
    scope.check();
    const selection = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (selection.canceled) return false;
    const asset = selection.assets[0];
    // copyToCacheDirectory의 보장 경계를 확인한다. 사용자가 고른 원본은 이동·삭제하지 않는다.
    if (!asset || !asset.uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/")) {
      throw new PersonalFileError("선택한 파일의 임시 사본을 준비하지 못했습니다.");
    }
    picked = new File(asset.uri);
    scope.check();
    checkName(asset.name);
    if (!(maxRequestBytes > 0) || picked.size >= maxRequestBytes) throw new PersonalFileError("서버의 업로드 용량 제한을 초과합니다.");
    directory = new Directory(Paths.cache, `personal-files-${randomUUID()}`);
    directory.create();
    const file = new File(directory, asset.name);
    await picked.move(file);
    scope.check();
    const headers = await scope.headers();
    scope.startDeadline();
    task = file.createUploadTask(new URL("/api/my/files", scope.baseUrl).toString(), {
      httpMethod: "POST", uploadType: UploadType.MULTIPART, fieldName: "file",
      mimeType: asset.mimeType ?? "application/octet-stream", headers, signal: scope.signal, sessionType: "foreground",
      onProgress: ({ bytesSent, totalBytes }) => { if (context.isCurrent() && !scope.signal.aborted) context.onProgress(bytesSent, totalBytes, "upload"); }
    });
    const result = await task.uploadAsync();
    scope.check();
    const unconfirmed = "업로드 결과를 확인하지 못했습니다. 새로고침한 목록에서 등록 여부를 확인하세요.";
    if (result.status === 502 || result.status === 504) {
      console.info("[PersonalFiles] upload outcome unconfirmed", { status: result.status });
      throw new PersonalFileError(unconfirmed);
    }
    const body = parseJson(result.body);
    checkResult(result.status, body, scope);
    if (!(body && typeof body === "object" && "rslt" in body && body.rslt === true)) {
      throw new PersonalFileError(unconfirmed);
    }
    return true;
  } catch (error) {
    scope.check();
    if (error instanceof ApiError || error instanceof PersonalFileError) throw error;
    throw new Error("업로드를 완료하지 못했습니다. 서버에 등록됐을 수 있으므로 목록을 확인하세요.");
  } finally {
    try { task?.release(); } catch { console.warn("[PersonalFiles] upload task release failed"); }
    removeOwned(picked);
    removeOwned(directory);
    scope.finish();
  }
}

/** 인증 응답을 검사한 뒤 바이트 스트림을 앱 임시 파일에 수신한다. */
async function receive(file: File, response: Awaited<ReturnType<typeof expoFetch>>, scope: TransferScope, context: FileTransferContext): Promise<void> {
  if (!(response.headers.get("content-type") ?? "").includes("application/octet-stream")
    || !(response.headers.get("content-disposition") ?? "").toLowerCase().startsWith("attachment") || !response.body) {
    throw new Error("다운로드 파일 응답을 확인하지 못했습니다.");
  }
  const length = response.headers.get("content-length");
  const expected = length !== null && /^\d+$/.test(length) ? Number(length) : -1;
  const reader = response.body.getReader();
  let handle: ReturnType<File["open"]> | undefined;
  let received = 0;
  try {
    handle = file.open(FileMode.WriteOnly);
    for (;;) {
      const chunk = await reader.read();
      scope.check();
      if (chunk.done) break;
      handle.writeBytes(chunk.value);
      received += chunk.value.byteLength;
      if (expected >= 0 && received > expected) throw new Error("파일 수신 길이를 확인하지 못했습니다.");
      context.onProgress(received, expected, "download");
    }
    if (expected >= 0 && received !== expected) throw new Error("파일 전송이 중간에 종료됐습니다.");
  } finally {
    try { handle?.close(); }
    finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
}

/** 완료된 파일을 시스템 선택 폴더에 내보낸다. 생성한 파일만 쓰고 실패·취소 시 제거한다. */
async function exportFile(file: File, destination: Directory, name: string, scope: TransferScope, context: FileTransferContext): Promise<void> {
  scope.check();
  const existing = new Set(destination.list().map((item) => item.uri));
  const output = destination.createFile(name, "application/octet-stream");
  // 일부 로컬 파일 제공자는 기존 파일 객체를 반환하므로 쓰기 전에 URI 소유권을 확인한다.
  if (existing.has(output.uri)) throw new PersonalFileError("선택 폴더에 같은 이름의 파일이 있습니다.");
  let completed = false;
  try {
    const input = file.open(FileMode.ReadOnly);
    try {
      const target = output.open(FileMode.WriteOnly);
      try {
        let written = 0;
        const size = file.size;
        for (;;) {
          scope.check();
          const bytes = input.readBytes(64 * 1024);
          if (!bytes.length) break;
          target.writeBytes(bytes);
          written += bytes.length;
          context.onProgress(written, size, "export");
          // 동기 네이티브 핸들 사이에서 취소·서버 전환 이벤트를 처리한다.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        if (written !== size) throw new Error("저장된 파일의 길이를 확인하지 못했습니다.");
      } finally { target.close(); }
    } finally { input.close(); }
    scope.check();
    completed = true;
  } finally { if (!completed) removeOwned(output); }
}

/** 토큰 없는 파일명 URL과 명시적 인증을 사용하고 완성된 파일만 선택 폴더로 내보낸다. */
export async function downloadPersonalFile(info: PersonalFile, context: FileTransferContext): Promise<boolean> {
  const scope = transferScope(context);
  let directory: Directory | undefined;
  try {
    checkName(info.name);
    scope.check();
    let destination: Directory;
    try { destination = await Directory.pickDirectoryAsync(); }
    catch (error) { if (pickerCancelled(error)) return false; throw error; }
    scope.check();
    const headers = await scope.headers();
    directory = new Directory(Paths.cache, `personal-files-${randomUUID()}`);
    directory.create();
    const file = new File(directory, info.name);
    file.create();
    scope.startDeadline();
    const url = new URL("/api/my/files/download", scope.baseUrl);
    url.searchParams.set("name", info.name);
    const response = await expoFetch(url.toString(), { headers, signal: scope.signal, credentials: "include", redirect: "error" });
    scope.check();
    if (!response.ok) {
      const body = (response.headers.get("content-type") ?? "").includes("application/json") ? parseJson(await response.text()) : null;
      checkResult(response.status, body, scope);
    }
    await receive(file, response, scope, context);
    scope.check();
    await exportFile(file, destination, info.name, scope, context);
    return true;
  } catch (error) {
    scope.check();
    if (error instanceof ApiError || error instanceof PersonalFileError) throw error;
    throw new PersonalFileError("다운로드를 완료하지 못했습니다. 저장 폴더의 권한·남은 공간과 서버 연결을 확인하세요.");
  } finally {
    removeOwned(directory);
    scope.finish();
  }
}
