/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import i18nCatalogService from "@/shared/utils/i18nCatalogService";
import { useLocaleStore } from "./locale";

const { authState, refreshMenu } = vi.hoisted(() => ({
  authState: { isAuthenticated: false },
  refreshMenu: vi.fn(),
}));

vi.mock("@/shared/auth/stores/auth", () => ({
  useAuthStore: () => authState,
}));
vi.mock("@/shared/menu/stores/menu", () => ({
  useMenuStore: () => ({ refreshMenu }),
}));
vi.mock("@/shared/utils/i18nCatalogService", () => ({
  default: {
    load: vi.fn(),
    t: (catalog: Record<string, string>, key: string) => catalog[key] ?? key,
  },
}));

const FIXTURE_MESSAGE_KEY = "fixture.locale.message";
const FIXTURE_KO_CATALOG = { [FIXTURE_MESSAGE_KEY]: "테스트 문구" };
const FIXTURE_EN_CATALOG = { [FIXTURE_MESSAGE_KEY]: "Fixture message" };
const originalLanguageHeader = axios.defaults.headers.common["Accept-Language"];

describe("언어 변경과 인증 상태별 메뉴 재조회", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    authState.isAuthenticated = false;
    refreshMenu.mockReset();
    refreshMenu.mockResolvedValue(undefined);
    vi.mocked(i18nCatalogService.load).mockReset();
    vi.mocked(i18nCatalogService.load).mockImplementation(async (locale) =>
      locale === "en" ? FIXTURE_EN_CATALOG : FIXTURE_KO_CATALOG,
    );
  });

  afterEach(() => {
    localStorage.clear();
    if (originalLanguageHeader === undefined) {
      delete axios.defaults.headers.common["Accept-Language"];
    } else {
      axios.defaults.headers.common["Accept-Language"] = originalLanguageHeader;
    }
  });

  it("비로그인 상태에서 언어를 반복 전환해도 메뉴를 조회하지 않고 번역과 언어 설정을 갱신한다", async () => {
    const store = useLocaleStore();

    await store.setLocale("en");
    expect(store.locale).toBe("en");
    expect(store.t(FIXTURE_MESSAGE_KEY)).toBe(FIXTURE_EN_CATALOG[FIXTURE_MESSAGE_KEY]);
    expect(localStorage.getItem("dreamdiary_locale")).toBe("en");
    expect(axios.defaults.headers.common["Accept-Language"]).toBe("en");
    expect(refreshMenu).not.toHaveBeenCalled();

    await store.setLocale("ko");
    expect(store.locale).toBe("ko");
    expect(store.t(FIXTURE_MESSAGE_KEY)).toBe(FIXTURE_KO_CATALOG[FIXTURE_MESSAGE_KEY]);
    expect(localStorage.getItem("dreamdiary_locale")).toBe("ko");
    expect(axios.defaults.headers.common["Accept-Language"]).toBe("ko");
    expect(refreshMenu).not.toHaveBeenCalled();
  });

  it("로그인 후에는 새 언어로 메뉴를 재조회하고 로그아웃 후 전환에서는 생략한다", async () => {
    const store = useLocaleStore();
    authState.isAuthenticated = true;
    let refreshedLanguage: unknown;
    let refreshedMessage = "";
    refreshMenu.mockImplementation(async () => {
      refreshedLanguage = axios.defaults.headers.common["Accept-Language"];
      refreshedMessage = store.t(FIXTURE_MESSAGE_KEY);
    });

    await store.setLocale("en");
    expect(refreshMenu).toHaveBeenCalledTimes(1);
    expect(refreshedLanguage).toBe("en");
    expect(refreshedMessage).toBe(FIXTURE_EN_CATALOG[FIXTURE_MESSAGE_KEY]);
    expect(authState.isAuthenticated).toBe(true);

    authState.isAuthenticated = false;
    await store.setLocale("ko");
    expect(refreshMenu).toHaveBeenCalledTimes(1);
    expect(authState.isAuthenticated).toBe(false);
  });

  it("번역 로딩 중 로그아웃하면 완료 후 메뉴를 조회하지 않는다", async () => {
    let resolveCatalog!: (catalog: Record<string, string>) => void;
    vi.mocked(i18nCatalogService.load).mockReturnValueOnce(new Promise((resolve) => {
      resolveCatalog = resolve;
    }));
    authState.isAuthenticated = true;
    const store = useLocaleStore();

    const changingLocale = store.setLocale("en");
    authState.isAuthenticated = false;
    resolveCatalog(FIXTURE_EN_CATALOG);
    await changingLocale;

    expect(store.t(FIXTURE_MESSAGE_KEY)).toBe(FIXTURE_EN_CATALOG[FIXTURE_MESSAGE_KEY]);
    expect(refreshMenu).not.toHaveBeenCalled();
  });
});
