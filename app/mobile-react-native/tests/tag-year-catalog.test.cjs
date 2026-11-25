const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const logContext = require("./helpers/httpLogContext.cjs");

const FIXTURE_TAG_ID = 71;
const FIXTURE_PAST = 2004;
const FIXTURE_CURRENT = new Date().getFullYear();
const FIXTURE_DAY = { stdrdDt: `${FIXTURE_PAST}-01-09` };
const turn = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  return [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)];
}

function fixture(kind = "day") {
  const years = [], days = [], warnings = [], slots = [], effects = [], scheduled = [];
  let cursor = 0;
  const same = (a, b) => a?.length === b.length && b.every((value, i) => Object.is(value, a[i]));
  const react = {
    useState(value) {
      const i = cursor++; if (!(i in slots)) slots[i] = value;
      return [slots[i], (next) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
    },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps };
      return slots[i].fn;
    },
    useMemo(fn) { return fn(); },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!same(effects[i]?.deps, deps)) scheduled.push(() => {
        effects[i]?.cleanup?.();
        effects[i] = { deps, cleanup: fn() };
      });
    }
  };
  const jsx = (type, props) => ({ type, props });
  const native = { StyleSheet: { create: (styles) => styles } };
  for (const name of ["ActivityIndicator", "Pressable", "RefreshControl", "ScrollView", "Text", "View"]) native[name] = name;
  const deps = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx }, "react-native": native,
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "../api/journalDayApi": {
      getJournalDayTagYears(id) { const reply = deferred(); years.push({ id, ...reply }); return reply.promise; },
      searchJournalDaysByTag(id, year) { const reply = deferred(); days.push({ id, year, ...reply }); return reply.promise; },
      searchEntries(params) { const reply = deferred(); days.push({ params, ...reply }); return reply.promise; }
    },
    "../api/tagApi": { getTagProfile: async () => null },
    "../utils/httpLogContext": logContext,
    "../api/client": { isUnauthorizedError: (error) => error.status === 401 },
    "../navigation/dailyHub": {},
    "../theme/colors": { colors: {} },
    "../types/journalDay": { displayTagsOf: () => [] },
    "../utils/date": { normalizeDateStr: (s) => s },
    "../utils/journalCopy": { entriesOfDay: (day) => day.fixtureEntries ?? [], copyDateLabel: (s) => s,
      buildResultListCopyText: (header, rows) => [...header, ...rows.map(x => x.stdrdDt)].join("\n") },
    "../components/journal/JournalTagChips": {},
    "../components/journal/JournalCopyShareBar": { JournalCopyShareBar: "JournalCopyShareBar" },
    "../components/journal/journalTagStyle": { TAG_CHIP_PALETTE: { day: {}, diary: {}, dream: {} } }
  };
  const src = fs.readFileSync(path.join(__dirname, "../src/screens/TagResultScreen.tsx"), "utf8");
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const exports = {};
  new Function("require", "exports", "console", js)((name) => {
    assert.ok(name in deps, name); return deps[name];
  }, exports, { warn: (...args) => warnings.push(args), error() {} });
  function render() {
    cursor = 0;
    const tree = exports.TagResultScreen({ navigation: {}, route: { params: { tagId: FIXTURE_TAG_ID, kind, name: "FIXTURE_TAG" } } });
    for (const effect of scheduled.splice(0)) effect();
    return nodes(tree);
  }
  function click(name) {
    const button = render().find((n) => n.type === "Pressable" &&
      nodes(n.props.children).some((child) => child.type === "Text" && [child.props.children].flat().join("") === name));
    assert.ok(button, name);
    button.props.onPress(); render();
  }
  function pull() { render().find((n) => n.props?.refreshControl).props.refreshControl.props.onRefresh(); render(); }
  function text() { return render().filter((n) => n.type === "Text").flatMap((n) => [n.props.children].flat().filter((c) => typeof c === "string" || typeof c === "number")).join(" "); }
  render();
  return { years, days, warnings, render, click, pull, text, close: () => effects.forEach((e) => e?.cleanup?.()) };
}

