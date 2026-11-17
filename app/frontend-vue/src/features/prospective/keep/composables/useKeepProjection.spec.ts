import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";
import { useKeepProjection, type KeepItem } from "./useKeepProjection";
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
const FIXTURE_NOW = new Date("2024-03-01T00:00:00Z");
/** 가상 Keep으로 필터 교집합·안정 정렬·scope 수명을 확인한다. */
describe("웹 Keep 투영", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(FIXTURE_NOW); });
  afterEach(() => { vi.useRealTimers(); });
  it("Project·말머리·태그·중요·검색 조건을 AND로 적용한다", () => {
    const scope = effectScope();
    const list = ref<KeepItem[]>([
      { id: 1, title: "가상 항목", projectId: 10, prefix: { id: 20, name: "가상 말머리" }, tag: { list: [{ tagId: 30 }] }, state: { list: [{ stateKey: "IMPRTC" }] } },
      { id: 2, title: "가상 항목", projectId: 10 },
      { id: 3, title: "가상 항목" },
    ]);
    const p = scope.run(() => useKeepProjection(list))!;
    expect(p.filtered.value.map(x => x.id)).toEqual([3]);
    p.selectedProjectScope.value = 10; p.filterPrefixId.value = 20; p.filterTagId.value = 30; p.filterImportant.value = true; p.keyword.value = "가상";
    expect(p.filtered.value.map(x => x.id)).toEqual([1]);
    p.keyword.value = "다른 문구"; expect(p.filtered.value).toEqual([]);
    scope.stop();
  });
  it("진행 항목 기한 정렬을 유지하고 scope 종료 시 만료 타이머를 해제한다", () => {
    const scope = effectScope();
    const p = scope.run(() => useKeepProjection(ref<KeepItem[]>([
      { id: 1 }, { id: 2, expireDt: "2024-03-02" }, { id: 3 },
      { id: 4, lifecycle: { lifecycleKey: "RESOLVED", resolvedAt: "2024-02-29T23:30:00Z" } },
    ])))!;
    expect(p.openItems.value.map(x => x.id)).toEqual([2, 1, 3]);
    expect(p.recentItems.value.map(x => x.id)).toEqual([4]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    scope.stop(); expect(vi.getTimerCount()).toBe(0);
  });
});
