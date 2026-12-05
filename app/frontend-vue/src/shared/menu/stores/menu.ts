import { ref } from "vue";
import { defineStore } from "pinia";
import ApiService from "@metronic/core/services/ApiService";
import { useAuthStore } from "@/shared/auth/stores/auth";

/**
 * 백엔드 MenuDto 대응 인터페이스.
 * Spring Boot MenuDto 구조와 동일하게 유지한다.
 */
export interface MenuDto {
  id: number;
  parentMenuId?: number;
  menuType?: string;
  managementType?: "MENU" | "BOARD" | string;
  menuName: string;
  menuLabel?: string;
  menuDescription?: string;
  unreadCntNm?: string;
  url: string;
  icon: string;
  submenuExpandType: string;
  submenuExpandTypeName?: string;
  dirYn: string;
  useYn: string;
  adminYn?: string;
  sidebarVisibleYn?: string;
  subMenuList: MenuDto[];
}

export type MenuMode = "USER" | "MNGR";

const MENU_MODE_LS_KEY = "dreamdiary_menu_mode";

const menuItem = (
  id: number,
  menuName: string,
  url: string,
  icon = "bi-circle"
): MenuDto => ({
  id,
  menuName,
  url,
  icon,
  submenuExpandType: "NO_SUB",
  dirYn: "N",
  useYn: "Y",
  adminYn: "N",
  subMenuList: [],
});

const menuSection = (
  id: number,
  menuName: string,
  subMenuList: MenuDto[]
): MenuDto => ({
  id,
  menuName,
  url: "",
  icon: "",
  submenuExpandType: "LIST",
  dirYn: "Y",
  useYn: "Y",
  adminYn: "N",
  subMenuList,
});

const FALLBACK_USER_MENU_LIST: MenuDto[] = [
  menuSection(-100, "\ub2e4\uc774\uc5b4\ub9ac", [
    menuItem(-102, "\uc800\ub110 \uc77c\uc790", "/app/journal/day/home", "bi-journal-text"),
    menuItem(-103, "\uc8fc\uac04 \uc77c\uae30", "/journal/weekly", "bi-calendar-week"),
    menuItem(-104, "\uc77c\uae30 \uce98\ub9b0\ub354", "/journal/calendar", "bi-calendar3"),
    menuItem(-105, "\uc77c\uae30 \uba54\ud0c0", "/journal/meta", "bi-tags"),
    menuItem(-106, "\uc5f0\uac04 \uacb0\uc0b0", "/annual", "bi-bar-chart"),
    menuItem(-107, "\uc2a4\ub808\ub4dc", "/thread", "bi-chat-square-text"),
    menuItem(-108, "\uc77c\uc815", "/schedule", "bi-calendar-check"),
    menuItem(-109, "Keep", "/keep", "bi-bookmark-star"),
  ]),
];

const FALLBACK_USER_MENU_META_LIST: MenuDto[] = [
  ...FALLBACK_USER_MENU_LIST,
  menuSection(-300, "\uacc4\uc815", [
    { ...menuItem(-301, "\ub0b4 \uc815\ubcf4", "/my", "bi-person-circle"), sidebarVisibleYn: "N" },
  ]),
];

const FALLBACK_MNGR_MENU_LIST: MenuDto[] = [
  menuSection(-200, "\uad00\ub9ac", [
    menuItem(-201, "\uad00\ub9ac \ud648", "/admin", "bi-grid"),
    menuItem(-202, "\uba54\ub274 \uad00\ub9ac", "/admin/menu", "bi-list-ul"),
    menuItem(-203, "\uacc4\uc815 \uad00\ub9ac", "/admin/users", "bi-people"),
    menuItem(-204, "\uacc4\uc815 \uc2e0\uccad \uc2b9\uc778", "/admin/users?tab=signup", "bi-person-check"),
    menuItem(-205, "\uc778\uc99d \uc815\ucc45", "/admin/auth-policy", "bi-shield-lock"),
    menuItem(-206, "\uac8c\uc2dc\ud310 \uadf8\ub8f9", "/admin/board-group", "bi-layout-text-window"),
    menuItem(-207, "\ucf54\ub4dc \uad00\ub9ac", "/admin/code", "bi-braces"),
    menuItem(-210, "\ud15c\ud50c\ub9bf \uad00\ub9ac", "/admin/tmplat", "bi-file-earmark-text"),
    menuItem(-208, "\ub85c\uadf8", "/admin/log", "bi-card-list"),
    menuItem(-209, "\uc0ac\uc6a9\uc790 \ud1b5\uacc4", "/admin/log/stats-user", "bi-graph-up"),
  ]),
];

