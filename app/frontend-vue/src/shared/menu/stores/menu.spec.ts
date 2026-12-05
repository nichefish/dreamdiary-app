import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import ApiService from "@metronic/core/services/ApiService";
import { useMenuStore } from "./menu";

vi.mock("@metronic/core/services/ApiService", () => ({ default: { query: vi.fn() } }));
vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: () => ({ canUseMngrMenuMode: () => true }) }));

const query = vi.mocked(ApiService.query);
type Reply = Awaited<ReturnType<typeof ApiService.query>>;

/** 사이드바·메타 요청 두 건을 서버 완료 순서와 독립적으로 제어한다. */
function queuePair(label: string) {
  let finish!: () => void;
  let fail!: () => void;
  const sidebar = new Promise<Reply>((resolve, reject) => {
    finish = () => resolve(reply(label));
    fail = () => reject(new Error("fixture request failed"));
  });
  query.mockReturnValueOnce(sidebar).mockResolvedValueOnce(reply(label + " meta"));
  return { finish, fail };
}

function reply(label: string): Reply {
  return { data: { rslt: true, rsltList: [{ menuName: label }] } } as Reply;
}

describe("메뉴 요청 소유권", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    setActivePinia(createPinia());
    query.mockReset();
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([true, false])("현재 메뉴보다 늦은 성공/실패를 폐기한다 (%s)", async (failure) => {
    const store = useMenuStore();
    const old = queuePair("Fixture EN");
    const a = store.refreshMenu();
    const fresh = queuePair("Fixture KO");
    const b = store.refreshMenu();
    fresh.finish();
    await b;
    (failure ? old.fail : old.finish)();
    await a;
    expect(store.menuList[0]?.menuName).toBe("Fixture KO");
    expect(store.menuMetaList[0]?.menuName).toBe("Fixture KO meta");
    await store.fetchUserMenu();
    expect(query).toHaveBeenCalledTimes(4);
  });

  it.each([true, false])("새 모드가 조회 중일 때 이전 완료가 상태를 변경하지 않는다 (%s)", async (failure) => {
    const store = useMenuStore();
    const old = queuePair("Fixture USER");
    const a = store.setMenuMode("USER");
    const fresh = queuePair("Fixture MNGR");
    const b = store.setMenuMode("MNGR");
    (failure ? old.fail : old.finish)();
    await a;
    expect(store.menuList).toEqual([]);
    expect(store.menuMetaList).toEqual([]);
    expect(store.loaded).toBe(false);
    expect(store.mode).toBe("MNGR");
    fresh.fail();
    await b;
    expect(store.loaded).toBe(true);
    expect(store.menuList[0]?.subMenuList[0]?.url).toBe("/admin");
  });

  it("초기화는 진행 중인 메뉴 응답을 모두 무효화한다", async () => {
    const store = useMenuStore();
    const first = queuePair("Fixture A");
    const a = store.refreshMenu();
    const last = queuePair("Fixture B");
    const b = store.setMenuMode("MNGR");
    store.resetMenu();
    last.finish();
    first.fail();
    await Promise.all([a, b]);
    expect(store.mode).toBe("USER");
    expect(store.loaded).toBe(false);
    expect(store.menuList).toEqual([]);
    expect(store.menuMetaList).toEqual([]);
  });
});
