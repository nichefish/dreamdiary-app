const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const SOURCE = path.join(__dirname, "../src");
const FIXTURE_DAY = "2004-05-10";
const turn = () => new Promise((resolve) => setImmediate(resolve));
const jsx = (type, props) => ({ type, props });
const native = new Proxy({ StyleSheet: { create: (value) => value } }, {
  get: (target, key) => target[key] ?? key,
});
const natives = {
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "react-native": native,
  "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
};
const cache = new Map();

function load(file, deps = {}) {
  let code = cache.get(file);
  if (!code) {
    code = ts.transpileModule(fs.readFileSync(path.join(SOURCE, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
    }).outputText;
    cache.set(file, code);
  }
  const exported = {};
  new Function("require", "exports", "console", code)((name) => {
    if (Object.hasOwn(deps, name)) return deps[name];
    if (Object.hasOwn(natives, name)) return natives[name];
    if (name.startsWith(".") && fs.existsSync(path.join(SOURCE, path.dirname(file), name + ".ts"))) {
      return load(path.join(path.dirname(file), name + ".ts"), deps);
    }
    throw new Error("Unsupported fixture import: " + name);
  }, exported, { error() {}, warn() {} });
  return exported;
}

function fixture() {
  const slots = [];
  const effects = [];
  let cursor = 0;
  const same = (a, b) => a?.length === b?.length && a?.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof value === "function" ? value() : value;
      return [slots[i], (next) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
    },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useCallback(fn, deps) {
      const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { fn, deps };
      return slots[i].fn;
    },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { value: fn(), deps };
      return slots[i].value;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) effects.push(() => {
        slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() };
      });
    },
    useImperativeHandle(ref, create, deps) {
      react.useEffect(() => { if (!ref) return; ref.current = create(); return () => { ref.current = null; }; }, deps);
    },
  };
  react.useLayoutEffect = react.useEffect;
  const navigation = { useNavigation: () => ({}), useFocusEffect: (fn) => react.useEffect(fn, [fn]) };
  return {
    deps: { react, "@react-navigation/native": navigation },
    render(fn) { cursor = 0; const tree = fn(); effects.splice(0).forEach((run) => run()); return tree; }
  };
}

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object" || !tree.props) return [];
  return [tree, ...nodes(tree.props.children)];
}

function pickerFixture() {
  const { deps, render } = fixture();
  const calls = [];
  const { JournalDatePickerModal } = load("components/journal/JournalDatePickerModal.tsx", {
    ...deps,
    "../../api/journalDayApi": { getMonthlyJournalDays(ym) {
      return new Promise((resolve, reject) => calls.push({ ym, resolve, reject }));
    } },
    "../../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../../types/journalDay": { dayHasEntries: (day) => day.fixtureHasEntry === true },
    "../../theme/colors": { colors: {} },
  });
  let visible = true;
  const tree = () => nodes(render(() => JournalDatePickerModal({
    visible, mode: "day", value: FIXTURE_DAY, onClose: () => {}, onSelect: () => {},
  })));
  const retry = () => tree().find((n) => n.type === "Pressable" &&
    nodes(n.props.children).some((child) => child.props.children === "다시 시도"));
  const hasDot = () => tree().some((n) => n.props.accessibilityLabel === "2004년 5월 10일, 기록 있음");
  tree();
  return { calls, retry, hasDot, reopen() { visible = false; tree(); visible = true; tree(); } };
}

test("DD-94: 실패 응답은 빈 달로 저장하지 않고 같은 달 재시도로 회복한다", async () => {
  const p = pickerFixture();
  assert.deepEqual(p.calls.map((c) => c.ym), ["2004-05"]);
  p.calls[0].resolve({ rslt: false });
  await turn();
  assert.ok(p.retry(), "failed application envelope must show Retry");
  p.retry().props.onPress();
  assert.equal(p.calls[1].ym, "2004-05");
  p.calls[1].resolve({ rslt: true, rsltList: [{ stdrdDt: FIXTURE_DAY, fixtureHasEntry: true }] });
  await turn();
  assert.equal(p.retry(), undefined);
  assert.equal(p.hasDot(), true);
});

