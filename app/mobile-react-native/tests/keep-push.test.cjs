const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const logContext = require("./helpers/httpLogContext.cjs");

const FIXTURE_OWNER = "Alice";
const FIXTURE_OTHER = "Bob";
const FIXTURE_ID = "11111111-1111-4111-8111-111111111111";
const FIXTURE_PROJECT = "22222222-2222-4222-8222-222222222222";
const FIXTURE_TOKEN = "ExpoPushToken[sample_token]";
const FIXTURE_NATIVE = { type: "android", data: "sample-native-token" };
const FIXTURE_WINDOW = { localDate: "2001-10-24", slot: "MORNING" };

/** 실제 TypeScript 모듈을 같은 realm에서 실행하고 네이티브·API 경계를 주입한다. */
function load(relative, dependencies = {}, environment = {}, DateCtor = Date) {
  const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, relative), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const module = { exports: {} };
  const logs = [];
  new Function("module", "exports", "require", "console", "process", "Date", compiled)(module, module.exports,
    (name) => { if (name === "../utils/httpLogContext") return logContext; if (name in dependencies) return dependencies[name]; throw new Error("Unexpected dependency: " + name); },
    { info: (...args) => logs.push(args), warn: (...args) => logs.push(args), error: (...args) => logs.push(args) }, { env: environment }, DateCtor);
  return { api: module.exports, logs };
}
const registrationModule = load("../src/notifications/keepPushRegistration.ts");
const { KeepPushRegistration, KeepPushError } = registrationModule.api;
const flush = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };
function deferred() { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; }

function registration(overrides = {}) {
  const calls = [];
  let latest;
  const ports = {
    cleanup: async () => {}, prepareChannel: async () => {}, permission: async () => true,
    readDisplaySetting: async () => "not-applicable",
    projectId: () => FIXTURE_PROJECT, token: async () => FIXTURE_TOKEN,
    deviceId: async () => FIXTURE_ID, timeZone: () => "Asia/Seoul",
    register: async (...args) => { calls.push(["register", ...args]); },
    unregister: async (...args) => { calls.push(["unregister", ...args]); }, ...overrides
  };
  const api = new KeepPushRegistration(ports);
  api.subscribe((next) => { latest = next; });
  api.setOwner(FIXTURE_OWNER);
  return { api, calls, ports, status: () => latest };
}

test("현재 시간대와 Expo 토큰을 등록하고 전경 확인에서 시간대 변경을 반영", async () => {
  const h = registration();
  await h.api.sync();
  assert.equal(h.status().state, "ready");
  h.ports.timeZone = () => "America/New_York";
  await h.api.sync();
  assert.deepEqual(h.calls.map((call) => call.slice(0, 2).concat(call[3])), [
    ["register", FIXTURE_ID, "Asia/Seoul"], ["register", FIXTURE_ID, "America/New_York"]
  ]);
});

test("실행 중 등록이 끝난 뒤 해제하고 로그아웃 중 추가 등록을 차단", async () => {
  const gate = deferred();
  const h = registration({ register: async () => { h.calls.push(["register"]); await gate.promise; } });
  const registering = h.api.sync();
  await flush();
  assert.deepEqual(h.calls, [["register"]]);
  const logout = h.api.detachForLogout();
  await h.api.sync();
  assert.deepEqual(h.calls, [["register"]]);
  gate.resolve();
  await Promise.all([registering, logout]);
  assert.deepEqual(h.calls, [["register"], ["unregister", FIXTURE_ID]]);
  await h.api.sync();
  assert.equal(h.calls.length, 2);
});

test("토큰 대기 중 로그아웃은 대기·후속 등록을 무효화", async () => {
  const gate = deferred();
  const h = registration({ token: () => gate.promise });
  const first = h.api.sync();
  await flush();
  const queued = h.api.sync();
  const logout = h.api.detachForLogout();
  gate.resolve(FIXTURE_TOKEN);
  await Promise.all([first, queued, logout]);
  assert.deepEqual(h.calls, [["unregister", FIXTURE_ID]]);
});

