const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const flush = () => new Promise((resolve) => setImmediate(resolve));
function fixture(screen, overrides) {
  const jsx = (type, props) => ({ type, props });
  const states = [];
  let index = 0;
  let mount;
  const errors = [];
  const warnings = [];
  const native = { StyleSheet: { create: (styles) => styles } };
  for (const name of ["ActivityIndicator", "FlatList", "Pressable", "RefreshControl", "ScrollView", "Text", "TextInput", "View"]) native[name] = name;
  const deps = {
    react: {
      useState(value) { const i = index++; if (!(i in states)) states[i] = value; return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }]; },
      useRef(value) { const i = index++; if (!(i in states)) states[i] = { current: value }; return states[i]; },
      useCallback: (fn) => fn, useEffect(fn) { mount ??= fn; }
    },
    "react/jsx-runtime": { jsx, jsxs: jsx }, "react-native": native,
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "@react-navigation/native": { useNavigation: () => ({}) },
    "../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../navigation/appMenu": { MENU_URL: {} }, "../navigation/threadResult": {}, "../theme/colors": { colors: {} },
    "../types/journalDay": {}, "../utils/date": {}, "../utils/journalCopy": {},
    "../components/navigation/AppMenu": {}, "../components/journal/JournalTagChips": {},
    "../components/journal/journalTagStyle": {}, "../components/journal/journalLifecycle": {},
    ...overrides
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/screens", screen + ".tsx"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const exports = {};
  new Function("require", "exports", "console", js)((name) => {
    assert.ok(name in deps, name); return deps[name];
  }, exports, { error: (...args) => errors.push(args), warn: (...args) => warnings.push(args) });
  const render = () => { index = 0; return exports[screen]({ navigation: {} }); };
  render(); mount();
  return { render, errors, warnings };
}
function nodes(tree) {
  return !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** 모델 스크롤 및 새로고침을 실제 FlatList props로 구동한다. */
function threadScreen() {
  const calls = [];
  const h = fixture("ThreadListScreen", { "../api/journalThreadApi": {
    getJournalThreadPage(query) { const reply = deferred(); calls.push({ query, ...reply }); return reply.promise; }
  } });
  const flat = () => nodes(h.render()).find((node) => node.type === "FlatList").props;
  const ids = () => flat().data.map((thread) => thread.id);
  const reply = (i, ids, totalPages = 3) => {
    calls[i].resolve({ content: ids.map((id) => ({ id })), page: calls[i].query.page, totalPages, totalElements: 40 });
  };
  function search(keyword) {
    const input = () => nodes(flat().ListHeaderComponent).find((n) => n.type === "TextInput");
    input().props.onChangeText(keyword);
    input().props.onSubmitEditing();
  }
  function clear() {
    nodes(flat().ListHeaderComponent).find((n) => n.props?.accessibilityLabel === "검색어 지우기").props.onPress();
  }
  return { calls, flat, ids, reply, search, clear, errors: h.errors };
}

test("제목 검색과 전체 전환은 이전 범위의 행 대신 새 조회 표시를 보여 준다", async () => {
  const h = threadScreen();
  h.reply(0, [1, 2]); await flush();
  h.flat().refreshControl.props.onRefresh();
  assert.deepEqual(h.ids(), [1, 2]);
  assert.equal(h.flat().refreshControl.props.refreshing, true);

  h.search("fixture first");
  assert.deepEqual(h.ids(), []);
  assert.equal(h.flat().ListEmptyComponent.type, "ActivityIndicator");
  assert.equal(h.flat().refreshControl.props.refreshing, false);
  h.reply(1, [3]); await flush();
  assert.deepEqual(h.ids(), []);
  h.reply(2, [4]); await flush();
  assert.deepEqual(h.ids(), [4]);

  h.clear();
  assert.deepEqual(h.ids(), []);
  assert.equal(h.flat().ListEmptyComponent.type, "ActivityIndicator");
  assert.equal(h.calls[3].query.keyword, "");
  h.reply(3, []); await flush();
  assert.deepEqual(h.ids(), []);
  assert.ok(nodes(h.flat().ListEmptyComponent).some((n) => n.props?.children === "스레드가 없습니다."));

  h.search("fixture retry");
  h.calls[4].reject(new Error("fixture first page failure")); await flush();
  const retry = nodes(h.flat().ListEmptyComponent).find((node) => node.type === "Pressable");
  retry.props.onPress();
  assert.equal(h.calls[5].query.keyword, "fixture retry");
  h.reply(5, [5]); await flush();
  h.search(" fixture retry ");
  assert.deepEqual(h.ids(), [5]);
  assert.equal(h.calls[6].query.keyword, "fixture retry");
  h.reply(6, [6]); await flush();
  assert.deepEqual(h.ids(), [6]);
});

for (const oldFails of [false, true]) {
  test("대기 중인 이전 페이지와 독립적으로 새 검색을 이어 읽는다 (oldFails=" + oldFails + ")", async () => {
    const h = threadScreen();
    h.reply(0, [1, 2]); await flush();
    const staleCallback = h.flat().onEndReached;
    staleCallback();
    h.search("fixture new");
    h.reply(2, [10, 11]); await flush();
    staleCallback();
    assert.equal(h.calls.length, 3);
    const next = h.flat().onEndReached;
    next();
    next();
    assert.deepEqual(h.calls.map((c) => [c.query.keyword, c.query.page]), [["", 0], ["", 1], ["fixture new", 0], ["fixture new", 1]]);
    assert.equal(h.flat().ListFooterComponent.type, "ActivityIndicator");
    if (oldFails) h.calls[1].reject(new Error("fixture old page"));
    else h.reply(1, [3, 4]);
    await flush();
    assert.deepEqual(h.ids(), [10, 11]);
    assert.equal(h.errors.length, 0);
    assert.equal(h.flat().ListFooterComponent.type, "ActivityIndicator");
    h.reply(3, [11, 13, 12]); await flush();
    assert.deepEqual(h.ids(), [10, 11, 13, 12]);
    assert.equal(h.flat().ListFooterComponent, null);
  });
}

test("같은 검색 새로고침도 이전 다음 페이지를 폐기하고 현재 실패의 재시도를 유지한다", async () => {
  const h = threadScreen();
  h.reply(0, [1]); await flush();
  h.flat().onEndReached();
  h.flat().refreshControl.props.onRefresh();
  h.reply(2, [10]); await flush();
  h.flat().onEndReached();
  assert.equal(h.calls.length, 4);
  h.calls[3].reject(new Error("fixture retry")); await flush();
  const retry = h.flat().ListFooterComponent;
  assert.equal(retry.type, "Pressable");
  retry.props.onPress();
  h.reply(4, [10, 11]); await flush();
  h.reply(1, [2]); await flush();
  assert.deepEqual(h.ids(), [10, 11]);
  assert.deepEqual(h.calls.map(({ query }) => query.page), [0, 1, 0, 1, 1]);
  assert.equal(h.flat().ListFooterComponent, null);
});

test("DD-178 같은 검색의 실패에는 이전 행과 총계를 유지하되 최신 첫 페이지 전에는 이어 붙이지 않는다", async () => {
  const h = threadScreen();
  h.search("fixture term");
  h.reply(1, [10]); await flush();
  h.flat().onEndReached();
  h.reply(2, [11]); await flush();
  h.flat().refreshControl.props.onRefresh();
  h.calls[3].reject(new FixtureApiError(502)); await flush();
  assert.deepEqual(h.ids(), [10, 11]);
  const headerNodes = () => nodes(h.flat().ListHeaderComponent);
  assert.ok(headerNodes().some((n) => n.props?.children === '"fixture term" 40개'));
  assert.ok(headerNodes().some((n) => n.props?.children === "이전에 불러온 스레드를 표시합니다."));
  h.flat().onEndReached();
  assert.equal(h.calls.length, 4);
  headerNodes().find((n) => n.type === "Pressable" && n.props.children?.props.children === "다시 시도").props.onPress();
  assert.deepEqual(h.ids(), [10, 11]);
  assert.deepEqual(h.calls[4].query, { page: 0, size: h.calls[3].query.size, keyword: "fixture term" });
  h.reply(4, [12]); await flush();
  assert.deepEqual(h.ids(), [12]);
  h.flat().onEndReached();
  assert.equal(h.calls[5].query.page, 1);
  h.calls[5].reject(new FixtureApiError(401)); await flush();
  assert.deepEqual(h.ids(), []);
});

test("다음 페이지 실패 중 자동 이벤트를 막고 버튼으로만 한 번 다시 조회한다", async () => {
  const h = threadScreen();
  h.reply(0, [1, 2]); await flush();
  const oldEnd = h.flat().onEndReached;
  oldEnd();
  h.calls[1].reject(new Error("FIXTURE_PAGE_FAILURE")); await flush();
  assert.deepEqual(h.ids(), [1, 2]);
  oldEnd(); h.flat().onEndReached();
  assert.equal(h.calls.length, 2);
  const retry = h.flat().ListFooterComponent;
  assert.equal(retry.type, "Pressable");
  retry.props.onPress(); retry.props.onPress(); oldEnd();
  assert.deepEqual(h.calls.map(({ query }) => query.page), [0, 1, 1]);
  h.reply(2, [2, 3]); await flush();
  assert.deepEqual(h.ids(), [1, 2, 3]);
  h.flat().onEndReached();
  h.calls[3].reject(new Error("FIXTURE_NEXT_FAILURE")); await flush();
  assert.equal(h.flat().ListFooterComponent.type, "Pressable");
  h.search("fixture reset");
  h.reply(4, [15]); await flush();
  h.flat().onEndReached();
  assert.deepEqual(h.calls.map(({ query }) => query.page), [0, 1, 1, 2, 0, 1]);
});

