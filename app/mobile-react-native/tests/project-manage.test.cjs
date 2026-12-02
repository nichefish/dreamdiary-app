const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const FIXTURE_PROJECT = { id: 101, title: 'FIXTURE_PROJECT', description: 'FIXTURE_DESCRIPTION', prefixId: 301,
  prefix: { id: 301, name: 'FIXTURE_PREFIX', activeYn: 'N' }, lifecycle: { lifecycleKey: 'OPEN' } };
const FIXTURE_SECOND = { id: 102, title: 'FIXTURE_SECOND', prefixId: null, lifecycle: { lifecycleKey: 'RESOLVED' } };
const FIXTURE_THIRD = { id: 103, title: 'FIXTURE_THIRD', prefixId: 302, lifecycle: { lifecycleKey: 'PENDING' } };
const FIXTURE_LIST = [FIXTURE_PROJECT, FIXTURE_SECOND, FIXTURE_THIRD];
const plain = (value) => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

function loader(overrides = {}) {
  const cache = new Map();
  function load(file) {
    const resolved = path.resolve(__dirname, '../src', file);
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const module = { exports: {} }; cache.set(resolved, module);
    const source = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
    }).outputText;
    vm.runInNewContext(source, { module, exports: module.exports, Error, Date, FormData, JSON, Number, Set, Map,
      console: { info() {}, warn() {}, error() {} }, require(name) {
        if (name in overrides) return overrides[name];
        if (name.endsWith('/client') || name === './client') return { ApiError, isUnauthorizedError: (e) => e.status === 401 };
        if (name.endsWith('/theme/colors')) return { colors: {} };
        if (name.endsWith('/journalTagStyle')) return { colorFromTextClass: () => null };
        if (!name.startsWith('.')) throw new Error('Unexpected dependency: ' + name);
        const base = path.resolve(path.dirname(resolved), name);
        return load(fs.existsSync(base + '.ts') ? base + '.ts' : base + '.tsx');
      } });
    return module.exports;
  }
  return load;
}

test('Project multipart는 이름·설명·말머리를 보존하고 해제도 명시한다', () => {
  const { projectFormData } = loader()('utils/projectManage.ts');
  const form = projectFormData({ title: ' FIXTURE_TITLE ', description: ' FIXTURE_BODY\n', prefixId: null });
  assert.deepEqual([...form.entries()], [['title', 'FIXTURE_TITLE'], ['description', ' FIXTURE_BODY\n'], ['prefixId', '']]);
  assert.equal(projectFormData({ ...FIXTURE_PROJECT }).get('prefixId'), '301');
  assert.throws(() => projectFormData({ title: ' ', description: '', prefixId: null }));
  assert.throws(() => projectFormData({ title: 'x'.repeat(201), prefixId: null }));
  assert.equal(projectFormData({ title: 'x'.repeat(200), prefixId: null }).get('title').length, 200);
});

test('필터는 상태·말머리 교집합과 서버 순서를 유지하며 숨겨진 항목의 정렬을 막는다', () => {
  const m = loader()('utils/projectManage.ts');
  assert.deepEqual(plain(m.filterProjects(FIXTURE_LIST, 'ALL', 'ALL')).map((p) => p.id), [101, 102, 103]);
  assert.deepEqual(plain(m.filterProjects(FIXTURE_LIST, 'NONE', 'RESOLVED')).map((p) => p.id), [102]);
  assert.deepEqual(plain(m.filterProjects(FIXTURE_LIST, 302, 'OPEN')), []);
  assert.deepEqual(plain(m.projectMoveOrder(FIXTURE_LIST, 101, 1)), [102, 101, 103]);
  assert.equal(m.projectMoveOrder(FIXTURE_LIST, 101, -1), null);
  assert.equal(m.projectMoveOrder(FIXTURE_LIST, 999, 1), null);
});