test("등록 응답 미확인도 로그아웃에서 기기 해제를 확인", async () => {
  const h = registration({ register: async () => { throw new Error(FIXTURE_TOKEN); } });
  await h.api.sync();
  assert.equal(h.status().state, "error");
  await h.api.detachForLogout();
  assert.deepEqual(h.calls, [["unregister", FIXTURE_ID]]);
  assert.ok(!JSON.stringify(registrationModule.logs).includes(FIXTURE_TOKEN));
});

test("해제 실패는 로그아웃 실패와 안내를 반환하고 사용자 재시도 가능", async () => {
  let failing = true;
  const h = registration({ unregister: async () => { if (failing) throw new Error(FIXTURE_TOKEN); } });
  await assert.rejects(h.api.detachForLogout(), (error) => error instanceof KeepPushError && error.message.includes("로그아웃을 멈췄습니다"));
  assert.equal(h.status().state, "error");
  assert.ok(!h.status().message.includes(FIXTURE_TOKEN));
  failing = false;
  await h.api.detachForLogout();
});

test("권한 거부는 서버 해제를 확인한 후 상태로 표시, 해제 실패는 오류로 표시", async () => {
  const h = registration({ permission: async () => false });
  await h.api.sync();
  assert.deepEqual(h.calls, [["unregister", FIXTURE_ID]]);
  assert.equal(h.status().state, "denied");
  h.ports.unregister = async () => { throw new Error("sample failure"); };
  await h.api.sync();
  assert.equal(h.status().state, "error");
});

test("계정 변경·401은 이전 계정의 늦은 토큰 결과를 등록하지 않음", async () => {
  const gate = deferred();
  const h = registration({ token: () => gate.promise });
  const stale = h.api.sync();
  await flush();
  h.api.setOwner(null);
  gate.resolve(FIXTURE_TOKEN);
  await stale;
  assert.equal(h.calls.length, 0);
  h.api.setOwner(FIXTURE_OTHER);
  await h.api.sync();
  assert.equal(h.calls.length, 1);
});

test("네이티브 토큰 변경은 전달받은 토큰으로 Expo 토큰 조회", async () => {
  let hint;
  const h = registration({ token: async (_, next) => { hint = next; return FIXTURE_TOKEN; } });
  await h.api.sync(FIXTURE_NATIVE);
  assert.deepEqual(hint, FIXTURE_NATIVE);
  assert.equal(h.calls[0][2], FIXTURE_TOKEN);
});

test("설치 ID 없는 로그아웃은 서버 호출 없이 종료", async () => {
  const h = registration({ deviceId: async () => null });
  await h.api.detachForLogout();
  assert.equal(h.calls.length, 0);
});

test("잘못된 프로젝트·UUID 저장 오류·정합 취소 오류는 준비 성공으로 감추지 않음", async () => {
  for (const overrides of [
    { projectId: () => { throw new KeepPushError("샘플 프로젝트 오류"); } },
    { deviceId: async () => { throw new Error("sample storage failure"); } },
    { cleanup: async () => { throw new Error("sample cleanup failure"); } }
  ]) {
    const h = registration(overrides);
    await h.api.sync();
    assert.equal(h.status().state, "error");
    assert.equal(h.calls.length, 0);
  }
});

function taps(initial = null) {
  let listener;
  let ready = false;
  let names = ["Login"];
  let clearCount = 0;
  const calls = [];
  const module = load("../src/notifications/keepPushTap.ts", {
    "expo-notifications": {
      addNotificationResponseReceivedListener: (fn) => { listener = fn; return { remove() {} }; },
      getLastNotificationResponseAsync: async () => initial,
      clearLastNotificationResponseAsync: async () => { clearCount++; }
    },
    "@react-navigation/native": { StackActions: { push: (name, params) => ({ name, params }) } }
  }).api;
  const bound = module.bindKeepNotificationTap({ isReady: () => ready, getRootState: () => ({ routeNames: names }), dispatch: (value) => calls.push(value) });
  return { bound, calls, parse: module.parseKeepReminder, tap: (id, data = { kind: "keep-reminder", ...FIXTURE_WINDOW }) => listener({ notification: { request: { identifier: id, content: { data } } } }),
    authenticate() { ready = true; names = ["Main", "KeepHome"]; bound.flush(); }, clearCount: () => clearCount };
}

