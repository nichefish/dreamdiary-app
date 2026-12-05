/** 가상 일정으로 DOM 없이 초기화·검증·저장 순서 계약을 검증한다. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { swalAlert, swalConfirm } from "@/shared/utils/swal";
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn() }));
vi.mock("@/features/calendar/stores/schedule", () => ({ useScheduleStore: () => fixtureStore }));
import { useScheduleEditor } from "./useScheduleEditor";
const FIXTURE_DATE = "2024-02-29";
const FIXTURE_TITLE = "가상 일정";
const fixtureStore = { codeOptions: [{ code: "HOLYDAY" }, { code: "VCATN" }], holyDayCode: "HOLYDAY", bootstrap: { vcatnCd: "VCATN" }, saveSchedule: vi.fn() };
function subject(events: string[] = []) {
  return useScheduleEditor({ initialDate: FIXTURE_DATE, syncEndDate: (value) => events.push("date:" + value), closeRegist: () => events.push("close"), reloadActiveView: async () => { events.push("reload"); } });
}
describe("일정 편집 흐름", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(swalConfirm).mockResolvedValue(true); vi.mocked(swalAlert).mockResolvedValue(undefined); fixtureStore.saveSchedule.mockResolvedValue("fixture saved"); });
  it("개인 일정 초기값과 공휴일 종료일 표시 동기화를 유지한다", () => {
    const events: string[] = [], editor = subject(events);
    editor.resetRegistForm(true);
    expect(editor.registForm.privateYn).toBe("Y");
    expect(editor.registForm.bgnDt).toBe(FIXTURE_DATE);
    expect(editor.filteredCodeOptions.value.map(item => item.code)).toEqual(["VCATN"]);
    editor.registForm.scheduleCd = "HOLYDAY";
    editor.onScheduleCodeChange();
    expect(editor.showEndDate.value).toBe(false);
    expect(events).toEqual(["date:" + FIXTURE_DATE]);
  });
  it("필수값·휴가 유형·기간 오류와 사용자 취소는 저장하지 않는다", async () => {
    const e = subject();
    await e.submitRegist(); expect(swalAlert).toHaveBeenLastCalledWith("schedule.validate.required");
    e.registForm.title = FIXTURE_TITLE; e.registForm.scheduleCd = "VCATN";
    await e.submitRegist(); expect(swalAlert).toHaveBeenLastCalledWith("schedule.validate.vacation-type");
    e.registForm.vcatnCd = "FULL"; e.registForm.endDt = "2024-02-28";
    await e.submitRegist(); expect(swalAlert).toHaveBeenLastCalledWith("schedule.validate.date-range");
    e.registForm.endDt = FIXTURE_DATE; vi.mocked(swalConfirm).mockResolvedValue(false);
    await e.submitRegist(); expect(fixtureStore.saveSchedule).not.toHaveBeenCalled();
  });
  it("빈 참여자를 제외하고 저장 후 닫기·안내·현재 조회 갱신 순서를 유지한다", async () => {
    const events: string[] = [], e = subject(events);
    fixtureStore.saveSchedule.mockImplementation(async () => { expect(e.submitting.value).toBe(true); events.push("save"); return "fixture saved"; });
    vi.mocked(swalAlert).mockImplementation(async () => { events.push("alert"); });
    e.registForm.scheduleCd = "NORMAL"; e.registForm.title = FIXTURE_TITLE;
    e.addParticipant(); e.addParticipant(); e.registForm.prtcpntList[1].username = "fixture-user";
    await e.submitRegist();
    expect(fixtureStore.saveSchedule.mock.calls[0][0].prtcpntList).toEqual([{ username: "fixture-user" }]);
    expect(events).toEqual(["save", "close", "alert", "reload"]);
    expect(e.submitting.value).toBe(false);
  });
  it("저장 실패는 폼을 유지하고 오류를 안내하며 저장 중 상태를 종료한다", async () => {
    const events: string[] = [], e = subject(events);
    e.registForm.scheduleCd = "NORMAL"; e.registForm.title = FIXTURE_TITLE;
    fixtureStore.saveSchedule.mockRejectedValueOnce(new Error("fixture failure"));
    await e.submitRegist();
    expect(swalAlert).toHaveBeenCalledWith("fixture failure");
    expect(e.registForm.title).toBe(FIXTURE_TITLE); expect(e.submitting.value).toBe(false); expect(events).toEqual([]);
  });
});
