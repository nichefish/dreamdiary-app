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


/** 실제 결산 화면에서 새로고침·재시도 버튼과 각 요청의 상태를 확인한다. */
function annualScreen() {
  const list = [];
  const total = [];
  const enqueue = (target) => { const item = deferred(); target.push(item); return item.promise; };
  const h = fixture("AnnualListScreen", { "../api/journalAnnualApi": {
    getJournalAnnualList: () => enqueue(list), getJournalAnnualTotal: () => enqueue(total)
  } });
  const view = () => nodes(h.render());
  const value = () => view().find((n) => n.type === "Text" && n.props.style?.fontSize === 15).props.children;
  return {
    list, total, errors: h.errors, warnings: h.warnings, value,
    years: () => view().filter((n) => n.props?.annual).map((n) => n.props.annual.yy),
    spinner: () => view().some((n) => n.type === "ActivityIndicator"),
    refresh: () => view().find((n) => n.type === "ScrollView").props.refreshControl.props,
    shows: (label) => view().some((n) => n.type === "Text" && n.props.children === label),
    retry: (label = "다시 시도") => view().find((n) => n.type === "Pressable" && n.props.children?.props?.children === label).props.onPress()
  };
}

test("연도별 결산은 집계가 대기 또는 실패해도 먼저 표시한다", async () => {
  const h = annualScreen();
  assert.deepEqual([h.list.length, h.total.length], [1, 1]);
  h.list[0].resolve([{ yy: 2001 }]); await flush();
  assert.deepEqual(h.years(), [2001]);
  assert.equal(h.spinner(), false);
  assert.equal(h.value(), "…");
  h.total[0].reject(new Error("fixture aggregate")); await flush();
  assert.equal(h.shows("총 꿈 기록을 불러오지 못했습니다."), true);
  assert.equal(h.warnings.length, 1);
  h.retry("총계 다시 시도");
  assert.deepEqual([h.list.length, h.total.length], [1, 2]);
  assert.equal(h.value(), "…");
  h.total[1].resolve(null); await flush();
  assert.equal(h.value(), "-");
  assert.deepEqual(h.years(), [2001]);
});

test("집계가 먼저 오면 집계를 보이고 목록 실패는 별도 재시도를 유지한다", async () => {
  const h = annualScreen();
  h.total[0].resolve({ dreamDayCnt: 1, dreamCnt: 2 }); await flush();
  assert.equal(h.value(), "1일 / 2회");
  assert.equal(h.spinner(), true);
  h.list[0].reject(new Error("fixture list")); await flush();
  assert.equal(h.spinner(), false);
  h.retry();
  h.list[1].reject(Object.assign(new Error("fixture unauthorized"), { status: 401 })); await flush();
  assert.equal(h.errors.length, 1);
  assert.equal(h.spinner(), false);
  assert.equal(h.value(), "1일 / 2회");
  h.retry();
  assert.deepEqual([h.list.length, h.total.length], [3, 1]);
});

test("DD-186: 연도 카드가 새로고침 실패와 목록 전용 재시도 중에도 남는다", async () => {
  const h = annualScreen();
  h.list[0].resolve([{ yy: 2001 }]); h.total[0].resolve(null); await flush();
  h.refresh().onRefresh();
  h.list[1].reject(new FixtureApiError(503)); h.total[1].resolve(null); await flush();
  assert.deepEqual(h.years(), [2001]);
  assert.equal(h.shows("결산 목록을 불러오지 못했습니다."), true);
  h.retry();
  assert.deepEqual([h.list.length, h.total.length], [3, 2]);
  assert.deepEqual(h.years(), [2001]);
  h.list[2].resolve([]); await flush();
  assert.deepEqual(h.years(), []);
  assert.equal(h.shows("결산 데이터가 없습니다."), true);
});

test("DD-186: 인증 만료는 확인된 연도 카드도 지운다", async () => {
  const h = annualScreen();
  h.list[0].resolve([{ yy: 2001 }]); h.total[0].resolve(null); await flush();
  h.refresh().onRefresh();
  h.list[1].reject(new FixtureApiError(401)); h.total[1].resolve(null); await flush();
  assert.deepEqual(h.years(), []);
  assert.equal(h.shows("결산 데이터가 없습니다."), false);
});

test("목록 재시도는 느린 전체 집계와 독립적이며 새 전체 갱신이 이전 응답을 폐기한다", async () => {
  const h = annualScreen();
  h.list[0].resolve([{ yy: 2001 }]); h.total[0].resolve(null); await flush();
  h.refresh().onRefresh();
  h.list[1].reject(new Error("FIXTURE_LIST_FAILURE")); await flush();
  assert.equal(h.refresh().refreshing, true);
  h.retry();
  assert.deepEqual([h.list.length, h.total.length], [3, 2]);
  assert.equal(h.value(), "…");
  h.total[1].reject(new Error("FIXTURE_TOTAL_FAILURE")); await flush();
  assert.equal(h.refresh().refreshing, false);
  assert.equal(h.shows("총 꿈 기록을 불러오지 못했습니다."), true);
  h.refresh().onRefresh();
  h.list[3].resolve([{ yy: 2003 }]); h.total[2].resolve(null); await flush();
  h.list[2].resolve([{ yy: 2002 }]); await flush();
  assert.deepEqual(h.years(), [2003]);
  assert.equal(h.value(), "-");
  assert.equal(h.refresh().refreshing, false);
});

test("연속 당겨서 새로고침은 현재 목록과 집계가 끝나면 종료하고 이전 응답을 버린다", async () => {
  const h = annualScreen();
  h.list[0].resolve([{ yy: 2000 }]); h.total[0].resolve({ dreamDayCnt: 1, dreamCnt: 2 }); await flush();
  h.refresh().onRefresh();
  h.refresh().onRefresh();
  assert.equal(h.refresh().refreshing, true);
  assert.equal(h.value(), "…");
  assert.deepEqual([h.list.length, h.total.length], [3, 3]);
  h.list[2].resolve([{ yy: 2002 }]); await flush();
  assert.equal(h.refresh().refreshing, true);
  assert.deepEqual(h.years(), [2002]);
  h.list[1].resolve([{ yy: 2001 }]); h.total[1].reject(new Error("fixture stale total")); await flush();
  assert.equal(h.warnings.length, 0);
  assert.equal(h.value(), "…");
  h.total[2].resolve({ dreamDayCnt: 4, dreamCnt: 5 }); await flush();
  assert.equal(h.value(), "4일 / 5회");
  assert.equal(h.refresh().refreshing, false);
  assert.deepEqual(h.years(), [2002]);
});

test("현재 총계가 먼저 끝나도 목록 실패까지 당겨서 새로고침을 유지한다", async () => {
  const h = annualScreen();
  h.list[0].resolve([{ yy: 2000 }]); h.total[0].resolve(null); await flush();
  h.refresh().onRefresh();
  h.total[1].reject(new Error("FIXTURE_TOTAL_FAILURE")); await flush();
  assert.equal(h.refresh().refreshing, true);
  assert.equal(h.shows("총 꿈 기록을 불러오지 못했습니다."), true);
  assert.deepEqual(h.years(), [2000]);
  h.list[1].reject(new Error("FIXTURE_LIST_FAILURE")); await flush();
  assert.equal(h.refresh().refreshing, false);
  assert.equal(h.shows("결산 목록을 불러오지 못했습니다."), true);
});