test('API는 Project 전용 요청을 한 번 보내고 잘못된 ID·정렬·상태를 전송하지 않는다', async () => {
  const calls = [];
  const request = async (url, options) => { calls.push({ url, options }); return { rslt: true, rsltObj: FIXTURE_PROJECT }; };
  const api = loader({ './client': { ApiError, request } })('api/projectApi.ts');
  await api.saveProject({ title: 'FIXTURE_TITLE', description: '', prefixId: null });
  assert.equal(calls[0].url, '/api/prospective/projects');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.body.get('prefixId'), '');
  assert.equal(calls[0].options.headers, undefined);
  await api.saveProject({ id: 101, title: 'FIXTURE_TITLE', description: '', prefixId: 301 });
  await api.deleteProject(101);
  await api.reorderProjects([102, 101, 103]);
  await api.setProjectLifecycle(101, 'DROPPED');
  assert.deepEqual(calls.slice(1).map((c) => [c.url, c.options.method]), [
    ['/api/prospective/project/101', 'POST'], ['/api/prospective/project/101', 'DELETE'],
    ['/api/prospective/projects/sort-orders', 'PUT'], ['/api/lifecycles', 'PUT']]);
  assert.deepEqual(JSON.parse(calls[4].options.body), { id: 101, contentType: 'PROSPECTIVE_PROJECT', lifecycleKey: 'DROPPED' });
  const before = calls.length;
  await assert.rejects(api.deleteProject(0));
  await assert.rejects(api.reorderProjects([101, 101]));
  await assert.rejects(api.setProjectLifecycle(101, 'EXPIRED'));
  assert.equal(calls.length, before);
});

test('HTTP 200 업무 실패와 다른 상세 ID를 성공으로 처리하지 않는다', async () => {
  const api = loader({ './client': { ApiError, request: async () => ({ rslt: false, message: ' FIXTURE_REJECTED ' }) } })('api/projectApi.ts');
  await assert.rejects(api.saveProject({ title: 'FIXTURE_TITLE', prefixId: null }), /FIXTURE_REJECTED/);
  const wrong = loader({ './client': { ApiError, request: async () => ({ rslt: true, rsltObj: FIXTURE_SECOND }) } })('api/projectApi.ts');
  await assert.rejects(wrong.getProjectDetail(101));
});

/** 실제 관리 훅에 가상 네트워크와 React 훅 저장소만 공급한다. */
async function controller(overrides = {}) {
  let cursor = 0, active = true, generation = 0;
  const state = [], effects = [], cleanups = [], calls = [];
  const react = {
    useState(value) { const i = cursor++; if (!(i in state)) state[i] = typeof value === 'function' ? value() : value;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }]; },
    useRef(value) { const i = cursor++; return state[i] ?? (state[i] = { current: value }); },
    useCallback: (fn) => fn,
    useEffect(fn) { if (active) effects.push(fn); }
  };
  const baseApi = {
    getKeepProjects: async () => FIXTURE_LIST, getKeepList: async () => [{ id: 401, projectId: 101 }, { id: 402, projectId: 101 }],
    getProjectPrefixOptions: async () => [{ id: 302, name: 'FIXTURE_ACTIVE' }],
    getProjectDetail: async () => FIXTURE_PROJECT, saveProject: async () => {}, deleteProject: async () => {},
    reorderProjects: async () => {}, setProjectLifecycle: async () => {}, ...overrides
  };
  const api = Object.fromEntries(Object.entries(baseApi).map(([name, fn]) => [name, (...args) => { calls.push({ name, args }); return fn(...args); }]));
  const load = loader({ react, '@react-navigation/native': { useFocusEffect(fn) { if (active) effects.push(fn); } },
    '../config/env': { getApiGeneration: () => generation }, '../api/keepApi': api, '../api/projectApi': api });
  const fn = load('hooks/useProjectManage.ts').useProjectManage;
  const view = () => { cursor = 0; return fn(); };
  view(); active = false;
  for (const fn of effects.splice(0)) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); }
  await flush();
  return { view, calls, api, unmount() { for (const fn of cleanups) fn(); }, switchServer() { generation++; } };
}

