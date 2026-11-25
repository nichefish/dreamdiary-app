const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const FIXTURE_DATES = ["2026-01-05", "2026-01-07", "2026-02-02"];
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

/** 실행 순서·상태 갱신을 관찰하며 실제 주/월 조회 훅을 실행한다. */
function harness(name, api) {
  const calls = [];
  const logged = [];
  let stateWrites = 0;
  let layoutCleanup;
  let pendingLayout;
  let requestCleanup;
  let requestEffect;
  let focusEffect;
  let focused = true;
  const navigation = { isFocused: () => focused };
  const slots = [];
  let cursor = 0;
  const slot = (factory) => {
    const index = cursor++;
    if (!slots[index]) slots[index] = factory();
    return slots[index];
  };
  const react = {
    useState: (initial) => {
      const state = slot(() => ({ value: typeof initial === "function" ? initial() : initial }));
      return [state.value, (update) => {
        stateWrites++;
        state.value = typeof update === "function" ? update(state.value) : update;
      }];
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useMemo: (factory, deps) => {
      const state = slot(() => ({}));
      if (!state.deps || deps.some((value, index) => !Object.is(value, state.deps[index]))) {
        state.deps = deps;
        state.value = factory();
      }
      return state.value;
    },
    useCallback: (fn) => fn,
    useEffect: (fn) => { requestEffect = fn; },
    useLayoutEffect: (fn, deps) => {
      const state = slot(() => ({}));
      if (!state.deps || deps.some((value, index) => !Object.is(value, state.deps[index]))) {
        state.deps = deps;
        pendingLayout = fn;
      }
    },
  };
  function request(period) {
    let finish, fail;
    const promise = new Promise((resolve, reject) => {
      finish = (dates) => resolve({ rslt: true, rsltList: dates.map((stdrdDt) => ({ stdrdDt })) });
      fail = reject;
    });
    calls.push({ period, finish, fail });
    return promise;
  }
  const imports = {
    react,
    "@react-navigation/native": { useFocusEffect: (fn) => { focusEffect = fn; }, useNavigation: () => navigation },
    "../api/journalDayApi": { [api]: request },
    "../utils/httpLogContext": require("./helpers/httpLogContext.cjs"),
    "../api/client": { isUnauthorizedError: (error) => error.status === 401 },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "src", "hooks", name + ".ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, { Error, exports: module.exports, module, console: { error: (...args) => logged.push(args), info() {} },
    require(id) { assert.ok(imports[id], "unexpected import " + id); return imports[id]; } });
  return {
    render(period) {
      cursor = 0;
      const view = module.exports[name](period);
      if (pendingLayout) {
        layoutCleanup?.();
        layoutCleanup = pendingLayout();
        pendingLayout = undefined;
      }
      return view;
    },
    mountPeriod() { requestCleanup?.(); requestCleanup = requestEffect(); if (focused) focusEffect(); },
    blur() { focused = false; },
    focus() { if (!focused) { focused = true; focusEffect(); } },
    destroy() { layoutCleanup?.(); requestCleanup?.(); },
    calls, logged, get writes() { return stateWrites; },
  };
}

const datesOf = (state) => Array.from(state.days, (day) => day.stdrdDt);

