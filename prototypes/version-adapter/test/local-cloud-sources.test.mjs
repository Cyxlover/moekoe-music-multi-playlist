// 本票（#5）的来源判定与恢复边界：本地条目凭什么能开播、云盘结果凭什么算数。
// 这里测的是集中适配层的判定函数本身；宿主是桩，但被调用的代码路径是真的。
// 真实本地文件权限与真实云盘鉴权无法在本环境证明，移交 #7（见 docs/validation/ticket-5-local-and-cloud-restore.md）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSong, hostSong, localPlayGuard, isSameAccount, localSourceFact, localHandleRecord,
  LOCAL_DB, LOCAL_STORE, LOCAL_KEY, LOCAL_FAILURES, CLOUD_FAILURES
} from '../adapter.mjs';

// ---- 身份：来源 + 宿主自己的标识，不按歌名、不按数组下标 ----

test('a local queue entry is identified by its host hash, never by its file or its temporary url', () => {
  // 队列里本地条目的真实形状（源码核对：QueueList 展开整条对象传给 addLocalMusicToQueue）。
  const song = {
    hash: 'LOCAL_A', name: '一样的名字', isLocal: true,
    file: new Blob(['x']), handle: { name: 'handle' }, url: 'blob:http://127.0.0.1/temporary', cacheKey: 'folder/a.mp3'
  };
  assert.deepEqual(describeSong(song), { source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: '一样的名字' });
});

test('two local songs with the same name but different hashes stay two different entries', () => {
  const a = describeSong({ hash: 'LOCAL_A', name: '同名', isLocal: true, file: new Blob(['a']) });
  const b = describeSong({ hash: 'LOCAL_B', name: '同名', isLocal: true, file: new Blob(['b']) });
  assert.notEqual(a.id, b.id);
  assert.equal(a.source + ':' + a.id === b.source + ':' + b.id, false, '不给它们合并成一条');
});

test('the same hash from two sources stays two distinguishable descriptions', () => {
  const online = describeSong({ hash: 'X', name: 'X 在线' });
  const cloud = describeSong({ hash: 'X', name: 'X 云盘', isCloud: true });
  const local = describeSong({ hash: 'X', name: 'X 本地', isLocal: true });
  assert.equal(online.source, 'online');
  assert.equal(cloud.source, 'cloud');
  assert.equal(local.source, 'local');
  assert.equal(new Set([online, cloud, local].map(item => item.source + ':' + item.id)).size, 3, '来源是身份的一部分');
  assert.deepEqual([cloud.hash, local.hash], ['X', 'X'], 'hash 原样保留，不改造也不伪造');
});

test('a cloud entry is identified by its hash because queue cloud objects carry no fileid', () => {
  // 源码核对：队列里的云盘条目只有 {id,hash,name,author,img,timeLength,url,isCloud}，
  // fileid/kv_id 只出现在云盘页列表对象里，而宿主按 hash 走 /user/cloud/url 播放。
  assert.deepEqual(describeSong({ hash: 'CLOUD_B', name: 'cloud B', isCloud: true, url: 'http://127.0.0.1/x.mp3' }),
    { source: 'cloud', id: 'CLOUD_B', hash: 'CLOUD_B', name: 'cloud B' });
  // 云盘页对象（只有 fileid 没有 hash）仍然可用 fileid 兜底，不丢身份。
  assert.equal(describeSong({ fileid: 'cloud-b', name: 'cloud B', isCloud: true }).id, 'cloud-b');
});

test('a song without any stable identity is refused instead of guessed', () => {
  assert.throws(() => describeSong({ name: '只有名字' }), /缺少可靠来源身份/);
  assert.throws(() => describeSong({ isLocal: true, name: '只有名字' }), /缺少可靠来源身份/);
});

// #29（7t2）：本地来源的判定要补上宿主自己的那条兜底 —— hash 以 `local_` 开头也算本地。
// 宿主 bundle 写的是 `!!e?.isLocal || String(e?.hash||'').startsWith('local_')`，
// 只认 isLocal 会把「只带 local_ hash、没有标记」的本地队列条目当成在线歌。

