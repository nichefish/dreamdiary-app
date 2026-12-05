/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from "vitest";
import { createPinia } from "pinia";
import { createApp, nextTick } from "vue";
import axios from "axios";
import { swalAlert, swalConfirm, swalFire } from "@/shared/utils/swal";
import { AuthExpiredError } from "@/shared/utils/authError";
import { useUserSignupStore } from "./userSignup";
import UserSignupApprovalList from "../signup/UserSignupApprovalList.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalAlert: vi.fn(), swalFire: vi.fn() }));

const FIXTURE_ROW = { id: 17, username: "FIXTURE_USER", nickname: "", status: "PENDING", email: "", createdAt: "" };
const snapshot = (status = "PENDING") => ({ data: { rslt: true, rsltObj: {
  pendingList: status === "PENDING" ? [{ ...FIXTURE_ROW }] : [],
  recentList: [{ ...FIXTURE_ROW, status }],
} } });
function deferred() {
  let resolve!: (v: ReturnType<typeof snapshot>) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<ReturnType<typeof snapshot>>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const get = vi.mocked(axios.get);
const post = vi.mocked(axios.post);
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(swalConfirm).mockResolvedValue(true);
  get.mockResolvedValue(snapshot());
  post.mockResolvedValue({ data: { rslt: true } });
});

it.each([["approve", "APPROVED", false], ["reject", "REJECTED", true]] as const)("현재 신청 %s 뒤 이전 스냅샷을 반영하지 않는다", async (action, status, staleFails) => {
  const pinia = createPinia(), store = useUserSignupStore(pinia);
  const view = document.createElement("div"), app = createApp(UserSignupApprovalList).use(pinia);
  app.mount(view);
  try {
    await flush();
    const button = Array.from(view.querySelectorAll("button")).find(b => b.textContent === `user.list.action.${action}`)!;
    button.click();
    const old = deferred();
    get.mockReturnValueOnce(old.promise);
    const inFlight = store.fetchApprovalList();
    await flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(store.pendingList).toHaveLength(0);
    expect(store.loading).toBe(false);
    if (staleFails) old.reject(new Error("FIXTURE_STALE_SIGNUP")); else old.resolve(snapshot());
    await inFlight; await nextTick();
    expect(store.pendingList).toHaveLength(0);
    expect(view.textContent).toContain(status);
    expect(store.listError).toBeNull();
  } finally { app.unmount(); }
});

it("새 목록만 반영하고 배지·탭 요청은 진행 중 같은 GET을 공유한다", async () => {
  const store = useUserSignupStore(createPinia());
  const old = deferred(), current = deferred();
  get.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  const earlier = store.fetchApprovalList();
  const latest = store.fetchApprovalList();
  const tab = store.ensureApprovalList();
  old.resolve(snapshot()); await earlier;
  expect(store.loading).toBe(true);
  expect(store.pendingList).toHaveLength(0);
  current.resolve(snapshot("APPROVED")); await Promise.all([latest, tab]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(store.recentList[0].status).toBe("APPROVED");
  expect(store.loading).toBe(false);
});

it.each([
  ["approve", "approval", false], ["reject", "rejection", false],
  ["approve", "approval", true], ["reject", "rejection", true],
] as const)("DD-169: %s (%s) 결과 미확정과 인증 만료를 구분한다 (auth=%s)", async (action, url, auth) => {
  const store = useUserSignupStore(createPinia());
  await store.fetchApprovalList();
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  vi.spyOn(console, "warn").mockImplementationOnce(() => {});
  post.mockRejectedValueOnce(auth ? new AuthExpiredError() : new Error("FIXTURE_PRIVATE_GATEWAY_RESPONSE"));
  await expect(store[action](FIXTURE_ROW.id)).resolves.toBe(false);
  expect(post.mock.calls).toEqual([["/api/user/signup-requests/" + FIXTURE_ROW.id + "/" + url]]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(store.pendingList).toHaveLength(1);
  expect(store.recentList[0].status).toBe("PENDING");
  if (auth) expect(swalAlert).not.toHaveBeenCalled();
  else expect(swalAlert).toHaveBeenCalledWith("user.signup.approval.action.uncertain");
  expect(swalFire).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("실제 처리 실패는 진행하던 정상 목록 갱신을 폐기하지 않는다", async () => {
  const store = useUserSignupStore(createPinia());
  const current = deferred();
  get.mockReturnValueOnce(current.promise);
  const pending = store.fetchApprovalList();
  post.mockResolvedValueOnce({data: {rslt: false}});
  await expect(store.approve(FIXTURE_ROW.id)).resolves.toBe(false);
  expect(store.loading).toBe(true);
  current.resolve(snapshot()); await pending;
  expect(store.pendingList).toHaveLength(1);
});