test('연속 탭의 등록은 한 번이며 저장 후 조회 실패는 GET만 재시도한다', async () => {
  const pending = deferred(); let reads = 0;
  const h = await controller({ saveProject: () => pending.promise,
    getKeepProjects: async () => { if (++reads === 2) throw new Error('FIXTURE_READ_FAILED'); return FIXTURE_LIST; } });
  h.view().beginNew(); h.view().changeDraft({ title: 'FIXTURE_NEW' });
  const save = h.view().submit;
  const first = save(async () => true); const second = save(async () => true);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 1);
  pending.resolve(); await first; await second;
  assert.equal(h.view().draft, null);
  assert.equal(h.view().needsReview, true);
  await h.view().reload();
  assert.equal(h.view().needsReview, false);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 1);
});

test('수정 확인 취소와 서버 거절은 입력·기존 비활성 말머리를 보존한다', async () => {
  const h = await controller({ saveProject: async () => { throw new ApiError('FIXTURE_REJECTED', 200); } });
  await h.view().beginEdit(FIXTURE_PROJECT);
  h.view().changeDraft({ title: 'FIXTURE_CHANGED' });
  await h.view().submit(async () => false);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 0);
  await h.view().submit(async () => true);
  assert.equal(h.view().draft.title, 'FIXTURE_CHANGED');
  assert.equal(h.view().draft.prefixId, 301);
  assert.equal(h.view().needsReview, false);
});

test('삭제 확인은 전 범위 최신 Keep 건수를 쓰고 취소·조회 실패는 DELETE하지 않는다', async () => {
  const h = await controller(); let confirmation;
  await h.view().remove(FIXTURE_PROJECT, async (options) => { confirmation = options; return false; });
  assert.match(confirmation.message, /2건/);
  assert.match(confirmation.message, /미지정/);
  assert.equal(h.calls.filter((c) => c.name === 'deleteProject').length, 0);
  h.api.getKeepList = async () => { throw new Error('FIXTURE_COUNT_FAILED'); };
  await h.view().remove(FIXTURE_PROJECT, async () => { throw new Error('must not open confirmation'); });
  assert.equal(h.calls.filter((c) => c.name === 'deleteProject').length, 0);
});

test('통신 오류의 결과 확인 전 재전송을 막고 화면 해제·서버 변경 응답을 폐기한다', async () => {
  const h = await controller({ saveProject: async () => { throw new ApiError('FIXTURE_NETWORK', 0); } });
  h.view().beginNew(); h.view().changeDraft({ title: 'FIXTURE_NEW' });
  await h.view().submit(async () => true);
  assert.equal(h.view().needsReview, true);
  assert.equal(h.view().draft.title, 'FIXTURE_NEW');
  await h.view().submit(async () => true);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 1);
  for (const abandon of ['unmount', 'switchServer']) {
    const pending = deferred();
    const next = await controller({ getProjectDetail: () => pending.promise });
    const editing = next.view().beginEdit(FIXTURE_PROJECT);
    next[abandon](); pending.resolve(FIXTURE_PROJECT); await editing;
    assert.equal(next.view().draft, null);
  }
});

for (const status of [502, 504]) {
  test('DD-170: 불확실한 게이트웨이 쓰기는 GET 확인 전 재전송하지 않는다 ' + status, async () => {
    let reads = 0;
    const h = await controller({
      saveProject: async () => { throw new ApiError('FIXTURE_GATEWAY_BODY', status); },
      getKeepProjects: async () => { if (++reads === 2) throw new Error('FIXTURE_LIST_FAILED'); return FIXTURE_LIST; },
    });
    h.view().beginNew(); h.view().changeDraft({ title: 'FIXTURE_NEW_PROJECT' });
    await h.view().submit(async () => true);
    assert.equal(h.view().needsReview, true);
    assert.equal(h.view().draft.title, 'FIXTURE_NEW_PROJECT');
    assert.match(h.view().message, /목록을 확인/);
    assert.doesNotMatch(h.view().message, /FIXTURE_GATEWAY_BODY/);
    await h.view().submit(async () => true);
    await h.view().reload();
    assert.equal(h.view().needsReview, true);
    await h.view().submit(async () => true);
    await h.view().reload();
    assert.equal(h.view().needsReview, false);
    assert.equal(h.view().draft.title, 'FIXTURE_NEW_PROJECT');
    assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 1);
    assert.equal(reads, 3);
  });
}

