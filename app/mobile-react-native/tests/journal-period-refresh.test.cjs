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
    useMemo(fn) { return fn(); },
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
