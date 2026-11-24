/**
 * swal.ts
 * SweetAlert2 공통 래퍼. 레거시 cF.ui.swalOrConfirm / Swal.fire 패턴을 Vue SPA 에서 통일 적용.
 */
import axios, { type AxiosResponse } from "axios";
import Swal from "sweetalert2/dist/sweetalert2.js";
import type { SweetAlertOptions, SweetAlertResult } from "sweetalert2";
import { isAuthExpiredError } from "@/shared/utils/authError";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { SWAL_Z } from "@/shared/utils/overlayZIndex";
import { createConfirmationCountdown, type SwalConfirmOptions } from "../../../../frontend-shared/confirmationCountdown";
export type { SwalConfirmOptions } from "../../../../frontend-shared/confirmationCountdown";

/** Ajax 오류 응답 본문의 message 필드 추출 */
export function getAjaxResponseMessage(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const data = error.response?.data;
  if (data && typeof data === "object" && "message" in data) {
    const message = (data as { message?: unknown }).message;
    /* 해석되지 않은 검증 placeholder(예: "{msg.journal.day.date.format}")는 사용자에게 노출하지 않고 fallback 문구를 쓴다. */
    if (typeof message === "string" && message.length > 0 && !/^\{[\w.-]+\}$/.test(message.trim())) return message;
  }
  return undefined;
}

/** 검증 실패(HTTP 400) 응답의 필드 오류 항목. 서버 BaseExceptionHandler 가 rsltList 로 내려준다. */
export interface AjaxFieldError {
  field: string;
  message?: string;
}

/** Ajax 오류 응답 본문의 rsltList 에서 필드 오류({ field, message }) 목록 추출. 없으면 빈 배열. */
export function getAjaxFieldErrors(error: unknown): AjaxFieldError[] {
  if (!axios.isAxiosError(error)) return [];
  const list = (error.response?.data as { rsltList?: unknown } | undefined)?.rsltList;
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is AjaxFieldError =>
    !!item && typeof item === "object" && typeof (item as { field?: unknown }).field === "string");
}

/** AUTH_EXPIRED 는 전역 인터셉터에서 이미 안내하므로 재표시하지 않는다. */
function isSuppressedText(text: string | undefined): boolean {
  return text === "AUTH_EXPIRED";
}

/**
 * SweetAlert2 단일 진입점. 레거시 Swal.fire({ ... }) 와 동일하게 옵션·콜백을 주입한다.
 * <p>
 * 모달이 열린 상태에서도 확인창이 최상단이 되도록 컨테이너 z-index 를
 * {@link SWAL_Z} 로 강제한다(CSS 경합·중첩 모달 스택 대비).
 * </p>
 */
export async function swalFire(options: SweetAlertOptions): Promise<SweetAlertResult> {
  if (isSuppressedText(options.text)) {
    return { isConfirmed: false, isDenied: false, isDismissed: true };
  }
  const userDidOpen = options.didOpen;
  return Swal.fire({
    ...options,
    didOpen: (popup) => {
      const container = Swal.getContainer();
      if (container) {
        container.style.setProperty("z-index", String(SWAL_Z), "important");
      }
      if (typeof userDidOpen === "function") {
        userDidOpen(popup);
      }
    },
  });
}

/** Ajax {@code rslt} 응답 후속 알림. message 가 있으면 우선하고, 없으면 fallback 을 쓴다. */
export type SwalAjaxResultOptions = {
  rslt: boolean;
  message?: string | null;
  successFallback?: string;
  failureFallback?: string;
  /** 실패 응답의 코드·HTTP 상태·추적 ID. 성공 알림에는 사용하지 않는다. */
  response?: Pick<AxiosResponse, "data" | "status" | "headers">;
};

/**
 * Ajax {@code rslt} 기반 결과 알림.
 * {@code rslt === true} → success 아이콘, false → error 아이콘.
 */
export async function swalAjaxResult(options: SwalAjaxResultOptions): Promise<void> {
  const { rslt, message, successFallback, failureFallback } = options;
  const resolvedMessage =
    message && message.length > 0 ? message : (rslt ? successFallback : failureFallback) ?? "";
  if (!resolvedMessage || isSuppressedText(resolvedMessage)) return;
  if (!rslt && options.response) {
    await showRequestError(resolvedMessage, responseDiagnostics(options.response));
    return;
  }
  await swalFire({ text: resolvedMessage, icon: rslt ? "success" : "error" });
}

/**
 * 확인 다이얼로그. 사용자가 확인하면 true 반환.
 * 레거시 cF.ui.swalOrConfirm 의 confirm 분기와 동일.
 * 수정·삭제는 버튼의 3·2·1 표시가 끝난 뒤 확인할 수 있고, 취소는 즉시 가능하다.
 */
export async function swalConfirm(text: string, options: SwalConfirmOptions = {}): Promise<boolean> {
  const countdown = options.action ? createConfirmationCountdown(() => Swal.getConfirmButton()) : undefined;
  try {
    const result = await swalFire({ text, showCancelButton: true, ...countdown?.hooks });
    return result.isConfirmed === true;
  } finally {
    countdown?.cleanup();
  }
}