test('말머리 조회 실패는 저장을 잠그고 재조회는 입력과 기존 선택을 유지한다', async () => {
  let failed = true;
  const h = await controller({ getProjectPrefixOptions: async () => {
    if (failed) throw new Error('FIXTURE_PREFIX_FAILURE');
    return [{ id: 302, name: 'FIXTURE_ACTIVE' }];
  } });
  await h.view().beginEdit(FIXTURE_PROJECT);
  h.view().changeDraft({ description: 'FIXTURE_DRAFT_DESCRIPTION' });
  await h.view().submit(async () => true);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 0);
  failed = false; await h.view().reload();
  assert.equal(h.view().prefixError, false);
  assert.equal(h.view().draft.description, 'FIXTURE_DRAFT_DESCRIPTION');
  assert.equal(h.view().draft.prefixId, 301);
  await h.view().submit(async () => true);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 1);
});

test('필터 중 정렬을 요청하지 않고 전체 ID 정렬·Project 상태·삭제만 각각 보낸다', async () => {
  const h = await controller();
  await h.view().move(FIXTURE_PROJECT, 1, true);
  await h.view().move(FIXTURE_PROJECT, -1, false);
  assert.equal(h.calls.filter((c) => c.name === 'reorderProjects').length, 0);
  await h.view().move(FIXTURE_PROJECT, 1, false);
  assert.deepEqual(plain(h.calls.find((c) => c.name === 'reorderProjects').args), [[102, 101, 103]]);
  await h.view().changeLifecycle(FIXTURE_PROJECT, 'OPEN');
  assert.equal(h.calls.filter((c) => c.name === 'setProjectLifecycle').length, 0);
  await h.view().changeLifecycle(FIXTURE_PROJECT, 'RESOLVED');
  await h.view().remove(FIXTURE_PROJECT, async () => true);
  assert.deepEqual(plain(h.calls.filter((c) => ['setProjectLifecycle', 'deleteProject'].includes(c.name))), [
    { name: 'setProjectLifecycle', args: [101, 'RESOLVED'] }, { name: 'deleteProject', args: [101] }]);
});

test('삭제 확인 대기 중 화면을 떠나면 늦은 확인으로 삭제하지 않는다', async () => {
  const h = await controller(); const confirmation = deferred();
  const removing = h.view().remove(FIXTURE_PROJECT, () => confirmation.promise);
  await flush(); h.unmount(); confirmation.resolve(true); await removing;
  assert.equal(h.calls.filter((c) => c.name === 'deleteProject').length, 0);
});

test('저장 후 목록 응답 중 화면이 해제되면 임시 입력과 다른 방문을 변경하지 않는다', async () => {
  const refresh = deferred(); let reads = 0;
  const h = await controller({ getKeepProjects: () => ++reads === 1 ? Promise.resolve(FIXTURE_LIST) : refresh.promise });
  h.view().beginNew(); h.view().changeDraft({ title: 'FIXTURE_PENDING_DRAFT' });
  const saving = h.view().submit(async () => true); await flush();
  h.unmount(); refresh.resolve(FIXTURE_LIST); await saving;
  assert.equal(h.view().draft.title, 'FIXTURE_PENDING_DRAFT');
});

