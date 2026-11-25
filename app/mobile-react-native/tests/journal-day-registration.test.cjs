const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const FIXTURE_DATE = "2001-01-02";
const FIXTURE_OTHER_DATE = "2001-01-03";
const FIXTURE_DAY = { id: 1, journalDate: FIXTURE_DATE, journalChapterList: [] };

/** 기존 TypeScript 모듈을 격리하여 네트워크·인증 의존성만 대체한다. */
function loadModule(relativePath, dependencies, DateType = Date) {
  const source = fs.readFileSync(path.join(__dirname, "../src", relativePath), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const module = { exports: {} };
  const quietConsole = { info() {}, warn() {}, error() {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, FormData, Error, Date: DateType, console: quietConsole,
    require(name) {
      if (!(name in dependencies)) throw new Error("Unexpected dependency: " + name);
      return dependencies[name];
    }
  });
  return module.exports;
}

/** 제어된 응답 순서로 훅의 상태를 렌더하며 실제 API나 개인정보를 사용하지 않는다. */
function hookHarness(request, lifecycle = false) {
  const slots = [];
  let cursor = 0;
  const callbacks = {};
  const effects = {};
  const listeners = {};
  let focused = true;
  const pending = [];
  const queueEffect = (callback, deps) => {
    const index = cursor++;
    if (!effects[index] || deps.some((value, i) => !Object.is(value, effects[index].deps[i]))) {
      pending.push(() => {
        effects[index]?.cleanup?.();
        effects[index] = { deps, cleanup: callback() };
      });
    }
  };
  const navigation = {
    isFocused: () => focused,
    addListener(event, callback) {
      const list = listeners[event] ??= new Set();
      list.add(callback);
      return () => list.delete(callback);
    }
  };
  const emit = (event) => listeners[event]?.forEach((listener) => listener());
  const focusEffect = (callback) => {
    react.useEffect(() => {
      let cleanup = focused ? callback() : undefined;
      const offFocus = navigation.addListener("focus", () => { cleanup = callback(); });
      const offBlur = navigation.addListener("blur", () => { cleanup?.(); cleanup = undefined; });
      return () => { offFocus(); offBlur(); cleanup?.(); };
    }, [callback]);
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(callback, deps) {
      if (!lifecycle) return callback;
      const index = cursor++;
      if (!callbacks[index] || deps.some((value, i) => !Object.is(value, callbacks[index].deps[i]))) {
        callbacks[index] = { callback, deps };
      }
      return callbacks[index].callback;
    },
    useEffect(callback, deps) { if (lifecycle) queueEffect(callback, deps); }
  };
  const { useJournalDay } = loadModule("hooks/useJournalDay.ts", {
    react,
    "@react-navigation/native": { useFocusEffect: lifecycle ? focusEffect : () => {}, useNavigation: () => navigation },
    "../api/journalDayApi": { getDailyJournalDay: request },
    "../utils/httpLogContext": require("./helpers/httpLogContext.cjs"),
    "../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../types/journalDay": loadModule("types/journalDay.ts", {})
  });
  const render = (date = FIXTURE_DATE) => {
    cursor = 0;
    const result = useJournalDay(date, { refreshOnFocus: lifecycle });
    for (const effect of pending.splice(0)) effect();
    return result;
  };
  render.blur = () => { focused = false; emit("blur"); };
  render.focus = () => { focused = true; emit("focus"); };
  return render;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}


test("일 보기 마운트·날짜 변경은 한 번씩 조회하고 실제 같은 날짜 복귀만 조용히 조회한다", async () => {
  const calls = [];
  const render = hookHarness((date) => {
    const reply = deferred();
    calls.push({ date, ...reply });
    return reply.promise;
  }, true);
  render();
  assert.deepEqual(calls.map(({ date }) => date), [FIXTURE_DATE]);
  render(FIXTURE_OTHER_DATE);
  assert.deepEqual(calls.map(({ date }) => date), [FIXTURE_DATE, FIXTURE_OTHER_DATE]);
  calls[1].resolve({ rslt: true, rsltList: [] });
  await nextTurn();
  calls[0].reject(new Error("가상 이전 날짜 오류"));
  await nextTurn();
  assert.equal(render(FIXTURE_OTHER_DATE).canRegister, true);
  assert.equal(render(FIXTURE_OTHER_DATE).error, null);

  render.focus();
  assert.equal(calls.length, 2);
  render.blur();
  render.focus();
  assert.equal(calls.length, 3);
  assert.equal(render(FIXTURE_OTHER_DATE).loading, false);
  assert.equal(render(FIXTURE_OTHER_DATE).canRegister, false);
  calls[2].resolve({ rslt: true, rsltList: [] });
  await nextTurn();

  render.blur();
  render();
  render.focus();
  assert.deepEqual(calls.map(({ date }) => date), [FIXTURE_DATE, FIXTURE_OTHER_DATE, FIXTURE_OTHER_DATE, FIXTURE_DATE]);
  calls[3].resolve({ rslt: true, rsltList: [] });
  await nextTurn();
  render().onRefresh();
  assert.equal(calls.length, 5);
  assert.equal(render().refreshing, true);
  calls[4].resolve({ rslt: true, rsltList: [] });
  await nextTurn();
});

test("초기 상태와 조회 실패는 등록 가능한 부재로 처리하지 않는다", async () => {
  const render = hookHarness(async () => ({ rslt: false, message: "가상 조회 실패" }));
  assert.equal(render().canRegister, false);
  await render().load();
  const result = render();
  assert.equal(result.loading, false);
  assert.equal(result.error, "가상 조회 실패");
  assert.equal(result.canRegister, false);
});

test("조회 성공의 빈 일자만 등록 가능하며 엔트리 없는 기존 일자는 제외한다", async () => {
  for (const [rsltList, expected] of [[[], true], [[FIXTURE_DAY], false]]) {
    const render = hookHarness(async () => ({ rslt: true, rsltList }));
    await render().load();
    assert.equal(render().canRegister, expected);
  }
});

test("날짜 전환 직후 이전 날짜의 빈 결과로 등록 버튼을 표시하지 않는다", async () => {
  const render = hookHarness(async () => ({ rslt: true, rsltList: [] }));
  await render().load();
  assert.equal(render().canRegister, true);
  const changed = render(FIXTURE_OTHER_DATE);
  assert.equal(changed.canRegister, false);
  assert.equal(changed.loading, true);
  assert.equal(changed.day, null);
});

test("이전 날짜의 늦은 응답과 오류가 현재 날짜의 일자를 덮어쓰지 않는다", async () => {
  for (const fail of [false, true]) {
    const older = deferred();
    const render = hookHarness((date) => date === FIXTURE_DATE
      ? older.promise : Promise.resolve({ rslt: true, rsltList: [{ ...FIXTURE_DAY, journalDate: FIXTURE_OTHER_DATE }] }));
    const pending = render().load();
    await render(FIXTURE_OTHER_DATE).load();
    if (fail) older.reject(new Error("가상 이전 날짜 오류"));
    else older.resolve({ rslt: true, rsltList: [] });
    await pending;
    const current = render(FIXTURE_OTHER_DATE);
    assert.equal(current.day.journalDate, FIXTURE_OTHER_DATE);
    assert.equal(current.canRegister, false);
    assert.equal(current.error, null);
  }
});

test("같은 날짜에서도 최신 요청을 우선하고 진행 중에는 등록을 잠근다", async () => {
  const older = deferred();
  let calls = 0;
  const render = hookHarness(() => ++calls === 1 ? older.promise : Promise.resolve({ rslt: true, rsltList: [FIXTURE_DAY] }));
  const pending = render().load();
  assert.equal(render().canRegister, false);
  await render().load(true);
  older.resolve({ rslt: true, rsltList: [] });
  await pending;
  assert.equal(render().day.id, FIXTURE_DAY.id);
  assert.equal(render().canRegister, false);
});

test("조용한 새로고침은 현재 데이터를 유지하고 등록 버튼만 잠근다", async () => {
  const next = deferred();
  let calls = 0;
  const render = hookHarness(() => ++calls === 1 ? Promise.resolve({ rslt: true, rsltList: [] }) : next.promise);
  await render().load();
  const pending = render().load(true);
  assert.equal(render().loading, false);
  assert.equal(render().canRegister, false);
  next.resolve({ rslt: true, rsltList: [] });
  await pending;
  assert.equal(render().canRegister, true);
});

function registrationApi(request) {
  class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
  const dates = loadModule("utils/date.ts", {});
  return loadModule("api/journalDayApi.ts", {
    "./client": { request, ApiError },
    "../utils/date": dates,
    // Keep 등록 FormData 변환은 저널 일자 등록 경로에서 쓰지 않는다 (journalDayApi 가 import 만 한다)
    "../utils/keepFormData": { toKeepFormData() { throw new Error("unused in journal day registration"); }, toKeepEditFormData() { throw new Error("unused in journal day registration"); } },
    "../utils/keepTags": { normalizeKeepTagCategoryMap: (raw) => raw ?? {} }
  }).registerJournalDay;
}

test("등록은 날짜·정밀도·날씨만 multipart로 전송한다", async () => {
  let captured;
  const register = registrationApi(async (url, options) => {
    captured = { url, options };
    return { rslt: true };
  });
  await register(FIXTURE_DATE, "맑음");
  assert.equal(captured.url, "/api/journal/days");
  assert.equal(captured.options.method, "POST");
  assert.ok(captured.options.body instanceof FormData);
  assert.deepEqual(Object.fromEntries(captured.options.body.entries()), {
    journalDate: FIXTURE_DATE, journalDatePrecision: "EXACT", weather: "맑음"
  });
});

test("중복 업무 실패·HTTP 오류·401을 성공으로 처리하지 않는다", async () => {
  const duplicate = registrationApi(async () => ({ rslt: false, message: "가상 중복 일자" }));
  await assert.rejects(duplicate(FIXTURE_DATE, ""), /가상 중복 일자/);
  for (const status of [401, 500]) {
    const error = Object.assign(new Error("가상 HTTP 오류"), { status });
    const register = registrationApi(async () => { throw error; });
    await assert.rejects(register(FIXTURE_DATE, ""), (caught) => caught === error);
  }
});

test("유효하지 않은 날짜와 긴 날씨 입력은 전송 전에 거부한다", async () => {
  let calls = 0;
  const register = registrationApi(async () => { calls++; return { rslt: true }; });
  await assert.rejects(register("2001-02-30", ""), /날짜/);
  await assert.rejects(register(FIXTURE_DATE, "a".repeat(101)), /100자/);
  assert.equal(calls, 0);
});

/** 실제 모달의 이벤트를 실행하되 네이티브 렌더링과 API 쓰기는 격리한다. */
function modalHarness(register) {
  const slots = [];
  let cursor = 0;
  const counts = { closed: 0, refreshed: 0 };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (next) => { slots[index] = next; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    }
  };
  const jsx = (type, props) => ({ type, props });
  const native = Object.fromEntries(["ActivityIndicator", "KeyboardAvoidingView", "Modal", "Pressable", "ScrollView", "Text", "TextInput", "View"].map((name) => [name, name]));
  native.Platform = { OS: "android" };
  native.StyleSheet = { create: (styles) => styles };
  const { JournalDayRegistModal } = loadModule("components/journal/JournalDayRegistModal.tsx", {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": native,
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "../../api/journalDayApi": { registerJournalDay: register },
    "../../api/client": { isUnauthorizedError: (e) => e.status === 401 },
    "../../theme/colors": { colors: {} },
    "../../utils/date": { formatDateDots: (date) => date.replaceAll("-", ".") }
  });
  return {
    counts,
    render() {
      cursor = 0;
      return JournalDayRegistModal({
        date: FIXTURE_DATE,
        onClose: () => { counts.closed++; },
        onRegistered: async () => { counts.refreshed++; }
      });
    }
  };
}