/**
 * 중립 알림 다이얼로그(아이콘 없음).
 * 검증 안내 등 성공/실패가 아닌 단순 안내에 사용한다.
 */
export async function swalAlert(text: string): Promise<void> {
  if (isSuppressedText(text)) return;
  await swalFire({ text });
}

/**
 * 요청 실패 알림. 인증 만료는 전역 인터셉터에서 이미 안내하므로 일반 오류로 다시 띄우지 않는다.
 */
export async function swalRequestError(error: unknown, text?: string, detail?: string): Promise<void> {
  if (isAuthExpiredError(error)) return;
  console.error("[swalRequestError] API request failed", error);
  const diagnostics = requestDiagnostics(error);
  const fallbackKey = diagnostics.errorCode === "CLIENT_TIMEOUT" ? "error.request-timeout"
    : diagnostics.errorCode === "CLIENT_NETWORK_ERROR" ? "error.request-network" : "common.error.processing";
  const fallbackText = text ?? useLocaleStore().t(fallbackKey);
  const message = getAjaxResponseMessage(error) ?? fallbackText;
  /* detail: 화면별 부가 설명(예: 검증 실패 필드 라벨). 서버 메시지 뒤에 덧붙인다. */
  await showRequestError(detail ? `${message} ${detail}` : message, diagnostics);
}

/** 서버 오류 조건과 이번 요청의 식별자. 요청 원문과 URL은 진단 정보에 넣지 않는다. */
interface ErrorDiagnostics {
  errorCode: string;
  httpStatus?: number;
  traceId?: string;
}

/** 식별자는 문자열일 때만 표시한다. 응답 객체를 문자열로 변환해 내부 정보를 노출하지 않는다. */
function identifier(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

/** 실제 HTTP 상태와 서버 코드·추적 ID를 읽는다. 코드 없는 HTTP 응답은 원인을 추정하지 않는다. */
function responseDiagnostics(response: Pick<AxiosResponse, "data" | "status" | "headers">): ErrorDiagnostics {
  const data = response.data && typeof response.data === "object" ? response.data : {};
  return {
    errorCode: identifier(data.errorCode) ?? "HTTP_ERROR",
    httpStatus: response.status,
    traceId: identifier(response.headers?.["x-trace-id"] ?? response.headers?.["X-Trace-Id"]) ?? identifier(data.traceId),
  };
}

/** 응답이 없을 때만 클라이언트 전송 오류를 분류한다. 서버 장애 여부나 요청 반영 여부를 추정하지 않는다. */
function requestDiagnostics(error: unknown): ErrorDiagnostics {
  if (axios.isAxiosError(error)) {
    if (error.response) return responseDiagnostics(error.response);
    if (error.code === "ERR_CANCELED") return { errorCode: "CLIENT_REQUEST_FAILED" };
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") return { errorCode: "CLIENT_TIMEOUT" };
    if (error.code === "ERR_NETWORK" || error.request) return { errorCode: "CLIENT_NETWORK_ERROR" };
  }
  return { errorCode: "CLIENT_REQUEST_FAILED" };
}

/**
 * 안전한 메시지와 진단 식별자를 같은 오류창에 표시한다.
 * 동적 문자열은 textContent로만 삽입하고, 복사는 코드·실제 HTTP 상태·추적 ID만 담는다.
 */
async function showRequestError(message: string, diagnostics: ErrorDiagnostics): Promise<void> {
  if (isSuppressedText(message)) return;
  const { t } = useLocaleStore();
  const content = document.createElement("div");
  const paragraph = document.createElement("p");
  paragraph.className = "mb-4";
  paragraph.textContent = message;
  content.appendChild(paragraph);
  const rows = document.createElement("dl");
  rows.className = "row g-0 text-start fs-7 mb-0";
  const fields = [
    [t("error.code"), diagnostics.errorCode],
    [t("error.http-status"), diagnostics.httpStatus == null ? t("error.no-response") : String(diagnostics.httpStatus)],
  ];
  if (diagnostics.traceId) fields.push([t("error.trace-id"), diagnostics.traceId]);
  for (const [label, value] of fields) {
    const term = document.createElement("dt");
    term.className = "col-5"; term.textContent = label;
    const description = document.createElement("dd");
    description.className = "col-7 text-break"; description.textContent = value;
    rows.append(term, description);
  }
  content.appendChild(rows);
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "btn btn-sm btn-light-primary mt-3";
  copyButton.textContent = t("error.copy-details");
  copyButton.setAttribute("aria-live", "polite");
  copyButton.addEventListener("click", async () => {
    const lines = [
      `errorCode: ${diagnostics.errorCode}`,
      `httpStatus: ${diagnostics.httpStatus ?? "NO_RESPONSE"}`,
    ];
    if (diagnostics.traceId) lines.push(`traceId: ${diagnostics.traceId}`);
    copyButton.disabled = true;
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      copyButton.textContent = t("error.copy-success");
    } catch {
      copyButton.textContent = t("error.copy-failure");
    } finally {
      copyButton.disabled = false;
    }
  });
  content.appendChild(copyButton);
  await swalFire({ icon: "error", html: content });
}
