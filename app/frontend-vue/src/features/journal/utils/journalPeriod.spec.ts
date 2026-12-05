/** 가상 날짜로 URL 기간 우선순위·경계값·조회 전 상태 반영 계약을 검증한다. */
import { describe, expect, it, vi } from "vitest";
import { resolveJournalPeriod, journalPeriodRoute } from "./journalPeriod";
import { refreshJournalDaysForRoute } from "./journalDayRefresh";
const FIXTURE_DATE = "2024-02-29";
const FIXTURE_WEEK = "2023-12-25";
const FIXTURE_CURRENT = { yy: 2025, mnth: 7, weekStartDt: "2025-07-07" };
describe("저널 기간 공통 해석", () => {
  it("일간 URL은 갱신 대상 날짜보다 우선하며 윤일의 연월을 파생한다", () => {
    const period = resolveJournalPeriod({ name: "journal-daily-tab", query: { stdrdDt: FIXTURE_DATE } }, FIXTURE_CURRENT, "2022-01-01");
    expect(period).toEqual({ viewType: "DAILY", yy: 2024, mnth: 2, stdrdDt: FIXTURE_DATE });
    expect(journalPeriodRoute(period!)).toEqual({ name: "journal-daily-tab", query: { stdrdDt: FIXTURE_DATE } });
  });
  it("일간 URL 생략 시 지정된 갱신 대상 날짜를 사용한다", () => {
    expect(resolveJournalPeriod({ name: "journal-daily", query: {} }, FIXTURE_CURRENT, FIXTURE_DATE)?.stdrdDt).toBe(FIXTURE_DATE);
  });
  it("주간은 URL 주 시작일과 그 연월을 사용한다", () => {
    const period = resolveJournalPeriod({ name: "journal-weekly", query: { weekStartDt: [FIXTURE_WEEK] } }, FIXTURE_CURRENT);
    expect(period).toMatchObject({ viewType: "WEEKLY", yy: 2023, mnth: 12, weekStartDt: FIXTURE_WEEK });
    expect(journalPeriodRoute(period!).query).toEqual({ weekStartDt: FIXTURE_WEEK });
  });
  it("주간 기준일만 있으면 소속 주를 구하고 기간 없는 진입은 현재 주를 유지한다", () => {
    expect(resolveJournalPeriod({ name: "journal-weekly", query: { stdrdDt: FIXTURE_DATE } }, FIXTURE_CURRENT)?.weekStartDt).toBe("2024-02-26");
    expect(resolveJournalPeriod({ name: "journal-weekly", query: {} }, FIXTURE_CURRENT)?.weekStartDt).toBe(FIXTURE_CURRENT.weekStartDt);
  });
  it("월간·달력은 배열 query를 해석하고 유효하지 않은 월은 현재 월을 유지한다", () => {
    expect(resolveJournalPeriod({ name: "journal-monthly", query: { yy: ["2024"], mnth: "13" } }, FIXTURE_CURRENT)).toEqual({ viewType: "LIST", yy: 2024, mnth: 7 });
    expect(resolveJournalPeriod({ name: "journal-calendar", query: { yy: "2024", mnth: "2" } }, FIXTURE_CURRENT)).toEqual({ viewType: "CAL", yy: 2024, mnth: 2 });
  });
  it("조회 전에 기간을 상태에 반영하고 목록을 한 번 조회한다", async () => {
    const store = { ...FIXTURE_CURRENT, dailyStdrdDt: "", setViewType: vi.fn(), fetchDays: vi.fn(async () => {
      expect([store.yy, store.mnth, store.dailyStdrdDt]).toEqual([2024, 2, FIXTURE_DATE]);
    }) };
    await refreshJournalDaysForRoute(store, { name: "journal-daily-tab", query: { stdrdDt: FIXTURE_DATE } });
    expect(store.fetchDays).toHaveBeenCalledTimes(1);
    expect(store.setViewType).toHaveBeenCalledWith("DAILY");
  });
  it("일자 화면 밖의 재조회는 현재 조회 경로를 유지한다", async () => {
    const store = { ...FIXTURE_CURRENT, setViewType: vi.fn(), fetchDays: vi.fn(async () => {}) };
    await refreshJournalDaysForRoute(store, { name: "journal-meta", query: {} });
    expect(store.setViewType).not.toHaveBeenCalled();
    expect(store.fetchDays).toHaveBeenCalledWith();
  });
});
