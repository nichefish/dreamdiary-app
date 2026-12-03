const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const FIXTURE_HOST = "http://example.invalid:18081";
const FIXTURE_PATH = "/api/sample";
const FIXTURE_TOKEN_LOCAL = "sample-local-token";
const FIXTURE_TOKEN_IDE = "sample-ide-token";
const FIXTURE_OWNER = "Alice";
const FIXTURE_CHILD = "sample-app";

/** 실제 TS 모듈을 실행하며 네트워크·네이티브 저장소 경계만 가상화한다. */
function load(relative, dependencies, globals = {}) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../src", relative), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  new Function("module", "exports", "require", "console", "process", ...Object.keys(globals), source)(
    module, module.exports, (name) => {
      if (!(name in dependencies)) throw new Error("Unexpected dependency: " + name);
      return dependencies[name];
    }, { info() {}, warn() {}, error() {} }, { env: { EXPO_PUBLIC_API_BASE_URL: FIXTURE_HOST } }, ...Object.values(globals));
  return module.exports;
}
function environment(os = "android") { return load("config/env.ts", { "react-native": { Platform: { OS: os } } }); }
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function flush() { for (let index = 0; index < 20; index++) await Promise.resolve(); }
function response(status = 200) {
  return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => ({ rslt: true }) };
}
function apiClient(env, fetch, tokens = {}) {
  const timers = new Map();
  let nextTimer = 0;
  const api = load("api/client.ts", {
    "../config/env": env,
    "../auth/accessToken": { getAccessToken: () => null, captureAccessTokenFromResponse: async () => {}, clearAccessToken: async () => {}, ...tokens }
  }, { fetch, setTimeout: (callback) => { timers.set(++nextTimer, callback); return nextTimer; }, clearTimeout: (id) => timers.delete(id) });
  return { api, timers };
}

test("빌드 호스트를 유지하고 최초 8081·명시 선택 18081을 사용", () => {
  const env = environment();
  assert.equal(env.API_BASE_URL, "http://example.invalid:8081");
  env.selectApiServer("ide");
  assert.equal(env.API_BASE_URL, FIXTURE_HOST);
  env.selectApiServer("local");
  assert.equal(env.API_BASE_URL, "http://example.invalid:8081");
  assert.equal(env.getApiGeneration(), 2);
});

test("응답 없는 이전 요청을 즉시 취소하고 늦은 401·토큰 캡처를 폐기", async () => {
  for (const status of [200, 401]) {
    const env = environment();
    const gate = deferred();
    let requestSignal, captured = 0, cleared = 0, unauthorized = 0;
    const { api, timers } = apiClient(env, async (_, init) => { requestSignal = init.signal; return gate.promise; }, {
      captureAccessTokenFromResponse: async () => { captured++; }, clearAccessToken: async () => { cleared++; }
    });
    api.setUnauthorizedHandler(() => unauthorized++);
    const pending = api.request(FIXTURE_PATH, { captureAccessToken: true });
    const rejected = assert.rejects(pending, (error) => error instanceof api.ApiServerChangedError);
    env.selectApiServer("ide");
    api.cancelServerRequests();
    await rejected;
    assert.equal(requestSignal.aborted, true);
    assert.equal(timers.size, 0);
    gate.resolve(response(status));
    await flush();
    assert.deepEqual([captured, cleared, unauthorized], [0, 0, 0]);
  }
});

test("본문 대기 중 전환도 폐기하며 같은 주소로 돌아와도 이전 요청은 무효", async () => {
  const env = environment();
  const body = deferred();
  let unauthorized = 0;
  const { api } = apiClient(env, async () => ({ ...response(401), json: () => body.promise }));
  api.setUnauthorizedHandler(() => unauthorized++);
  const pending = api.request(FIXTURE_PATH);
  await flush();
  env.selectApiServer("ide");
  env.selectApiServer("local");
  body.resolve({ rslt: false });
  await assert.rejects(pending, (error) => error instanceof api.ApiServerChangedError);
  assert.equal(unauthorized, 0);
});

test("새 요청은 선택한 포트로 한 번만 전송하고 이전 핸들러 정리는 현재 핸들러를 보존", async () => {
  const env = environment();
  const urls = [];
  const { api } = apiClient(env, async (url) => { urls.push(url); return response(401); });
  const remove = api.setUnauthorizedHandler(() => assert.fail("stale handler"));
  let unauthorized = 0;
  api.setUnauthorizedHandler(() => unauthorized++);
  remove();
  env.selectApiServer("ide");
  await assert.rejects(api.request(FIXTURE_PATH), (error) => api.isUnauthorizedError(error));
  assert.deepEqual(urls, [FIXTURE_HOST + FIXTURE_PATH]);
  assert.equal(unauthorized, 1);
});

