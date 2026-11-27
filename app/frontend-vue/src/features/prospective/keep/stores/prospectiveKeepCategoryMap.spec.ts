import { beforeEach, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { PROSPECTIVE_KEEP_CATEGORY_MAP_URL, useProspectiveKeepCategoryMapStore } from "./prospectiveKeepCategoryMap";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
const get = vi.mocked(axios.get);
const FIXTURE_OLD = { FIXTURE_OLD_TAG: ["A"] };
const FIXTURE_NEW = { FIXTURE_NEW_TAG: ["B"] };
const response = (map: Record<string, string[]>) => ({ data: { rslt: true, rsltMap: map } });
function deferred() {
  let resolve!: (data: ReturnType<typeof response>) => void;
  const promise = new Promise<ReturnType<typeof response>>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => { setActivePinia(createPinia()); get.mockReset(); });

it.each([true, false])("등록 모달 초기 조회가 저장 후 새 추천을 덮지 않는다 (%s)", async (oldFirst) => {
  const old = deferred(), fresh = deferred();
  get.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const store = useProspectiveKeepCategoryMapStore();
  const initial = store.ensure();
  const shared = store.ensure();
  expect(get).toHaveBeenCalledTimes(1);
  const saved = store.refresh();
  if (oldFirst) {
    old.resolve(response(FIXTURE_OLD)); await initial;
    expect(store.categoryMap).toEqual({});
    const pending = store.ensure();
    expect(get).toHaveBeenCalledTimes(2);
    fresh.resolve(response(FIXTURE_NEW));
    await pending;
  } else {
    fresh.resolve(response(FIXTURE_NEW)); await saved;
    old.resolve(response(FIXTURE_OLD));
  }
  await Promise.all([initial, shared, saved]);
  expect(store.categoryMap).toEqual(FIXTURE_NEW);
  expect(await store.ensure()).toEqual(FIXTURE_NEW);
  expect(get.mock.calls).toEqual([[PROSPECTIVE_KEEP_CATEGORY_MAP_URL], [PROSPECTIVE_KEEP_CATEGORY_MAP_URL]]);
});

it("실패는 직전 추천을 남기고 다시 조회하며 세션 초기화는 진행 중 값도 버린다", async () => {
  const store = useProspectiveKeepCategoryMapStore();
  get.mockResolvedValueOnce(response(FIXTURE_OLD)).mockRejectedValueOnce(new Error("FIXTURE_FAILURE"));
  await store.ensure();
  await store.refresh();
  expect(store.categoryMap).toEqual(FIXTURE_OLD);
  const pending = deferred();
  get.mockReturnValueOnce(pending.promise);
  const reloaded = store.ensure();
  expect(get).toHaveBeenCalledTimes(3);
  store.reset();
  pending.resolve(response(FIXTURE_NEW)); await reloaded;
  expect(store.categoryMap).toEqual({});
});
