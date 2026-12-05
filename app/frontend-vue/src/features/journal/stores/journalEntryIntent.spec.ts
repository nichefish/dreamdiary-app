import { beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { swalRequestError } from "@/shared/utils/swal";
import { createJournalModalEntry } from "./journalModalEntry";
import { createJournalModalReflection } from "./journalModalReflection";

vi.mock("axios", () => ({default: {get: vi.fn()}}));
vi.mock("@/shared/auth/sessionPing", () => ({assertAuthenticatedBeforeModal: vi.fn()}));
vi.mock("@/shared/utils/swal", () => ({swalRequestError: vi.fn()}));

const FIXTURE_A = 71;
const FIXTURE_B = 72;
const FIXTURE_ERROR = new Error("FIXTURE_EDIT_FAILURE");
const get = vi.mocked(axios.get);
const auth = vi.mocked(assertAuthenticatedBeforeModal);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function defer<T>() {
  let resolve!: (result: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
}
function response(id: number, contentType = "JOURNAL_DIARY") {
  return {data: {rslt: true, rsltObj: {id, contentType, title: "FIXTURE_TITLE"}}};
}
function fixture() {
  const reflection = createJournalModalReflection((key) => key);
  const prefixes = vi.fn().mockResolvedValue(true);
  const category = vi.fn().mockResolvedValue({});
  return {reflection, prefixes, category, store: createJournalModalEntry({
    t: (key) => key, ensureCategoryMap: category, mapForEntryContentType: () => null,
    personalPrefixOptionsStore: {optionsFor: () => [], hasFailed: () => false, fetchOptions: prefixes},
    openReflectionRegist: reflection.openReflectionRegist,
  })};
}

describe("엔트리 수정 의도 소유권", () => {
  beforeEach(() => {
    get.mockReset();
    auth.mockReset().mockResolvedValue(true);
    vi.mocked(swalRequestError).mockClear();
  });

  it.each([false, true])("나중에 선택한 엔트리의 폼과 저장 대상 ID를 유지한다: stale failure=%s", async (failure) => {
    const {store} = fixture();
    const a = defer<ReturnType<typeof response>>();
    get.mockReturnValueOnce(a.promise).mockResolvedValueOnce(response(FIXTURE_B));
    const first = store.openEntryModify(FIXTURE_A);
    await flush();
    expect(get).toHaveBeenCalledWith("/api/journal/entry/71");
    await store.openEntryModify(FIXTURE_B);
    if (failure) a.reject(FIXTURE_ERROR); else a.resolve(response(FIXTURE_A));
    await first;
    expect(store.entryRegistOpen.value).toBe(true);
    expect(store.entryRegistModel.value?.id).toBe(FIXTURE_B);
    expect(store.entryRegistLoading.value).toBe(false);
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("닫기와 새 작성은 인증과 메타데이터 대기를 무효화한다", async () => {
    const {store, category} = fixture();
    const lateAuth = defer<boolean>();
    auth.mockReturnValueOnce(lateAuth.promise);
    const pending = store.openEntryModify(FIXTURE_A);
    store.closeEntryRegist();
    lateAuth.resolve(true);
    await pending;
    expect(get).not.toHaveBeenCalled();

    const metadata = defer<Record<string, string[]>>();
    category.mockReturnValueOnce(metadata.promise);
    get.mockResolvedValueOnce(response(FIXTURE_A));
    const editing = store.openEntryModify(FIXTURE_A);
    await flush();
    expect(store.entryRegistLoading.value).toBe(true);
    await store.openEntryRegist({contentType: "JOURNAL_NOTE"});
    metadata.reject(FIXTURE_ERROR);
    await editing;
    expect(store.entryRegistOpen.value).toBe(true);
    expect(store.entryRegistModel.value?.id).toBeUndefined();
    expect(store.entryRegistModel.value?.contentType).toBe("JOURNAL_NOTE");
    expect(swalRequestError).not.toHaveBeenCalled();
  });

  it("수정에서 위임된 해석 조회가 대기할 때 다른 엔트리를 선택하면 이전 해석을 열지 않는다", async () => {
    const {store, reflection} = fixture();
    const old = defer<ReturnType<typeof response>>();
    get.mockResolvedValueOnce(response(FIXTURE_A, "JOURNAL_REFLECTION"))
      .mockReturnValueOnce(old.promise).mockResolvedValueOnce(response(FIXTURE_B, "JOURNAL_NOTE"));
    const editing = store.openEntryModify(FIXTURE_A);
    await flush();
    expect(get).toHaveBeenNthCalledWith(2, "/api/journal/reflection/71");
    await store.openEntryModify(FIXTURE_B);
    old.resolve(response(FIXTURE_A, "JOURNAL_REFLECTION")); await editing;
    expect(store.entryRegistModel.value?.id).toBe(FIXTURE_B);
    expect(reflection.reflectionRegistOpen.value).toBe(false);
  });

  it.each(["JOURNAL_DIARY", "JOURNAL_DREAM", "JOURNAL_NOTE"])("현재 수정은 %s 모델과 메타데이터를 사용한다", async (kind) => {
    const {store, prefixes} = fixture();
    get.mockResolvedValueOnce(response(FIXTURE_B, kind));
    await store.openEntryModify(FIXTURE_B);
    expect(store.entryRegistModel.value).toMatchObject({id: FIXTURE_B, contentType: kind, prefixContentType: kind});
    expect(prefixes).toHaveBeenCalledTimes(1);
    expect(prefixes).toHaveBeenCalledWith(kind);
  });

  it("현재 수정 실패는 오류를 표시하고 승인된 해석 위임 경로는 열린다", async () => {
    const {store, reflection} = fixture();
    get.mockRejectedValueOnce(FIXTURE_ERROR);
    await store.openEntryModify(FIXTURE_A);
    expect(store.entryRegistOpen.value).toBe(false);
    expect(swalRequestError).toHaveBeenCalledWith(FIXTURE_ERROR, "journal.entry.modify.load.failure");
    get.mockResolvedValueOnce(response(FIXTURE_B, "JOURNAL_REFLECTION"))
      .mockResolvedValueOnce(response(FIXTURE_B, "JOURNAL_REFLECTION"));
    await store.openEntryModify(FIXTURE_B);
    expect(reflection.reflectionRegistOpen.value).toBe(true);
    expect(reflection.reflectionRegistModel.value?.id).toBe(FIXTURE_B);
  });
});