test("JWT 저장과 복원은 origin별로 분리하며 이전 서버의 늦은 복원은 무시", async () => {
  const env = environment();
  const data = new Map();
  let read;
  const tokens = load("auth/accessToken.ts", {
    "../config/env": env,
    "expo-secure-store": {
      getItemAsync: (key) => read ? read.promise : Promise.resolve(data.get(key) ?? null),
      setItemAsync: async (key, value) => { data.set(key, value); }, deleteItemAsync: async (key) => { data.delete(key); }
    }
  });
  await tokens.setAccessToken(FIXTURE_TOKEN_LOCAL);
  env.selectApiServer("ide");
  assert.equal(tokens.getAccessToken(), null);
  await tokens.setAccessToken(FIXTURE_TOKEN_IDE);
  assert.equal(data.size, 2);
  env.selectApiServer("local");
  await tokens.hydrateAccessTokenFromSecureStore();
  assert.equal(tokens.getAccessToken(), FIXTURE_TOKEN_LOCAL);
  read = deferred();
  const hydrating = tokens.hydrateAccessTokenFromSecureStore();
  env.selectApiServer("ide");
  await tokens.setAccessToken(FIXTURE_TOKEN_IDE);
  read.resolve(FIXTURE_TOKEN_LOCAL);
  await hydrating;
  assert.equal(tokens.getAccessToken(), FIXTURE_TOKEN_IDE);
  read = null;
  await tokens.clearAccessToken();
  assert.equal(data.size, 1);
  env.selectApiServer("local");
  await tokens.hydrateAccessTokenFromSecureStore();
  assert.equal(tokens.getAccessToken(), FIXTURE_TOKEN_LOCAL);
});

/** React의 상태·effect 경계를 재현해 인증보다 바깥에 있는 서버 선택을 실행한다. */
function component(file, dependencies) {
  const slots = [];
  const effects = [];
  let cursor = 0;
  let initialized = false;
  const jsx = (type, props, key) => ({ type, props, key });
  const react = {
    Fragment: "Fragment", createContext: () => ({ Provider: "Provider" }),
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], (value) => { slots[i] = value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(callback) { if (!initialized) effects.push(callback); }, useCallback: (callback) => callback
  };
  const module = load(file, { react, "react/jsx-runtime": { jsx, jsxs: jsx }, ...dependencies });
  return {
    render(props = {}) { cursor = 0; return Object.values(module)[0](props); },
    mount() { initialized = true; for (const effect of effects) effect(); }
  };
}
function descendants(tree) {
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(descendants)];
}
function serverUI(stored = Promise.resolve(null), save = async () => {}) {
  const env = environment();
  const calls = [];
  const alerts = [];
  const native = { StyleSheet: { create: (styles) => styles }, Alert: { alert: (...args) => alerts.push(args) } };
  for (const name of ["ActivityIndicator", "Modal", "Pressable", "ScrollView", "Text", "View"]) native[name] = name;
  const c = component("components/ServerConnection.tsx", {
    "react-native": native, "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" },
    "expo-secure-store": { getItemAsync: () => stored, setItemAsync: async (...args) => { calls.push("save"); await save(...args); } },
    "../config/env": env, "../api/client": { cancelServerRequests: () => calls.push("cancel") },
    "../notifications/keepPush": { keepPushRegistration: { setOwner: (owner) => calls.push(owner) } },
    "../theme/colors": { colors: {} }
  });
  const render = () => c.render({ children: FIXTURE_CHILD });
  render(); c.mount();
  function choose(id) { descendants(render()).find((node) => node.type === "Pressable" && node.key === id).props.onPress(); }
  return { env, calls, alerts, render, choose };
}

test("초기 복원 대기 중에도 선택 가능하며 늦은 복원이 새 선택을 덮지 않음", async () => {
  const stored = deferred();
  const h = serverUI(stored.promise);
  assert.ok(descendants(h.render()).some((node) => node.props?.accessibilityLabel === "접속 서버 변경"));
  h.choose("local");
  await flush();
  stored.resolve("ide");
  await flush();
  assert.equal(h.env.API_BASE_URL, "http://example.invalid:8081");
  assert.deepEqual(h.calls, ["save", null, "cancel"]);
  assert.ok(descendants(h.render()).some((node) => node.type === "Fragment" && node.key === "local"));
});

test("저장된 IDE 선택 복원·같은 서버 상태 보존·전환 확인 후 상시 서버 선택", async () => {
  const h = serverUI(Promise.resolve("ide"));
  await flush();
  assert.equal(h.env.API_BASE_URL, FIXTURE_HOST);
  h.choose("ide");
  assert.deepEqual(h.calls, []);
  h.choose("local");
  assert.equal(h.alerts.length, 1);
  assert.match(h.alerts[0][1], /미저장 편집/);
  assert.match(h.alerts[0][1], /중복 알림/);
  assert.deepEqual(h.calls, []);
  h.alerts[0][2][1].onPress();
  await flush();
  assert.equal(h.env.API_BASE_URL, "http://example.invalid:8081");
  assert.deepEqual(h.calls, ["save", null, "cancel"]);
});