test("다른 연도를 누르면 현재 연도 새로고침과 표시·복사를 분리한다", async () => {
  const h = fixture();
  const present = { stdrdDt: FIXTURE_CURRENT + "-01-08", fixtureEntries: [{ entry: { id: 12, contentType: "JOURNAL_DIARY" } }] };
  const prior = { ...FIXTURE_DAY, fixtureEntries: [{ entry: { id: 14, contentType: "JOURNAL_DIARY" } }] };
  const copy = () => h.render().find(n => n.type === "JournalCopyShareBar")?.props.buildText();
  h.years[0].resolve({ rsltList: [FIXTURE_CURRENT, FIXTURE_PAST] }); await turn(); h.render();
  h.days[0].resolve({ rsltList: [present] }); await turn();
  assert.match(copy(), new RegExp(present.stdrdDt));
  h.pull();
  assert.match(copy(), new RegExp(present.stdrdDt));
  h.click(FIXTURE_PAST + "년");
  assert.doesNotMatch(h.text(), new RegExp(present.stdrdDt));
  assert.equal(copy(), undefined);
  assert.ok(h.render().some(n => n.type === "ActivityIndicator"));
  h.days[1].resolve({ rsltList: [present] }); await turn();
  assert.equal(copy(), undefined);
  h.days[2].resolve({ rsltList: [prior] }); await turn();
  assert.match(copy(), new RegExp(FIXTURE_PAST + "년"));
  assert.match(copy(), new RegExp(prior.stdrdDt));
  h.click("전체");
  assert.equal(copy(), undefined);
  h.days[3].reject(new Error("FIXTURE_RESULTS_FAILURE")); await turn();
  assert.match(h.text(), /FIXTURE_RESULTS_FAILURE/);
  h.click("다시 시도");
  assert.equal(h.days[4].year, null);
  h.days[4].resolve({ rsltList: [] }); await turn();
  assert.match(h.text(), /이 태그가 붙은 날이 없습니다/);
});

test("일자 태그 연도 실패와 빈 올해를 구분하고 전체에서 과거 기록을 볼 수 있다", async () => {
  const h = fixture();
  h.years[0].reject(new Error("FIXTURE_YEAR_CATALOG_FAILURE")); await turn(); h.render();
  assert.equal(h.days[0].year, FIXTURE_CURRENT);
  h.days[0].resolve({ rsltList: [] }); await turn();
  assert.match(h.text(), /연도 목록을 불러오지 못했습니다/);
  assert.doesNotMatch(h.text(), /이 태그가 붙은 날이 없습니다/);
  assert.equal(h.days.length, 1);
  h.click("전체");
  assert.equal(h.days[1].year, null);
  h.days[1].resolve({ rsltList: [FIXTURE_DAY] }); await turn();
  assert.match(h.text(), new RegExp(FIXTURE_DAY.stdrdDt));
  h.click("연도 목록 다시 시도");
  assert.equal(h.years.length, 2);
  assert.equal(h.days.length, 2);
  h.years[1].resolve({ rsltList: [FIXTURE_PAST] }); await turn();
  assert.doesNotMatch(h.text(), /연도 목록을 불러오지 못했습니다/);
  assert.match(h.text(), new RegExp(FIXTURE_PAST + "년"));
  assert.match(h.text(), new RegExp(FIXTURE_DAY.stdrdDt));
  assert.equal(h.days.length, 2);
});

test("일자 태그 연도 새로고침 실패는 마지막 성공 칩과 현재 필터를 유지한다", async () => {
  const h = fixture();
  h.years[0].resolve({ rsltList: [FIXTURE_CURRENT, FIXTURE_PAST] }); await turn(); h.render();
  assert.equal(h.days[0].year, FIXTURE_CURRENT);
  h.days[0].resolve({ rsltList: [] }); await turn();
  assert.match(h.text(), /이 태그가 붙은 날이 없습니다/);
  h.click(FIXTURE_PAST + "년");
  h.days[1].resolve({ rsltList: [FIXTURE_DAY] }); await turn();
  h.pull(); h.pull();
  h.years[2].resolve({ rsltList: [FIXTURE_PAST, 2003] });
  h.days[3].resolve({ rsltList: [FIXTURE_DAY] }); await turn();
  h.years[1].reject(new Error("FIXTURE_STALE_FAILURE"));
  h.days[2].resolve({ rsltList: [] }); await turn();
  assert.match(h.text(), /2003년/);
  assert.doesNotMatch(h.text(), /연도 목록을 불러오지 못했습니다/);
  assert.equal(h.warnings.length, 0);
  h.pull();
  h.years[3].resolve({ rslt: false }); h.days[4].resolve({ rsltList: [FIXTURE_DAY] }); await turn();
  assert.match(h.text(), /2003년/);
  assert.match(h.text(), /연도 목록을 불러오지 못했습니다/);
  assert.match(h.text(), new RegExp(FIXTURE_DAY.stdrdDt));
  assert.deepEqual(h.days.map((call) => call.year), [FIXTURE_CURRENT, FIXTURE_PAST, FIXTURE_PAST, FIXTURE_PAST, FIXTURE_PAST]);
});