const FALLBACK_MNGR_MENU_META_LIST: MenuDto[] = [
  ...FALLBACK_MNGR_MENU_LIST,
  { ...menuItem(-301, "\ub0b4 \uc815\ubcf4", "/my", "bi-person-circle"), sidebarVisibleYn: "N" },
];

const fallbackMenus = (mode: MenuMode): MenuDto[] =>
  mode === "MNGR" ? FALLBACK_MNGR_MENU_LIST : FALLBACK_USER_MENU_LIST;

const fallbackMenuMeta = (mode: MenuMode): MenuDto[] =>
  mode === "MNGR" ? FALLBACK_MNGR_MENU_META_LIST : FALLBACK_USER_MENU_META_LIST;

const normalizeMode = (mode?: string | null): MenuMode =>
  mode === "MNGR" ? "MNGR" : "USER";

/**
 * useMenuStore
 * Spring Boot API에서 사용자 사이드바 메뉴 목록을 조회하고 캐싱한다.
 * - 메뉴 로드: GET /api/menus → MenuDto[] 반환
 */
export const useMenuStore = defineStore("menu", () => {
  const menuList = ref<MenuDto[]>([]);
  const menuMetaList = ref<MenuDto[]>([]);
  const mode = ref<MenuMode>(normalizeMode(localStorage.getItem(MENU_MODE_LS_KEY)));
  const loaded = ref(false);
  /** 진행 중인 메뉴 조회는 마지막 요청 또는 초기화 이전까지만 유효하다. */
  let menuLoadVersion = 0;

  function applyMode(nextMode: MenuMode) {
    mode.value = nextMode;
    localStorage.setItem(MENU_MODE_LS_KEY, nextMode);
  }

  /** 인증 해제 시 사이드바 메뉴 상태를 사용자 기본 모드로 되돌린다. */
  function resetMenu() {
    menuLoadVersion += 1;
    mode.value = "USER";
    menuList.value = [];
    menuMetaList.value = [];
    loaded.value = false;
    localStorage.setItem(MENU_MODE_LS_KEY, "USER");
  }

  function resolveAllowedMode(requestedMode = mode.value): MenuMode {
    const authStore = useAuthStore();
    if (requestedMode === "MNGR" && !authStore.canUseMngrMenuMode()) return "USER";
    return requestedMode;
  }

  /**
   * 사용자 사이드바 메뉴와 화면 메타 메뉴를 서버에서 조회한다.
   * 이미 로드된 경우 재요청하지 않는다.
   */
  async function fetchUserMenu() {
    if (loaded.value) return;
    const allowedMode = resolveAllowedMode();
    applyMode(allowedMode);
    const loadVersion = ++menuLoadVersion;
    try {
      const [{ data }, metaResponse] = await Promise.all([
        ApiService.query("/api/menus", {
          params: { mode: allowedMode },
        }),
        ApiService.query("/api/menus", {
          params: { mode: allowedMode, includeHidden: true },
        }),
      ]);
      if (loadVersion !== menuLoadVersion) return;
      // 변경: AjaxResponse 필드명 rsltList (기존 data.list 는 항상 undefined → fallback만 사용되던 결함)
      const list = Array.isArray(data.rsltList) ? data.rsltList : [];
      menuList.value = data.rslt && list.length > 0 ? list : fallbackMenus(allowedMode);
      const metaData = metaResponse.data;
      const metaList = Array.isArray(metaData.rsltList) ? metaData.rsltList : [];
      menuMetaList.value = metaData.rslt && metaList.length > 0 ? metaList : fallbackMenuMeta(allowedMode);
    } catch (e) {
      if (loadVersion !== menuLoadVersion) return;
      menuList.value = fallbackMenus(allowedMode);
      menuMetaList.value = fallbackMenuMeta(allowedMode);
      console.error("메뉴 로딩 실패", e);
    }
    if (loadVersion === menuLoadVersion) loaded.value = true;
  }

  /** 메뉴 캐시를 초기화하고 재조회한다. (메뉴 변경 후 갱신용) */
  async function refreshMenu() {
    loaded.value = false;
    await fetchUserMenu();
  }

  async function setMenuMode(nextMode: MenuMode) {
    applyMode(resolveAllowedMode(nextMode));
    loaded.value = false;
    menuList.value = [];
    menuMetaList.value = [];
    await fetchUserMenu();
  }

  return { menuList, menuMetaList, mode, loaded, fetchUserMenu, setMenuMode, refreshMenu, resetMenu };
});