test('a queue entry whose hash starts with local_ counts as local even without the isLocal flag', () => {
  assert.deepEqual(describeSong({ hash: 'local_x_1_2', name: 'x' }),
    { source: 'local', id: 'local_x_1_2', hash: 'local_x_1_2', name: 'x' });
});

test('a local_ prefixed entry stays local after the host round-trip', () => {
  const entry = describeSong({ hash: 'local_x_1_2', name: 'x' });
  assert.equal(entry.source, 'local', '先确认原始判定是本地');
  const again = describeSong(hostSong(entry));
  assert.deepEqual(again, entry, '往返之后仍然是同一条本地描述');
  assert.equal(again.source, 'local');
});

test('a 32-hex online hash is still online, not caught by the local_ prefix', () => {
  // 在线歌的 hash 是 32 位十六进制（大写也照旧），永远不可能以 local_ 开头，
  // 所以这条兜底不会把在线歌误判成本地。
  assert.equal(describeSong({ hash: 'FC2FBAE2A1B2C3D4E5F60718293A4B5C' }).source, 'online');
});

test('a cloud entry is still cloud regardless of the local_ fallback', () => {
  assert.equal(describeSong({ hash: 'abc123', isCloud: true }).source, 'cloud');
});

test('the persisted description round-trips through the host object and carries nothing else', () => {
  const cases = [
    [{ source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: 'local A' }, ['hash', 'isLocal', 'name']],
    [{ source: 'cloud', id: 'CLOUD_B', hash: 'CLOUD_B', name: 'cloud B' }, ['hash', 'isCloud', 'name']],
    [{ source: 'online', id: 'ONLINE_C', hash: 'ONLINE_C', name: 'online C' }, ['hash', 'name']]
  ];
  for (const [entry, keys] of cases) {
    const shape = hostSong(entry);
    assert.deepEqual(Object.keys(shape).sort(), keys, entry.source + ' 交给宿主的只有来源标记、hash 与名字');
    assert.deepEqual(describeSong(shape), entry, '往返必须还原出同一条描述');
    const text = JSON.stringify(shape);
    assert.equal(text.includes('blob:'), false);
    assert.equal(text.includes('handle'), false);
    assert.equal(text.includes('file'), false, '绝不把 File 带进可恢复数据');
  }
  // #22（7m）：显示用的歌手与封面是**播放时**从宿主队列/currentSong 只读取来的临时值，
  // 不进持久化描述。宿主对象只带身份（来源标记 + hash + 名字），所以列表存下来、
  // 换账号、换版本之后仍能重建同一条身份；真实 author/img 由 bridge 的 metadata() 在
  // 点播/追加那一刻现取现用，取不到就不传，让宿主走默认分支。
  for (const entry of cases.map(([e]) => e)) {
    const shape = hostSong(entry);
    for (const key of ['author', 'img', 'cover', 'timeLength']) {
      assert.equal(Object.hasOwn(shape, key), false, entry.source + ' 的持久化描述不该带显示字段 ' + key);
    }
  }
});

// ---- 本地：能不能开播只看两条宿主事实 ----

test('a local entry with a readable file or a granted handle is allowed, everything else is refused with a reason', () => {
  const allowed = [
    { state: 'file' },
    { state: 'handle', permission: 'granted' }
  ];
  for (const fact of allowed) assert.equal(localPlayGuard(fact).play, true, JSON.stringify(fact));

  const refused = [
    [{ state: 'handle', permission: 'prompt' }, 'no-permission'],
    [{ state: 'handle', permission: 'denied' }, 'no-permission'],
    [{ state: 'none' }, 'no-record'],
    [null, 'no-record'],
    [undefined, 'no-record']
  ];
  for (const [fact, kind] of refused) {
    const decision = localPlayGuard(fact);
    assert.equal(decision.play, false, JSON.stringify(fact));
    assert.equal(decision.kind, kind);
    // 失败必须带得住一句能给人看的原因，否则用户只会看到「失败」两个字。
    assert.equal(typeof decision.error, 'string');
    assert.equal(decision.error.length > 0, true);
  }
  assert.equal(LOCAL_FAILURES['no-record'].includes('文件'), true);
  assert.equal(LOCAL_FAILURES['no-permission'].includes('权限'), true);
});