/** 실제 화면의 필터·편집 배치·조작 callback을 가상 React Native 노드로 구동한다. */
function screen(model) {
  let cursor = 0, prevent;
  const slots = [], jsx = (type, props) => ({ type, props });
  const native = Object.fromEntries(['View', 'Text', 'Pressable', 'TextInput', 'ScrollView', 'FlatList',
    'RefreshControl', 'ActivityIndicator', 'KeyboardAvoidingView'].map((name) => [name, name]));
  Object.assign(native, { StyleSheet: { create: (value) => value }, Alert: { alert() {} } });
  const load = loader({
    react: { useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value;
      return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
      useMemo: (fn) => fn(), useEffect() {} },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@react-navigation/native': { usePreventRemove: (enabled, callback) => { prevent = { enabled, callback }; } },
    '../hooks/useProjectManage': { useProjectManage: () => model },
    '../components/ChangeConfirmModal': { useChangeConfirmation: () => ({ confirm: async () => true, modalProps: {} }), ChangeConfirmModal: () => null },
    '../components/keep/KeepBadges': { KeepLifecycleBadge: 'KeepLifecycleBadge' },
  });
  const fn = load('screens/ProjectManageScreen.tsx').ProjectManageScreen;
  function* expand(node) {
    if (Array.isArray(node)) { for (const child of node) yield* expand(child); }
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') { yield* expand(node.type(node.props)); return; }
      yield node; yield* expand(node.props?.children);
      if (node.type === 'FlatList') {
        yield* expand(node.props.ListHeaderComponent);
        if (node.props.data.length === 0) yield* expand(node.props.ListEmptyComponent);
        for (const [index, item] of node.props.data.entries()) yield* expand(node.props.renderItem({ item, index }));
      }
    }
  }
  const nodes = () => { cursor = 0; return [...expand(fn({ navigation: { goBack() {}, dispatch() {} } }))]; };
  return { nodes, press(label) { const node = nodes().find((n) => n.type === 'Pressable' && n.props.accessibilityLabel === label);
    assert.ok(node, label); assert.equal(!!node.props.disabled, false, label); node.props.onPress(); }, prevent: () => prevent };
}

test('실제 관리 화면의 필터는 편집 입력을 보존하고 숨겨진 편집 대상으로 복귀한다', async () => {
  const h = await controller(); await h.view().beginEdit(FIXTURE_PROJECT);
  h.view().changeDraft({ title: 'FIXTURE_VISIBLE_DRAFT' });
  const s = screen(h.view());
  let input = s.nodes().find((n) => n.props?.accessibilityLabel === '프로젝트 이름');
  assert.equal(input.props.value, 'FIXTURE_VISIBLE_DRAFT');
  s.press('말머리 없음');
  assert.equal(s.nodes().some((n) => n.props?.accessibilityLabel === '프로젝트 이름'), false);
  assert.equal(s.nodes().filter((n) => n.type === 'Pressable' && /이동$/.test(n.props.accessibilityLabel)).every((n) => n.props.disabled), true);
  s.press('편집 대상 보기');
  input = s.nodes().find((n) => n.props?.accessibilityLabel === '프로젝트 이름');
  assert.equal(input.props.value, 'FIXTURE_VISIBLE_DRAFT');
  assert.equal(s.prevent().enabled, true);
});

test('실제 화면은 조회 실패를 빈 목록과 구분하며 결과 미확인 저장을 잠근다', async () => {
  const h = await controller({ getKeepProjects: async () => { throw new Error('FIXTURE_LOAD_FAILED'); } });
  const s = screen(h.view());
  const text = s.nodes().filter((n) => n.type === 'Text').map((n) => n.props.children).join(' ');
  assert.match(text, /프로젝트 목록 미확인/);
  assert.doesNotMatch(text, /프로젝트가 없습니다/);
  assert.equal(s.nodes().find((n) => n.props?.accessibilityLabel === '+ 프로젝트 추가').props.disabled, true);
  const next = await controller(); next.view().beginNew();
  const locked = screen({ ...next.view(), needsReview: true });
  assert.equal(locked.nodes().find((n) => n.props?.accessibilityLabel === '프로젝트 저장').props.disabled, true);
});

test('다른 경로에서 삭제된 편집 대상은 입력을 보존하고 다시 저장하지 않는다', async () => {
  let removed = false;
  const h = await controller({ getKeepProjects: async () => removed ? [FIXTURE_SECOND] : FIXTURE_LIST });
  await h.view().beginEdit(FIXTURE_PROJECT); h.view().changeDraft({ title: 'FIXTURE_ORPHAN_DRAFT' });
  removed = true; await h.view().reload();
  const s = screen(h.view());
  assert.equal(s.nodes().find((n) => n.props?.accessibilityLabel === '프로젝트 이름').props.value, 'FIXTURE_ORPHAN_DRAFT');
  assert.equal(s.nodes().find((n) => n.props?.accessibilityLabel === '프로젝트 저장').props.disabled, true);
  await h.view().submit(async () => true);
  assert.equal(h.calls.filter((c) => c.name === 'saveProject').length, 0);
});
