import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { useProspectiveProjectStore } from "./prospectiveProject";

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("prospectiveProject store", () => {
  const mockedGet = vi.mocked(axios.get);
  const mockedPost = vi.mocked(axios.post);
  const mockedPut = vi.mocked(axios.put);
  const mockedDelete = vi.mocked(axios.delete);

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mockedGet.mockResolvedValue({
      data: { rslt: true, rsltList: [{ id: 11, title: "가상 프로젝트", sortOrder: 1 }] },
    });
  });

  it("Project 전체 목록을 서버 전역 순서대로 보관한다", async () => {
    const store = useProspectiveProjectStore();
    await store.fetchProjects();
    expect(mockedGet).toHaveBeenCalledWith("/api/prospective/projects");
    expect(store.projects).toEqual([{ id: 11, title: "가상 프로젝트", sortOrder: 1 }]);
  });

  it("OPEN Project만 작업공간 탭 대상으로 투영한다", async () => {
    mockedGet.mockResolvedValueOnce({
      data: {
        rslt: true,
        rsltList: [
          { id: 11, title: "진행 프로젝트", sortOrder: 1, lifecycle: { lifecycleKey: "OPEN" } },
          { id: 12, title: "보류 프로젝트", sortOrder: 2, lifecycle: { lifecycleKey: "PENDING" } },
          { id: 13, title: "기존 프로젝트", sortOrder: 3 },
        ],
      },
    });
    const store = useProspectiveProjectStore();

    await store.fetchProjects();

    expect(store.openProjects.map((project) => project.id)).toEqual([11, 13]);
  });

  it("등록과 수정은 multipart 요청 뒤 목록을 다시 조회한다", async () => {
    mockedPost.mockResolvedValue({ data: { rslt: true } });
    const store = useProspectiveProjectStore();

    await store.saveProject({ title: "새 프로젝트", description: "가상 설명", prefixId: 7 });
    await store.saveProject({ id: 11, title: "수정 프로젝트", description: "가상 설명", prefixId: null });

    expect(mockedPost.mock.calls[0]?.[0]).toBe("/api/prospective/projects");
    expect(mockedPost.mock.calls[1]?.[0]).toBe("/api/prospective/project/11");
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it("말머리 선택 해제도 빈 prefixId로 항상 전송한다", async () => {
    mockedPost.mockResolvedValue({ data: { rslt: true } });
    const store = useProspectiveProjectStore();

    await store.saveProject({ title: "말머리 선택", description: "", prefixId: 7 });
    await store.saveProject({ id: 11, title: "말머리 해제", description: "", prefixId: null });

    const selected = mockedPost.mock.calls[0]?.[1] as FormData;
    const cleared = mockedPost.mock.calls[1]?.[1] as FormData;
    expect(selected.get("prefixId")).toBe("7");
    expect(cleared.has("prefixId")).toBe(true);
    expect(cleared.get("prefixId")).toBe("");
  });

  it("삭제와 전체 순서 변경 뒤 목록을 다시 조회한다", async () => {
    mockedDelete.mockResolvedValue({ data: { rslt: true } });
    mockedPut.mockResolvedValue({ data: { rslt: true } });
    const store = useProspectiveProjectStore();

    await store.deleteProject(11);
    await store.reorderProjects([12, 11]);

    expect(mockedDelete).toHaveBeenCalledWith("/api/prospective/project/11");
    expect(mockedPut).toHaveBeenCalledWith("/api/prospective/projects/sort-orders", [12, 11]);
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it("Project lifecycle을 공통 API로 변경한 뒤 전체 목록을 다시 조회한다", async () => {
    mockedPut.mockResolvedValue({ data: { rslt: true } });
    const store = useProspectiveProjectStore();

    await store.setProjectLifecycle(11, "PENDING");

    expect(mockedPut).toHaveBeenCalledWith("/api/lifecycles", {
      id: 11,
      contentType: "PROSPECTIVE_PROJECT",
      lifecycleKey: "PENDING",
    });
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe("overlapping project list reads", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(axios.get).mockReset();
  });

  it.each([true, false])("only the latest read owns results and loading (latest first=%s)", async (latestFirst) => {
    const olderData = { data: { rslt: true, rsltList: [{ id: 1, title: "old fixture" }] } };
    const newerData = { data: { rslt: true, rsltList: [{ id: 1, title: "new fixture" }] } };
    const older = deferred<typeof olderData>(), newer = deferred<typeof newerData>();
    vi.mocked(axios.get).mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const store = useProspectiveProjectStore();
    const before = store.fetchProjects(), after = store.fetchProjects();
    if (latestFirst) {
      newer.resolve(newerData); await after;
      older.resolve(olderData); await before;
    } else {
      older.resolve(olderData); await before;
      expect(store.loading).toBe(true);
      expect(store.projects).toEqual([]);
      newer.resolve(newerData); await after;
    }
    expect(store.loading).toBe(false);
    expect(store.projects[0].title).toBe("new fixture");
  });
});