for (const [name, api, a, b] of [
  ["useJournalWeek", "getWeeklyJournalDays", "2026-01-05", "2026-02-02"],
  ["useJournalMonth", "getMonthlyJournalDays", "2026-01", "2026-02"],
]) {
  test(name + ": 기간 이름 전환 직후와 A → B → A 동안 이전 결과를 표시하지 않는다", async () => {
    const h = harness(name, api);
    h.render(a);
    h.mountPeriod();
    assert.deepEqual(h.calls.map((request) => request.period), [a]);
    h.calls[0].finish(FIXTURE_DATES.slice(0, 2));
    await nextTurn();
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[1], FIXTURE_DATES[0]]);
    h.blur();
    h.focus();
    assert.deepEqual(h.calls.map((request) => request.period), [a, a]);
    assert.equal(h.render(a).loading, false);
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[1], FIXTURE_DATES[0]]);
    assert.deepEqual(datesOf(h.render(b)), []);
    assert.equal(h.render(b).loading, true);
    h.mountPeriod();
    assert.deepEqual(h.calls.map((request) => request.period), [a, a, b]);
    assert.deepEqual(datesOf(h.render(a)), []);
    assert.equal(h.render(a).loading, true);
    h.mountPeriod();
    assert.deepEqual(h.calls.map((request) => request.period), [a, a, b, a]);
    h.calls[1].finish([FIXTURE_DATES[1]]);
    h.calls[2].fail(new Error("fixture previous period"));
    await nextTurn();
    assert.equal(h.render(a).loading, true);
    assert.equal(h.render(a).error, null);
    assert.deepEqual(datesOf(h.render(a)), []);
    h.calls[3].finish([FIXTURE_DATES[0]]);
    await nextTurn();
    assert.equal(h.render(a).loading, false);
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[0]]);
  });

  test(name + ": 비포커스 진입에서도 한번 조회한 뒤 포커스가 돌아오면 조용히 갱신한다", async () => {
    const h = harness(name, api);
    h.blur();
    h.render(a);
    h.mountPeriod();
    assert.deepEqual(h.calls.map(x => x.period), [a]);
    h.calls[0].finish([FIXTURE_DATES[0]]);
    await nextTurn();
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[0]]);
    h.focus();
    assert.deepEqual(h.calls.map(x => x.period), [a, a]);
    assert.equal(h.render(a).loading, false);
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[0]]);
    h.calls[1].finish([FIXTURE_DATES[1]]);
    await nextTurn();
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[1]]);
  });

  test(name + ": 같은 기간의 pull refresh는 기존 결과를 유지하고 최신 완료만 적용한다", async () => {
    const h = harness(name, api);
    const first = h.render(a).load();
    h.calls[0].finish([FIXTURE_DATES[0]]);
    await first;
    const quiet = h.render(a).load(true);
    h.render(a).onRefresh();
    assert.equal(h.render(a).refreshing, true);
    assert.equal(h.render(a).loading, false);
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[0]]);
    h.calls[1].fail(new Error("fixture stale quiet failure"));
    await quiet;
    assert.equal(h.render(a).refreshing, true);
    assert.equal(h.render(a).error, null);
    h.calls[2].finish([]);
    await nextTurn();
    assert.equal(h.render(a).refreshing, false);
    assert.deepEqual(datesOf(h.render(a)), []);
  });

  test(name + ": 새로운 기간이 끝난 뒤 뒤늦은 실패가 목록을 덮지 않는다", async () => {
    const h = harness(name, api);
    const previous = h.render(a).load();
    const newest = h.render(b).load();
    h.calls[1].finish([FIXTURE_DATES[2]]);
    await newest;
    h.calls[0].fail(new Error("fixture stale after current success"));
    await previous;
    assert.equal(h.render(b).error, null);
    assert.deepEqual(datesOf(h.render(b)), [FIXTURE_DATES[2]]);
    assert.equal(h.logged.length, 0);
  });

  test(name + ": 늦은 성공·인증 실패를 폐기하고 현재 실패 후 재시도한다", async () => {
    const h = harness(name, api);
    const old = h.render(a).load();
    const current = h.render(b).load();
    h.calls[1].fail(Object.assign(new Error("fixture auth"), { status: 401 }));
    await current;
    assert.equal(h.render(b).error, "fixture auth");
    assert.equal(h.logged.length, 0);
    const retry = h.render(b).load();
    h.calls[2].finish([FIXTURE_DATES[2]]);
    await retry;
    h.calls[0].finish([FIXTURE_DATES[0]]);
    await old;
    assert.deepEqual(datesOf(h.render(b)), [FIXTURE_DATES[2]]);
    assert.equal(h.render(b).error, null);
    assert.equal(h.render(b).loading, false);
  });

  test("DD-187: " + name + " 일시 오류는 유지하고 401은 현재 기간도 지운다", async () => {
    const h = harness(name, api);
    const first = h.render(a).load();
    h.calls[0].finish([FIXTURE_DATES[0]]);
    await first;
    const refresh = h.render(a).onRefresh();
    h.calls[1].fail(new Error("FIXTURE_REFRESH_ERROR"));
    await refresh;
    assert.equal(h.render(a).error, "FIXTURE_REFRESH_ERROR");
    assert.deepEqual(datesOf(h.render(a)), [FIXTURE_DATES[0]]);
    const retry = h.render(a).load();
    h.calls[2].fail(Object.assign(new Error("FIXTURE_AUTH_ERROR"), { status: 401 }));
    await retry;
    assert.deepEqual(datesOf(h.render(a)), []);
  });

  test(name + ": 화면 해제 이후에는 성공·실패가 상태를 갱신하지 않는다", async () => {
    const h = harness(name, api);
    h.render(a);
    h.mountPeriod();
    h.render(a).onRefresh();
    h.destroy();
    const writes = h.writes;
    h.calls[0].finish([FIXTURE_DATES[0]]);
    h.calls[1].fail(new Error("fixture unmounted"));
    await nextTurn();
    assert.equal(h.writes, writes);
    assert.equal(h.logged.length, 0);
  });
}