test("콜드 스타트는 인증 준비까지 선택을 보관하고 같은 응답은 한 번만 처리", async () => {
  const initial = { notification: { request: { identifier: "sample-response", content: { data: { kind: "keep-reminder", ...FIXTURE_WINDOW } } } } };
  const h = taps(initial);
  h.bound.onReady();
  await flush();
  assert.equal(h.calls.length, 0);
  h.authenticate();
  assert.deepEqual(h.calls, [{ name: "KeepHome", params: { reminder: FIXTURE_WINDOW } }]);
  h.tap("sample-response");
  assert.equal(h.calls.length, 1);
  assert.equal(h.clearCount(), 1);
});

test("실시간 알림 선택은 기존 화면을 보존하는 새 목록으로 진입", async () => {
  const h = taps();
  h.authenticate();
  h.tap("sample-live");
  assert.equal(h.calls.length, 1);
  h.bound.remove();
  h.tap("sample-removed");
  assert.equal(h.calls.length, 1);
});

test("늦은 콜드 응답이 새 실시간 선택을 덮지 않음", async () => {
  const gate = deferred();
  const h = taps(gate.promise);
  h.authenticate();
  h.bound.onReady();
  h.tap("sample-new");
  gate.resolve({ notification: { request: { identifier: "sample-old", content: { data: { kind: "keep-reminder", ...FIXTURE_WINDOW } } } } });
  await flush();
  assert.equal(h.calls.length, 1);
});

test("기한 로컬 알림·잘못된 날짜·슬롯은 대상 목록으로 전달하지 않음", () => {
  const h = taps();
  for (const data of [
    { kind: "keep-due", ...FIXTURE_WINDOW }, { kind: "keep-reminder", localDate: "2001-02-30", slot: "MORNING" },
    { kind: "keep-reminder", localDate: "2001-10-24", slot: "NIGHT" }, { kind: "keep-reminder", localDate: "10/24", slot: "MORNING" }
  ]) assert.equal(h.parse(data), null);
});

function native(overrides = {}, environment = { EXPO_PUBLIC_EXPO_PROJECT_ID: FIXTURE_PROJECT }) {
  const calls = [];
  let stored = null;
  const notifications = {
    AndroidImportance: { DEFAULT: 3 }, setNotificationHandler() {},
    getAllScheduledNotificationsAsync: async () => [
      { identifier: "sample-old", content: { data: { kind: "keep-due" } } },
      { identifier: "sample-other", content: { data: { kind: "other" } } }
    ],
    cancelScheduledNotificationAsync: async (id) => calls.push(["cancel", id]),
    setNotificationChannelAsync: async (...args) => calls.push(["channel", ...args]),
    getPermissionsAsync: async () => ({ granted: true }), requestPermissionsAsync: async () => ({ granted: true }),
    getExpoPushTokenAsync: async (options) => { calls.push(["token", options]); return { data: FIXTURE_TOKEN }; }, ...overrides
  };
  const h = load("../src/notifications/keepPush.ts", {
    "react-native": { Platform: { OS: "android" } }, "expo-notifications": notifications,
    "expo-secure-store": { getItemAsync: async () => stored, setItemAsync: async (_, value) => { stored = value; } },
    "expo-crypto": { randomUUID: () => FIXTURE_ID },
    "../api/keepReminderApi": { registerKeepReminderDevice: async (...args) => calls.push(["register", ...args]), unregisterKeepReminderDevice: async (...args) => calls.push(["unregister", ...args]) },
    "./keepPushRegistration": registrationModule.api
  }, environment);
  h.api.keepPushRegistration.setOwner(FIXTURE_OWNER);
  return { ...h, calls, stored: () => stored, setStored: (value) => { stored = value; } };
}