test("선택 저장 실패는 현재 서버·앱을 보존하고 재시도할 수 있음", async () => {
  let fails = true;
  const h = serverUI(Promise.resolve("ide"), async () => { if (fails) throw new Error("sample storage error"); });
  await flush();
  h.choose("local"); h.alerts[0][2][1].onPress();
  await flush();
  assert.equal(h.env.API_BASE_URL, FIXTURE_HOST);
  assert.deepEqual(h.calls, ["save"]);
  assert.ok(descendants(h.render()).some((node) => node.props?.accessibilityRole === "alert"));
  fails = false;
  h.choose("local"); h.alerts[1][2][1].onPress();
  await flush();
  assert.equal(h.env.API_BASE_URL, "http://example.invalid:8081");
});

test("인증 복원 대기 중 서버 전환은 새 서버 조회·토큰 삭제를 실행하지 않음", async () => {
  const env = environment();
  const gate = deferred();
  const calls = [];
  const { api } = apiClient(env, async () => response());
  const c = component("context/AuthContext.tsx", {
    "../config/env": env, "../api/client": api,
    "../api/authApi": { getAuthInfo: async () => { calls.push("auth"); return { rslt: true, rsltObj: { username: FIXTURE_OWNER } }; } },
    "../auth/accessToken": { hydrateAccessTokenFromSecureStore: () => gate.promise, clearAccessToken: async () => calls.push("clear") },
    "react-native": { AppState: {} }, "expo-notifications": {},
    "../notifications/keepPush": { keepPushRegistration: {} }, "../notifications/keepPushRegistration": { IDLE_KEEP_PUSH: {} }
  });
  const pending = c.render().props.value.retryAuth();
  env.selectApiServer("ide");
  gate.resolve();
  await pending;
  assert.deepEqual(calls, []);
});

/** 실제 로그인 화면·인증 Provider·라우팅을 한 세션으로 연결한다. */
function authFlow(replies) {
  const env = environment();
  const { api } = apiClient(env, async () => { throw new Error("unexpected fetch"); });
  const calls = [];
  const native = { StyleSheet: { create: (styles) => styles }, AppState: {} };
  for (const name of ["ActivityIndicator", "ImageBackground", "KeyboardAvoidingView", "Pressable", "ScrollView", "StatusBar", "Text", "TextInput", "View"]) native[name] = name;
  const provider = component("context/AuthContext.tsx", {
    "../config/env": env, "../api/client": api, "react-native": native, "expo-notifications": {},
    "../api/authApi": {
      login: async (username, password) => { calls.push("login"); assert.equal(username, FIXTURE_OWNER); assert.equal(password, "fixture-password"); return { rslt: true }; },
      getAuthInfo: async () => { calls.push("get"); const next = replies.shift(); assert.ok(next); return next(api); },
      refreshAccessToken: async () => { calls.push("refresh"); }
    },
    "../auth/accessToken": {
      hydrateAccessTokenFromSecureStore: async () => { calls.push("hydrate"); },
      clearAccessToken: async () => { calls.push("clear"); }
    },
    "../notifications/keepPush": { keepPushRegistration: { subscribe() {}, setOwner() {} } },
    "../notifications/keepPushRegistration": { IDLE_KEEP_PUSH: {} }
  });
  const auth = () => provider.render().props.value;
  const shared = { "react-native": native, "../context/AuthContext": { useAuth: auth }, "../theme/colors": { colors: {}, authColors: {} } };
  const screen = component("screens/LoginScreen.tsx", {
    ...shared, "../config/env": { getApiBaseUrlDevHint: () => null },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "../../assets/images/login-bg.jpg": "fixture-image"
  });
  const navigation = component("navigation/AppNavigator.tsx", {
    ...shared,
    "@react-navigation/bottom-tabs": { createBottomTabNavigator: () => ({}) },
    "@react-navigation/native-stack": { createNativeStackNavigator: () => ({ Navigator: "Navigator", Screen: "Screen" }) },
    ...Object.fromEntries(["AnnualDetail", "AnnualList", "EntryDetail", "KeepDetail", "KeepHome", "Login", "MenuPlaceholder",
      "Profile", "ProjectManage", "PersonalFiles", "Search", "TagResult", "ThreadList", "ThreadResult", "Today"].map((name) => ["../screens/" + name + "Screen", {}]))
  });
  const nav = () => descendants(navigation.render());
  const form = () => descendants(screen.render());
  const submit = () => {
    const fields = form().filter((node) => node.type === "TextInput");
    fields[0].props.onChangeText(FIXTURE_OWNER);
    fields[1].props.onChangeText("fixture-password");
    form().find((node) => node.type === "Pressable").props.onPress();
  };
  auth(); provider.mount();
  return { auth, nav, form, submit, calls };
}

