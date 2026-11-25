const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const logContext = require("./helpers/httpLogContext.cjs");

const FIXTURE_BODY = "FIXTURE_ANNUAL_BODY";
const FIXTURE_REVIEW = "FIXTURE_ANNUAL_REVIEW";
const data = (body = FIXTURE_BODY) => ({ content: body, journalAnnualReviewList: [{ id: 7, title: FIXTURE_REVIEW }] });
const flush = () => new Promise((done) => setImmediate(done));

function detail() {
  let index = 0, yy = 2001, effect, cleanup, deps;
  const slots = [], calls = [];
  const jsx = (type, props) => ({ type, props });
  const dependencies = {
    react: {
      useState(initial) { const i = index++; if (!(i in slots)) slots[i] = initial; return [slots[i], (v) => { slots[i] = v; }]; },
      useRef(initial) { const i = index++; return slots[i] ?? (slots[i] = { current: initial }); },
      useCallback(fn, keys) {
        const i = index++;
        if (!slots[i] || keys.some((key, k) => key !== slots[i].keys[k])) slots[i] = { fn, keys };
        return slots[i].fn;
      },
      useEffect(fn, keys) {
        if (!deps || keys.some((key, i) => key !== deps[i])) {
          deps = keys;
          effect = fn;
        }
      }
    },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "react-native": {
      ActivityIndicator: "ActivityIndicator", Pressable: "Pressable", RefreshControl: "RefreshControl",
      ScrollView: "ScrollView", Text: "Text", View: "View", StyleSheet: { create: (styles) => styles }
    },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "../utils/httpLogContext": logContext,
    "../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../api/journalAnnualApi": {},

    "../navigation/appMenu": { MENU_URL: {} }, "../theme/colors": { colors: {} },
    "../components/navigation/AppMenu": { MenuScreenHeader: "MenuScreenHeader" },
    "../components/journal/JournalTagChips": {}, "../types/journalDay": { displayTagsOf: () => [] },
    "../utils/journalCopy": { htmlToPlainText: (value) => value ?? "" },
    "./AnnualListScreen": { annualTitle: (_data, yy) => String(yy), dreamStatLabel: () => "FIXTURE_STAT" },
  };
  const api = fs.readFileSync(path.join(__dirname, "../src/api/journalAnnualApi.ts"), "utf8");
  const apiJs = ts.transpileModule(api, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const request = (url) => {
    assert.match(url, /^\/api\/journal\/annual\/\d+$/);
    let send, reject;
    const reply = new Promise((yes, no) => { send = yes; reject = no; });
    calls.push({ year: Number(url.split("/").at(-1)), resolve: (response) => send({ rslt: true, rsltObj: response }), resolveEnvelope: send, reject });
    return reply;
  };
  class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  new Function("require", "exports", apiJs)((name) => {
    assert.equal(name, "./client"); return { request, ApiError };
  }, dependencies["../api/journalAnnualApi"]);
  const source = fs.readFileSync(path.join(__dirname, "../src/screens/AnnualDetailScreen.tsx"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const exports = {};
  new Function("require", "exports", "console", js)((name) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, exports, { error() {} });
  function nodes(tree) {
    return !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
  }
  function render(runEffect = true) {
    index = 0;
    const tree = exports.AnnualDetailScreen({ route: { params: { yy } } });
    if (effect && runEffect) {
      cleanup?.();
      const fn = effect;
      effect = undefined;
      cleanup = fn();
    }
    return nodes(tree);
  }
  render();
  return {
    calls, changeYear: (year) => { yy = year; return render(false); },
    shows: (text) => render().some((n) => n.type === "Text" && n.props.children === text),
    contains: (tree, text) => tree.some((n) => n.type === "Text" && n.props.children === text),
    review: () => render().find((n) => n.props?.review)?.props.review.title,
    refresh: () => render().find((n) => n.type === "ScrollView").props.refreshControl.props,
    hasRetry: () => render().some((n) => n.type === "Pressable"),
    retry: () => render().find((n) => n.type === "Pressable").props.onPress(),
  };
}

test("동일 연도 갱신 실패 중 요약과 리뷰를 유지하고 재시도로 교체한다", async () => {
  const h = detail();
  h.calls[0].resolve(data()); await flush();
  assert.equal(h.shows(FIXTURE_BODY), true);
  h.refresh().onRefresh();
  h.calls[1].reject(new Error("FIXTURE_OFFLINE")); await flush();
  assert.equal(h.shows(FIXTURE_BODY), true);
  assert.equal(h.review(), FIXTURE_REVIEW);
  assert.equal(h.shows("새로 고치지 못했습니다. 이전에 불러온 결산을 표시합니다."), true);
  h.retry();
  assert.equal(h.shows(FIXTURE_BODY), true);
  h.calls[2].resolve(data("FIXTURE_FRESH_BODY")); await flush();
  assert.equal(h.shows("FIXTURE_FRESH_BODY"), true);
  assert.equal(h.shows(FIXTURE_BODY), false);
  assert.deepEqual(h.calls.map((call) => call.year), [2001, 2001, 2001]);
});

test("최초 오류·인증 만료·정상 미존재는 이전 요약을 표시하지 않는다", async () => {
  const h = detail();
  h.calls[0].reject(new Error("FIXTURE_INITIAL")); await flush();
  assert.equal(h.shows("결산 데이터를 불러올 수 없습니다."), true);
  h.retry(); h.calls[1].resolve(data()); await flush();
  h.refresh().onRefresh();
  h.calls[2].reject(Object.assign(new Error("FIXTURE_AUTH"), { status: 401 })); await flush();
  assert.equal(h.shows(FIXTURE_BODY), false);
  assert.equal(h.review(), undefined);
  h.retry(); h.calls[3].resolve(data()); await flush();
  h.refresh().onRefresh(); h.calls[4].resolve(null); await flush();
  assert.equal(h.shows(FIXTURE_BODY), false);
  assert.equal(h.review(), undefined);
});

test("다른 연도로 바뀌는 첫 렌더와 늦은 이전 응답에 오래된 본문은 없다", async () => {
  const h = detail();
  h.calls[0].resolve(data()); await flush();
  h.refresh().onRefresh();
  assert.equal(h.contains(h.changeYear(2002), FIXTURE_BODY), false);
  h.shows("FIXTURE_NO_MATCH"); // 새 연도 effect 실행
  h.calls[2].resolve(data("FIXTURE_NEXT_YEAR")); await flush();
  h.calls[1].resolve(data()); await flush();
  assert.equal(h.shows("FIXTURE_NEXT_YEAR"), true);
  assert.equal(h.shows(FIXTURE_BODY), false);
});

const absent = "이 연도의 결산이 없습니다";
const failure = "결산 데이터를 불러올 수 없습니다.";

test("a missing annual is a confirmed empty state, not a failed read", async () => {
  const h = detail();
  assert.equal(h.shows(absent), false);
  h.calls[0].resolveEnvelope({ rslt: true });
  await flush();
  assert.equal(h.shows(absent), true);
  assert.equal(h.shows(failure), false);
  assert.equal(h.hasRetry(), false);
  h.refresh().onRefresh();
  h.calls[1].resolve(data()); await flush();
  assert.equal(h.shows(FIXTURE_BODY), true);
  h.refresh().onRefresh();
  h.calls[2].resolveEnvelope({ rslt: true, rsltObj: null }); await flush();
  assert.equal(h.shows(absent), true);
  assert.equal(h.shows(FIXTURE_BODY), false);
  assert.equal(h.review(), undefined);
  assert.equal(h.hasRetry(), false);
});

test("a business rejection is retryable and cannot replace the last confirmed annual", async () => {
  const h = detail();
  h.calls[0].resolveEnvelope({ rslt: false, rsltObj: data("FIXTURE_UNCONFIRMED") });
  await flush();
  assert.equal(h.shows(failure), true);
  assert.equal(h.shows(absent), false);
  assert.equal(h.shows("FIXTURE_UNCONFIRMED"), false);
  h.retry();
  h.calls[1].resolve(data()); await flush();
  h.refresh().onRefresh();
  h.calls[2].resolveEnvelope({ rslt: false }); await flush();
  assert.equal(h.shows(FIXTURE_BODY), true);
  assert.equal(h.review(), FIXTURE_REVIEW);
  assert.equal(h.hasRetry(), true);
});