test("단일 서버 경로는 Keep 예약만 취소하고 서버 channelId와 같은 채널로 등록", async () => {
  const h = native();
  await h.api.keepPushRegistration.sync();
  assert.deepEqual(h.calls.filter((call) => call[0] === "cancel"), [["cancel", "sample-old"]]);
  assert.equal(h.calls.find((call) => call[0] === "channel")[1], "keep-reminder");
  assert.equal(h.calls.find((call) => call[0] === "register")[1], FIXTURE_ID);
  assert.equal(h.stored(), FIXTURE_ID);
});

test("프로젝트 설정 누락은 명확한 상태 표시와 서버 등록 생략", async () => {
  const h = native({}, {});
  let status;
  h.api.keepPushRegistration.subscribe((next) => { status = next; });
  await h.api.keepPushRegistration.sync();
  assert.equal(status.state, "error");
  assert.match(status.message, /프로젝트 설정/);
  assert.equal(h.calls.filter((call) => call[0] === "register" || call[0] === "token").length, 0);
});

test("권한 요청은 미결정일 때 실행당 한 번, 거부 후 강제 재요청 생략", async () => {
  let asks = 0;
  const h = native({
    getPermissionsAsync: async () => ({ granted: false, status: "undetermined", canAskAgain: true }),
    requestPermissionsAsync: async () => { asks++; return { granted: false }; }
  });
  await h.api.keepPushRegistration.sync();
  await h.api.keepPushRegistration.sync();
  assert.equal(asks, 1);
});

test("UUID 손상은 서버 쓰기·식별자 재생성 대신 오류", async () => {
  const h = native();
  h.setStored("sample-corrupt-id");
  let status;
  h.api.keepPushRegistration.subscribe((next) => { status = next; });
  await h.api.keepPushRegistration.sync();
  assert.equal(status.state, "error");
  assert.equal(h.stored(), "sample-corrupt-id");
  assert.equal(h.calls.filter((call) => call[0] === "register").length, 0);
});
/** 실제 Expo 어댑터·등록기·프로필을 연결하고 OS 호출과 서버 응답만 대체한다. */
function channelFlow({ platform = "android", setting, granted = true, failRegistration = false } = {}) {
  const calls = [];
  let status;
  let readSetting = setting;
  let pendingRetry;
  const fixtureImportance = { UNKNOWN: 0, MIN: 3, DEFAULT: 5, MAX: 7, NONE: 2 };
  const { api: { keepPushRegistration } } = load("../src/notifications/keepPush.ts", {
    "react-native": { Platform: { OS: platform } },
    "expo-notifications": {
      AndroidImportance: fixtureImportance,
      getAllScheduledNotificationsAsync: async () => [],
      setNotificationChannelAsync: async (id) => { calls.push(["create", id]); },
      getNotificationChannelAsync: async (id) => {
        calls.push(["read", id]);
        if (readSetting === "failure") throw new Error("fixture native read failure");
        return readSetting;
      },
      getPermissionsAsync: async () => ({ granted, status: granted ? "granted" : "denied", canAskAgain: false }),
      getExpoPushTokenAsync: async () => ({ data: FIXTURE_TOKEN })
    },
    "expo-secure-store": { getItemAsync: async () => FIXTURE_ID },
    "expo-crypto": {},
    "../api/keepReminderApi": {
      registerKeepReminderDevice: async (...args) => { calls.push(["register", ...args]); if (failRegistration) throw new Error("fixture registration failure"); },
      unregisterKeepReminderDevice: async (...args) => { calls.push(["unregister", ...args]); }
    },
    "./keepPushRegistration": registrationModule.api
  }, { EXPO_PUBLIC_EXPO_PROJECT_ID: FIXTURE_PROJECT });
  keepPushRegistration.subscribe((value) => { status = value; });
  keepPushRegistration.setOwner(FIXTURE_OWNER);
  const native = Object.fromEntries(["ActivityIndicator", "Pressable", "ScrollView", "Text", "View"].map((name) => [name, name]));
  const jsx = (type, props) => ({ type, props });
  const { api: { ProfileScreen } } = load("../src/screens/ProfileScreen.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: { useState: (value) => [value, () => {}], useEffect() {}, useCallback: (fn) => fn, useRef: (value) => ({ current: value }) },
    "react-native": { ...native, StyleSheet: { create: (styles) => styles } },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "@react-navigation/native": { useFocusEffect() {}, useNavigation: () => ({ navigate() {} }) },
    "../context/AuthContext": { useAuth: () => ({
      user: null, pushStatus: status, retryPush: () => { pendingRetry = keepPushRegistration.sync(); return pendingRetry; }
    }) },
    "../api/journalDayApi": {}, "../theme/colors": { colors: {} }, "../types/journalDay": {},
    "../api/client": {}, "../components/navigation/AppMenu": {}
  });
  function nodes(tree) {
    return !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
  }
  function recheckButton() {
    return nodes(ProfileScreen()).find((node) => node.type === "Pressable" && nodes(node).some(
      (child) => child.type === "Text" && child.props.children === "수신 상태 다시 확인"));
  }
  return {
    calls, status: () => status, sync: () => keepPushRegistration.sync(),
    setSetting: (next) => { readSetting = next; },
    labels: () => nodes(ProfileScreen()).filter((node) => node.type === "Text").map((node) => node.props.children),
    recheckButton, retry() { recheckButton().props.onPress(); return pendingRetry; }
  };
}