function elements(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap((child) => elements(child, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [
    ...(predicate(tree) ? [tree] : []),
    ...elements(tree.props?.children, predicate)
  ];
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test("모달은 저장 중 연타·취소·Android 뒤로 닫기를 막고 성공 후만 재조회한다", async () => {
  const response = deferred();
  let calls = 0;
  const modal = modalHarness(() => { calls++; return response.promise; });
  const tree = modal.render();
  const buttons = elements(tree, (element) => element.type === "Pressable");
  buttons[1].props.onPress();
  buttons[1].props.onPress();
  buttons[0].props.onPress();
  tree.props.onRequestClose();
  const pending = modal.render();
  assert.equal(calls, 1);
  assert.equal(modal.counts.closed, 0);
  assert.equal(elements(pending, (element) => element.type === "TextInput")[0].props.editable, false);
  assert.equal(modal.counts.refreshed, 0);
  response.resolve({ rslt: true });
  await nextTurn();
  assert.equal(modal.counts.refreshed, 1);
});

test("모달의 저장 실패는 날씨 입력을 보존하고 서버 오류를 표시한다", async () => {
  const modal = modalHarness(async () => { throw new Error("가상 중복 일자"); });
  elements(modal.render(), (element) => element.type === "TextInput")[0].props.onChangeText("맑음");
  elements(modal.render(), (element) => element.type === "Pressable")[1].props.onPress();
  await nextTurn();
  const failed = modal.render();
  assert.equal(elements(failed, (element) => element.type === "TextInput")[0].props.value, "맑음");
  assert.equal(elements(failed, (element) => element.props?.accessibilityRole === "alert")[0].props.children, "가상 중복 일자");
  assert.equal(modal.counts.refreshed, 0);
});

test("모달 취소는 등록 요청을 보내지 않으며 401은 일반 오류 안내를 띄우지 않는다", async () => {
  let calls = 0;
  const modal = modalHarness(async () => { calls++; throw Object.assign(new Error("가상 인증 만료"), { status: 401 }); });
  const buttons = elements(modal.render(), (element) => element.type === "Pressable");
  buttons[0].props.onPress();
  assert.equal(calls, 0);
  assert.equal(modal.counts.closed, 1);
  buttons[1].props.onPress();
  await nextTurn();
  assert.equal(elements(modal.render(), (element) => element.props?.accessibilityRole === "alert").length, 0);
  assert.equal(modal.counts.refreshed, 0);
});

/** 실제 일 보기와 목록 JSX를 사용하고 날짜 조회 훅의 상태만 주입한다. */
function renderDaily(selectedDate, result, navigate = () => {}) {
  const nodes = Object.fromEntries(["ActivityIndicator", "Pressable", "RefreshControl", "ScrollView", "Text", "View"].map((name) => [name, name]));
  const native = { ...nodes, StyleSheet: { create: (styles) => styles } };
  const jsx = (type, props) => ({ type, props });
  const shared = { "react/jsx-runtime": { jsx, jsxs: jsx }, "react-native": native, "../../theme/colors": { colors: {} } };
  const tags = { chapterEntries: () => [], chapterHeaderLabel: () => "", displayTagsOf: () => [] };
  const renderCard = (type, props) => typeof type === "function" ? type(props) : jsx(type, props);
  const { JournalDayList } = loadModule("components/journal/JournalDayList.tsx", {
    ...shared,
    "react/jsx-runtime": { jsx: renderCard, jsxs: renderCard },
    "@react-navigation/native": { useNavigation: () => ({ navigate }) },
    "../../utils/journalCopy": loadModule("utils/journalCopy.ts", { "../types/journalDay": tags, "./htmlNamedReferences": loadModule("utils/htmlNamedReferences.ts", {}) }),
    "../../types/journalDay": tags,
    "./JournalTagChips": {}
  });
  const expand = (type, props) => type === JournalDayList ? JournalDayList(props) : jsx(type, props);
  const { JournalDailyView } = loadModule("components/journal/JournalDailyView.tsx", {
    ...shared,
    "react/jsx-runtime": { jsx: expand, jsxs: expand },
    react: { useState: (value) => [value, () => {}] },
    "./JournalDayList": { JournalDayList },
    "./JournalDatePickerModal": {},
    "./JournalDayRegistModal": {},
    "./JournalPeriodTagCloudPanel": {},
    "./JournalPeriodThreadPanel": {},
    "./JournalCopyShareBar": { JournalCopyShareBar: "CopyShare" },
    "../../hooks/useJournalPeriodRefresh": { useJournalPeriodRefresh: (_period, onRefresh) => ({ onRefresh, refreshing: false }) },
    "../../utils/journalCopy": loadModule("utils/journalCopy.ts", {
      "./htmlNamedReferences": loadModule("utils/htmlNamedReferences.ts", {}),
      "../types/journalDay": loadModule("types/journalDay.ts", {})
    }),
    "../../hooks/useJournalDay": { useJournalDay: (date) => { assert.equal(date, selectedDate); return result; } },
    "../../utils/date": { formatDateDots: (date) => date },
    "../../types/journalDay": tags
  });
  return JournalDailyView({ selectedDate, atToday: true });
}


test("다른 날 조회가 실패한 뒤 당겨서 재시도하는 동안 이전 날 카드·복사는 보이지 않는다", async () => {
  const replies = [];
  const render = hookHarness((date) => {
    const reply = deferred();
    replies.push({ date, ...reply });
    return reply.promise;
  }, true);
  const firstDay = { ...FIXTURE_DAY, journalDreamSectionList: [{ entries: [{ id: 71, title: "FIXTURE_PREVIOUS_ENTRY", content: "FIXTURE_PREVIOUS_BODY" }] }] };
  render();
  replies[0].resolve({ rslt: true, rsltList: [firstDay] });
  await nextTurn();
  const firstState = render();
  assert.equal(firstState.day.id, FIXTURE_DAY.id);
  const firstCopy = elements(renderDaily(FIXTURE_DATE, firstState), (n) => n.type === "CopyShare")[0];
  assert.match(firstCopy.props.buildText(), /FIXTURE_PREVIOUS_BODY/);

  render(FIXTURE_OTHER_DATE);
  replies[1].reject(new Error("FIXTURE_DAY_FAILURE"));
  await nextTurn();
  const failing = render(FIXTURE_OTHER_DATE);
  assert.equal(failing.error, "FIXTURE_DAY_FAILURE");
  assert.equal(failing.day, null);
  const screen = renderDaily(FIXTURE_OTHER_DATE, failing);
  const scroll = elements(screen, (node) => node.type === "ScrollView")[0];
  scroll.props.refreshControl.props.onRefresh();

  const pending = render(FIXTURE_OTHER_DATE);
  assert.equal(pending.day, null);
  assert.equal(pending.loading, true);
  assert.equal(pending.refreshing, true);
  assert.equal(pending.error, null);
  assert.equal(pending.hasAny, false);
  assert.equal(pending.canRegister, false);
  assert.equal(pending.chapters.length, 0);
  assert.equal(pending.topDreams.length, 0);
  const pendingScreen = renderDaily(FIXTURE_OTHER_DATE, pending);
  assert.equal(elements(pendingScreen, (n) => n.type === "CopyShare" || n.props.accessibilityHint === "엔트리 상세 열기").length, 0);
  assert.equal(elements(pendingScreen, (n) => n.type === "ActivityIndicator").length, 1);
  assert.deepEqual(replies.map((reply) => reply.date), [FIXTURE_DATE, FIXTURE_OTHER_DATE, FIXTURE_OTHER_DATE]);

  replies[2].reject(new Error("FIXTURE_RETRY_FAILURE"));
  await nextTurn();
  const retryFailure = render(FIXTURE_OTHER_DATE);
  assert.equal(retryFailure.loading, false);
  assert.equal(retryFailure.day, null);
  assert.equal(retryFailure.error, "FIXTURE_RETRY_FAILURE");
  assert.equal(retryFailure.canRegister, false);
  retryFailure.onRefresh();
  replies[3].resolve({ rslt: true, rsltList: [] });
  await nextTurn();
  assert.equal(render(FIXTURE_OTHER_DATE).canRegister, true);

  const selectedDay = { ...firstDay, id: 2, journalDate: FIXTURE_OTHER_DATE };
  render(FIXTURE_OTHER_DATE).onRefresh();
  replies[4].resolve({ rslt: true, rsltList: [selectedDay] });
  await nextTurn();
  assert.equal(render(FIXTURE_OTHER_DATE).day.id, 2);
  render(FIXTURE_OTHER_DATE).onRefresh();
  const sameDay = render(FIXTURE_OTHER_DATE);
  assert.equal(sameDay.loading, false);
  assert.equal(sameDay.refreshing, true);
  assert.equal(sameDay.canRegister, false);
  assert.equal(sameDay.day.id, 2);
  assert.equal(elements(renderDaily(FIXTURE_OTHER_DATE, sameDay), (n) => n.type === "CopyShare").length, 1);
  replies[5].resolve({ rslt: true, rsltList: [selectedDay] });
  await nextTurn();
});

test("DD-180 같은 날짜 실패와 재시도 중 기록은 읽되 확인되기 전에는 복사하지 않는다", async () => {
  const replies = [];
  const render = hookHarness(() => { const r = deferred(); replies.push(r); return r.promise; }, true);
  const sample = { ...FIXTURE_DAY, journalDreamSectionList: [{ entries: [{ id: 77, content: "FIXTURE_SAME_DAY" }] }] };
  const view = () => renderDaily(FIXTURE_DATE, render());
  const hasContent = () => elements(view(), (n) => n.props.children === "FIXTURE_SAME_DAY").length;
  const hasExport = () => elements(view(), (n) => n.type === "CopyShare").length;
  render();
  replies[0].resolve({ rslt: true, rsltList: [sample] }); await nextTurn();
  assert.equal(hasExport(), 1);
  render().onRefresh();
  replies[1].reject(new Error("FIXTURE_TEMPORARY")); await nextTurn();
  assert.equal(hasContent(), 1);
  assert.equal(hasExport(), 0);
  assert.ok(elements(view(), (n) => n.props.children === "이전에 불러온 이 날의 기록을 표시합니다.").length);
  findDailyAction(view(), "다시 시도")[0].props.onPress();
  assert.equal(hasContent(), 1);
  assert.equal(hasExport(), 0);
  replies[2].resolve({ rslt: true, rsltList: [sample] }); await nextTurn();
  assert.equal(hasExport(), 1);
  render().onRefresh();
  replies[3].reject(Object.assign(new Error("FIXTURE_401"), { status: 401 })); await nextTurn();
  assert.equal(hasContent(), 0);
  assert.equal(hasExport(), 0);
});

test("일별 카드 본문은 문단을 공백으로 잇고 엔티티를 한 번만 해석한다", () => {
  const content = "<p>첫 문장 &amp; &lt;기호&gt;</p><p>둘째 문장<br>셋째 &amp;lt; &#169;</p>";
  const navigation = [];
  const entry = { id: 11, content };
  const view = renderDaily(FIXTURE_DATE, { loading: false, hasAny: true, chapters: [], topDreams: [entry] },
    (...args) => { navigation.push(args); });
  const preview = elements(view, (node) => node.type === "Text" && node.props.numberOfLines === 4)[0];
  assert.equal(preview.props.children, "첫 문장 & <기호> 둘째 문장 셋째 &lt; ©");
  assert.equal(elements(view, (node) => node.props?.children === "더 보기 →").length, 0);
  elements(view, (node) => node.type === "Pressable"
    && elements(node, (child) => child === preview).length > 0)[0].props.onPress();
  assert.equal(navigation.length, 1);
  assert.equal(navigation[0][0], "EntryDetail");
  assert.equal(navigation[0][1].entry, entry);
});

test("일별 카드 미리보기는 정리한 문장의 160자·4줄과 빈 본문 표시를 유지한다", () => {
  const entries = ["&nbsp;<p><br></p>", "가".repeat(160), "<p>" + "나".repeat(160) + "</p><p>끝</p>"];
  const view = renderDaily(FIXTURE_DATE, { loading: false, hasAny: true, chapters: [],
    topDreams: entries.map((content, index) => ({ id: index, content })) });
  assert.deepEqual(elements(view, (node) => node.type === "Text" && node.props.numberOfLines === 4)
    .map((node) => node.props.children), ["(내용 없음)", "가".repeat(160), "나".repeat(160)]);
  assert.equal(elements(view, (node) => node.props?.children === "더 보기 →").length, 1);
});

function findDailyAction(tree, label) {
  return elements(tree, (node) => node.type === "Pressable"
    && elements(node, (child) => child.type === "Text" && child.props.children === label).length > 0);
}

test("일 보기 조회 실패의 다시 시도는 선택 일자를 한 번 재조회한다", async () => {
  const retryReply = deferred();
  const calls = [];
  const renderHook = hookHarness(async (date) => {
    calls.push(date);
    if (calls.length === 1) throw new Error("가상 연결 오류");
    return calls.length === 2 ? retryReply.promise : { rslt: true, rsltList: [] };
  });
  const date = FIXTURE_OTHER_DATE;
  const view = () => renderDaily(date, renderHook(date));
  const retry = () => findDailyAction(view(), "다시 시도");
  const register = () => findDailyAction(view(), "+ 저널일자 등록");
  assert.equal(retry().length, 0);
  await renderHook(date).load();
  assert.equal(elements(view(), (node) => node.type === "Text" && node.props.children === "가상 연결 오류").length, 1);
  assert.equal(register().length, 0);
  assert.equal(calls.length, 1);
  const buttons = retry();
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].props.accessibilityRole, "button");
  buttons[0].props.onPress();
  assert.deepEqual(calls, [date, date]);
  assert.equal(retry().length, 0);
  assert.equal(register().length, 0);
  assert.equal(elements(view(), (node) => node.type === "ActivityIndicator").length, 1);

  retryReply.resolve({ rslt: true, rsltList: [{ ...FIXTURE_DAY, journalDate: date }] });
  await nextTurn();
  assert.equal(retry().length, 0);
  assert.equal(register().length, 0);
  assert.deepEqual(calls, [date, date]);
  const scroll = elements(view(), (node) => node.type === "ScrollView")[0];
  scroll.props.refreshControl.props.onRefresh();
  await nextTurn();
  assert.deepEqual(calls, [date, date, date]);
  assert.equal(retry().length, 0);
  assert.equal(register().length, 1);
});

/** 화면의 모드 버튼과 실제 주·월 이동 컨트롤을 하나의 고정 날짜 위에서 연결한다. */
function periodHub(initial = "2026-11-24") {
  class FixtureDate extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-12-30T12:00:00"])); }
  }
  const date = loadModule("utils/date.ts", {}, FixtureDate);
  const jsx = (type, props, key) => ({ type, props, key });
  const native = Object.fromEntries(["ActivityIndicator", "Pressable", "RefreshControl", "ScrollView", "Text", "View"].map((name) => [name, name]));
  native.StyleSheet = { create: (style) => style };
  const state = {};
  let mode = "daily";
  let route = {};
  let focus;
  let anchor = initial;
  let period;
  function screen(file, dependencies) {
    const slots = [];
    let cursor = 0;
    const react = {
      useState(initialValue) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = typeof initialValue === "function" ? initialValue() : initialValue;
        return [slots[i], (next) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
      },
      useMemo: (value) => value(), useCallback: (callback) => callback
    };
    const exports = loadModule(file, { react, "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-native": native, ...dependencies }, FixtureDate);
    return (props) => { cursor = 0; return Object.values(exports)[0](props); };
  }
  const today = screen("screens/TodayScreen.tsx", {
    "react-native-safe-area-context": { SafeAreaView: "SafeArea" },
    "@react-navigation/native": {
      useNavigation: () => ({ setParams: (params) => { route = params; } }),
      useRoute: () => ({ params: route }), useFocusEffect: (callback) => { focus = callback; }
    },
    "../components/journal/JournalDailyView": { JournalDailyView: "daily" },
    "../components/journal/JournalWeeklyView": { JournalWeeklyView: "weekly" },
    "../components/journal/JournalMonthlyView": { JournalMonthlyView: "monthly" },
    "../hooks/useSelectedJournalDate": { useSelectedJournalDate: () => ({
      selectedDate: anchor,
      setSelectedDate: (value) => { anchor = date.clampDateToToday(typeof value === "function" ? value(anchor) : value); }
    }) },
    "../navigation/appMenu": { MENU_URL: {} }, "../components/navigation/AppMenu": {}, "../theme/colors": { colors: {} }
  });
  const children = {
    weekly: ["JournalWeeklyView", "useJournalWeek"],
    monthly: ["JournalMonthlyView", "useJournalMonth"]
  };
  function visits() {
    const branch = elements(today(), (node) => ["daily", "weekly", "monthly"].includes(node.type))[0];
    if (branch.type === "daily") { mode = "daily"; period = branch.props.selectedDate; return branch; }
    const [componentName, hook] = children[branch.type];
    if (mode !== branch.type || !state[branch.type]) {
      state[branch.type] = screen("components/journal/" + componentName + ".tsx", {
        "./JournalDatePickerModal": { JournalDatePickerModal: "Picker" },
        "./JournalDaySection": {}, "./JournalPeriodTagCloudPanel": {}, "./JournalPeriodThreadPanel": {},
        "./JournalCopyShareBar": {}, "../../utils/journalCopy": {}, "../../theme/colors": { colors: {} },
        "../../hooks/useJournalPeriodRefresh": { useJournalPeriodRefresh: (_period, onRefresh) => ({ onRefresh, refreshing: false }) },
        "../../types/journalDay": { dayHasEntries: () => false }, "../../utils/date": date,
        ["../../hooks/" + hook]: { [hook]: (selected) => { period = selected; return { days: [], loading: true }; } }
      });
    }
    mode = branch.type;
    return state[mode](branch.props);
  }
  return {
    period() { visits(); return period; },
    mode(id) {
      const root = visits();
      const picker = root.type === "daily" ? root.props.modeSelector : root;
      elements(picker, (node) => node.key === id)[0].props.onPress();
    },
    move(label) { elements(visits(), (node) => node.props?.accessibilityLabel === label)[0].props.onPress(); },
    picker() { return elements(visits(), (node) => node.type === "Picker")[0].props; },
    handoff(date) { route = { date }; visits(); focus(); assert.equal(route.date, undefined); }
  };
}

