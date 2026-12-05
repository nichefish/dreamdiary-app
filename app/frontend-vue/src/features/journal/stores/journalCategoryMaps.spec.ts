/**
 * journalCategoryMaps — 앱 세션 categoryMap SSOT 계약.
 * preload·ensure(미적재만 HTTP)·sync·applyFromSaveResponse·reset.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));

import {
  CATEGORY_MAP_URL_DAY_TAG,
  CATEGORY_MAP_URL_DAY_META,
  CATEGORY_MAP_URL_ENTRY_DIARY,
  CATEGORY_MAP_URL_ENTRY_DREAM,
  useJournalCategoryMapStore,
} from "./journalCategoryMaps";

const mockedGet = vi.mocked(axios.get);

describe("journalCategoryMaps", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockedGet.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ensure 는 미적재 시에만 HTTP 하고 두 번째 호출은 캐시를 쓴다", async () => {
    mockedGet.mockResolvedValue({
      data: { rslt: true, rsltMap: { alpha: ["A"] } },
    });
    const store = useJournalCategoryMapStore();

    await store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    await store.ensure(CATEGORY_MAP_URL_DAY_TAG);

    expect(mockedGet).toHaveBeenCalledTimes(1);
    expect(mockedGet).toHaveBeenCalledWith(CATEGORY_MAP_URL_DAY_TAG);
    expect(store.dayTagCategoryMap).toEqual({ alpha: ["A"] });
  });

  it("같은 URL의 동시 ensure 는 진행 중 HTTP 요청을 공유한다", async () => {
    let resolveRequest!: (value: { data: { rslt: boolean; rsltMap: Record<string, string[]> } }) => void;
    mockedGet.mockReturnValue(new Promise((resolve) => {
      resolveRequest = resolve;
    }));
    const store = useJournalCategoryMapStore();

    const first = store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    const second = store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    resolveRequest({ data: { rslt: true, rsltMap: { shared: ["A"] } } });

    await expect(Promise.all([first, second])).resolves.toEqual([
      { shared: ["A"] },
      { shared: ["A"] },
    ]);
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });

  it("preloadAll 은 저널 소유 4종 URL 을 조회한다", async () => {
    mockedGet.mockResolvedValue({ data: { rslt: true, rsltMap: {} } });
    const store = useJournalCategoryMapStore();

    await store.preloadAll();

    expect(mockedGet).toHaveBeenCalledTimes(4);
  });

  it("syncAll 은 서버에서 다시 적재한다", async () => {
    mockedGet
      .mockResolvedValueOnce({ data: { rslt: true, rsltMap: { old: ["X"] } } })
      .mockResolvedValue({ data: { rslt: true, rsltMap: { neu: ["Y"] } } });
    const store = useJournalCategoryMapStore();

    await store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    expect(store.dayTagCategoryMap).toEqual({ old: ["X"] });

    await store.syncAll();

    expect(store.dayTagCategoryMap).toEqual({ neu: ["Y"] });
    expect(mockedGet.mock.calls.length).toBeGreaterThan(1);
  });

  it("applyFromSaveResponse 는 rsltMap 으로 세션 map 을 교체한다", () => {
    const store = useJournalCategoryMapStore();
    store.applyFromSaveResponse(
      {
        dayTagCategoryMap: { day: ["D"] },
        entryTagCategoryMap: { entry: ["E"] },
      },
      "JOURNAL_DIARY",
    );

    expect(store.dayTagCategoryMap).toEqual({ day: ["D"] });
    expect(store.entryDiaryCategoryMap).toEqual({ entry: ["E"] });
  });

  it("reset 이후 ensure 는 다시 HTTP 한다", async () => {
    mockedGet.mockResolvedValue({ data: { rslt: true, rsltMap: {} } });
    const store = useJournalCategoryMapStore();

    await store.ensure(CATEGORY_MAP_URL_ENTRY_DIARY);
    store.reset();
    await store.ensure(CATEGORY_MAP_URL_ENTRY_DIARY);

    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it("reset 전에 시작한 응답은 새 세션 map 을 덮지 않는다", async () => {
    let resolveOldRequest!: (value: { data: { rslt: boolean; rsltMap: Record<string, string[]> } }) => void;
    mockedGet
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveOldRequest = resolve;
      }))
      .mockResolvedValueOnce({ data: { rslt: true, rsltMap: { current: ["B"] } } });
    const store = useJournalCategoryMapStore();

    const oldRequest = store.ensure(CATEGORY_MAP_URL_DAY_META);
    store.reset();
    await store.ensure(CATEGORY_MAP_URL_DAY_META);
    resolveOldRequest({ data: { rslt: true, rsltMap: { stale: ["A"] } } });
    await oldRequest;

    expect(mockedGet).toHaveBeenCalledTimes(2);
    expect(store.dayMetaCategoryMap).toEqual({ current: ["B"] });
  });

  it("저장 응답으로 교체한 map 은 진행 중 조회의 늦은 응답이 덮지 않는다", async () => {
    let resolveRequest!: (value: { data: { rslt: boolean; rsltMap: Record<string, string[]> } }) => void;
    mockedGet.mockReturnValue(new Promise((resolve) => {
      resolveRequest = resolve;
    }));
    const store = useJournalCategoryMapStore();

    const request = store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    store.applyFromSaveResponse({ dayTagCategoryMap: { saved: ["B"] } });
    resolveRequest({ data: { rslt: true, rsltMap: { stale: ["A"] } } });
    await request;

    expect(store.dayTagCategoryMap).toEqual({ saved: ["B"] });
    await store.ensure(CATEGORY_MAP_URL_DAY_TAG);
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });

  it("mapForEntryContentType 은 DIARY/DREAM 만 반환하고 NOTE 는 null", async () => {
    mockedGet.mockResolvedValue({
      data: { rslt: true, rsltMap: { t: ["C"] } },
    });
    const store = useJournalCategoryMapStore();
    await store.ensure(CATEGORY_MAP_URL_ENTRY_DIARY);

    expect(store.mapForEntryContentType("JOURNAL_DIARY")).toEqual({ t: ["C"] });
    expect(store.mapForEntryContentType("JOURNAL_NOTE")).toBeNull();
    expect(store.mapForEntryContentType("JOURNAL_DREAM")).toEqual({});
  });
});

const FIXTURE_PREVIOUS = {FIXTURE_OLD: ["OLD"]};
const FIXTURE_CURRENT = {FIXTURE_NEW: ["NEW"]};
const FIXTURE_SAVED = {FIXTURE_SAVED: ["SAVED"]};
const ok = (data: Record<string, string[]>) => ({data: {rslt: true, rsltMap: data}});

describe("카테고리 적재 실패 복구", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockedGet.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([true, false])("첫 요청 실패 뒤 다음 진입에서 성공한 빈 맵을 캐시한다: transport=%s", async (transport) => {
    if (transport) mockedGet.mockRejectedValueOnce(new Error("FIXTURE_LOAD_FAILURE"));
    else mockedGet.mockResolvedValueOnce({data: {rslt: false}});
    mockedGet.mockResolvedValueOnce(ok({}));
    const store = useJournalCategoryMapStore();
    await store.ensure(CATEGORY_MAP_URL_ENTRY_DREAM);
    await store.ensure(CATEGORY_MAP_URL_ENTRY_DREAM);
    await store.ensure(CATEGORY_MAP_URL_ENTRY_DREAM);
    expect(mockedGet).toHaveBeenCalledTimes(2);
    expect(store.entryDreamCategoryMap).toEqual({});
  });

  it("수동 동기화는 실패한 항목만 기존 값을 유지하며 부분·전체 실패를 구분한다", async () => {
    const store = useJournalCategoryMapStore();
    mockedGet.mockResolvedValue(ok(FIXTURE_PREVIOUS));
    await store.preloadAll();
    mockedGet.mockImplementation((url) => Promise.resolve(url === CATEGORY_MAP_URL_ENTRY_DREAM
      ? {data: {rslt: false}} : ok(FIXTURE_CURRENT)));
    expect(await store.syncAll()).toEqual("partial");
    expect(store.entryDreamCategoryMap).toEqual(FIXTURE_PREVIOUS);
    expect(store.entryDiaryCategoryMap).toEqual(FIXTURE_CURRENT);
    mockedGet.mockRejectedValue(new Error("FIXTURE_FULL_FAILURE"));
    expect(await store.syncAll()).toEqual("failed");
    expect(store.entryDreamCategoryMap).toEqual(FIXTURE_PREVIOUS);
    expect(store.entryDiaryCategoryMap).toEqual(FIXTURE_CURRENT);
    expect(mockedGet).toHaveBeenCalledTimes(12);
  });

  it("늦은 동기화는 새 동기화·저장·로그아웃을 덮거나 알림을 내지 않는다", async () => {
    const store = useJournalCategoryMapStore();
    let finish!: (value: ReturnType<typeof ok>) => void;
    const slow = new Promise<ReturnType<typeof ok>>((resolve) => { finish = resolve; });
    mockedGet.mockReturnValue(slow);
    const earlier = store.syncAll();
    mockedGet.mockResolvedValue(ok(FIXTURE_CURRENT));
    expect(await store.syncAll()).toEqual("success");
    finish(ok(FIXTURE_PREVIOUS));
    expect(await earlier).toBeNull();
    expect(store.dayTagCategoryMap).toEqual(FIXTURE_CURRENT);

    let finishSaveRace!: (value: ReturnType<typeof ok>) => void;
    mockedGet.mockImplementation((url) => url === CATEGORY_MAP_URL_DAY_TAG
      ? new Promise((resolve) => { finishSaveRace = resolve; }) : Promise.resolve(ok(FIXTURE_CURRENT)));
    const saving = store.syncAll();
    store.applyFromSaveResponse({dayTagCategoryMap: FIXTURE_SAVED});
    finishSaveRace(ok(FIXTURE_PREVIOUS));
    await saving;
    expect(store.dayTagCategoryMap).toEqual(FIXTURE_SAVED);

    let finishLoggedOut!: (value: ReturnType<typeof ok>) => void;
    mockedGet.mockReturnValue(new Promise((resolve) => { finishLoggedOut = resolve; }));
    const oldSession = store.syncAll();
    store.reset();
    finishLoggedOut(ok(FIXTURE_PREVIOUS));
    expect(await oldSession).toBeNull();
    expect(store.dayTagCategoryMap).toEqual({});
  });
});
