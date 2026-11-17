import { request } from "./client";
import type { MenuDto } from "../types/menu";

// ─── 사용자 메뉴 (햄버거 메뉴) ─────────────────────────

/**
 * 사용자 사이드바 메뉴 — 웹 사이드바(menu 스토어 fetchUserMenu)와 같은 요청. 관리자 모드(MNGR)는 쓰지 않는다.
 * GET /api/menus?mode=USER → rsltList: MenuDto[] (서버가 사용 중·사이드바 표시 메뉴만, 게시판 하위 메뉴 주입, 권한 필터)
 */
export async function getUserMenus(): Promise<MenuDto[]> {
  const res = await request<{ rslt: boolean; rsltList?: Array<MenuDto | null> }>("/api/menus", {
    query: { mode: "USER" }
  });
  if (!res.rslt || !Array.isArray(res.rsltList)) return [];
  return res.rsltList.filter((m): m is MenuDto => m != null);
}

