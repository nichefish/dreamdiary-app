const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const FIXTURE_NAME = 'FIXTURE_FILE.txt';
const FIXTURE_TOKEN = 'FIXTURE_TOKEN';
const FIXTURE_BYTES = new Uint8Array([65, 66, 67]);
const FIXTURE_LIST = { folder: 'files/personal/101', maxRequestBytes: 1024, files: [{ name: FIXTURE_NAME, size: 3, modifiedAt: '2026-01-01T00:00:00Z' }] };
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function deferred() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

/** 네이티브 파일·선택기·네트워크 경계만 가상화하고 실제 전송 함수를 실행한다. */
function harness(options = {}) {
  const records = new Map([['file:///cache/picked', [...FIXTURE_BYTES]]]);
  const calls = [], tasks = [], cancellations = new Set();
  let generation = 0, unauthorized = 0, token = FIXTURE_TOKEN, uuid = 0;
  class ApiError extends Error { constructor(message, status, body) { super(message); this.status = status; this.body = body; } }
  class ApiServerChangedError extends Error {}
  const uriOf = (v) => typeof v === 'string' ? v : v.uri;
  class File {
    constructor(...parts) { this.uri = parts.map(uriOf).join('/'); }
    get exists() { return records.has(this.uri); }
    get size() { return records.get(this.uri)?.length ?? 0; }
    create() { assert.equal(this.exists, false); records.set(this.uri, []); }
    delete() { calls.push(['delete', this.uri]); records.delete(this.uri); }
    async move(target) { records.set(target.uri, records.get(this.uri)); records.delete(this.uri); this.uri = target.uri; }
    open(mode) {
      let offset = 0;
      return { writeBytes: (chunk) => { assert.equal(mode, 'w'); records.get(this.uri).push(...chunk); },
        readBytes: (size) => { const data = records.get(this.uri).slice(offset, offset + size); offset += data.length; return new Uint8Array(data); }, close() {} };
    }
    createUploadTask(url, init) {
      calls.push(['upload', url, init, this.uri]);
      const task = { uploadAsync: async () => {
        init.onProgress?.({ bytesSent: 3, totalBytes: 3 });
        return options.upload ? options.upload(init) : { status: 200, body: JSON.stringify({ rslt: true, rsltObj: FIXTURE_LIST.files[0] }) };
      }, cancel() { calls.push(['cancelUpload']); }, release() { calls.push(['releaseUpload']); } };
      tasks.push(task); return task;
    }
  }
  class Directory {
    constructor(...parts) { this.uri = parts.map(uriOf).join('/'); }
    get exists() { return [...records.keys()].some((uri) => uri.startsWith(this.uri + '/')) || this.created; }
    create() { this.created = true; }
    delete() { calls.push(['deleteDir', this.uri]); for (const uri of records.keys()) if (uri.startsWith(this.uri + '/')) records.delete(uri); }
    list() { return [...records.keys()].filter((uri) => uri.startsWith(this.uri + '/')).map((uri) => new File(uri)); }
    createFile(name) { const file = new File(this, name); if (!file.exists) file.create(); return file; }
    static async pickDirectoryAsync() { calls.push(['directoryPicker']); if (options.directory) return options.directory(); return new Directory('content://export'); }
  }
  const client = { ApiError, ApiServerChangedError,
    request: async (url, init) => { calls.push(['request', url, init]); return options.list ? options.list() : { rslt: true, rsltObj: FIXTURE_LIST }; },
    getAuthenticatedHeaders: () => ({ Accept: 'application/json', Authorization: `Bearer ${token}`, 'X-Client-Channel': 'MOBILE' }),
    handleUnauthorizedResponse: () => { unauthorized++; },
    registerRequestCancellation: (fn) => { cancellations.add(fn); return () => cancellations.delete(fn); }
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/api/personalFilesApi.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { module, exports: module.exports, Error, TypeError, URL, AbortController, Uint8Array, TextDecoder, setTimeout, clearTimeout,
    console: { info() {}, warn() {} }, require(name) {
      if (name === './client') return client;
      if (name === '../config/env') return { API_BASE_URL: 'https://fixture.invalid', getApiGeneration: () => generation };
      if (name === '../auth/accessToken') return { getAccessToken: () => token };
      if (name === './authApi') return { refreshAccessToken: async () => { token = FIXTURE_TOKEN; } };
      if (name === 'expo-crypto') return { randomUUID: () => `FIXTURE_${++uuid}` };
      if (name === 'expo-document-picker') return { getDocumentAsync: async (init) => {
        calls.push(['documentPicker', init]); return options.document ? options.document() : { canceled: false, assets: [{ name: FIXTURE_NAME, uri: 'file:///cache/picked', mimeType: 'text/plain' }] };
      } };
      if (name === 'expo-file-system') return { File, Directory, Paths: { cache: { uri: 'file:///cache' } }, FileMode: { WriteOnly: 'w', ReadOnly: 'r' }, UploadType: { MULTIPART: 1 } };
      if (name === 'expo/fetch') return { fetch: async (url, init) => {
        calls.push(['download', url, init]);
        if (options.download) return options.download(init);
        let sent = false;
        return { status: 200, ok: true, headers: new Headers({ 'Content-Type': 'application/octet-stream', 'Content-Length': '3', 'Content-Disposition': 'attachment' }),
          body: { getReader: () => ({ read: async () => sent ? { done: true } : (sent = true, { done: false, value: FIXTURE_BYTES }), cancel: async () => {}, releaseLock() {} }) } };
      } };
      throw new Error('Unexpected dependency ' + name);
    } });
  return { api: module.exports, calls, records, tasks, cancellations, File, Directory, unauthorized: () => unauthorized,
    changeServer() { generation++; for (const fn of cancellations) fn(); }, clearToken() { token = null; } };
}
const context = () => ({ signal: new AbortController().signal, isCurrent: () => true, onProgress() {} });