test("Android 채널 차단 중에도 기기 등록과 별도 안내를 표시하고 기존 재확인으로 회복한다", async () => {
  const h = channelFlow({ setting: { importance: 2 } });
  await h.sync();
  assert.equal(h.status().state, "ready");
  assert.ok(h.labels().some((text) => /기기가 등록/.test(text)));
  assert.ok(h.labels().some((text) => /Keep 리마인드 알림이 꺼져 있습니다/.test(text) && /휴대폰 설정/.test(text)));
  assert.deepEqual(h.calls.map(([event]) => event), ["create", "register", "read"]);
  assert.ok(h.calls.filter(([event]) => event === "create" || event === "read").every(([, id]) => id === "keep-reminder"));
  h.setSetting({ importance: 5 });
  await h.retry();
  assert.ok(h.labels().some((text) => /받을 준비가 됐습니다/.test(text)));
  assert.equal(h.recheckButton(), undefined);
  assert.deepEqual(h.calls.map(([event]) => event), ["create", "register", "read", "create", "register", "read"]);
});

test("Android 채널 미확인·읽기 실패·UNKNOWN은 차단이나 등록 실패로 취급하지 않는다", async () => {
  for (const setting of [null, "failure", { importance: 0 }]) {
    const h = channelFlow({ setting });
    await h.sync();
    assert.equal(h.status().state, "ready");
    assert.ok(h.labels().some((text) => /표시 설정을 확인하지 못했습니다/.test(text)));
    assert.ok(!h.labels().some((text) => /꺼져 있습니다/.test(text)));
    assert.ok(h.recheckButton());
    assert.deepEqual(h.calls.map(([event]) => event), ["create", "register", "read"]);
  }
});

test("전체 권한 거부·등록 실패·iOS 흐름은 채널을 읽지 않고 그대로 유지한다", async () => {
  for (const [input, state, calls] of [
    [{ granted: false }, "denied", ["create", "unregister"]],
    [{ failRegistration: true }, "error", ["create", "register"]],
    [{ platform: "ios", setting: { importance: 2 } }, "ready", ["register"]]
  ]) {
    const h = channelFlow(input);
    await h.sync();
    assert.equal(h.status().state, state);
    assert.deepEqual(h.calls.map(([event]) => event), calls);
    assert.ok(!h.labels().some((text) => /Keep 리마인드 알림이 꺼져 있습니다|표시 설정을 확인하지 못했습니다/.test(text)));
    assert.equal(Boolean(h.recheckButton()), state !== "ready");
  }
});