test('a cloud result is only valid for the account generation that asked for it', () => {
  assert.equal(isSameAccount({ id: '900000001', generation: 1 }, { id: '900000001', generation: 1 }), true);
  assert.equal(isSameAccount({ id: '900000001', generation: 1 }, { id: '900000001', generation: 2 }), false, '同账号重登也要作废旧结果');
  assert.equal(isSameAccount({ id: '900000001', generation: 1 }, { id: '900000002', generation: 1 }), false);
  assert.equal(isSameAccount({ id: '900000001', generation: 1 }, null), false);
  assert.equal(isSameAccount(null, { id: '900000001', generation: 1 }), false);
  assert.equal(CLOUD_FAILURES['stale-account'].includes('账号已切换'), true);
});

// ---- 用假的宿主存储跑真实的读取代码：形状、权限、以及「不要替宿主建库」 ----

function fakeIndexedDB({ databases = [], rows = {} } = {}) {
  const calls = { names: 0, open: 0, gets: [], writes: [] };
  const api = {
    databases: async () => { calls.names += 1; return databases.map(name => ({ name })); },
    open: name => {
      calls.open += 1;
      const request = { result: null, onsuccess: null, onerror: null, onblocked: null };
      request.result = {
        name,
        close() {},
        transaction: (store, mode) => {
          calls.lastStore = { store, mode };
          // 写入口也接上：任何一个 put/delete/clear/add 都会被记下来，
          // 这样「插件不动源文件、也不动宿主的句柄记录」是可观察的，而不是靠读代码相信。
          const write = kind => (...args) => { calls.writes.push({ kind, store, mode, args }); return { onsuccess: null, onerror: null }; };
          return { objectStore: () => ({ get: key => { calls.gets.push(key); const get = { result: rows[key], onsuccess: null, onerror: null }; queueMicrotask(() => get.onsuccess?.()); return get; }, put: write('put'), delete: write('delete'), clear: write('clear'), add: write('add') }) };
        }
      };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  };
  return { api, calls };
}

async function withIndexedDB(fake, run) {
  globalThis.indexedDB = fake.api;
  try { return await run(); } finally { delete globalThis.indexedDB; }
}

test('a live queue entry that still holds its file wins without touching the host database', async () => {
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: {} });
  const file = new Blob(['x']);
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', [{ hash: 'LOCAL_A', isLocal: true, file }]));
  assert.equal(fact.state, 'file');
  assert.equal(fact.file, file, '交回去的就是宿主自己那个 File');
  assert.deepEqual(fake.calls.gets, [], '有文件就不用碰存储');
  assert.equal(fake.calls.open, 0);
});

test('a live handle with read permission is used as-is', async () => {
  const fake = fakeIndexedDB({ databases: [LOCAL_DB] });
  const handle = { getFile: async () => new Blob(['x']), queryPermission: async () => 'granted' };
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', [{ hash: 'LOCAL_A', isLocal: true, handle }]));
  assert.equal(fact.state, 'handle');
  assert.equal(fact.permission, 'granted');
  assert.equal(fact.handle, handle);
  assert.equal(fake.calls.open, 0, '活对象在手，不必读记录');
});

test('a live handle without permission falls back to the stored record, and says which state it found', async () => {
  const stored = { getFile: async () => new Blob(['x']), queryPermission: async () => 'granted' };
  const live = { getFile: async () => new Blob(['x']), queryPermission: async () => 'prompt' };
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: { [LOCAL_KEY + 'LOCAL_A']: { id: LOCAL_KEY + 'LOCAL_A', hash: 'LOCAL_A', handle: stored } } });
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', [{ hash: 'LOCAL_A', isLocal: true, handle: live }]));
  assert.equal(fact.handle, stored);
  assert.equal(fact.permission, 'granted');
  assert.deepEqual(fake.calls.gets, [LOCAL_KEY + 'LOCAL_A'], '记录键就是宿主写的 localSong:<hash>');
  assert.deepEqual(fake.calls.lastStore, { store: LOCAL_STORE, mode: 'readonly' }, '只读，不改宿主的记录');
});