test("DD-94: 확인한 기록 점은 실패 중 보존하고 성공한 빈 달만 지운다", async () => {
  const p = pickerFixture();
  p.calls[0].resolve({ rslt: true, rsltList: [{ stdrdDt: FIXTURE_DAY, fixtureHasEntry: true }] });
  await turn();
  assert.equal(p.hasDot(), true);
  p.reopen();
  p.calls[1].resolve({ rslt: false });
  await turn();
  assert.equal(p.hasDot(), true);
  p.retry().props.onPress();
  p.calls[2].resolve({ rslt: true, rsltList: [] });
  await turn();
  assert.equal(p.hasDot(), false);
  assert.equal(p.retry(), undefined);
});

test("DD-95: 날짜만 등록된 주는 일자 섹션을 보존하고 비어 있는 복사 버튼을 숨긴다", () => {
  const h = fixture();
  let days = [{ id: 1, stdrdDt: FIXTURE_DAY, journalChapterList: [] }];
  let error = null, loading = false;
  const { JournalWeeklyView } = load("components/journal/JournalWeeklyView.tsx", {
    ...h.deps, "../../theme/colors": { colors: {} },
    "../../hooks/useJournalWeek": { useJournalWeek: () => ({ days, loading, error, refreshing: false, hasAny: days.length > 0 }) },
    "./JournalDatePickerModal": { JournalDatePickerModal: "Picker" },
    "./JournalDaySection": { JournalDaySection: "Day" },
    "./JournalPeriodTagCloudPanel": { JournalPeriodTagCloudPanel: "Tags" },
    "./JournalPeriodThreadPanel": { JournalPeriodThreadPanel: "Threads" },
    "./JournalCopyShareBar": { JournalCopyShareBar: "Export" },
    "../../utils/journalCopy": load("utils/journalCopy.ts"),
  });
  const tree = () => nodes(h.render(() => JournalWeeklyView({ selectedDate: FIXTURE_DAY, setSelectedDate() {} })));
  assert.equal(tree().filter((n) => n.type === "Day").length, 1);
  assert.equal(tree().find((n) => n.type === "Export"), undefined);
  days = [...days, { id: 2, stdrdDt: "2004-05-11", journalChapterList: [{ journalEntryList: [{ id: 3, content: "<p>가상 본문</p>" }] }] }];
  assert.equal(tree().filter((n) => n.type === "Day").length, 2);
  assert.match(tree().find((n) => n.type === "Export").props.buildText(), /가상 본문$/);
  loading = true;
  assert.equal(tree().find((n) => n.type === "Export"), undefined);
  loading = false;
  error = "가상 조회 오류";
  assert.equal(tree().find((n) => n.type === "Export"), undefined);
});

