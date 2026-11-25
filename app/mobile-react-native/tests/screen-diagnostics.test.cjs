const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function logArgs(screen, label, status, additional = {}) {
  const load = (file) => fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
  const file = screen.includes("/") ? screen : "screens/" + screen + ".tsx";
  const root = ts.createSourceFile(file, load(file), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let args;
  function visit(node) {
    if (ts.isCallExpression(node) && /^console\.(info|warn|error)$/.test(node.expression.getText(root))
        && node.arguments[0]?.text === label) args = node.arguments.slice(1).map((arg) => arg.getText(root));
    ts.forEachChild(node, visit);
  }
  visit(root);
  assert.ok(args, label);
  const error = Object.assign(new Error("FIXTURE_PRIVATE_MESSAGE"), { status, body: "FIXTURE_PRIVATE_BODY" });
  const helperPath = path.join(__dirname, "../src/utils/httpLogContext.ts");
  let httpLogContext;
  if (fs.existsSync(helperPath)) {
    const exports = {};
    new Function("exports", ts.transpileModule(load("utils/httpLogContext.ts"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText)(exports);
    ({ httpLogContext } = exports);
  }
  const names = { e: error, id: 1111, yy: 2026, kind: "FIXTURE_PRIVATE_KIND", tagId: 1111,
    target: "FIXTURE_PRIVATE_TARGET", source: { key: "DAY" }, res: { reason: error },
    mode: "FIXTURE_PRIVATE_MODE", dateStr: "FIXTURE_PRIVATE_DATE", sequence: 314,
    selection: { period: "FIXTURE_PRIVATE_PERIOD" }, ym: "FIXTURE_PRIVATE_MONTH", r: { reason: error },
    httpLogContext, ...additional };
  return new Function(...Object.keys(names), "return [" + args.join(",") + "];")(...Object.values(names));
}

test("DD-173: annual total load failed logs only approved context", () => {
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual total load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual total load failed", 0), [{}]);
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual total load failed", "502"), [{}]);
});
test("DD-173: annual list load failed logs only approved context", () => {
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual list load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual list load failed", 0), [{}]);
  assert.deepEqual(logArgs("AnnualListScreen", "[AnnualListScreen] annual list load failed", "502"), [{}]);
});
test("DD-173: annual detail load failed logs only approved context", () => {
  assert.deepEqual(logArgs("AnnualDetailScreen", "[AnnualDetailScreen] annual detail load failed", 502), [{ yy: 2026, status: 502 }]);
  assert.deepEqual(logArgs("AnnualDetailScreen", "[AnnualDetailScreen] annual detail load failed", 0), [{ yy: 2026 }]);
  assert.deepEqual(logArgs("AnnualDetailScreen", "[AnnualDetailScreen] annual detail load failed", "502"), [{ yy: 2026 }]);
});
test("DD-174: monthly stats load failed logs only approved context", () => {
  assert.deepEqual(logArgs("ProfileScreen", "[ProfileScreen] monthly stats load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("ProfileScreen", "[ProfileScreen] monthly stats load failed", 0), [{}]);
  assert.deepEqual(logArgs("ProfileScreen", "[ProfileScreen] monthly stats load failed", "502"), [{}]);
});
test("DD-175: tag catalog load failed logs only approved context", () => {
  assert.deepEqual(logArgs("SearchScreen", "[SearchScreen] tag catalog load failed", 502), [{ catalog: "DAY", status: 502 }]);
  assert.deepEqual(logArgs("SearchScreen", "[SearchScreen] tag catalog load failed", 0), [{ catalog: "DAY" }]);
  assert.deepEqual(logArgs("SearchScreen", "[SearchScreen] tag catalog load failed", "502"), [{ catalog: "DAY" }]);
});
test("DD-181: entry threads load failed logs only approved context", () => {
  assert.deepEqual(logArgs("EntryDetailScreen", "[EntryDetailScreen] entry threads load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("EntryDetailScreen", "[EntryDetailScreen] entry threads load failed", 0), [{}]);
  assert.deepEqual(logArgs("EntryDetailScreen", "[EntryDetailScreen] entry threads load failed", "502"), [{}]);
});
test("DD-185: tag profile load failed logs only approved context", () => {
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] tag profile load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] tag profile load failed", 0), [{}]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] tag profile load failed", "502"), [{}]);
});
test("DD-185: day tag years load failed logs only approved context", () => {
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag years load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag years load failed", 0), [{}]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag years load failed", "502"), [{}]);
});
test("DD-185: day tag results load failed logs only approved context", () => {
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag results load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag results load failed", 0), [{}]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] day tag results load failed", "502"), [{}]);
});
test("DD-185: entry tag results load failed logs only approved context", () => {
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] entry tag results load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] entry tag results load failed", 0), [{}]);
  assert.deepEqual(logArgs("TagResultScreen", "[TagResultScreen] entry tag results load failed", "502"), [{}]);
});

