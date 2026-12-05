/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { useUserAdminStore, type UserRow } from "../stores/userAdmin";
import UserAdminDetailModal from "./UserAdminDetailModal.vue";

const { confirm, resultAlert, requestError } = vi.hoisted(() => ({
  confirm: vi.fn(), resultAlert: vi.fn(), requestError: vi.fn(),
}));
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: confirm, swalAjaxResult: resultAlert, swalRequestError: requestError,
  swalAlert: vi.fn(), swalFire: vi.fn(),
}));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));

const FIXTURE_ID = 31;
const FIXTURE_OTHER_ID = 32;
const FIXTURE_USERNAME = "fixture-account";
const FIXTURE_MESSAGE = "FIXTURE_UNLOCK_RESULT";

/** 서버가 확정한 계정 상태 fixture. */
function account(lockedYn = "Y", id = FIXTURE_ID): UserRow {
  return { id, username: FIXTURE_USERNAME, lockedYn, isLocked: lockedYn === "Y" };
}

/** 확인창·요청·후속 안내 완료를 테스트에서 제어한다. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** 비동기 이벤트와 Vue 렌더를 완료한다. */
async function flushUi(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

describe("계정 상세 잠금 해제", () => {
  let app: App;
  let el: HTMLDivElement;
  let store: ReturnType<typeof useUserAdminStore>;

  beforeEach(() => {
    vi.resetAllMocks();
    const pinia = createPinia();
    setActivePinia(pinia);
    store = useUserAdminStore();
    store.detailOpen = true;
    store.detail = account();
    store.rows = [account()];
    confirm.mockResolvedValue(true);
    resultAlert.mockResolvedValue(undefined);
    vi.mocked(axios.post).mockResolvedValue({ data: { rslt: true, message: FIXTURE_MESSAGE } });
    vi.mocked(axios.get).mockImplementation(async (url) => ({ data: {
      rslt: true, rsltObj: url === `/api/users/${FIXTURE_ID}` ? account("N")
        : { content: [account("N")], totalElements: 1, totalPages: 4, number: 2, size: 25 },
    } }));
    el = document.createElement("div"); document.body.appendChild(el);
    app = createApp({ render: () => h(UserAdminDetailModal) });
    app.use(pinia); app.mount(el);
  });

  afterEach(() => { app.unmount(); el.remove(); });

  /** 실제 상세의 잠금 해제 버튼을 찾는다. */
  function unlockButton(): HTMLButtonElement | undefined {
    return Array.from(el.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("user.admin.detail.unlock"));
  }

  it("잠기지 않은 계정에는 해제 버튼을 표시하지 않는다", async () => {
    store.detail = account("N"); await nextTick();
    expect(unlockButton()).toBeUndefined();
  });

  it("확인 중 중복 요청을 막고 취소하면 상태를 유지한다", async () => {
    const confirmation = deferred<boolean>(); confirm.mockReturnValueOnce(confirmation.promise);
    expect(unlockButton()).toBeDefined();
    unlockButton()!.click(); await nextTick();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(unlockButton()!.disabled).toBe(true);
    await store.unlockUser(FIXTURE_ID);
    expect(confirm).toHaveBeenCalledTimes(1);
    confirmation.resolve(false); await flushUi();
    expect(axios.post).not.toHaveBeenCalled();
    expect(axios.get).not.toHaveBeenCalled();
    expect(store.detail?.lockedYn).toBe("Y");
    expect(unlockButton()!.disabled).toBe(false);
  });

  it("성공 안내 종료 후 현재 필터·페이지의 목록과 열린 상세를 서버에서 갱신한다", async () => {
    store.currentPage = 2; store.pageSize = 25; store.keyword = FIXTURE_USERNAME; store.roleKey = "USER";
    const notification = deferred<void>(); resultAlert.mockReturnValueOnce(notification.promise);
    expect(unlockButton()).toBeDefined(); unlockButton()!.click(); await flushUi();
    expect(axios.post).toHaveBeenCalledWith(`/api/users/${FIXTURE_ID}/unlock`, undefined);
    expect(resultAlert).toHaveBeenCalledWith(expect.objectContaining({ rslt: true, message: FIXTURE_MESSAGE }));
    expect(axios.get).not.toHaveBeenCalled();
    notification.resolve(); await flushUi();
    expect(axios.get).toHaveBeenCalledWith("/api/users", { params: {
      page: 2, size: 25, searchType: "username", searchKeyword: FIXTURE_USERNAME, roleKey: "USER",
    } });
    expect(axios.get).toHaveBeenCalledWith(`/api/users/${FIXTURE_ID}`);
    expect(store.detail?.lockedYn).toBe("N");
    expect(store.rows[0].lockedYn).toBe("N");
    expect(unlockButton()).toBeUndefined();
    expect(store.unlocking).toBe(false);
  });

  it("업무 실패는 서버 안내만 표시하고 기존 상태를 유지한다", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false, message: FIXTURE_MESSAGE } });
    await store.unlockUser(FIXTURE_ID);
    expect(resultAlert).toHaveBeenCalledWith(expect.objectContaining({ rslt: false, message: FIXTURE_MESSAGE }));
    expect(axios.get).not.toHaveBeenCalled();
    expect(store.detail?.lockedYn).toBe("Y");
    expect(store.unlocking).toBe(false);
  });

  it("통신 오류는 공통 오류창을 표시하고 재시도할 수 있게 잠금을 해제한다", async () => {
    const error = new Error(FIXTURE_MESSAGE); vi.mocked(axios.post).mockRejectedValueOnce(error);
    expect(unlockButton()).toBeDefined(); unlockButton()!.click(); await flushUi();
    expect(requestError).toHaveBeenCalledWith(error, "user.admin.unlock.failure");
    expect(store.detail?.lockedYn).toBe("Y");
    expect(store.unlocking).toBe(false);
  });

  it.each(["close", "switch"])("상세 조회 도중 %s하면 이전 응답으로 상세를 덮어쓰지 않는다", async (action) => {
    const response = deferred<{ data: { rslt: boolean; rsltObj: UserRow } }>();
    vi.mocked(axios.get).mockImplementation((url) => url === `/api/users/${FIXTURE_ID}`
      ? response.promise : Promise.resolve({ data: { rslt: true, rsltObj: { content: [] } } }));
    const operation = store.unlockUser(FIXTURE_ID); await flushUi();
    expect(axios.get).toHaveBeenCalledWith(`/api/users/${FIXTURE_ID}`);
    if (action === "close") store.closeDetail(); else store.detail = account("Y", FIXTURE_OTHER_ID);
    response.resolve({ data: { rslt: true, rsltObj: account("N") } }); await operation;
    expect(store.detail?.id ?? null).toBe(action === "close" ? null : FIXTURE_OTHER_ID);
  });
});
