const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const FIXTURE_ENTRY = {
  id: 101,
  contentType: "JOURNAL_DREAM",
  title: "샘플 제목",
  content: "<p>샘플 엔트리 본문</p>",
  stdrdDt: "2026-01-01",
  tag: { list: [{ tagId: 71, name: "샘플 태그" }] }
};
const FIXTURE_REFLECTIONS = [
  { id: 205, contentType: "JOURNAL_REFLECTION", title: "첫 해석 제목", content: "<p>첫 원문</p>", markdownContent: "<p>첫 문단 &amp; 표시</p><p>둘째 문단</p>", lifecycle: { lifecycleKey: "PENDING" } },
  { id: 204, contentType: "JOURNAL_REFLECTION", content: "<p>둘째 해석</p>" }
];

/** JSX 실제 출력과 복사 경로를 읽되 React Native·클립보드·요청 경계만 대체한다. */
function renderDetail(entry, getThreads) {
  const states = [];
  let index = 0;
  let cleanup;
  let mounted = false;
  const refs = [];
  let refIndex = 0;
  const warnings = [];
  const cache = new Map();
  let copied;
  let shared;
  const jsx = (type, props) => ({ type, props });
  const stubs = new Map([
    ["react", { useState(value) {
      const i = index++;
      if (!(i in states)) states[i] = value;
      return [states[i], (next) => { states[i] = next; }];
    }, useRef(value) { const i = refIndex++; return refs[i] ??= { current: value }; },
    useEffect(effect) { if (!mounted) cleanup = effect(); } }],
    ["react/jsx-runtime", { jsx, jsxs: jsx }],
    ["react-native", { Pressable: "button", ScrollView: "scroll", StyleSheet: { create: (value) => value }, Text: "text", View: "view" }],
    ["react-native-safe-area-context", { SafeAreaView: "safe" }],
    ["../api/journalThreadApi", { getJournalEntryThreads: getThreads ?? (() => { throw new Error("Unexpected request"); }) }],
    ["../api/client", { isUnauthorizedError: (error) => error.status === 401 }],
    ["../components/journal/JournalTagChips", { JournalTagChips: "tag-chips", JournalThreadChips: "thread-chips" }],
    ["../components/journal/JournalCopyShareBar", { copyTextToClipboard: (text) => { copied = text; }, shareText: (text) => { shared = text; } }]
  ]);
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
    }).outputText;
    vm.runInNewContext(source, {
      module, exports: module.exports, console: { warn: (...args) => warnings.push(args) },
      require(name) {
        if (stubs.has(name)) return stubs.get(name);
        if (!name.startsWith(".")) throw new Error("Unexpected dependency: " + name);
        return load(path.resolve(path.dirname(file), name + ".ts"));
      }
    });
    return module.exports;
  }
  const { EntryDetailScreen } = load(path.resolve(__dirname, "../src/screens/EntryDetailScreen.tsx"));
  function render() {
    index = refIndex = 0;
    const result = EntryDetailScreen({ route: { params: { entry, isDream: true, loadThreads: !!getThreads } }, navigation: {} });
    mounted = true;
    return flatten(result);
  }
  render();
  function flatten(node) {
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (node && typeof node === "object" && node.props) return [node, ...flatten(node.props.children)];
    return [node];
  }
  return {
    get nodes() { return render(); },
    warnings,
    unmount() { cleanup?.(); },
    copyShare() {
      this.nodes.find((node) => node?.props?.accessibilityLabel === "엔트리 복사").props.onPress();
      this.nodes.find((node) => node?.props?.accessibilityLabel === "엔트리 공유·내보내기").props.onPress();
      return { copied, shared };
    }
  };
}