for (const period of ["Week", "Month"]) {
  const viewName = period === "Week" ? "JournalWeeklyView" : "JournalMonthlyView";
  test("DD-187: 읽던 기록과 본문만 다시 시도하는 버튼을 함께 표시 " + period, () => {
    const h = fixture();
    let bodyRetries = 0;
    const days = [{ id: 1, stdrdDt: FIXTURE_DAY,
      journalChapterList: [{ journalEntryList: [{ id: 2, content: "FIXTURE_ENTRY" }] }] }];
    const body = { days, loading: false, error: "FIXTURE_REFRESH_ERROR", refreshing: false,
      hasAny: true, load() { bodyRetries++; } };
    const hook = "useJournal" + period;
    const { [viewName]: View } = load("components/journal/" + viewName + ".tsx", {
      ...h.deps, "../../theme/colors": { colors: {} },
      ["../../hooks/" + hook]: { [hook]: () => body },
      "./JournalDatePickerModal": { JournalDatePickerModal: "Picker" },
      "./JournalDaySection": { JournalDaySection: "Day" },
      "./JournalPeriodTagCloudPanel": { JournalPeriodTagCloudPanel: "Tags" },
      "./JournalPeriodThreadPanel": { JournalPeriodThreadPanel: "Threads" },
      "./JournalCopyShareBar": { JournalCopyShareBar: "Export" },
      "../../utils/journalCopy": load("utils/journalCopy.ts"),
    });
    const tree = () => nodes(h.render(() => View({ selectedDate: FIXTURE_DAY, setSelectedDate() {} })));
    assert.equal(tree().filter((n) => n.type === "Day").length, 1);
    assert.equal(tree().find((n) => n.type === "Export"), undefined);
    const retry = tree().find((n) => n.type === "Pressable" &&
      nodes(n.props.children).some((child) => child.props.children === "다시 시도"));
    retry.props.onPress();
    assert.equal(bodyRetries, 1);
    body.loading = true;
    body.error = null;
    assert.equal(tree().filter((n) => n.type === "Day").length, 1);
    assert.equal(tree().find((n) => n.type === "Export"), undefined);
    body.days = [];
    body.hasAny = false;
    body.loading = false;
    assert.equal(tree().filter((n) => n.type === "Day").length, 0);
  });
}

function panelsFixture() {
  const h = fixture();
  const tagCalls = [];
  const tag = (period, kind) => new Promise((resolve, reject) => tagCalls.push({ period, kind, resolve, reject }));
  const { JournalPeriodTagCloudPanel } = load("components/journal/JournalPeriodTagCloudPanel.tsx", {
    ...h.deps,
    "../../api/tagApi": { getJournalDayTagCloud: (p) => tag(p, "day"), getJournalEntryTagCloud: (p, kind) => tag(p, kind.toLowerCase()) },
    "../../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../../navigation/tagResult": { openTagResult() {} },
    "../../theme/colors": { colors: {} },
    "./journalTagStyle": { cloudTagTextStyle: () => ({}), TAG_CTGR_COLOR: {} },
  });
  let date = FIXTURE_DAY;
  const tree = () => nodes(h.render(() => JournalPeriodTagCloudPanel({ period: { stdrdDt: date }, title: "가상 태그" })));
  const chip = (name) => tree().find((n) => n.props.accessibilityLabel?.startsWith(name + " "));
  const retry = () => tree().find((n) => n.type === "Pressable" &&
    nodes(n.props.children).some((x) => x.props.children === "다시 시도"));
  const value = (name, id = 1) => [{ id, name, contentSize: 1 }];
  tree();
  return { tagCalls, chip, retry, value, changeDate(v) { date = v; tree(); } };
}

test("DD-96: 부분 실패 재시도는 정상 태그를 보여주며 실패한 종류만 다시 조회한다", async () => {
  const h = panelsFixture();
  assert.deepEqual(h.tagCalls.map((c) => c.kind), ["day", "diary", "dream"]);
  h.tagCalls[0].resolve(h.value("day-fixture"));
  h.tagCalls[1].resolve(h.value("diary-fixture", 2));
  h.tagCalls[2].reject(Error("fixture offline"));
  await turn();
  const retry = h.retry();
  assert.ok(retry);
  retry.props.onPress();
  retry.props.onPress();
  assert.deepEqual(h.tagCalls.slice(3).map((c) => c.kind), ["dream"]);
  assert.ok(h.chip("day-fixture"));
  assert.ok(h.chip("diary-fixture"));
  h.tagCalls[3].resolve(h.value("dream-fixture", 3));
  await turn();
  for (const kind of ["day", "diary", "dream"]) assert.ok(h.chip(kind + "-fixture"));
  assert.equal(h.retry(), undefined);
});

