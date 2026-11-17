/** 가상 태그로 분리된 상태 소유권·공유 색상·액션 전송 계약을 검증한다. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/authError", () => ({ isAuthExpiredError: (e: unknown) => e === FIXTURE_AUTH_ERROR }));
import { useTagListModalStore } from "./tagListModal";
import { useTagProfileModalStore } from "./tagProfileModal";
import { toggleState, setLifecycle } from "../api/attachableActions";
const FIXTURE_TAG_ID = "10";
const FIXTURE_AUTH_ERROR = new Error("fixture auth expired");
describe("태그 모달과 액션 소유권", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(axios.get).mockReset(); vi.mocked(axios.post).mockReset(); vi.mocked(axios.put).mockReset();
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(true);
  });
  it("태그 목록과 프로필은 독립 상태를 가진다", async () => {
    const list = useTagListModalStore(), profile = useTagProfileModalStore();
    await profile.openTagProfile({ tagId: FIXTURE_TAG_ID, name: "가상 태그", cloudSizeLock: "MIN" });
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltMap: {} } });
    await list.openTagList({ yy: 2024, mnth: 2 });
    list.closeTagList();
    expect(profile.tagProfileOpen).toBe(true);
    expect(profile.tagProfileModel.cloudSizeLock).toBe("MIN");
    expect(list.tagListOpen).toBe(false);
  });
  it("여러 소비자가 공유하는 색상 선택지는 로드 뒤 재사용한다", async () => {
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltList: [{ code: "PRIMARY", codeName: "가상 색상", description: "" }] } });
    await useTagProfileModalStore().loadTagProfileTextClassOptions();
    await useTagProfileModalStore().loadTagProfileTextClassOptions();
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(useTagProfileModalStore().tagProfileTextClassOptions[0].code).toBe("PRIMARY");
  });
  it("인증 거부 시 태그 모달을 열지 않는다", async () => {
    vi.mocked(assertAuthenticatedBeforeModal).mockResolvedValue(false);
    await useTagProfileModalStore().openTagProfile({ tagId: FIXTURE_TAG_ID });
    await useTagListModalStore().openTagList();
    expect(useTagProfileModalStore().tagProfileOpen).toBe(false);
    expect(useTagListModalStore().tagListOpen).toBe(false);
    expect(axios.get).not.toHaveBeenCalled();
  });
  it("상태 토글과 라이프사이클은 원래 메서드·경로·payload를 사용한다", async () => {
    const state = { id: FIXTURE_TAG_ID, contentType: "JOURNAL_DIARY", stateKey: "IMPRTC" };
    const lifecycle = { id: FIXTURE_TAG_ID, contentType: "JOURNAL_DIARY", lifecycleKey: "RESOLVED" };
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: true, rsltSts: "SET" } });
    vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: true } });
    expect((await toggleState(state)).rsltSts).toBe("SET");
    expect((await setLifecycle(lifecycle)).rslt).toBe(true);
    expect(axios.post).toHaveBeenCalledWith("/api/states", state);
    expect(axios.put).toHaveBeenCalledWith("/api/lifecycles", lifecycle);
  });
  it("액션의 일반 오류는 실패 결과, 인증 만료는 예외로 전달한다", async () => {
    const payload = { id: FIXTURE_TAG_ID, contentType: "JOURNAL_DIARY", lifecycleKey: "OPEN" };
    vi.mocked(axios.put).mockRejectedValueOnce(new Error("fixture failure")).mockRejectedValueOnce(FIXTURE_AUTH_ERROR);
    expect(await setLifecycle(payload)).toEqual({ rslt: false });
    await expect(setLifecycle(payload)).rejects.toBe(FIXTURE_AUTH_ERROR);
  });
});