test('목록은 현재 사용자 API를 쓰고 업무 실패를 거절한다', async () => {
  const h = harness();
  assert.equal((await h.api.getPersonalFiles()).files[0].name, FIXTURE_NAME);
  assert.equal(h.calls[0][1], '/api/my/files');
  await assert.rejects(harness({ list: () => ({ rslt: false }) }).api.getPersonalFiles());
});
test('업로드는 원래 이름·MOBILE Bearer·multipart를 보존하고 캐시만 정리한다', async () => {
  const h = harness();
  await h.api.uploadPersonalFile(1024, context());
  const call = h.calls.find((c) => c[0] === 'upload');
  assert.equal(call[1], 'https://fixture.invalid/api/my/files');
  assert.equal(call[2].headers.Authorization, `Bearer ${FIXTURE_TOKEN}`);
  assert.equal(call[2].headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(call[2].headers['X-Client-Channel'], 'MOBILE');
  assert.equal(call[2].headers['Content-Type'], undefined);
  assert.equal(call[2].fieldName, 'file');
  assert.equal(call[3].endsWith('/' + FIXTURE_NAME), true);
  assert.equal(h.records.size, 0);
  assert.equal(h.cancellations.size, 0);
  assert.equal(h.calls.some((c) => c[0] === 'releaseUpload'), true);
});
for (const status of [502, 504]) {
  test('DD-171: 파일 업로드 게이트웨이 오류는 한 번만 전송하고 목록 확인을 안내한다 ' + status, async () => {
    const h = harness({ upload: () => ({ status, body: JSON.stringify({ message: 'FIXTURE_GATEWAY_BODY' }) }) });
    await assert.rejects(h.api.uploadPersonalFile(1024, context()), (error) => {
      assert.match(error.message, /목록에서 등록 여부를 확인/);
      assert.doesNotMatch(error.message, /FIXTURE_GATEWAY_BODY/);
      return true;
    });
    assert.equal(h.calls.filter(([name]) => name === 'upload').length, 1);
    assert.equal(h.tasks.length, 1);
    assert.equal(h.records.size, 0);
    assert.equal(h.cancellations.size, 0);
  });
}
test('DD-171: 명확한 중복 파일 거절은 결과 확인 안내로 바꾸지 않는다', async () => {
  const h = harness({ upload: () => ({ status: 409, body: JSON.stringify({ rslt: false, message: 'FIXTURE_CONFLICT' }) }) });
  await assert.rejects(h.api.uploadPersonalFile(1024, context()), (error) => error.status === 409 && error.message === 'FIXTURE_CONFLICT');
  assert.equal(h.tasks.length, 1);
  assert.equal(h.records.size, 0);
});

test('선택 취소·용량 초과는 전송하지 않는다', async () => {
  const h = harness({ document: () => ({ canceled: true }) });
  assert.equal(await h.api.uploadPersonalFile(1024, context()), false);
  assert.equal(h.tasks.length, 0);
  const large = harness();
  await assert.rejects(large.api.uploadPersonalFile(3, context()));
  assert.equal(large.tasks.length, 0);
  assert.equal(large.records.size, 0);
});
test('현재 401은 공통 만료 처리, 이전 서버의 늦은 401은 무시한다', async () => {
  const h = harness({ upload: () => ({ status: 401, body: '{}' }) });
  await assert.rejects(h.api.uploadPersonalFile(1024, context()), (e) => e.status === 401);
  assert.equal(h.unauthorized(), 1);
  const wait = deferred();
  const stale = harness({ upload: () => wait.promise });
  const pending = stale.api.uploadPersonalFile(1024, context());
  await flush(); stale.changeServer(); wait.resolve({ status: 401, body: '{}' });
  await assert.rejects(pending);
  assert.equal(stale.unauthorized(), 0);
  assert.equal(stale.records.size, 0);
});
test('다운로드는 바이트 스트림을 완성한 뒤 선택 폴더로 내보내고 캐시를 제거한다', async () => {
  const h = harness();
  await h.api.downloadPersonalFile(FIXTURE_LIST.files[0], context());
  assert.deepEqual(h.records.get('content://export/' + FIXTURE_NAME), [...FIXTURE_BYTES]);
  assert.equal([...h.records.keys()].some((uri) => uri.includes('/personal-files-')), false);
  const call = h.calls.find((c) => c[0] === 'download');
  const url = new URL(call[1]);
  assert.equal(url.searchParams.get('name'), FIXTURE_NAME);
  assert.equal(url.searchParams.has('token'), false);
  assert.equal(call[2].headers.Authorization, `Bearer ${FIXTURE_TOKEN}`);
});
test('저장 폴더 취소는 HTTP 요청을 보내지 않는다', async () => {
  const h = harness({ directory: () => { throw Object.assign(new Error(), { code: 'ERR_PICKER_CANCELLED' }); } });
  assert.equal(await h.api.downloadPersonalFile(FIXTURE_LIST.files[0], context()), false);
  assert.equal(h.calls.some((c) => c[0] === 'download'), false);
});
test('다운로드 오류·중간 연결 종료·로그인 HTML은 내보내지 않는다', async () => {
  for (const response of [
    { status: 404, ok: false, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ message: 'FIXTURE_MISSING' }) },
    { status: 200, ok: true, headers: new Headers({ 'content-type': 'text/html' }) },
    { status: 200, ok: true, headers: new Headers({ 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'content-length': '3' }),
      body: { getReader: () => ({ read: async () => ({ done: true }), cancel: async () => {}, releaseLock() {} }) } }
  ]) {
    const h = harness({ download: () => response });
    await assert.rejects(h.api.downloadPersonalFile(FIXTURE_LIST.files[0], context()));
    assert.equal([...h.records.keys()].some((uri) => uri.startsWith('content://')), false);
    assert.equal([...h.records.keys()].some((uri) => uri.includes('/personal-files-')), false);
  }
});
test('기존 저장 파일은 덮어쓰거나 지우지 않는다', async () => {
  const h = harness();
  h.records.set('content://export/' + FIXTURE_NAME, [90]);
  await assert.rejects(h.api.downloadPersonalFile(FIXTURE_LIST.files[0], context()));
  assert.deepEqual(h.records.get('content://export/' + FIXTURE_NAME), [90]);
});
test('계정 변경 중 선택된 파일은 전송하지 않고 앱 캐시만 정리한다', async () => {
  const wait = deferred(); let current = true;
  const h = harness({ document: () => wait.promise });
  const pending = h.api.uploadPersonalFile(1024, { ...context(), isCurrent: () => current });
  current = false;
  wait.resolve({ canceled: false, assets: [{ name: FIXTURE_NAME, uri: 'file:///cache/picked' }] });
  await assert.rejects(pending);
  assert.equal(h.tasks.length, 0);
  assert.equal(h.records.size, 0);
});