test("일·주·월 제어는 보고 있던 기간을 넘기고 보기만 바꾸면 기준일을 보존한다", () => {
  const h = periodHub();
  h.mode("weekly");
  assert.equal(h.period(), "2026-11-23");
  h.mode("daily");
  assert.equal(h.period(), "2026-11-24");
  h.mode("monthly");
  h.move("이전 달");
  assert.equal(h.period(), "2026-10");
  h.mode("weekly");
  assert.equal(h.period(), "2026-09-28");
  h.mode("daily");
  assert.equal(h.period(), "2026-10-01");
});

test("주 이동의 월요일이 다른 달·연도의 기준이 되고 날짜 헤더가 일 보기를 다시 연다", () => {
  const h = periodHub("2025-12-30");
  h.mode("weekly");
  h.move("다음 주");
  h.mode("monthly");
  assert.equal(h.period(), "2026-01");
  h.mode("daily");
  assert.equal(h.period(), "2026-01-05");
  h.mode("monthly");
  h.handoff("2024-02-29");
  assert.equal(h.period(), "2024-02-29");
});

test("주와 월 피커의 미래 선택은 이번 기간으로 수렴한다", () => {
  const h = periodHub();
  h.mode("weekly");
  h.picker().onSelect("2099-01-05");
  assert.equal(h.period(), "2026-12-28");
  h.mode("monthly");
  h.picker().onSelect("2099-01");
  assert.equal(h.period(), "2026-12");
  h.mode("daily");
  assert.equal(h.period(), "2026-12-28");
});
