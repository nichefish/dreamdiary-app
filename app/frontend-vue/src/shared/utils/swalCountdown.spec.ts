/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Swal from "sweetalert2/dist/sweetalert2.js";
import { swalAlert, swalConfirm } from "./swal";

vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
const FIXTURE_CONFIRM_TEXT = "FIXTURE_CHANGE_CONFIRM";
const FIXTURE_NOTICE_TEXT = "FIXTURE_NOTICE";

/** 실제 SweetAlert2가 렌더한 확인 버튼을 반환한다. */
function confirmButton(): HTMLButtonElement { return Swal.getConfirmButton()!; }

describe("수정·삭제 확인 3초 대기", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(async () => {
    Swal.close(); await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers(); vi.restoreAllMocks();
  });

  it.each(["modify", "delete"] as const)("%s는 3·2·1 동안 실행을 막고 3초 뒤에도 확인을 기다린다", async (action) => {
    let completed = false;
    const operation = swalConfirm(FIXTURE_CONFIRM_TEXT, { action }).then((result) => { completed = true; return result; });
    /** happy-dom은 숨겨진 요소에도 사각형을 반환하므로, 실제 브라우저의 숨김 검증 영역 측정값을 제공한다. */
    const validation = Swal.getValidationMessage()!;
    expect(validation.style.display).toBe("none");
    vi.spyOn(validation, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).toBe("3");
    Swal.clickConfirm();
    document.querySelector(".swal2-popup")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).toBe("2");
    await vi.advanceTimersByTimeAsync(1000);
    expect(confirmButton().textContent).toBe("1");
    await vi.advanceTimersByTimeAsync(999);
    expect(confirmButton().disabled).toBe(true);
    expect(completed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(confirmButton().disabled).toBe(false);
    expect(confirmButton().textContent).toBe("OK");
    expect(completed).toBe(false);
    confirmButton().click();
    await vi.advanceTimersByTimeAsync(0);
    expect(Swal.isVisible()).toBe(false);
    expect(await operation).toBe(true);
  });

  it("대기 중 취소할 수 있고 새 창은 다시 3초부터 시작한다", async () => {
    const first = swalConfirm(FIXTURE_CONFIRM_TEXT, { action: "delete" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(Swal.getCancelButton()!.disabled).toBe(false);
    Swal.getCancelButton()!.click();
    expect(await first).toBe(false);
    const second = swalConfirm(FIXTURE_CONFIRM_TEXT, { action: "modify" });
    expect(confirmButton().textContent).toBe("3");
    await vi.advanceTimersByTimeAsync(1500);
    expect(confirmButton().disabled).toBe(true);
    Swal.getCancelButton()!.click();
    expect(await second).toBe(false);
  });

  it("다른 안내로 교체한 뒤 이전 타이머가 새 버튼을 바꾸지 않는다", async () => {
    void swalConfirm(FIXTURE_CONFIRM_TEXT, { action: "delete" });
    await vi.advanceTimersByTimeAsync(1000);
    const notice = swalAlert(FIXTURE_NOTICE_TEXT);
    await vi.advanceTimersByTimeAsync(4000);
    expect(confirmButton().textContent).toBe("OK");
    expect(confirmButton().disabled).toBe(false);
    expect(document.querySelector(".swal2-html-container")!.textContent).toBe(FIXTURE_NOTICE_TEXT);
    confirmButton().click(); await notice;
  });

  it("일반 확인은 즉시 확인할 수 있다", async () => {
    const operation = swalConfirm(FIXTURE_CONFIRM_TEXT);
    expect(confirmButton().disabled).toBe(false);
    expect(confirmButton().textContent).toBe("OK");
    confirmButton().click();
    expect(await operation).toBe(true);
  });
});
