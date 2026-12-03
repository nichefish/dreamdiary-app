/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import { swalAlert, swalConfirm } from "@/shared/utils/swal";
import AuthPolicyPage from "./AuthPolicyPage.vue";

vi.mock("axios", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn() }));

const FIXTURE_POLICY = {
  id: 1, duplicateLoginAllowedYn: "Y", inactiveLockDays: 19, loginAttemptLimit: 7,
  loginAttemptWindowMinutes: 8, accountLockDurationMinutes: 9, sessionTimeoutMinutes: 29,
  passwordChangeCycleDays: 77, passwordHistoryCount: 4, passwordResetTokenExpiryMinutes: 31,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("DD-168: 인증 정책은 확인된 조회 후에만 편집", () => {
  let page: App | undefined;
  let root: HTMLElement;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(swalConfirm).mockResolvedValue(true);
    root = document.createElement("div");
    document.body.appendChild(root);
  });
  afterEach(() => { page?.unmount(); root.remove(); page = undefined; });
  const mount = () => { page = createApp({ render: () => h(AuthPolicyPage) }).use(createPinia()); page.mount(root); };
  const save = () => root.querySelector<HTMLButtonElement>(".card-footer button")!;

  it.each(["transport", "declined", "missing", "missing-id"])("조회 실패는 기본값으로 편집하지 않고 GET 재시도만 허용한다 (%s)", async (kind) => {
    const lookup = deferred<{ data: unknown }>();
    const lookupRetry = deferred<{ data: unknown }>();
    vi.mocked(axios.get).mockReturnValueOnce(lookup.promise).mockReturnValueOnce(lookupRetry.promise);
    mount();
    expect(save().disabled).toBe(true);
    expect(root.querySelector("form")).toBeNull();
    save().click();
    if (kind === "transport") lookup.reject(new Error("FIXTURE_NETWORK_ERROR"));
    else if (kind === "declined") lookup.resolve({ data: { rslt: false, rsltObj: FIXTURE_POLICY } });
    else if (kind === "missing") lookup.resolve({ data: { rslt: true } });
    else lookup.resolve({ data: { rslt: true, rsltObj: { ...FIXTURE_POLICY, id: null } } });
    await vi.waitFor(() => expect(root.textContent).toContain("auth.policy.load.failure"));
    expect(root.querySelector("form")).toBeNull();
    const retry = root.querySelector<HTMLButtonElement>(".auth-policy-retry")!;
    retry.click(); retry.click();
    await nextTick();
    expect(axios.get).toHaveBeenCalledTimes(2);
    expect(save().disabled).toBe(true);
    lookupRetry.resolve({ data: { rslt: true, rsltObj: FIXTURE_POLICY } });
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(root.querySelector<HTMLInputElement>("#sessionTimeoutMinutes")!.value).toBe("29");
    expect(root.querySelector<HTMLInputElement>("#duplicateLoginAllowedYn")!.checked).toBe(true);
    expect(swalConfirm).not.toHaveBeenCalled();
    expect(axios.put).not.toHaveBeenCalled();
  });

  it("확인된 정책은 기존 확인과 저장 패턴을 유지한다", async () => {
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltObj: FIXTURE_POLICY } });
    vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: true } });
    mount();
    await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>("#sessionTimeoutMinutes")?.value).toBe("29"));
    expect(save().disabled).toBe(false);
    save().click();
    await vi.waitFor(() => expect(axios.put).toHaveBeenCalledWith("/api/auth/policy", FIXTURE_POLICY));
    expect(swalConfirm).toHaveBeenCalledWith("auth.policy.save.confirm", { action: "modify" });
    expect(swalAlert).toHaveBeenCalledWith("common.result.saved");
  });
});