test("올해가 없으면 최근 연도를 사용하고 닫은 뒤 연도 실패를 발표하지 않는다", async () => {
  const h = fixture();
  h.years[0].resolve({ rsltList: [2003, FIXTURE_PAST] }); await turn(); h.render();
  assert.equal(h.days[0].year, FIXTURE_PAST);
  h.days[0].resolve({ rsltList: [] }); await turn();
  h.pull(); h.close();
  h.years[1].reject(new Error("FIXTURE_CLOSED_FAILURE"));
  h.days[1].resolve({ rsltList: [] }); await turn();
  assert.equal(h.warnings.length, 0);
});

const FIXTURE_FAILURE = { rslt: false, rsltList: [] };
const FIXTURE_EMPTY = { rslt: true, rsltList: [] };

for (const kind of ["day", "diary", "dream"]) {
  test(`${kind} 태그는 조회 실패를 빈 결과로 표시하지 않고 현재 조건에서 재시도한다`, async () => {
    const h = fixture(kind);
    if (kind === "day") {
      h.years[0].resolve({ rslt: true, rsltList: [FIXTURE_PAST] });
      await turn(); h.render();
    }
    const emptyMessage = kind === "day" ? /이 태그가 붙은 날이 없습니다/ : /이 태그가 붙은 기록이 없습니다/;
    h.days[0].resolve(FIXTURE_FAILURE); await turn();
    assert.match(h.text(), /불러오지 못했습니다/);
    assert.doesNotMatch(h.text(), emptyMessage);
    h.click("다시 시도");
    if (kind === "day") {
      assert.equal(h.days[1].year, FIXTURE_PAST);
      assert.equal(h.years.length, 1);
    } else {
      assert.deepEqual(h.days[1].params, { tagIds: [FIXTURE_TAG_ID], type: kind.toUpperCase() });
    }
    h.days[1].resolve(FIXTURE_EMPTY); await turn();
    assert.match(h.text(), emptyMessage);
    assert.doesNotMatch(h.text(), /다시 시도/);

    h.pull(); h.pull();
    if (kind === "day") h.years.at(-1).resolve({ rslt: true, rsltList: [FIXTURE_PAST] });
    h.days[3].resolve(FIXTURE_EMPTY); await turn();
    h.days[2].resolve(FIXTURE_FAILURE); await turn();
    assert.match(h.text(), emptyMessage);
    assert.doesNotMatch(h.text(), /다시 시도/);
  });
}

for (const kind of ["day", "diary", "dream"]) {
  test(`${kind}: 같은 태그 새로고침 실패 중 복사할 목록을 유지하고 결과만 재조회한다`, async () => {
    const h = fixture(kind);
    const entry = { id: 31, contentType: kind === "dream" ? "JOURNAL_DREAM" : "JOURNAL_DIARY", stdrdDt: FIXTURE_PAST + "-01-09" };
    const rows = kind === "day" ? [{ ...FIXTURE_DAY, fixtureEntries: [{ entry }] }] : [entry];
    const copy = () => h.render().find(n => n.type === "JournalCopyShareBar")?.props.buildText();
    if (kind === "day") { h.years[0].resolve({ rsltList: [FIXTURE_PAST] }); await turn(); h.render(); }
    h.days[0].resolve({ rsltList: rows }); await turn();
    const original = copy(); assert.match(original, /2004-01-09/);
    h.pull();
    if (kind === "day") h.years[1].resolve({ rsltList: [FIXTURE_PAST] });
    h.days[1].reject(new Error("FIXTURE_REFRESH_FAILURE")); await turn();
    assert.match(h.text(), /FIXTURE_REFRESH_FAILURE/);
    assert.equal(copy(), original);
    const yearCalls = h.years.length;
    h.click("결과 다시 시도");
    assert.equal(h.years.length, yearCalls);
    assert.equal(copy(), original);
    h.days[2].resolve({ rsltList: [] }); await turn();
    assert.equal(copy(), undefined);
    assert.match(h.text(), /이 태그가 붙은/);
    assert.doesNotMatch(h.text(), /FIXTURE_REFRESH_FAILURE/);
  });
}