test('캐시 사본이 아닌 선택기 URI는 전송·이동·삭제하지 않는다', async () => {
  const FIXTURE_ORIGINAL_URI = 'content://original/FIXTURE_FILE';
  const h = harness({ document: () => ({ canceled: false, assets: [{ name: FIXTURE_NAME, uri: FIXTURE_ORIGINAL_URI }] }) });
  h.records.set(FIXTURE_ORIGINAL_URI, [90]);
  await assert.rejects(h.api.uploadPersonalFile(1024, context()));
  assert.deepEqual(h.records.get(FIXTURE_ORIGINAL_URI), [90]);
  assert.equal(h.tasks.length, 0);
});
test('파일 전송 토큰이 없으면 기존 갱신 경로로 인증한 뒤 전송한다', async () => {
  const h = harness(); h.clearToken();
  await h.api.uploadPersonalFile(1024, context());
  assert.equal(h.calls.find((c) => c[0] === 'upload')[2].headers.Authorization, `Bearer ${FIXTURE_TOKEN}`);
});
test('폴더 내보내기 중 취소는 새 파일과 앱 캐시를 제거한다', async () => {
  const h = harness(); const controller = new AbortController();
  await assert.rejects(h.api.downloadPersonalFile(FIXTURE_LIST.files[0], { ...context(), signal: controller.signal,
    onProgress: (_, __, phase) => { if (phase === 'export') controller.abort(); } }));
  assert.equal(h.records.has('content://export/' + FIXTURE_NAME), false);
  assert.equal([...h.records.keys()].some((uri) => uri.includes('/personal-files-')), false);
});
test('다운로드 401·수신 중 계정 변경은 내보내지 않는다', async () => {
  const h = harness({ download: () => ({ status: 401, ok: false, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{}' }) });
  await assert.rejects(h.api.downloadPersonalFile(FIXTURE_LIST.files[0], context()), (e) => e.status === 401);
  assert.equal(h.unauthorized(), 1);
  let current = true;
  const stale = harness();
  await assert.rejects(stale.api.downloadPersonalFile(FIXTURE_LIST.files[0], { ...context(), isCurrent: () => current,
    onProgress: () => { current = false; } }));
  assert.equal([...stale.records.keys()].some((uri) => uri.startsWith('content://')), false);
});

/** 실제 화면 훅의 잠금과 생명주기를 가상 React 저장소에서 실행한다. */
async function screenModel(overrides = {}) {
  const slots = [], calls = [];
  let cursor = 0, owner = 'FIXTURE_OWNER', generation = 0, focus, cleanup;
  const api = { getPersonalFiles: async () => FIXTURE_LIST, uploadPersonalFile: async () => true, downloadPersonalFile: async () => true, ...overrides };
  for (const key of Object.keys(api)) { const fn = api[key]; api[key] = (...args) => { calls.push({ key, args }); return fn(...args); }; }
  class FileTransferCancelledError extends Error {}
  class ApiServerChangedError extends Error {}
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/hooks/usePersonalFiles.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { module, exports: module.exports, Error, AbortController, console: { warn() {} }, require(name) {
    if (name === 'react') return {
      useRef(value) { const i = cursor++; return slots[i] ?? (slots[i] = { current: value }); },
      useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], (next) => { slots[i] = next; }]; },
      useCallback: (fn) => fn
    };
    if (name === '@react-navigation/native') return { useFocusEffect: (fn) => { focus = fn; } };
    if (name === '../config/env') return { getApiGeneration: () => generation };
    if (name === '../api/client') return { ApiServerChangedError, isUnauthorizedError: (e) => e.status === 401 };
    if (name === '../api/personalFilesApi') return { ...api, FileTransferCancelledError };
    throw new Error('Unexpected hook dependency ' + name);
  } });
  const view = () => { cursor = 0; return module.exports.usePersonalFiles(owner); };
  view(); cleanup = focus(); await flush();
  return { view, calls, leave: () => cleanup(),
    changeOwner() { owner = 'FIXTURE_SECOND_OWNER'; view(); cleanup(); cleanup = focus(); },
    changeServer() { generation++; }, FileTransferCancelledError };
}
test('화면의 연속 탭은 한 번만 전송하고 성공 후 조회 실패는 GET만 재시도한다', async () => {
  const wait = deferred(); let reads = 0;
  const h = await screenModel({ uploadPersonalFile: () => wait.promise,
    getPersonalFiles: async () => { if (++reads === 2) throw new Error('FIXTURE_READ_FAILURE'); return FIXTURE_LIST; } });
  const first = h.view().upload(); const second = h.view().upload();
  assert.equal(h.calls.filter((c) => c.key === 'uploadPersonalFile').length, 1);
  assert.equal(h.view().busy, 'upload');
  wait.resolve(true); await first; await second;
  assert.match(h.view().message, /업로드했습니다/);
  assert.match(h.view().error, /목록을 갱신/);
  await h.view().refresh();
  assert.equal(h.view().error, '');
  assert.equal(h.calls.filter((c) => c.key === 'uploadPersonalFile').length, 1);
});
test('화면 종료·계정 변경은 전송 취소와 늦은 성공·진행 표시 폐기를 보장한다', async () => {
  for (const action of ['leave', 'changeOwner']) {
    const wait = deferred(); let context;
    const h = await screenModel({ uploadPersonalFile: (_, c) => { context = c; return wait.promise; } });
    const pending = h.view().upload();
    h[action]();
    assert.equal(context.signal.aborted, true);
    assert.equal(context.isCurrent(), false);
    context.onProgress(3, 3, 'upload'); wait.resolve(true); await pending;
    assert.equal(h.view().message, '');
    assert.equal(h.view().progress, null);
  }
});
test('초기 조회 실패는 업로드를 막고 재조회 성공 뒤 해제한다', async () => {
  let reads = 0;
  const h = await screenModel({ getPersonalFiles: async () => { if (++reads === 1) throw new Error('FIXTURE_FAILURE'); return FIXTURE_LIST; } });
  await h.view().upload();
  assert.equal(h.calls.filter((c) => c.key === 'uploadPersonalFile').length, 0);
  await h.view().refresh(); await h.view().upload();
  assert.equal(h.calls.filter((c) => c.key === 'uploadPersonalFile').length, 1);
});