function profileStatsFlow(now = Date.now()) {
  let focusEffect, focusCleanup, mountEffect, appStateChange;
  class TestDate extends Date { constructor(...args) { super(...(args.length ? args : [now])); } }
  let cursor = 0;
  const state = [];
  const refs = [];
  const calls = [];
  const jsx = (type, props) => ({ type, props });
  const native = Object.fromEntries(["ActivityIndicator", "Pressable", "ScrollView", "Text", "View"].map((name) => [name, name]));
  const { api: { ProfileScreen } } = load("../src/screens/ProfileScreen.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], (next) => { state[index] = next; }];
      },
      useRef(initial) { const index = cursor++; return refs[index] ??= { current: initial }; },
      useCallback: (fn) => fn,
      useEffect(fn) { mountEffect = fn; },
    },
    "react-native": { ...native, StyleSheet: { create: (styles) => styles }, AppState: { addEventListener(_event, cb) {
      appStateChange = cb;
      return { remove() { if (appStateChange === cb) appStateChange = undefined; } };
    } } },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "@react-navigation/native": { useFocusEffect(fn) { focusEffect = fn; }, useNavigation: () => ({ navigate() {} }) },
    "../context/AuthContext": { useAuth: () => ({ user: null, pushStatus: {} }) },
    "../api/journalDayApi": { getMonthlyJournalDays(month) {
      let resolve, reject;
      const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
      calls.push({ month, resolve, reject });
      return promise;
    } },
    "../theme/colors": { colors: {} },
    "../types/journalDay": {
      dayHasEntries: () => true, dreamEntriesFromDay: () => [],
      chapterEntries: (chapter) => chapter.journalEntryList,
    },
    "../api/client": { isUnauthorizedError: (error) => error.status === 401 },
    "../components/navigation/AppMenu": {},
  }, {}, TestDate);
  function nodes(tree) {
    return !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
  }
  function render() { cursor = 0; return nodes(ProfileScreen()); }
  return {
    calls, render,
    setTime(value) { now = value; },
    foreground() { appStateChange?.("active"); },
    monthLabel: () => render().find(({ type, props }) => type === "Text" && Array.isArray(props.children) && props.children.includes(" 기록"))?.props.children.join(""),
    focus() { focusCleanup = focusEffect(); },
    blur() { focusCleanup?.(); },
    mount() { render(); mountEffect?.(); this.focus(); },
    stats: () => render().filter(({ type, props }) => type === "Text" && typeof props.children === "number").map(({ props }) => props.children),
    retryButton: () => render().find((node) => node.type === "Pressable" && nodes(node).some((child) => child.props.children === "다시 시도")),
  };
}

const profileDiary = { rsltList: [{ journalChapterList: [{ journalEntryList: [{ contentType: "JOURNAL_DIARY" }] }] }] };

test("내 정보 최초 포커스에서 한 번만 월간 통계를 조회하고 최신 포커스 결과를 보존한다", async () => {
  const h = profileStatsFlow();
  h.mount();
  assert.equal(h.calls.length, 1);
  h.blur();
  h.focus();
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].month, h.calls[1].month);
  h.calls[1].resolve(profileDiary);
  await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
  h.calls[0].resolve({ rsltList: [] });
  await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
});

test("떠난 포커스의 오류는 무시하고 현재 오류만 다시 시도할 수 있다", async () => {
  const h = profileStatsFlow();
  h.mount();
  h.blur();
  h.focus();
  h.calls.at(-1).resolve(profileDiary);
  await flush();
  h.calls[0].reject(new Error("이전 오류"));
  await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
  assert.equal(h.retryButton(), undefined);
  h.blur();
  h.focus();
  h.calls.at(-1).reject(new Error("현재 오류"));
  await flush();
  h.retryButton().props.onPress();
  h.calls.at(-1).resolve({ rsltList: [] });
  await flush();
  assert.deepEqual(h.stats(), [0, 0, 0]);
});