test("같은 태그라도 인증 만료 시 이전 조회 결과를 유지하지 않는다", async () => {
  const h = fixture("diary");
  const entry = { id: 42, contentType: "JOURNAL_DIARY", stdrdDt: FIXTURE_PAST + "-04-01" };
  h.days[0].resolve({ rsltList: [entry] }); await turn();
  assert.ok(h.render().some(n => n.type === "JournalCopyShareBar"));
  h.pull(); h.days[1].reject(Object.assign(new Error("FIXTURE_UNAUTHORIZED"), {status: 401})); await turn();
  assert.ok(!h.render().some(n => n.type === "JournalCopyShareBar"));
  assert.doesNotMatch(h.text(), /결과 다시 시도/);
});

test("catalog retry replaces the provisional year and ignores its late results", async () => {
  const h = fixture();
  h.years[0].reject(new Error("FIXTURE_CATALOG")); await turn(); h.render();
  assert.equal(h.days[0].year, FIXTURE_CURRENT);
  h.click("\uC5F0\uB3C4 \uBAA9\uB85D \uB2E4\uC2DC \uC2DC\uB3C4");
  h.years[1].resolve({ rslt: true, rsltList: [2003, FIXTURE_PAST] }); await turn(); h.render();
  assert.deepEqual(h.days.map((call) => call.year), [FIXTURE_CURRENT, FIXTURE_PAST]);
  h.days[0].resolve({ rsltList: [{ stdrdDt: FIXTURE_CURRENT + "-01-08" }] }); await turn();
  assert.ok(h.render().some((n) => n.type === "ActivityIndicator"));
  assert.doesNotMatch(h.text(), new RegExp(FIXTURE_CURRENT + "-01-08"));
  h.days[1].resolve({ rsltList: [FIXTURE_DAY] }); await turn();
  assert.match(h.text(), new RegExp(FIXTURE_DAY.stdrdDt));
  assert.doesNotMatch(h.text(), /\uC5F0\uB3C4 \uBAA9\uB85D\uC744 \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4/);
});

for (const [label, query] of [["\uC804\uCCB4", null], [FIXTURE_CURRENT + "\uB144", FIXTURE_CURRENT]]) {
  test(`catalog retry preserves an explicit selection even during pending catalog (${label})`, async () => {
    const h = fixture();
    h.years[0].reject(new Error("FIXTURE_CATALOG")); await turn(); h.render();
    h.click("\uC5F0\uB3C4 \uBAA9\uB85D \uB2E4\uC2DC \uC2DC\uB3C4");
    h.click(label);
    h.years[1].resolve({ rslt: true, rsltList: [FIXTURE_PAST] }); await turn(); h.render();
    assert.equal(h.days.at(-1).year, query);
    assert.equal(h.days.length, query == null ? 2 : 1);
    assert.ok(h.render().some((n) => n.type === "Pressable" && n.props.accessibilityState?.selected &&
      nodes(n.props.children).some((child) => child.type === "Text" && [child.props.children].flat().join("") === label)));
  });
}

test("confirmed default does not reset on refresh failure or later success", async () => {
  const h = fixture();
  h.years[0].resolve({ rslt: true, rsltList: [FIXTURE_CURRENT, FIXTURE_PAST] }); await turn(); h.render();
  h.days[0].resolve({ rsltList: [] }); await turn();
  h.pull();
  h.years[1].reject(new Error("FIXTURE_REFRESH")); h.days[1].resolve({ rsltList: [] }); await turn();
  h.click("\uC5F0\uB3C4 \uBAA9\uB85D \uB2E4\uC2DC \uC2DC\uB3C4");
  h.years[2].resolve({ rslt: true, rsltList: [FIXTURE_PAST] }); await turn(); h.render();
  assert.deepEqual(h.days.map((call) => call.year), [FIXTURE_CURRENT, FIXTURE_CURRENT]);
});
