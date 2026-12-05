const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const plain = (v) => JSON.parse(JSON.stringify(v));
const transpile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;

class ApiError extends Error { constructor(message, status, body) { super(message); this.status = status; this.body = body; } }

/** 실제 API 모듈에 가짜 request 만 넣는다. */
function api(request) {
  const module = { exports: {} };
  vm.runInNewContext(transpile(path.resolve(__dirname, "../src/api/keepApi.ts")), {
    module, exports: module.exports, Error, Number, JSON, console: { info() {}, warn() {}, error() {} },
    require(name) {
      if (name === "./client") return { ApiError, request };
      if (name === "../utils/date") return { normalizeDateStr: (v) => v };
      if (name === "../utils/keepFormData") return { toKeepFormData() { throw new Error("unused"); }, toKeepEditFormData() { throw new Error("unused"); } };
      if (name === "../utils/keepTags") return { normalizeKeepTagCategoryMap: (r) => r ?? {} };
      throw new Error("Unexpected API dependency: " + name);
    }
  });
  return module.exports;
}

function manage() {
  const module = { exports: {} };
  vm.runInNewContext(transpile(path.resolve(__dirname, "../src/utils/keepManage.ts")), {
    module, exports: module.exports, Promise, Error,
    require(name) { throw new Error("Unexpected module: " + name); }
  });
  return module.exports;
}

test("삭제는 웹과 같은 DELETE /api/prospective/keep/{id} 를 본문 없이 한 번 보낸다", async () => {
  const calls = [];
  await api(async (url, init) => { calls.push([url, plain(init)]); return { rslt: true }; }).deleteKeep(42);
  assert.deepEqual(calls, [["/api/prospective/keep/42", { method: "DELETE" }]]);
});

test("삭제 rslt=false 는 서버 메시지로 실패, 잘못된 ID 는 요청하지 않는다", async () => {
  let calls = 0;
  const a = api(async () => { calls++; return { rslt: false, message: " 권한이 없습니다. " }; });
  await assert.rejects(a.deleteKeep(42), (e) => e.message === "권한이 없습니다." && e.status === 200);
  await assert.rejects(a.deleteKeep(0));
  assert.equal(calls, 1);
});

test("삭제 확인 문구는 제목과 되돌릴 수 없음을 밝히고 빈 제목도 표시한다", () => {
  const m = manage();
  const FIXTURE_TITLE = "FIXTURE_DELETE_TITLE";
  const shown = m.keepDeleteConfirmText({ title: ` ${FIXTURE_TITLE} ` });
  assert.equal(shown.title, "Keep 삭제");
  assert.ok(shown.message.includes(`'${FIXTURE_TITLE}'을(를) 삭제할까요?`));
  assert.match(shown.message, /되돌릴 수 없습니다/);
  assert.match(m.keepDeleteConfirmText({ title: null }).message, /\(제목 없음\)/);
});

test("실패 메시지: 서버 응답은 그대로, 응답 없음은 목록 확인 안내", () => {
  const m = manage();
  assert.equal(m.keepManageFailureMessage(new ApiError("서버 거절", 400), "x"), "서버 거절");
  assert.match(m.keepManageFailureMessage(new Error("Network request failed"), "x"), /결과를 목록에서 확인하세요/);
});

test("DD-184 게이트웨이 삭제 응답은 이미 처리됐을 수 있어 목록 새로고침만 안내한다", () => {
  for (const status of [502, 504]) {
    const { keepManageFailureMessage } = manage();
    assert.equal(keepManageFailureMessage(new ApiError("FIXTURE_GATEWAY_BODY", status), "x"),
      "Keep 삭제 결과를 확인하지 못했습니다. 목록을 새로고침해 삭제 여부를 확인하세요.");
  }
});

test("수정은 목록·상세, 삭제는 상세에서 제공하고 Project 이동 경로는 두지 않는다", () => {
  const src = (f) => fs.readFileSync(path.resolve(__dirname, "../src", f), "utf8");
  const home = src("screens/KeepHomeScreen.tsx");
  assert.doesNotMatch(home, /deleteKeep|onDelete|confirmKeepDelete/);
  assert.match(home, /onEdit=\{/);
  assert.doesNotMatch(home, /onMove=\{|moveToProject|moveKeepProject/);
  assert.match(home, /navigation.navigate\("KeepDetail", \{ id, editField: "title"/);
  const menu = src("components/keep/KeepLifecycleMenu.tsx");
  assert.doesNotMatch(menu, /onDelete|Keep 삭제/);
  assert.match(menu, /accessibilityLabel="Keep 수정"/);
  assert.doesNotMatch(menu, /onMove|accessibilityLabel="Project 이동"/);
  assert.doesNotMatch(home, /<KeepProjectMoveSheet/);
  const detail = src("screens/KeepDetailScreen.tsx");
  assert.match(detail, /accessibilityLabel="Keep 삭제"/);
  assert.match(detail, /KeepInlineEditor/);
  assert.doesNotMatch(detail, /moveKeepProject|KeepProjectMoveSheet/);
  assert.match(detail, /navigation\.goBack\(\)/);
  assert.match(detail, /manageBusyRef\.current/);
  assert.match(detail, /useKeepEdit/);
});

test("종결·최근 완료 행도 진행 행과 같은 중요 별·요구 배지를 표시한다", () => {
  const home = fs.readFileSync(path.join(__dirname, "../src/screens/KeepHomeScreen.tsx"), "utf8");
  assert.match(home, /const showBadges = lifecycleKey === "PENDING" \|\| terminal \|\| demanded;/);
  assert.match(home, /\{important \? <Text style=\{styles\.star\}>★ <\/Text> : null\}/);
  assert.match(home, /important && styles\.titleImportant, terminal && styles\.titleTerminal/);
});

test("Project 칩 순서는 미지정 → 전체 → Project, 기본 선택은 웹과 같은 미지정", () => {
  const home = fs.readFileSync(path.resolve(__dirname, "../src/screens/KeepHomeScreen.tsx"), "utf8");
  const none = home.indexOf('{ key: "none", label: "미지정", scope: "UNASSIGNED" }');
  const all = home.indexOf('{ key: "all", label: "전체", scope: "ALL" }');
  assert.ok(none > 0 && all > none, "미지정 칩이 전체 칩보다 앞");
  const projection = fs.readFileSync(path.resolve(__dirname, "../src/utils/keepProjection.ts"), "utf8");
  assert.match(projection, /EMPTY_KEEP_FILTERS[^;]*scope: "UNASSIGNED"/s);
  // 고른 Project 가 OPEN 이 아니게 되면 웹처럼 미지정으로 돌아간다
  assert.match(home, /setFilters\(\(prev\) => \(\{ \.\.\.prev, scope: "UNASSIGNED" \}\)\)/);
});
