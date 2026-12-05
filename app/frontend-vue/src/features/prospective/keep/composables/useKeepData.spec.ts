import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import axios from "axios";
import { swalAlert, swalConfirm, swalRequestError } from "@/shared/utils/swal";
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/utils/swal", () => ({ swalAlert: vi.fn(), swalConfirm: vi.fn(), swalRequestError: vi.fn() }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/prospective/project/stores/prospectiveProject", () => ({ PROJECT_PREFIX_CONTENT_TYPE: "PROSPECTIVE_PROJECT", useProspectiveProjectStore: () => projectStore }));
vi.mock("@/features/attachable/stores/personalPrefixOptions", () => ({ usePersonalPrefixOptionsStore: () => prefixStore }));
import { useKeepData } from "./useKeepData";
import { useKeepProjects } from "./useKeepProjects";
import type { KeepItem } from "./useKeepProjection";
const FIXTURE_ID = 101;
const FIXTURE_PROJECT_ID = 10;
const projectStore = { openProjects: [{ id: FIXTURE_PROJECT_ID }], fetchProjects: vi.fn() };
const prefixStore = { fetchOptions: vi.fn() };
/** 가상 데이터로 요청 종류·성공 후 조회 횟수·Project 범위 조정을 확인한다. */
describe("웹 Keep 조회·쓰기와 Project 연결", () => {
  beforeEach(() => { vi.resetAllMocks(); vi.mocked(axios.get).mockResolvedValue({ data: { rslt: true, rsltList: [{ id: FIXTURE_ID }] } }); });
  it("목록은 전체 범위를 조회하고 서버 거부 시 읽던 목록을 보존한다", async () => {
    const data = useKeepData(); await data.fetchList();
    expect(axios.get).toHaveBeenCalledWith("/api/prospective/keeps", { params: { scope: "all" } });
    vi.mocked(axios.get).mockResolvedValueOnce({ data: { rslt: false, message: "fixture rejected" } });
    await data.fetchList(); expect(data.error.value).toBe("fixture rejected"); expect(data.list.value).toEqual([{ id: FIXTURE_ID }]);
  });
  it("상태·라이프사이클·Project 이동 성공마다 목록을 한 번 조회한다", async () => {
    const data = useKeepData();
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: true } });
    vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: true } });
    vi.mocked(axios.patch).mockResolvedValueOnce({ data: { rslt: true } });
    await data.toggleState(FIXTURE_ID, "IMPRTC"); await data.setLifecycle(FIXTURE_ID, "RESOLVED"); await data.moveKeepProject(FIXTURE_ID, FIXTURE_PROJECT_ID);
    expect(axios.get).toHaveBeenCalledTimes(3);
    expect(axios.post).toHaveBeenCalledWith("/api/states", { id: FIXTURE_ID, contentType: "PROSPECTIVE_KEEP", stateKey: "IMPRTC" });
    expect(axios.patch).toHaveBeenCalledWith(`/api/prospective/keep/${FIXTURE_ID}/project`, { projectId: FIXTURE_PROJECT_ID });
  });
  it("말머리 변경·해제는 말머리 경로만 PATCH 하고 성공마다 목록을 한 번 조회하며 거부는 재조회하지 않는다", async () => {
    const data = useKeepData();
    vi.mocked(axios.patch).mockResolvedValueOnce({ data: { rslt: true } }).mockResolvedValueOnce({ data: { rslt: true } });
    await data.changeKeepPrefix(FIXTURE_ID, 7); await data.changeKeepPrefix(FIXTURE_ID, null);
    expect(axios.patch).toHaveBeenNthCalledWith(1, `/api/prospective/keep/${FIXTURE_ID}/prefix`, { prefixId: 7 });
    expect(axios.patch).toHaveBeenNthCalledWith(2, `/api/prospective/keep/${FIXTURE_ID}/prefix`, { prefixId: null });
    expect(axios.get).toHaveBeenCalledTimes(2);
    vi.mocked(axios.patch).mockResolvedValueOnce({ data: { rslt: false } });
    await data.changeKeepPrefix(FIXTURE_ID, 7);
    expect(swalAlert).toHaveBeenCalledWith("prospective.keep.prefix.change.failure"); expect(axios.get).toHaveBeenCalledTimes(2);
  });
  it("쓰기 거부·오류와 삭제 취소는 목록을 재조회하지 않는다", async () => {
    const data = useKeepData();
    vi.mocked(axios.put).mockResolvedValueOnce({ data: { rslt: false, message: "fixture rejected" } });
    await data.setLifecycle(FIXTURE_ID, "OPEN"); expect(swalAlert).toHaveBeenCalledWith("fixture rejected");
    const error = new Error("fixture failure"); vi.mocked(axios.post).mockRejectedValueOnce(error);
    await data.toggleState(FIXTURE_ID, "IMPRTC"); expect(swalRequestError).toHaveBeenCalledWith(error);
    vi.mocked(swalConfirm).mockResolvedValueOnce(false); await data.deleteKeep(FIXTURE_ID);
    expect(axios.delete).not.toHaveBeenCalled(); expect(axios.get).not.toHaveBeenCalled();
  });
  it("Project 개수와 선택 범위를 맞추고 말머리·Project를 함께 재조회한다", async () => {
    const list = ref<KeepItem[]>([{ id: 1, projectId: FIXTURE_PROJECT_ID }, { id: 2, projectId: FIXTURE_PROJECT_ID }, { id: 3 }]);
    const selected = ref<"UNASSIGNED" | "ALL" | number>(99), fetchList = vi.fn(async () => {});
    const projects = useKeepProjects(list, selected, fetchList);
    expect(projects.projectKeepCounts.value).toEqual({ [FIXTURE_PROJECT_ID]: 2 });
    projects.handleProjectsChanged(); expect(selected.value).toBe("UNASSIGNED"); expect(fetchList).toHaveBeenCalledTimes(1);
    await projects.refreshProjectPrefixes();
    expect(prefixStore.fetchOptions).toHaveBeenCalledWith("PROSPECTIVE_PROJECT", true);
    expect(projectStore.fetchProjects).toHaveBeenCalledTimes(1); expect(projects.projectError.value).toBeNull();
  });
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

it.each([true, false])("초기 조회보다 마지막 말머리 새로고침의 성공·실패 안내를 우선한다 (%s)", async (latestFails) => {
  const older = deferred<void>(), change = deferred<void>(), close = deferred<void>();
  projectStore.fetchProjects.mockReset().mockReturnValueOnce(older.promise).mockReturnValueOnce(change.promise)
    .mockReturnValueOnce(close.promise);
  prefixStore.fetchOptions.mockReset().mockResolvedValue(true);
  const projects = useKeepProjects(ref<KeepItem[]>([]), ref("ALL"), vi.fn(async () => {}));
  const first = projects.loadProjects();
  const changed = projects.refreshProjectPrefixes();
  const closed = projects.refreshProjectPrefixes();
  if (latestFails) close.reject(new Error("synthetic latest failure"));
  else close.resolve();
  await closed;
  change.resolve();
  if (latestFails) older.resolve();
  else older.reject(new Error("synthetic earlier failure"));
  await Promise.all([first, changed]);
  expect(projects.projectError.value).toBe(latestFails ? "prospective.project.list.failure" : null);
  expect(projectStore.fetchProjects).toHaveBeenCalledTimes(3);
});