test("통계 오류 버튼 연타는 한 번만 조회하고 새 오류는 다시 시도할 수 있다", async () => {
  const h = profileStatsFlow(new Date(2026, 10, 15).getTime());
  h.mount();
  h.calls[0].reject(new Error("FIXTURE_FIRST_STATS_FAILURE")); await flush();
  const first = h.retryButton().props.onPress;
  first(); first();
  assert.equal(h.calls.length, 2);
  h.calls[1].reject(new Error("FIXTURE_RETRY_STATS_FAILURE")); await flush();
  first();
  assert.equal(h.calls.length, 2);
  const second = h.retryButton().props.onPress;
  second(); second();
  assert.equal(h.calls.length, 3);
  h.calls[2].resolve(profileDiary); await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
});

test("같은 달 통계는 탭 복귀와 임시 실패에도 이전 수치를 남기지만 401에는 비운다", async () => {
  const h = profileStatsFlow(new Date(2026, 10, 15).getTime());
  h.mount();
  h.calls[0].resolve(profileDiary); await flush();
  h.blur(); h.focus();
  assert.deepEqual(h.stats(), [1, 0, 1]);
  h.calls[1].reject(new Error("FIXTURE_STATS_REFRESH_FAILED")); await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
  assert.ok(h.render().some(({ props }) => props.children === "통계 갱신 실패 · 이전 수치"));
  h.retryButton().props.onPress();
  h.calls[2].resolve({ rsltList: [] }); await flush();
  assert.deepEqual(h.stats(), [0, 0, 0]);
  h.blur(); h.focus();
  h.calls[3].reject(Object.assign(new Error("FIXTURE_STATS_401"), { status: 401 })); await flush();
  assert.deepEqual(h.stats(), []);
  h.blur(); h.focus();
  assert.deepEqual(h.stats(), []);
});

const fixtureBeforeMonth = new Date(2026, 10, 30, 23, 59, 55).getTime();
const fixtureAfterMonth = new Date(2026, 11, 1, 0, 0, 5).getTime();

test("DD-104: 월말을 넘긴 이전 달 응답은 새 달 수치로 표시하지 않는다", async () => {
  const h = profileStatsFlow(fixtureBeforeMonth);
  h.mount();
  assert.equal(h.calls[0].month, "2026-11");
  h.setTime(fixtureAfterMonth);
  h.calls[0].resolve(profileDiary);
  await flush();
  assert.deepEqual(h.calls.map(({ month }) => month), ["2026-11", "2026-12"]);
  assert.equal(h.monthLabel(), "2026년 12월 기록");
  assert.deepEqual(h.stats(), []);
  h.calls[1].resolve({ rsltList: [] });
  await flush();
  assert.deepEqual(h.stats(), [0, 0, 0]);
});

test("DD-104: 전경 복귀는 월 변경 때만 한 번 조회하며 새 달 실패와 재시도를 표시한다", async () => {
  const h = profileStatsFlow(fixtureBeforeMonth);
  h.mount();
  h.foreground();
  assert.equal(h.calls.length, 1);
  h.calls[0].resolve(profileDiary);
  await flush();
  h.setTime(fixtureAfterMonth);
  assert.equal(h.monthLabel(), "2026년 11월 기록");
  h.foreground();
  h.foreground();
  assert.deepEqual(h.calls.map(({ month }) => month), ["2026-11", "2026-12"]);
  h.calls[1].reject(Error("fixture month load failed"));
  await flush();
  assert.equal(h.monthLabel(), "2026년 12월 기록");
  assert.deepEqual(h.stats(), []);
  h.retryButton().props.onPress();
  assert.equal(h.calls[2].month, "2026-12");
  h.calls[2].resolve(profileDiary);
  await flush();
  assert.deepEqual(h.stats(), [1, 0, 1]);
  h.blur();
  h.foreground();
  assert.equal(h.calls.length, 3);
});
