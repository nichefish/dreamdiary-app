const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const logContext = require("./helpers/httpLogContext.cjs");

const FIXTURE_TERM = "fixture diary keyword";
const FIXTURE_MESSAGE = "fixture response message";
const FIXTURE_PAYLOAD = "fixture response body";
const FIXTURE_STACK = "fixture stack details";
class ApiError extends Error {
  constructor(status) {
    super(FIXTURE_MESSAGE);
    this.status = status;
    this.body = { text: FIXTURE_PAYLOAD };
    this.stack = FIXTURE_STACK;
  }
}

/** 실제 검색 화면의 검색 버튼·키보드와 필터를 렌더하고 API 경계만 격리한다. */
function searchScreen(request, tagApi = {}) {
  const states = [];
  let index = 0;
  const calls = [];
  const diagnostics = [];
  const jsx = (type, props) => ({ type, props });
  const native = Object.fromEntries(["ActivityIndicator", "KeyboardAvoidingView", "Pressable", "ScrollView", "Text", "TextInput", "View"].map((n) => [n, n]));
  const dependencies = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState(value) { const i = index++; if (!(i in states)) states[i] = value; return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }]; },
      useRef(value) { const i = index++; if (!(i in states)) states[i] = { current: value }; return states[i]; },
      useCallback: (cb) => cb, useMemo: (cb) => cb()
    },
    "react-native": { ...native, StyleSheet: { create: (styles) => styles }, Platform: { select: (options) => options.android } },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "@react-navigation/native": { useFocusEffect() {}, useNavigation: () => ({}) },
    "../api/tagApi": { getJournalDayTagCatalog: async () => [], getJournalEntryTagCatalog: async () => [], ...tagApi },
    "../api/journalDayApi": { searchEntries: (query) => { calls.push(query); return request(query); } },
    "../theme/colors": { colors: {} }, "../utils/text": {},
    "../utils/journalCopy": { buildResultListCopyText: (header) => header.join("\n") },
    "../utils/httpLogContext": logContext,
    "../api/client": { ApiError, isUnauthorizedError: (error) => error instanceof ApiError && error.status === 401 },
    "../components/journal/JournalTagChips": { JournalTagChips: "JournalTagChips" },
    "../components/journal/JournalCopyShareBar": { JournalCopyShareBar: "JournalCopyShareBar" }, "../components/navigation/AppMenu": {}
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/screens/SearchScreen.tsx"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const module = { exports: {} };
  new Function("require", "exports", "console", js)(
    (name) => { assert.ok(name in dependencies, name); return dependencies[name]; },
    module.exports, { error: (...args) => diagnostics.push(args), info() {}, warn() {} });
  function nodes(tree) { return !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]; }
  const render = () => { index = 0; return nodes(module.exports.SearchScreen()); };
  const input = () => render().find((node) => node.type === "TextInput");
  const action = (label) => render().find((node) => node.type === "Pressable"
    && nodes(node).some((child) => child.type === "Text" && child.props.children === label))?.props.onPress;
  const press = (label) => action(label)();
  return {
    calls, diagnostics,
    enter(term) { input().props.onChangeText(term); },
    submit() { press("검색"); },
    keyboard() { input().props.onSubmitEditing(); },
    press, action,
    tags: () => render().filter((node) => node.type === "JournalTagChips").flatMap((node) => node.props.tags.map((tag) => tag.name)),
    hasCopy: () => render().some((node) => node.type === "JournalCopyShareBar"),
    copyHeading: () => render().find((node) => node.type === "JournalCopyShareBar")?.props.buildText(),
    shows(message) { return render().some((node) => node.type === "Text" && node.props.children === message); }
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

const FIXTURE_RETRY_TAGS = "실패한 태그 다시 시도";
function tagFixture() {
  const reads = [];
  const enqueue = (key) => new Promise((resolve, reject) => reads.push({ key, resolve, reject }));
  return { reads, h: searchScreen(async () => ({ rsltList: [{ id: 11 }] }), {
    getJournalDayTagCatalog: () => enqueue("DAY"), getJournalEntryTagCatalog: (key) => enqueue(key)
  }) };
}

const candidate = (suffix) => [{ id: 11, name: "fixture " + suffix, contentSize: 1 }];
test("일자 카탈로그만 실패하면 미제출 입력과 무관하게 해당 태그만 재시도한다", async () => {
  const { h, reads } = tagFixture();
  h.enter("fixture"); h.submit();
  reads[0].resolve(candidate("diary")); reads[1].reject(new Error("FIXTURE_DAY_FAIL")); await flush();
  assert.deepEqual(h.tags(), ["fixture diary"]);
  assert.equal(h.hasCopy(), true);
  h.enter("not submitted");
  const retry = h.action(FIXTURE_RETRY_TAGS);
  assert.equal(typeof retry, "function");
  retry(); retry();
  assert.deepEqual(reads.map((r) => r.key), ["DIARY", "DAY", "DAY"]);
  assert.deepEqual(h.tags(), ["fixture diary"]);
  reads[2].resolve(candidate("day")); await flush();
  assert.deepEqual(h.tags(), ["fixture diary", "fixture day"]);
  assert.equal(h.hasCopy(), true);
  assert.deepEqual(h.calls, [{ keyword: "fixture", type: "DIARY" }]);
});

test("두 카탈로그 실패와 꿈 단독 실패도 실패 종류만 다시 조회한다", async () => {
  const { h, reads } = tagFixture();
  h.enter("fixture"); h.submit();
  reads[0].reject(new Error("FIXTURE_DIARY_FAIL")); reads[1].reject(new Error("FIXTURE_DAY_FAIL")); await flush();
  h.press(FIXTURE_RETRY_TAGS);
  assert.deepEqual(reads.slice(2).map((r) => r.key), ["DIARY", "DAY"]);
  reads[2].resolve(candidate("diary")); reads[3].resolve(candidate("day")); await flush();
  h.press("꿈");
  reads[4].reject(new Error("FIXTURE_DREAM_FAIL")); await flush();
  h.press(FIXTURE_RETRY_TAGS);
  assert.deepEqual(reads.slice(4).map((r) => r.key), ["DREAM", "DREAM"]);
  reads[5].resolve(candidate("dream")); await flush();
  assert.deepEqual(h.tags(), ["fixture dream"]);
  assert.equal(h.calls.length, 2);
});

test("필터 전환과 초기화 뒤 이전 태그 재시도는 화면에 표시되지 않는다", async () => {
  const { h, reads } = tagFixture();
  h.enter("fixture"); h.submit();
  reads[0].resolve(candidate("diary")); reads[1].reject(new Error("FIXTURE_DAY_FAIL")); await flush();
  h.press(FIXTURE_RETRY_TAGS); h.press("꿈");
  reads[3].reject(new Error("FIXTURE_DREAM_FAIL")); await flush();
  reads[2].resolve(candidate("day")); await flush();
  assert.deepEqual(h.tags(), []);
  h.press(FIXTURE_RETRY_TAGS); h.press("초기화");
  reads[4].resolve(candidate("dream")); await flush();
  assert.deepEqual(h.tags(), []);
  assert.equal(h.hasCopy(), false);
  assert.equal(h.action(FIXTURE_RETRY_TAGS), undefined);
});

test("검색 버튼 실패에서 필터와 HTTP 상태만 남기고 기존 화면 오류를 표시한다", async () => {
  const h = searchScreen(async () => { throw new ApiError(503); });
  h.enter(" " + FIXTURE_TERM + " ");
  h.submit();
  await flush();
  assert.deepEqual(h.calls, [{ keyword: FIXTURE_TERM, type: "DIARY" }]);
  assert.ok(h.shows(FIXTURE_MESSAGE));
  const log = JSON.stringify(h.diagnostics);
  for (const value of [FIXTURE_TERM, FIXTURE_MESSAGE, FIXTURE_PAYLOAD, FIXTURE_STACK]) {
    assert.ok(!log.includes(value), "only bounded fields may be logged");
  }
  assert.deepEqual(h.diagnostics, [["[SearchScreen] entry search failed", { filterType: "DIARY", status: 503 }]]);
});

test("상태 없는 오류는 필터만 남기고 401은 진단하지 않는다", async () => {
  const h = searchScreen(async () => { throw new Error(FIXTURE_MESSAGE); });
  h.enter(FIXTURE_TERM);
  h.press("꿈");
  h.keyboard();
  await flush();
  assert.deepEqual(h.calls, [{ keyword: FIXTURE_TERM, type: "DREAM" }]);
  assert.ok(h.shows(FIXTURE_MESSAGE));
  assert.deepEqual(h.diagnostics, [["[SearchScreen] entry search failed", { filterType: "DREAM" }]]);
  const unauthorized = searchScreen(async () => { throw new ApiError(401); });
  unauthorized.enter(FIXTURE_TERM);
  unauthorized.submit();
  await flush();
  assert.deepEqual(unauthorized.diagnostics, []);
  assert.ok(unauthorized.shows(FIXTURE_MESSAGE));
  assert.equal(unauthorized.action(FIXTURE_RETRY_ENTRIES), undefined);
});

test("새 키보드 검색 뒤에는 이전 검색 오류를 기록하거나 표시하지 않는다", async () => {
  let reject;
  const older = new Promise((_, no) => { reject = no; });
  const h = searchScreen(({ keyword }) => keyword === FIXTURE_TERM ? older : Promise.resolve({ rsltList: [] }));
  h.enter(FIXTURE_TERM);
  h.keyboard();
  h.enter("fixture newer");
  h.keyboard();
  await flush();
  reject(new ApiError(503));
  await flush();
  assert.equal(h.calls.length, 2);
  assert.equal(h.diagnostics.length, 0);
  assert.equal(h.shows(FIXTURE_MESSAGE), false);
});

const FIXTURE_RETRY_ENTRIES = "본문 검색 다시 시도";
const FIXTURE_OTHER_KEYWORD = "fixture newer";
const FIXTURE_PARTIAL_TAG_ERROR = "일부 태그 목록을 불러오지 못했습니다.";
const FIXTURE_TAG_QUERY = "fixture";

function entryRetryFixture() {
  const entries = [];
  const tags = [];
  const enqueueTag = (key) => new Promise((resolve, reject) => tags.push({ key, resolve, reject }));
  const h = searchScreen(() => new Promise((resolve, reject) => entries.push({ resolve, reject })), {
    getJournalDayTagCatalog: () => enqueueTag("DAY"),
    getJournalEntryTagCatalog: (key) => enqueueTag(key)
  });
  return { h, entries, tags };
}

test("DD-111: 본문 재시도는 미제출 입력을 쓰지 않고 성공한 태그만 유지한다", async () => {
  const { h, entries, tags } = entryRetryFixture();
  h.press("꿈"); h.enter(" " + FIXTURE_TAG_QUERY + " "); h.keyboard();
  tags[0].resolve(candidate("dream"));
  entries[0].reject(new ApiError(503)); await flush();
  h.enter(FIXTURE_OTHER_KEYWORD);
  assert.deepEqual(h.tags(), ["fixture dream"]);
  const retry = h.action(FIXTURE_RETRY_ENTRIES);
  assert.equal(typeof retry, "function");
  retry(); retry();
  assert.deepEqual(h.calls, [
    { keyword: FIXTURE_TAG_QUERY, type: "DREAM" },
    { keyword: FIXTURE_TAG_QUERY, type: "DREAM" }
  ]);
  assert.deepEqual(tags.map(({ key }) => key), ["DREAM"]);
  assert.deepEqual(h.tags(), ["fixture dream"]);
  entries[1].resolve({ rsltList: [{ id: 41 }] }); await flush();
  assert.equal(h.copyHeading(), '검색: "fixture" · 꿈 · 1건');
  assert.equal(h.action(FIXTURE_RETRY_ENTRIES), undefined);
});

test("DD-111: 본문만 읽으며 태그 오류와 태그 자체 재시도를 그대로 둔다", async () => {
  const { h, entries, tags } = entryRetryFixture();
  h.enter(FIXTURE_TAG_QUERY); h.submit();
  tags[0].resolve(candidate("diary"));
  tags[1].reject(new Error(FIXTURE_MESSAGE));
  entries[0].reject(new ApiError(503)); await flush();
  h.enter("");
  h.press(FIXTURE_RETRY_ENTRIES);
  assert.ok(h.shows(FIXTURE_PARTIAL_TAG_ERROR));
  assert.equal(typeof h.action(FIXTURE_RETRY_TAGS), "function");
  assert.deepEqual(tags.map(({ key }) => key), ["DIARY", "DAY"]);
  assert.deepEqual(h.tags(), ["fixture diary"]);
  entries[1].resolve({ rsltList: [] }); await flush();
  assert.equal(h.hasCopy(), false);
  assert.ok(h.shows("검색 결과가 없습니다."));
  h.press(FIXTURE_RETRY_TAGS);
  assert.equal(h.calls.length, 2);
  assert.deepEqual(tags.map(({ key }) => key), ["DIARY", "DAY", "DAY"]);
  tags[2].resolve(candidate("day")); await flush();
  assert.deepEqual(h.tags(), ["fixture diary", "fixture day"]);
});

for (const invalidate of ["new keyword", "filter", "reset"]) {
  test("DD-111: 이전 본문 재시도와 표시 콜백 무효화 / " + invalidate, async () => {
    const { h, entries, tags } = entryRetryFixture();
    h.enter(FIXTURE_TAG_QUERY); h.submit();
    tags.forEach(({ resolve }) => resolve([]));
    entries[0].reject(new ApiError(503)); await flush();
    const retry = h.action(FIXTURE_RETRY_ENTRIES);
    assert.equal(typeof retry, "function");
    retry();
    if (invalidate === "new keyword") { h.enter(FIXTURE_OTHER_KEYWORD); h.keyboard(); }
    else if (invalidate === "filter") h.press("꿈");
    else h.press("초기화");
    if (invalidate !== "reset") {
      tags.slice(2).forEach(({ resolve }) => resolve([]));
      entries[2].reject(new ApiError(502)); await flush();
    }
    const callCount = h.calls.length;
    retry();
    assert.equal(h.calls.length, callCount);
    entries[1].resolve({ rsltList: [{ id: 52 }] }); await flush();
    assert.equal(h.hasCopy(), false);
    assert.equal(typeof h.action(FIXTURE_RETRY_ENTRIES) === "function", invalidate !== "reset");
    if (invalidate !== "reset") {
      h.press(FIXTURE_RETRY_ENTRIES);
      assert.deepEqual(h.calls.at(-1), h.calls[2]);
      entries[3].resolve({ rsltList: [] }); await flush();
    }
  });
}

test("DD-111: 본문 재시도 중 401은 기존 화면 오류만 유지한다", async () => {
  const { h, entries, tags } = entryRetryFixture();
  h.enter(FIXTURE_TAG_QUERY); h.submit();
  tags.forEach(({ resolve }) => resolve([]));
  entries[0].reject(new ApiError(503)); await flush();
  h.press(FIXTURE_RETRY_ENTRIES);
  entries[1].reject(new ApiError(401)); await flush();
  assert.ok(h.shows(FIXTURE_MESSAGE));
  assert.equal(h.action(FIXTURE_RETRY_ENTRIES), undefined);
  assert.deepEqual(h.diagnostics, [["[SearchScreen] entry search failed", { filterType: "DIARY", status: 503 }]]);
});
