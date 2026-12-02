import { request } from "./client";
import type { AjaxResponse, AuthUser } from "../types/auth";

// ─── 인증 ─────────────────────────────────────────────

/**
 * 현재 인증 사용자 정보 조회 (JWT 쿠키 기반).
 * 앱 시작 시 로그인 전 상태 확인용이므로 401(비로그인)은 정상 흐름 — 오류 토스트를 띄우지 않는다.
 */
export function getAuthInfo() {
  return request<AjaxResponse<AuthUser>>("/api/auth/get-auth-info", {
    expectedErrorStatuses: [401]
  });
}

/** 로그인 — POST /api/auth/login (응답 Authorization 헤더에 access JWT) */
export function login(username: string, password: string) {
  return request<AjaxResponse<AuthUser>>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
    captureAccessToken: true
  });
}

/** access JWT 재발급 — POST /api/auth/refresh (쿠키 refresh 기반, WebSocket·네이티브 파일 전송 인증용) */
export function refreshAccessToken(signal?: AbortSignal) {
  return request<AjaxResponse>("/api/auth/refresh", {
    method: "POST",
    body: JSON.stringify({}),
    signal,
    captureAccessToken: true
  });
}

/** 로그아웃 — POST /api/auth/logout-json */
export function logout() {
  return request<AjaxResponse>("/api/auth/logout-json", {
    method: "POST",
    body: JSON.stringify({})
  });
}