test("소속 스레드 실패는 진입 칩을 두고 실패한 조회만 다시 시도한다", async () => {
  const replies = [];
  const source = [{ threadId: 7, threadTitle: "FIXTURE_SOURCE_THREAD" }];
  const rendered = renderDetail({ ...FIXTURE_ENTRY, threadList: source }, (id) =>
    new Promise((resolve, reject) => replies.push({ id, resolve, reject })));
  const chips = () => rendered.nodes.find((node) => node?.type === "thread-chips")?.props.threads;
  const retry = () => rendered.nodes.find((node) => node?.props?.accessibilityLabel === "소속 스레드 다시 시도");
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  assert.equal(chips(), source);
  replies[0].reject(new Error("FIXTURE_THREADS_FAILURE")); await flush();
  assert.equal(chips(), source);
  const button = retry();
  assert.ok(button);
  button.props.onPress(); button.props.onPress();
  assert.deepEqual(replies.map(({ id }) => id), [101, 101]);
  replies[1].resolve([]); await flush();
  assert.equal(chips(), undefined);
  assert.equal(retry(), undefined);
  assert.ok(rendered.copyShare().copied.includes("샘플 엔트리 본문"));

  for (const obsolete of [false, true]) {
    const ignored = renderDetail({ ...FIXTURE_ENTRY, threadList: source }, () =>
      new Promise((resolve, reject) => replies.push({ resolve, reject })));
    if (obsolete) ignored.unmount();
    replies.at(-1).reject(Object.assign(new Error("FIXTURE_IGNORED"), { status: obsolete ? 503 : 401 }));
    await flush();
    assert.equal(ignored.warnings.length, 0);
    assert.equal(ignored.nodes.some((node) => node?.props?.accessibilityLabel === "소속 스레드 다시 시도"), false);
  }
});

test("엔트리 본문과 태그 사이에 복수 해석을 응답 순서대로 읽기 전용 표시한다", () => {
  const { nodes } = renderDetail({ ...FIXTURE_ENTRY, reflectionList: FIXTURE_REFLECTIONS });
  const parent = nodes.indexOf("샘플 엔트리 본문");
  const label = nodes.indexOf("해석");
  const title = nodes.indexOf("첫 해석 제목");
  const first = nodes.indexOf("첫 문단 & 표시\n\n둘째 문단");
  const second = nodes.indexOf("둘째 해석");
  const tags = nodes.findIndex((node) => node?.type === "tag-chips");
  assert(parent >= 0 && parent < label && label < title && title < first && first < second && second < tags);
  assert.equal(nodes.includes("첫 원문"), false);
  assert.equal(nodes.filter((node) => node?.type === "button").length, 3);
});

test("해석 목록이 없거나 비어 있으면 해석 영역을 표시하지 않는다", () => {
  for (const reflectionList of [undefined, null, []]) {
    const { nodes } = renderDetail({ ...FIXTURE_ENTRY, reflectionList });
    assert(nodes.includes("샘플 엔트리 본문"));
    assert.equal(nodes.includes("해석"), false);
  }
});

test("본문 표시용 해석과 별개로 복사·공유는 기존 원문 경로를 유지한다", () => {
  const rendered = renderDetail({ ...FIXTURE_ENTRY, reflectionList: FIXTURE_REFLECTIONS });
  const { copied, shared } = rendered.copyShare();
  const expected = "2026-01-01 (木)\r\n샘플 엔트리 본문\r\n\r\n첫 원문\r\n\r\n둘째 해석";
  assert.equal(copied, expected);
  assert.equal(shared, expected);
});

test("엔트리 본문은 원문 문단과 줄바꿈을 표시하고 엔티티를 한 번 해석한다", () => {
  const rendered = renderDetail({
    ...FIXTURE_ENTRY,
    content: "<p>첫 문단 &amp; 표시</p><p>둘째 줄<br>셋째 줄 &#x2605; &amp;lt;</p>",
    markdownContent: "<p>표시하지 않을 대체 내용</p>"
  });
  const expected = "첫 문단 & 표시\n\n둘째 줄\n셋째 줄 ★ &lt;";
  assert(rendered.nodes.includes(expected));
  assert.equal(rendered.nodes.includes("표시하지 않을 대체 내용"), false);
  const copy = "2026-01-01 (木)\r\n" + expected.replace(/\n/g, "\r\n");
  assert.deepEqual(rendered.copyShare(), { copied: copy, shared: copy });
});

test("원문이 없는 본문은 기존 빈 표시를 유지한다", () => {
  for (const content of [undefined, "", "<p>&nbsp;</p>"]) {
    const { nodes } = renderDetail({ ...FIXTURE_ENTRY, content, markdownContent: "<p>표시하지 않을 대체 내용</p>" });
    assert(nodes.includes("(내용 없음)"));
    assert.equal(nodes.includes("표시하지 않을 대체 내용"), false);
  }
});
