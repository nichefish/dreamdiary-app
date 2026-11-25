const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const httpLogContext = require("./helpers/httpLogContext.cjs");

const source = fs.readFileSync(path.join(__dirname, "../src/navigation/appMenu.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;

const FIXTURE_RESPONSE = "FIXTURE_MENU_RESPONSE";
const FIXTURE_FAILURE = "FIXTURE_MENU_FAILURE";

function setup(getUserMenus) {
  let calls = 0;
  const logs = [];
  const exports = {};
  const imports = {
    "@react-navigation/native": {},
    "../api/menuApi": { getUserMenus: () => { calls++; return getUserMenus(); } },
    "../api/client": { isUnauthorizedError: (error) => error?.status === 401 },
    "../utils/httpLogContext": httpLogContext
  };
  new Function("exports", "require", "console", compiled)(exports, (id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected dependency: ${id}`);
    return imports[id];
  }, { warn: (...args) => logs.push(args) });
  return { ...exports, logs, calls: () => calls };
}

for (const status of [503, 600, undefined]) {
  test(`menu failure with status ${status} logs only safe status and leaves fallback uncached`, async () => {
    const failure = Object.assign(new Error(FIXTURE_FAILURE), { status, responseBody: { value: FIXTURE_RESPONSE } });
    const app = setup(async () => { throw failure; });
    const pending = app.loadAppMenu();
    assert.strictEqual(app.loadAppMenu(), pending);
    const fallback = await pending;
    assert.equal(fallback.source, "fallback");
    assert.ok(fallback.sections.length > 0);
    assert.equal(app.getCachedAppMenu(), null);
    assert.equal(app.calls(), 1);
    assert.deepEqual(app.logs, [["[appMenu] user menu load failed — fallback menu", status === 503 ? { status } : {}]]);
    assert.equal((await app.loadAppMenu()).source, "fallback");
    assert.equal(app.calls(), 2);
  });
}

test("unauthorized menu query keeps fallback and stays silent", async () => {
  const app = setup(async () => { throw { status: 401, responseBody: FIXTURE_RESPONSE }; });
  assert.equal((await app.loadAppMenu()).source, "fallback");
  assert.equal(app.getCachedAppMenu(), null);
  assert.deepEqual(app.logs, []);
});

test("empty server menu uses uncached fallback without error details", async () => {
  const app = setup(async () => []);
  assert.equal((await app.loadAppMenu()).source, "fallback");
  assert.equal(app.getCachedAppMenu(), null);
  assert.deepEqual(app.logs, [["[appMenu] user menu load failed — fallback menu", {}]]);
});