test("DD-190: [KeepHomeScreen] tag category map load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] tag category map load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] tag category map load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] tag category map load failed", "502"), [{}]);
});
test("DD-190: [KeepHomeScreen] project list load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] project list load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] project list load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] project list load failed", "502"), [{}]);
});
test("DD-190: [KeepHomeScreen] keep tag list load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep tag list load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep tag list load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep tag list load failed", "502"), [{}]);
});
test("DD-190: [KeepHomeScreen] keep prefix options load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep prefix options load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep prefix options load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep prefix options load failed", "502"), [{}]);
});
test("DD-190: [KeepHomeScreen] keep list load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep list load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep list load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useKeepHomeData.ts", "[KeepHomeScreen] keep list load failed", "502"), [{}]);
});

test("DD-191: [useJournalDay] daily journal load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] daily journal load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] daily journal load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] daily journal load failed", "502"), [{}]);
});
test("DD-191: [useJournalWeek] weekly journal load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useJournalWeek.ts", "[useJournalWeek] weekly journal load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useJournalWeek.ts", "[useJournalWeek] weekly journal load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useJournalWeek.ts", "[useJournalWeek] weekly journal load failed", "502"), [{}]);
});
test("DD-191: [useJournalMonth] monthly journal load failed never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useJournalMonth.ts", "[useJournalMonth] monthly journal load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("hooks/useJournalMonth.ts", "[useJournalMonth] monthly journal load failed", 0), [{}]);
  assert.deepEqual(logArgs("hooks/useJournalMonth.ts", "[useJournalMonth] monthly journal load failed", "502"), [{}]);
});
test("DD-191: [useJournalDay] stale response discarded never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale response discarded", 502), []);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale response discarded", 0), []);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale response discarded", "502"), []);
});
test("DD-191: [useJournalDay] stale error discarded never logs private query context", () => {
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale error discarded", 502), []);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale error discarded", 0), []);
  assert.deepEqual(logArgs("hooks/useJournalDay.ts", "[useJournalDay] stale error discarded", "502"), []);
});

test("DD-192: [JournalDatePickerModal] monthly entry markers load failed never logs private query context", () => {
  assert.deepEqual(logArgs("components/journal/JournalDatePickerModal.tsx", "[JournalDatePickerModal] monthly entry markers load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("components/journal/JournalDatePickerModal.tsx", "[JournalDatePickerModal] monthly entry markers load failed", 0), [{}]);
  assert.deepEqual(logArgs("components/journal/JournalDatePickerModal.tsx", "[JournalDatePickerModal] monthly entry markers load failed", "502"), [{}]);
});

test("DD-193: [JournalPeriodTagCloudPanel] tag cloud load failed never logs private query context", () => {
  assert.deepEqual(logArgs("components/journal/JournalPeriodTagCloudPanel.tsx", "[JournalPeriodTagCloudPanel] tag cloud load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("components/journal/JournalPeriodTagCloudPanel.tsx", "[JournalPeriodTagCloudPanel] tag cloud load failed", 0), [{}]);
  assert.deepEqual(logArgs("components/journal/JournalPeriodTagCloudPanel.tsx", "[JournalPeriodTagCloudPanel] tag cloud load failed", "502"), [{}]);
});
test("DD-193: [JournalPeriodThreadPanel] period thread summary load failed never logs private query context", () => {
  assert.deepEqual(logArgs("components/journal/JournalPeriodThreadPanel.tsx", "[JournalPeriodThreadPanel] period thread summary load failed", 502), [{ status: 502 }]);
  assert.deepEqual(logArgs("components/journal/JournalPeriodThreadPanel.tsx", "[JournalPeriodThreadPanel] period thread summary load failed", 0), [{}]);
  assert.deepEqual(logArgs("components/journal/JournalPeriodThreadPanel.tsx", "[JournalPeriodThreadPanel] period thread summary load failed", "502"), [{}]);
});
