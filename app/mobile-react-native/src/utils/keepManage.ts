import type { KeepItem } from "../types/prospectiveKeep";

/**
 * Keep 삭제 규칙 (모바일 2-4). 요청은 `deleteKeep`, 화면 잠금은 각 화면이 맡는다.
 * Project 변경은 통합 화면의 전체 수정 POST(`modifyKeep`)로 저장하므로 이 모듈에 이동 규칙을 두지 않는다.
 */

/** 삭제 확인 문구 — 제목을 밝히고 되돌릴 수 없음을 알린다. */
export function keepDeleteConfirmText(item: Pick<KeepItem, "title">): { title: string; message: string } {
  const name = item.title?.trim() || "(제목 없음)";
  return { title: "Keep 삭제", message: `'${name}'을(를) 삭제할까요?\n삭제하면 되돌릴 수 없습니다.` };
}

/** 업무 거절은 서버 메시지, 응답 없음이나 게이트웨이 오류는 결과 확인 안내. */
export function keepManageFailureMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error && error.message ? error.message : fallback;
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 502 || status === 504) {
    return "Keep 삭제 결과를 확인하지 못했습니다. 목록을 새로고침해 삭제 여부를 확인하세요.";
  }
  return typeof status === "number" ? message : `${message} 결과를 목록에서 확인하세요.`;
}