const fixtureAnonymous = () => ({ rslt: false });
const fixtureUser = () => ({ rslt: true, rsltObj: { username: FIXTURE_OWNER } });
const fixture401 = ({ ApiError }) => { throw new ApiError("fixture anonymous", 401); };
const fixtureConnection = ({ ApiConnectionError }) => { throw new ApiConnectionError("network"); };
const fixture403 = ({ ApiError }) => { throw new ApiError("fixture forbidden", 403); };

for (const [label, reply, message, clear] of [
  ["연결 장애", fixtureConnection, /서버에 연결할 수 없습니다/, false],
  ["권한 없음", fixture403, /권한이 없습니다/, false],
  ["401", fixture401, /로그인 후 인증 정보를 확인하지 못했습니다/, true],
  ["사용자 없음", fixtureAnonymous, /로그인 후 인증 정보를 확인하지 못했습니다/, true],
]) {
  test("모바일 로그인 직후 " + label + "이면 로그인 폼 안에서 오류를 표시한다", async () => {
    const h = authFlow([fixture401, reply]);
    await flush();
    assert.deepEqual(h.calls, ["hydrate", "get", "clear"]);
    assert.ok(h.nav().some((node) => node.props?.name === "Login"));
    assert.equal(h.nav().some((node) => node.props?.name === "PersonalFiles"), false);
    h.submit();
    await flush();
    assert.ok(h.nav().some((node) => node.props?.name === "Login"));
    assert.equal(h.auth().isAuthenticated, false);
    assert.equal(h.auth().authError, null);
    assert.ok(h.form().some((node) => node.type === "Text" && message.test(node.props.children)));
    assert.equal(h.form().find((node) => node.type === "Pressable").props.disabled, false);
    assert.deepEqual(h.calls, ["hydrate", "get", "clear", "login", "hydrate", "get", ...(clear ? ["clear"] : [])]);
  });
}

test("DD-177 같은 렌더의 버튼과 키보드 제출은 한 번만 로그인하고 실패 후 재시도한다", async () => {
  const authRead = deferred();
  const h = authFlow([fixtureAnonymous, () => authRead.promise, fixtureUser]);
  await flush();
  const inputs = h.form().filter((node) => node.type === "TextInput");
  inputs[0].props.onChangeText(FIXTURE_OWNER);
  inputs[1].props.onChangeText("fixture-password");
  const sameRender = h.form();
  const button = sameRender.find((node) => node.type === "Pressable");
  const keyboard = sameRender.find((node) => node.type === "TextInput" && node.props.secureTextEntry);
  button.props.onPress();
  keyboard.props.onSubmitEditing();
  assert.equal(h.calls.filter((call) => call === "login").length, 1);
  assert.equal(h.form().find((node) => node.type === "Pressable").props.disabled, true);
  authRead.reject(new Error("fixture verify failed")); await flush();
  assert.equal(h.form().find((node) => node.type === "Pressable").props.disabled, false);
  h.submit(); await flush();
  assert.equal(h.calls.filter((call) => call === "login").length, 2);
  assert.equal(h.auth().isAuthenticated, true);
});

test("모바일 로그인 직후 사용자를 확인하고 토큰을 갱신하면 Main을 연다", async () => {
  const h = authFlow([fixtureAnonymous, fixtureUser]);
  await flush();
  h.submit();
  await flush();
  assert.ok(h.nav().some((node) => node.props?.name === "Main"));
  assert.ok(h.nav().some((node) => node.props?.name === "ProjectManage"));
  assert.ok(h.nav().some((node) => node.props?.name === "PersonalFiles"));
  assert.equal(h.auth().user.username, FIXTURE_OWNER);
  assert.deepEqual(h.calls, ["hydrate", "get", "clear", "login", "hydrate", "get", "refresh"]);
});

test("앱 시작 연결 장애는 별도 오류 화면에서 기존 세션만 재확인한다", async () => {
  const h = authFlow([fixtureConnection, fixture401]);
  await flush();
  const errorScreen = h.nav();
  assert.ok(errorScreen.some((node) => node.type === "Text" && node.props.children === "인증 상태 확인 오류"));
  assert.ok(errorScreen.some((node) => node.type === "Text" && /서버에 연결할 수 없습니다/.test(node.props.children)));
  assert.deepEqual(h.calls, ["hydrate", "get"]);
  errorScreen.find((node) => node.type === "Pressable").props.onPress();
  await flush();
  assert.ok(h.nav().some((node) => node.props?.name === "Login"));
  assert.deepEqual(h.calls, ["hydrate", "get", "hydrate", "get", "clear"]);
});