test("DD-96: 이전 기간의 재시도 응답은 새 기간 태그를 바꾸지 않는다", async () => {
  const h = panelsFixture();
  h.tagCalls[0].reject(Error("fixture offline"));
  h.tagCalls[1].resolve([]);
  h.tagCalls[2].resolve([]);
  await turn();
  h.retry().props.onPress();
  h.changeDate("2004-05-11");
  assert.deepEqual(h.tagCalls.slice(4).map((c) => c.period.stdrdDt), Array(3).fill("2004-05-11"));
  h.tagCalls[4].resolve(h.value("new-period"));
  h.tagCalls[5].resolve([]);
  h.tagCalls[6].resolve([]);
  await turn();
  h.tagCalls[3].resolve(h.value("old-period"));
  await turn();
  assert.ok(h.chip("new-period"));
  assert.equal(h.chip("old-period"), undefined);
});

for (const [viewName, moduleName, bodyMethod, expectedType] of [
  ["JournalDailyView", "useJournalDay", "useJournalDay", "DAILY"],
  ["JournalWeeklyView", "useJournalWeek", "useJournalWeek", "WEEKLY"],
  ["JournalMonthlyView", "useJournalMonth", "useJournalMonth", "LIST"],
]) {
  test("DD-97: 한 번 당기면 본문과 요약이 모두 갱신되고 마지막 조회 뒤 종료 " + viewName, async () => {
    const screen = fixture(), tagContext = fixture(), threadContext = fixture();
    let date = FIXTURE_DAY;
    const body = [], tags = [], threads = [];
    const read = (list, extra) => new Promise((resolve, reject) => list.push({ ...extra, resolve, reject }));
    const refreshBody = () => read(body, {});
    const emptyBody = { day: null, days: [], loading: false, refreshing: false, hasAny: false, error: null, onRefresh: refreshBody };
    const file = "components/journal/" + viewName + ".tsx";
    const { [viewName]: View } = load(file, {
      ...screen.deps,
      ["../../hooks/" + moduleName]: { [bodyMethod]: () => emptyBody },
      "../../theme/colors": { colors: {} },
      "./JournalDayList": { JournalDayList: "DayList" },
      "./JournalDaySection": { JournalDaySection: "DaySection" },
      "./JournalModeSelector": {},
      "./JournalDatePickerModal": { JournalDatePickerModal: "Picker" },
      "./JournalDayRegistModal": { JournalDayRegistModal: "Register" },
      "./JournalPeriodTagCloudPanel": { JournalPeriodTagCloudPanel: "Tags" },
      "./JournalPeriodThreadPanel": { JournalPeriodThreadPanel: "Threads" },
      "./JournalCopyShareBar": { JournalCopyShareBar: "Export" },
      "../../utils/journalCopy": load("utils/journalCopy.ts"),
    });
    const apiClient = { isUnauthorizedError: (e) => e.status === 401 };
    const { JournalPeriodTagCloudPanel: Tags } = load("components/journal/JournalPeriodTagCloudPanel.tsx", {
      ...tagContext.deps,
      "../../api/client": apiClient, "../../theme/colors": { colors: {} }, "../../navigation/tagResult": {},
      "../../api/tagApi": {
        getJournalDayTagCloud: (period) => read(tags, { kind: "day", period }),
        getJournalEntryTagCloud: (period, kind) => read(tags, { kind, period }),
      },
      "./journalTagStyle": { cloudTagTextStyle: () => ({}), TAG_CTGR_COLOR: {} },
    });
    const { JournalPeriodThreadPanel: Threads } = load("components/journal/JournalPeriodThreadPanel.tsx", {
      ...threadContext.deps,
      "../../api/client": apiClient, "../../theme/colors": { colors: {} }, "../../navigation/threadResult": {},
      "../../api/journalThreadApi": { getJournalPeriodThreadSummary: (query) => read(threads, { query }) },
      "./journalTagStyle": { colorFromTextClass: () => null },
    });
    function render() {
      const view = nodes(screen.render(() => View({ selectedDate: date, setSelectedDate() {}, atToday: true, goToToday() {} })));
      return {
        refreshControl: view.find((n) => n.props.refreshControl).props.refreshControl.props,
        tagNodes: nodes(tagContext.render(() => Tags(view.find((n) => n.type === "Tags").props))),
        threadNodes: nodes(threadContext.render(() => Threads(view.find((n) => n.type === "Threads").props))),
      };
    }
    render();
    assert.equal(tags.length, 3);
    assert.equal(threads.length, 1);
    assert.equal(threads[0].query.viewType, expectedType);
    tags.forEach((x, i) => x.resolve([{ id: i + 1, contentSize: 1, name: "old-" + i }]));
    threads[0].resolve([{ threadId: 1, title: "old-thread", entryCount: 1 }]);
    await turn();
    const pull = render().refreshControl.onRefresh;
    pull();
    pull();
    let f = render();
    assert.equal(f.refreshControl.refreshing, true);
    assert.equal(body.length, 1);
    assert.equal(tags.length, 6);
    assert.equal(threads.length, 2);
    assert.ok(f.tagNodes.some((x) => x.props.accessibilityLabel === "old-0 1건"));
    assert.ok(f.threadNodes.some((x) => x.props.accessibilityLabel === "스레드 old-thread, 1건"));
    body[0].resolve();
    tags[3].reject(Error("fixture offline"));
    tags[4].resolve([{ id: 10, contentSize: 1, name: "new-diary" }]);
    tags[5].resolve([]);
    await turn();
    f = render();
    assert.equal(f.refreshControl.refreshing, true);
    assert.ok(f.tagNodes.some((x) => x.props.accessibilityLabel === "old-0 1건"));
    assert.ok(f.tagNodes.some((x) => x.props.accessibilityLabel === "new-diary 1건"));
    threads[1].reject(Error("fixture offline"));
    await turn();
    f = render();
    assert.equal(f.refreshControl.refreshing, false);
    assert.ok(f.threadNodes.some((x) => x.props.accessibilityLabel === "스레드 old-thread, 1건"));
    assert.ok(f.threadNodes.some((x) => x.props.children === "새로고침 실패 · 이전 결과"));

    if (expectedType === "WEEKLY") {
      const tagRetry = f.tagNodes.find((n) => n.type === "Pressable" &&
        nodes(n.props.children).some((child) => child.props.children === "다시 시도"));
      tagRetry.props.onPress();
      assert.equal(tags.length, 7);
      assert.equal(threads.length, 2);
      tags[6].reject(Error("fixture retry still offline"));
      await turn();
      assert.ok(render().tagNodes.some((n) => n.props.accessibilityLabel === "old-0 1건"));
    }
    if (expectedType !== "DAILY") return;
    f.refreshControl.onRefresh();
    assert.equal(render().refreshControl.refreshing, true);
    date = "2004-05-11";
    assert.equal(render().refreshControl.refreshing, false);
    assert.equal(tags.length, 12);
    assert.equal(threads.length, 4);
    tags[9].resolve([{ id: 100, contentSize: 1, name: "new-period" }]);
    tags[10].resolve([]); tags[11].resolve([]);
    threads[3].resolve([{ threadId: 2, title: "new-thread", entryCount: 1 }]);
    await turn();
    body[1].resolve();
    tags[6].resolve([{ id: 101, contentSize: 1, name: "wrong-period" }]);
    tags[7].resolve([]); tags[8].resolve([]);
    threads[2].resolve([{ threadId: 3, title: "wrong-thread", entryCount: 1 }]);
    await turn();
    f = render();
    assert.ok(f.tagNodes.some((x) => x.props.accessibilityLabel === "new-period 1건"));
    assert.ok(f.threadNodes.some((x) => x.props.accessibilityLabel === "스레드 new-thread, 1건"));
    assert.equal(f.refreshControl.refreshing, false);
  });
}
