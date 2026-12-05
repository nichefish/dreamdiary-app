/** 실제 SFC의 공휴일 조회 함수를 실행해 응답 순서 계약을 검증한다. DOM·네트워크는 사용하지 않는다. */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const FIXTURE_HOLIDAY_A = "2024-02-01";
const FIXTURE_HOLIDAY_B = "2024-03-01";
function request() {
  let resolve!: (value: { data: { rsltObj: string[] } }) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<{ data: { rsltObj: string[] } }>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
/** SFC 내부 함수만 추출하며 조회 상태·axios를 테스트가 주입한다. */
function subject() {
  const source = readFileSync(resolve(__dirname, "JournalAside.vue"), "utf8").split('<script setup lang="ts">')[1].split('</script>')[0];
  const ast = ts.createSourceFile("aside.ts", source, ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "fetchMiniCalHolidays");
  if (!fn) throw new Error("holiday function missing");
  const get = vi.fn();
  const miniCalHolidays = { value: [] as string[] };
  const js = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const fetch = runInNewContext(js + "\nfetchMiniCalHolidays", { axios: { get }, miniCalHolidays, miniCalHolidaysRequestSeq: 0, console: { info: vi.fn(), error: vi.fn() } }) as (yy: number, mnth: number) => Promise<void>;
  return { get, miniCalHolidays, fetch };
}
describe("aside 공휴일 요청 순서", () => {
  it("이전 달의 늦은 성공을 폐기한다", async () => {
    const s = subject(), a = request(), b = request();
    s.get.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = s.fetch(2024, 2), last = s.fetch(2024, 3);
    b.resolve({ data: { rsltObj: [FIXTURE_HOLIDAY_B] } }); await last;
    a.resolve({ data: { rsltObj: [FIXTURE_HOLIDAY_A] } }); await first;
    expect(s.miniCalHolidays.value).toEqual([FIXTURE_HOLIDAY_B]);
    expect(s.get).toHaveBeenCalledTimes(2);
  });
  it("이전 달의 늦은 실패가 현재 달 공휴일을 비우지 않는다", async () => {
    const s = subject(), a = request(), b = request();
    s.get.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = s.fetch(2024, 2), last = s.fetch(2024, 3);
    b.resolve({ data: { rsltObj: [FIXTURE_HOLIDAY_B] } }); await last;
    a.reject(new Error("fixture stale failure")); await first;
    expect(s.miniCalHolidays.value).toEqual([FIXTURE_HOLIDAY_B]);
    s.get.mockRejectedValueOnce(new Error("fixture latest failure"));
    await s.fetch(2024, 4);
    expect(s.miniCalHolidays.value).toEqual([]);
  });
});
