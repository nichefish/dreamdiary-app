/** @vitest-environment happy-dom */
/** 가상 태그로 분리된 상태 소유권·공유 색상·액션 전송 계약을 검증한다. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { createApp, nextTick } from "vue";
import TagProfileModal from "../TagProfileModal.vue";
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalRequestError: vi.fn(), swalAjaxResult: vi.fn() }));
import { useTagProfileAction } from "../composables/useTagProfileAction";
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

function delayed<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function flushProfileRequests() {
  for (let index = 0; index < 8; index++) await Promise.resolve();
}

describe("successive tag settings selections", () => {
  const a = { tagId: 17, name: "older tag", ctgr: "THEME", contentType: "JOURNAL_DREAM" };
  const b = { tagId: 22, name: "newer tag", ctgr: "THEME", contentType: "JOURNAL_DIARY" };
  const aResponse = { data: { rslt: true, rsltObj: { id: 901 } } };
  const bResponse = { data: { rslt: true, rsltObj: { id: 902 } } };

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(axios.get).mockReset();
    vi.mocked(assertAuthenticatedBeforeModal).mockReset().mockResolvedValue(true);
  });

  it.each([false, true])("ignores an earlier profile lookup outcome (failure=%s)", async (failed) => {
    const older = delayed<typeof aResponse>();
    vi.mocked(axios.get).mockReturnValueOnce(older.promise).mockResolvedValueOnce(bResponse);
    const store = useTagProfileModalStore();
    useTagProfileAction().tagProfileAction(a).run();
    useTagProfileAction().tagProfileAction(b).run();
    await flushProfileRequests();
    expect(store.tagProfileModel).toMatchObject({ tagId: "22", contentType: b.contentType, id: "902" });
    if (failed) older.reject(new Error("stale fixture failure")); else older.resolve(aResponse);
    await flushProfileRequests();
    expect(store.tagProfileModel).toMatchObject({ tagId: "22", id: "902" });
    expect(assertAuthenticatedBeforeModal).toHaveBeenCalledTimes(1);
  });

  it("renders retry instead of the editable profile, then displays the recovered settings", async () => {
    const pinia = createPinia();
    const store = useTagProfileModalStore(pinia);
    const host = document.createElement("div");
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltList: [] } });
    const app = createApp(TagProfileModal).use(pinia);
    app.mount(host);
    try {
      vi.mocked(axios.get).mockRejectedValueOnce(new Error("FIXTURE_TEMPORARY"));
      await store.openTagProfileWithLookup({ ...b, tagId: "22", contentTypeLabel: "FIXTURE_TYPE" });
      await nextTick();
      expect(host.querySelector("[role=alert]")?.textContent).toContain(b.name);
      expect(host.querySelector("#tagProfileForm")).toBeNull();
      expect(host.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")?.disabled).toBe(true);
      vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltObj: { id: 902, content: "FIXTURE_PROFILE", cloudSizeLock: "MAX" } } });
      host.querySelector<HTMLButtonElement>("[role=alert] button")!.click();
      await flushProfileRequests();
      expect(host.querySelector("#tagProfileForm")).not.toBeNull();
      expect(host.querySelector<HTMLTextAreaElement>("#tagProfileCn")?.value).toBe("FIXTURE_PROFILE");
      vi.mocked(axios.get).mockRejectedValueOnce(FIXTURE_AUTH_ERROR);
      await store.openTagProfileWithLookup({ ...b, tagId: "22", contentTypeLabel: "FIXTURE_TYPE" });
      expect(store.tagProfileOpen).toBe(false);
      expect(store.tagProfileLookupFailed).toBe(false);
    } finally { app.unmount(); }
  });

  it("does not reopen a closed profile when an earlier authentication finishes", async () => {
    const auth = delayed<boolean>();
    vi.mocked(assertAuthenticatedBeforeModal).mockReturnValueOnce(auth.promise);
    vi.mocked(axios.get).mockResolvedValueOnce(aResponse).mockResolvedValueOnce(bResponse);
    const store = useTagProfileModalStore();
    useTagProfileAction().tagProfileAction(a).run();
    await flushProfileRequests();
    useTagProfileAction().tagProfileAction(b).run();
    await flushProfileRequests();
    expect(store.tagProfileModel.tagId).toBe("22");
    store.closeTagProfile();
    auth.resolve(true);
    await flushProfileRequests();
    expect(store.tagProfileOpen).toBe(false);
    expect(store.tagProfileModel.tagId).toBe("22");
  });

  it("blocks writes after lookup failure, retries only the active tag, and preserves normal new and direct open", async () => {
    vi.mocked(axios.get).mockRejectedValueOnce(new Error("fixture read failure"));
    const store = useTagProfileModalStore();
    useTagProfileAction().tagProfileAction(b, "fixture type label").run();
    await flushProfileRequests();
    expect(store.tagProfileModel).toMatchObject({ tagId: "22", id: "", contentTypeLabel: "fixture type label" });
    expect(store.tagProfileLookupFailed).toBe(true);
    expect((await store.saveTagProfile()).rslt).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false } });
    await store.retryTagProfileLookup();
    expect(store.tagProfileLookupFailed).toBe(true);
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: true, rsltObj: { content: "", cloudSizeLock: "AUTO" } } });
    await store.retryTagProfileLookup();
    expect(store.tagProfileLookupFailed).toBe(false);
    await store.openTagProfile({ tagId: "33", name: "direct fixture", id: "910" });
    expect(store.tagProfileModel).toMatchObject({ tagId: "33", id: "910" });
    expect(vi.mocked(axios.get).mock.calls.map(([url]) => url)).toEqual(Array(3).fill("/api/tags/22/profile"));
  });
});
