// 隔离内容脚本里的列表面板逻辑：只有命令与可观察结果，不碰 DOM、不碰 chrome API、不碰宿主私有对象。
// 宿主能力经 `capability`（MAIN 世界的 snapshot/play）取得，持久化经 `worker`（Worker 的 open/save）完成，
// 所以这一层可以在 Node 里用假宿主 + 真 Worker 直接测（test/isolated-lists.test.mjs）。
// 职责划分见规格 19：MAIN=宿主能力，本层=会话策略与呈现，Worker=校验与持久化。
import { accountLists, hostSong } from './adapter.mjs';

export function createLists({ capability, worker }) {
  let accountId = null;
  let generation = 0;
  let queue = [];
  const accountListeners = new Set();
  // 会话只认这个代理：账号与队列都来自 MAIN 的快照，代次由本层在账号变化时推进。
  // 它不持有任何宿主对象，rawQueue() 交回的是由来源描述重建的歌对象。
  const proxy = {
    account() { return { id: accountId, generation }; },
    rawQueue() { return queue.map(hostSong); },
    onAccount(fn) { accountListeners.add(fn); return () => accountListeners.delete(fn); }
  };
  const session = accountLists(proxy, {
    store: {
      open: id => worker({ action: 'open', accountId: id }),
      save: value => worker({ action: 'save', ...value })
    }
  });

  // 取一次宿主快照。账号变了就推进代次：切走前拿到的租约、菜单上下文、在途结果全部作废（规格 6）。
  async function attach() {
    const snapshot = await capability('snapshot');
    if (!snapshot || snapshot.ok !== true) throw new Error(snapshot?.error ?? '宿主快照不可用');
    if (typeof snapshot.accountId !== 'string' || snapshot.accountId === '') throw new Error('未登录');
    queue = Array.isArray(snapshot.queue) ? snapshot.queue : [];
    if (snapshot.accountId !== accountId) {
      accountId = snapshot.accountId;
      generation += 1;
      for (const fn of accountListeners) fn({ id: accountId, generation });
    }
    return snapshot;
  }

  function view(snapshot) {
    const status = session.status();
    const ready = status.ready ?? {};
    const state = session.view();
    let items = [];
    // 面板要能在正在浏览的列表里点歌：只取这一个列表的内容，不把 5 个列表都摊开。
    try { items = session.items(state.browsing).map(item => ({ ...item })); } catch { items = []; }
    return {
      ok: true,
      accountId,
      lists: state.lists,
      current: state.current,
      browsing: state.browsing,
      items,
      // 保存失败必须显式显示，不能只留在控制台里（规格 16）。
      save: status.ok ? null : status.error,
      pending: status.pending,
      // 第一次在已登录状态启用时导入了几首、跳过几首，面板据此给出一次性说明。
      imported: ready.firstImport ? { count: ready.firstImport.count, skipped: ready.firstImport.skipped } : null,
      playing: snapshot ? snapshot.playing === true : null,
      currentSong: snapshot && snapshot.current ? snapshot.current : null
    };
  }

  // 宿主原生播放（含“播放全部”）会换掉当前曲：只更新当前列表的记录，浏览列表不动（规格 12）。
  function recordNative(snapshot) {
    const current = snapshot?.current;
    if (!current || accountId === null) return;
    try { session.note(session.current(), current, session.lease()); } catch { /* 不在列表里或列表未就绪：不记录 */ }
  }

  const failed = error => ({ ok: false, error: String(error?.message ?? error) });

  return {
    accountId() { return accountId; },
    // 面板加载：取快照、按需首次导入、把结果和保存状态交回给调用方。
    async open() {
      try {
        const snapshot = await attach();
        await session.ready();
        recordNative(snapshot);
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 刷新：重取快照并记录宿主自己播到哪首。不改变当前列表与浏览列表。
    async refresh() {
      try {
        const snapshot = await attach();
        recordNative(snapshot);
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 点列表名称：只浏览。不切歌、不改当前列表、不产生播放效果（规格 12）。
    async browse(index) {
      try {
        await attach();
        session.browse(index, session.lease());
        await session.settled();
        return view(null);
      } catch (error) { return failed(error); }
    },
    // 点某首歌：该列表成为当前列表，并把这首歌交回调用方去从头播放。
    // 本层不调用宿主播放方法，所以“返回了歌曲对象”与“真的开播”不会混为一谈（规格 16）。
    async choose(index, item) {
      try {
        await attach();
        const chosen = session.selectSong(index, item, session.lease());
        session.note(index, chosen.item, session.lease());
        await session.settled();
        return { ...view(null), effect: { kind: 'play', item: chosen.item } };
      } catch (error) { return failed(error); }
    },
    // 从上次歌曲播放：记录曲 → 第一首 → 空列表只提示。
    async resume(index) {
      try {
        await attach();
        const plan = session.restore(index);
        if (plan.kind === 'empty') return { ...view(null), effect: { kind: 'hint', hint: plan.hint } };
        session.activate(index, session.lease());
        session.note(index, plan.item, session.lease());
        await session.settled();
        return { ...view(null), effect: { kind: 'play', item: plan.item } };
      } catch (error) { return failed(error); }
    },
    async rename(index, name) {
      try {
        await attach();
        const saved = session.rename(index, name, session.lease());
        await session.settled();
        return { ...view(null), name: saved };
      } catch (error) { return failed(error); }
    },
    async close() { await session.close(); }
  };
}