test('the stored record is read from LocalMusicDB folderHandles with a read-only transaction', async () => {
  const handle = { getFile: async () => new Blob(['x']), queryPermission: async () => 'prompt' };
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: { [LOCAL_KEY + 'LOCAL_A']: { handle } } });
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', []));
  assert.equal(fact.state, 'handle');
  assert.equal(fact.permission, 'prompt', '权限待授权要如实报出来，不假装已授权');
  assert.deepEqual(localPlayGuard(fact), { play: false, kind: 'no-permission', error: LOCAL_FAILURES['no-permission'] });
  assert.deepEqual(fake.calls.lastStore, { store: LOCAL_STORE, mode: 'readonly' });
});

test('a host that never stored this song reports no-record and is not given a new database', async () => {
  const fake = fakeIndexedDB({ databases: [] });
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_MISSING', []));
  assert.equal(fact.state, 'none');
  assert.equal(fake.calls.names, 1);
  assert.equal(fake.calls.open, 0, '不能顺手替宿主建一个空的 LocalMusicDB');
  assert.deepEqual(localPlayGuard(fact), { play: false, kind: 'no-record', error: LOCAL_FAILURES['no-record'] });
});

test('a stored database without the song row reports no-record', async () => {
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: {} });
  assert.equal(await withIndexedDB(fake, () => localHandleRecord('LOCAL_MISSING')), null);
  assert.equal(fake.calls.open, 1);
});

test('a handle implementation without a permission query is treated as readable', async () => {
  // 旧实现的句柄没有 queryPermission：能不能读只能让 getFile 自己说话。
  const handle = { getFile: async () => new Blob(['x']) };
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: { [LOCAL_KEY + 'LOCAL_A']: { handle } } });
  const fact = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', []));
  assert.equal(fact.permission, 'granted');
  // 没有 getFile 的东西根本不算句柄。
  assert.equal(await withIndexedDB(fakeIndexedDB({ databases: [LOCAL_DB], rows: { [LOCAL_KEY + 'LOCAL_A']: { handle: { name: 'x' } } } }), () => localSourceFact('LOCAL_A', [])).then(fact => fact.state), 'none');
});

// 验收 5 的「不删除、不复制源文件」：整个判定路径（含查记录、权限、回退读记录）只能读，
// 不能写宿主的句柄记录，更不能碰源文件。写入口全部接在这份假存储上，所以能直接观察。
test('resolving a local source never writes to the host database and never touches the source file', async () => {
  const readable = { getFile: async () => new Blob(['x']), queryPermission: async () => 'granted' };
  const denied = { getFile: async () => new Blob(['x']), queryPermission: async () => 'denied' };
  const fake = fakeIndexedDB({ databases: [LOCAL_DB], rows: { [LOCAL_KEY + 'LOCAL_A']: { handle: readable }, [LOCAL_KEY + 'LOCAL_B']: { handle: denied } } });
  const granted = await withIndexedDB(fake, () => localSourceFact('LOCAL_A', []));
  const rejected = await withIndexedDB(fake, () => localSourceFact('LOCAL_B', []));
  const absent = await withIndexedDB(fake, () => localSourceFact('LOCAL_MISSING', []));
  assert.equal(localPlayGuard(granted).play, true);
  assert.equal(localPlayGuard(granted).kind, 'handle');
  // 权限失效也要先读到记录再判定，但判定本身只是读。
  assert.equal(rejected.state, 'handle');
  assert.equal(localPlayGuard(rejected).play, false);
  assert.equal(localPlayGuard(rejected).kind, 'no-permission');
  assert.equal(absent.state, 'none');
  assert.equal(localPlayGuard(absent).kind, 'no-record');
  assert.deepEqual(fake.calls.writes, [], '读取判定不许写宿主的句柄记录');
  assert.deepEqual(fake.calls.lastStore, { store: LOCAL_STORE, mode: 'readonly' });
});
