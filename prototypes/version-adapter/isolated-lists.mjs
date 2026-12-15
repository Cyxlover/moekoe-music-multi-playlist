// 隔离内容脚本里的列表面板逻辑：只有命令与可观察结果，不碰 DOM、不碰 chrome API、不碰宿主私有对象。
// 宿主能力经 `capability`（MAIN 世界的 snapshot/play）取得，持久化经 `worker`（Worker 的 open/save）完成，
// 所以这一层可以在 Node 里用假宿主 + 真 Worker 直接测（test/isolated-lists.test.mjs）。
// 职责划分见规格 19：MAIN=宿主能力，本层=会话策略与呈现，Worker=校验与持久化。
import { accountLists, hostSong } from './adapter.mjs';
import { coverLookup, coverStore } from './cover-store.mjs';
import { queueKey } from './list-store.mjs';

export function createLists({ capability, worker, confirmStarted }) {
  let accountId = null;
  let generation = 0;
  let queue = [];
  let queueRevision = 0;
  let confirmingPlaylist = false;
  // 待用户决定的「宿主队列整体替换」。登记在这里而不是每次现算，是因为会话层每观测一次
  // 就会把基线推进到当前队列：只算一次的话，没等用户回答，第二次观测就变成「没变化」，
  // 提示会凭空消失。这里只存观测到的事实与当时的租约，不含任何列表数据（要求 1）。
  let pendingAdopt = null;
  // #21：用户取消过的那一份替换，按 queueKey 记成作废。它必须比 pendingAdopt 与 adapter 的 asked
  // 活得更久——取消的往返是异步的，而「取消之后才落地的观测应答」正是在这段缝里把弹窗叫回来的。
  const cancelledKeys = new Set();
  const isCancelled = key => typeof key === 'string' && key !== '' && cancelledKeys.has(key);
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

  // 退出登录或切换账号：先让旧账号在保存链上的写入落地（此刻它还是活动账号），再暂停宿主播放。
  // 暂停走能力层已有的 pause 动作，不新造宿主调用；宿主拒绝暂停也不能连累账号切换本身。
  async function stopPlayback() {
    await session.settled();
    try { await capability('pause'); } catch { /* 宿主拒绝暂停不影响账号切换 */ }
  }

  // ---- 封面缓存（票 #27 / 7s；后台预热已按票 #31 / 7u 取消） ----
  // 宿主播放条只认 `currentSong.img`（没有按 hash 反查的兜底），而点歌走
  // `addSongToQueue(hash, name, img, author)`：不把封面交进去，用户看到的就是默认占位图。
  // 取图通道是 `/privilege/lite?hash=…`（MAIN 能力层的 cover 动作），判定规则在 cover-store.mjs。
  //
  // 播放路径查缓存，未命中才取。面板单独限制开播等待时间，较晚返回的有效结果仍可写缓存。
  // #31（7u）：这里曾经还有第 ③ 件「打开列表就后台预热」（串行 350ms 一条、一轮最多 50 条）。
  // 真机实测打开一个 491 首的列表会连发约 49 次 `/privilege/lite`、持续约 53 秒，
  // 用户决定「只在播放时读取就行了」，于是整段预热连同它的调度状态一起删掉：
  // 封面现在只在真正播放某一首时才按需取一次。
  let covers = {};

  async function loadCovers() {
    covers = {};
    if (accountId === null) return;
    try {
      const answer = await worker({ action: 'covers', accountId });
      // 读不懂的缓存只当空的用：封面是可重取的公开数据，不像列表那样必须原样保护（规格 11 针对的是后者）。
      if (answer?.ok === true && answer.covers && typeof answer.covers === 'object') covers = answer.covers;
    } catch { covers = {}; }
  }

  // 命中就是命中，负缓存（url 为 null）也算命中——它的意义正是「别再问一次」。
  function cachedCover(hash) {
    if (typeof hash !== 'string' || hash === '') return null;
    try {
      const found = coverLookup(covers, hash, Date.now());
      return found.hit ? found : null;
    } catch { return null; }
  }

  async function remember(hash, url, singer) {
    const now = Date.now();
    const written = coverStore(covers, hash, url, now, singer);
    if (!written) return;
    covers = written.covers;
    if (accountId === null) return;
    try {
      await worker({ action: 'cover-put', accountId, hash, url, at: now, singer });
    } catch { /* 存不下不影响播放：下一次播放再取一遍 */ }
  }

  // 取一次。返回 `{ url, singer }`：url 是可用地址（没有封面就是 null），singer 是没有就是 null。
  // #51（7y）：/privilege/lite 的响应里除了 info.image 还有 singername —— 那是宿主自己用的
  // 规范化歌手名，取图本来就要发这一次请求，歌手是**顺手**带回的，不额外发第二遍。
  // 只有「明确说没有」（kind === 'missing'）才写负缓存；超时、抛错、ok:false 一律不写——
  // 那些情形分不清是服务器抽风还是真没有，写下去会让这首歌 7 天内都不再被问一次。
  async function fetchCover(hash, name, cached = null, retry = null) {
    const owner = accountId;
    const ownerGeneration = generation;
    const sameOwner = () => accountId === owner && generation === ownerGeneration;
    // 桥超时或出错不能当成缺资料。仅有效响应能写缓存。
    const request = async () => {
      try { return await capability('cover', { hash, name }); } catch { return null; }
    };
    const usable = answer => answer?.ok === true &&
      (answer.kind === 'missing' || (answer.kind === 'cover' && typeof answer.url === 'string'));
    let answer = await request();
    if (!usable(answer) && sameOwner() && retry && await retry() && sameOwner()) {
      answer = await request();
    }
    // 中途换了账号：这次结果属于上一个账号的上下文，直接作废。
    if (!sameOwner()) return null;
    if (!usable(answer)) return null;
    const hasCover = answer.kind === 'cover';
    const singer = cached?.singer ?? (typeof answer.author === 'string' && answer.author !== '' ? answer.author : null);
    const url = cached?.url ?? (hasCover ? answer.url : null);
    void remember(hash, url, singer ?? undefined);
    return { url, singer };
  }

  // 播放路径：先查缓存，未命中才取。任何失败都只是「没有封面」，绝不影响这次播放。
  // 本地歌与云盘歌**一条都不许问** `/privilege/lite`：那条接口只认在线 hash，
  // 别的来源打过去要么 200 + 空 image（写脏 7 天负缓存），要么把播放白拖到预算用完；
  // 这两种来源的封面由宿主自己的播放入口带（票面「不做」清单：不碰它们的元数据）。
  // 命中缓存时歌手也一起给出（#51）：缓存条目里的 singer 就是上一次 /privilege/lite 的答案。
  async function coverFor(hash, name, source, needSinger = false, retry = null) {
    if (source !== 'online') return null;
    const cached = cachedCover(hash);
    // #51 返工（真机 §7）：`{url:null}` 且没有 singer 的条目是旧版本写歪的「中毒」负缓存——
    // 它当时记的是「这次响应什么都没说」，不是「确实没有封面」。这种条目按未命中处理，
    // 再查一次，取到就覆盖，失败时保留旧记录。
    // 带 singer 的负缓存不在此列：那是接口明确给出的歌手，没有理由再问一遍。
    const poisoned = cached !== null && cached.url === null && !cached.singer;
    if (cached && (cached.partial || (needSinger && !cached.singer))) {
      const lease = currentLease();
      const fetched = await fetchCover(hash, name, cached, retry);
      if (!lease || lease.id !== accountId || lease.generation !== generation) return null;
      return fetched ?? { url: cached.url, singer: cached.singer };
    }
    if (cached && !poisoned) return { url: typeof cached.url === 'string' ? cached.url : null, singer: cached.singer };
    return fetchCover(hash, name, null, retry);
  }

  async function rememberAdoptedMetadata(index, snapshot, lease) {
    if (!Array.isArray(snapshot.queueMetadata)) return;
    const hashes = new Set(session.items(index).filter(item => item.source === 'online').map(item => item.hash));
    const entries = snapshot.queueMetadata.filter(item => item && hashes.has(item.hash));
    if (!entries.length) return;
    try {
      const workerGeneration = session.status().ready?.generation;
      const result = await worker({ action: 'cover-put-queue', accountId: lease.id, generation: workerGeneration, entries });
      if (result?.ok && accountId === lease.id && generation === lease.generation) covers = result.covers;
    } catch { /* Display cache is optional. The list was saved separately. */ }
  }

  // 退出登录：不建访客列表集（规格 7），并让旧账号的播放停下来（验收 1）。
  // 只要已经不在登录态，重复的「未登录」快照不会再暂停一次，也不会再写存储。
  async function signOut() {
    if (accountId === null) return;
    await stopPlayback();
    accountId = null;
    generation += 1;
    queue = [];
    // 封面缓存跟着账号上下文一起作废。
    covers = {};
    for (const fn of accountListeners) fn({ id: null, generation });
  }

  // 取一次宿主快照。账号变了就推进代次：切走前拿到的租约、菜单上下文、在途结果全部作废（规格 6）。
  async function attach(payload, revision = queueRevision) {
    const snapshot = await capability('snapshot', payload);
    if (revision !== queueRevision) throw failure('队列观测已过期', 'stale-queue');
    if (!snapshot || snapshot.ok !== true) {
      const kind = typeof snapshot?.kind === 'string' ? snapshot.kind : null;
      if (kind === 'signed-out') await signOut();
      throw failure(snapshot?.error ?? '宿主快照不可用', kind);
    }
    if (typeof snapshot.accountId !== 'string' || snapshot.accountId === '') {
      await signOut();
      throw failure('未登录', 'signed-out');
    }
    queue = Array.isArray(snapshot.queue) ? snapshot.queue : [];
    if (snapshot.accountId !== accountId) {
      // 切换账号：旧账号数据先落地，再暂停宿主，最后才推进代次。
      // 顺序不能反：保存必须算在旧账号名下，暂停必须在旧账号还活着的时候发。
      // 首次登录不算切换：没有「上一个账号」在放歌，不该替用户停掉宿主当前的播放。
      const previous = accountId;
      if (previous !== null) await stopPlayback();
      accountId = snapshot.accountId;
      lastTrack = trackKey(snapshot.current);
      generation += 1;
      // 换了账号：上一个账号还没处理的「队列整体替换」作废，绝不能拿它去问新账号（要求 8）。
      pendingAdopt = null;
      // 作废标记同理属于上一个账号：新账号的队列是另一回事，不能被旧 key 压着不问。
      cancelledKeys.clear();
      for (const fn of accountListeners) fn({ id: accountId, generation });
      // 换号时的快照取自暂停之前，不能把上一账号的曲目留在新面板。
      if (previous !== null) return { ...snapshot, current: null, playing: false, currentMetadataMissing: null };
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
      // 第一次在已登录状态启用时导入了几首、跳过几首、因容量上限截掉几首，
      // 面板据此给出一次性说明（截断必须说出来，不能悄悄少存）。
      imported: ready.firstImport
        ? { count: ready.firstImport.count, skipped: ready.firstImport.skipped, truncated: ready.firstImport.truncated ?? 0, hint: ready.firstImport.hint ?? null }
        : null,
      playing: snapshot ? snapshot.playing === true : null,
      currentMetadataMissing: snapshot?.currentMetadataMissing ?? null,
      currentSong: snapshot && snapshot.current ? snapshot.current : null,
      // 待用户决定的整体替换：面板据此决定要不要弹选取器。只描述事实与当时的租约，
      // 用户不点确认就什么都不会发生（要求 1）。
      offer: offerView(snapshot?.playlist)
    };
  }

  // 选取器要显示的信息：会覆盖成几首、是不是超限（要求 6）、有没有跨来源同 hash 需要选（要求 7）。
  // 只读：算不出来（列表未就绪）就先不给数量，面板照常能弹出并让用户取消。
  function offerView(playlist) {
    if (playlist && !isCancelled(playlist.key)) {
      const { key, count, loading, error } = playlist;
      return { key, count, loading, error, playlist: true, lease: currentLease() };
    }
    if (!pendingAdopt || isCancelled(pendingAdopt.key)) return null;
    const offer = {
      key: pendingAdopt.key,
      lease: pendingAdopt.lease ? { ...pendingAdopt.lease } : null,
      count: 0,
      tooMany: null,
      conflict: null
    };
    try {
      const plan = session.adoptionPlan();
      if (plan.kind === 'adopt') offer.count = plan.count;
      else if (plan.kind === 'too-many') { offer.count = plan.count; offer.tooMany = { count: plan.count, limit: plan.limit }; }
      else if (plan.kind === 'conflict') offer.conflict = { hash: plan.hash, sources: plan.sources };
    } catch { /* 列表未就绪：先不给数量 */ }
    return offer;
  }

  // 首次看到当前曲只是建立基线。恢复备份、重新打开或取消承接都不能覆盖已有记录。
  let lastTrack = null;
  const trackKey = item => item ? JSON.stringify([item.source, item.id, item.hash]) : null;
  async function observePlayback(snapshot, initial = false) {
    const current = snapshot.current;
    const key = trackKey(current);
    if (!initial && key === lastTrack) return;
    if (initial || !current || pendingAdopt || snapshot.playlist || confirmingPlaylist) {
      lastTrack = key;
      return;
    }
    if (!snapshot.playing || snapshot.accountId !== accountId) return;
    lastTrack = key;
    try { session.note(session.current(), current, session.lease()); }
    catch { return; } // 宿主还可以从列表外播放。
    await session.settled();
  }

  // 失败要带上可判定的类别：只有「未登录」值得等，存储损坏/版本未知是永久失败，
  // 调用方必须停止重试并把原因显示出来，不能当成「还没登录」无限轮询（验收 11）。
  const failure = (message, kind) => Object.assign(new Error(message), { kind: typeof kind === 'string' ? kind : null });
  const failed = error => ({
    ok: false,
    kind: typeof error?.kind === 'string' ? error.kind : null,
    error: String(error?.message ?? error)
  });

  // 持久化模式的初始化结果必须逐次检查：ready() 返回 ok:false 时列表根本没加载，
  // 后面的 session.view() 只会抛出「列表未就绪」，把真实原因（corrupt / unknown-version）盖掉。
  // 例外是「保存失败」：账号文档已经加载好了，只是这次写入没落地，面板要照常显示并标出保存失败。
  async function opened() {
    const state = await session.ready();
    if (state?.ok === true || state?.kind === 'save-failed') return state;
    throw failure(state?.error ?? '列表未就绪：等待账号数据加载', state?.kind ?? 'unavailable');
  }

  // 菜单上下文里的租约：capture 时记下账号代次，点击时用实时代次比对（规格 9）。
  // 过期就拒绝提交——不能把「A 账号菜单里选的歌」写进 B 账号的列表。
  function currentLease() { return accountId === null ? null : { id: accountId, generation }; }
  function assertCurrent(lease) {
    if (!lease || lease.id !== accountId || lease.generation !== generation) throw new Error('账号已切换：拒绝过期操作');
  }

  // 观测宿主队列，判断这次换队列是不是「整体替换」。判定只看条目身份与顺序的前后对比，
  // 不看调用了哪个函数、也不看调用次数（要求 2）；单曲插入、纯排序都不算替换，不会打断用户。
  // 这里只登记事实，**一个列表都不写**：要写必须等用户在选取器里点确认（要求 1）。
  function noteQueue() {
    if (confirmingPlaylist) return null;
    let seen;
    try { seen = session.observeQueue(); } catch { return null; }
    // 取消作废过的那一份，哪怕应答迟到也不许再挂回来（#21）。
    if (pendingAdopt && isCancelled(pendingAdopt.key)) pendingAdopt = null;
    // #36：浮层开着的时候，队列每变一次就把浮层上的那份换成当前这一份——数字与 key 一起走。
    // 真机上「播放全部」是分批入队的（332→60→94），停在屏幕上的 59 一旦过期，就变成在请用户
    // 确认一个已经不存在的队列。这里只更新已有的待办，绝不因此新建一个（单曲插入仍然不弹）。
    if (pendingAdopt && seen.key !== pendingAdopt.key && !seen.asked && !isCancelled(seen.key)) {
      pendingAdopt = { key: seen.key, lease: pendingAdopt.lease };
    }
    if (seen.kind === 'replace' && !seen.asked && !isCancelled(seen.key)) {
      pendingAdopt = { key: seen.key, lease: currentLease() };
    } else if (seen.kind === 'replace' || seen.asked) {
      // 已经被用户取消过的那一次替换，或旧账号遗留的待办：都不许再弹（要求 5、8）。
      if (pendingAdopt && (seen.asked || pendingAdopt.key === seen.key)) pendingAdopt = null;
    }
    return seen;
  }

  // 核对操作发起时的账号。只有打开和显式刷新允许跨到新账号。
  async function sync(allowSwitch = false) {
    const owner = currentLease();
    const snapshot = await attach();
    await session.settled();
    if (!allowSwitch && owner) assertCurrent(owner);
    noteQueue();
    return snapshot;
  }

  async function adoptPlaylist(index, lease, key, snapshot) {
    const offer = snapshot.playlist;
    if (offer?.key !== key || offer.loading || offer.error) throw failure('歌单选择已变化，请重新选择', 'stale');
    if (!session.status().ok) throw failure(session.status().error ?? '列表未就绪', 'save-failed');
    session.items(index); // Validate the target while the host is still playing the original queue.
    confirmingPlaylist = true;
    try {
      const played = await capability('playlist-choice', { key, play: true });
      if (played?.ok !== true) throw failure(played?.error ?? '无法开始播放歌单', played?.kind);
      const confirmed = played.current && await confirmStarted(played.current);
      queueRevision += 1;
      const after = await attach();
      assertCurrent(lease);
      pendingAdopt = null;
      session.observeQueue();
      const expected = queueKey(played.queue);
      if (!confirmed?.started || after.accountId !== played.accountId ||
          after.current?.source !== played.current.source || after.current?.hash !== played.current.hash ||
          queueKey(after.queue) !== expected) {
        throw failure('未能确认歌单开播，列表未同步', 'not-started');
      }
      const outcome = session.adoptQueue(index, session.lease(), {}, expected, after.current);
      await session.settled();
      if (!session.status().ok) throw failure(session.status().error ?? '保存歌单失败', 'save-failed');
      await rememberAdoptedMetadata(index, played, lease);
      return { ...view(after), outcome };
    } finally {
      confirmingPlaylist = false;
    }
  }

  return {
    accountId() { return accountId; },
    // 面板加载：取快照、按需首次导入、把结果和保存状态交回给调用方。
    async open() {
      try {
        const snapshot = await sync(true);
        const state = await opened();
        await observePlayback(snapshot, true);
        if (state.firstImport && snapshot.playing && snapshot.current && !session.recordOf(session.current())) {
          try { session.note(session.current(), snapshot.current, session.lease()); } catch { /* outside imported queue */ }
        }
        await session.settled();
        // 封面镜像跟着账号一起读：读不出来只当空缓存，不影响列表本身（验收 1、11）。
        await loadCovers();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 刷新：重取快照并记录宿主自己播到哪首。不改变当前列表与浏览列表。
    // 这里**不**重跑初始化：ready() 会重新打开账号文档，把刚刚记录下的当前曲覆盖回旧值。
    async refresh() {
      try {
        const snapshot = await sync(true);
        await observePlayback(snapshot);
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 点列表名称：只浏览。不切歌、不改当前列表、不产生播放效果（规格 12）。
    async browse(index) {
      try {
        const snapshot = await sync();
        session.browse(index, session.lease());
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 点某首歌：把这首歌交回调用方去从头播放。
    // 本层不调用宿主播放方法，所以“返回了歌曲对象”与“真的开播”不会混为一谈（规格 16）。
    // 记录与当前列表都不在这里写：先取播放令牌，等宿主真的开播后由 commitPlayEffect 一起提交
    // （规格 5/7/12/16；失败的播放既不写记录，也不改当前列表）。
    async choose(index, item) {
      try {
        const snapshot = await sync();
        const chosen = session.selectSong(index, item, session.lease());
        const started = session.beginPlay(index, session.lease(), chosen.item);
        await session.settled();
        return { ...view(snapshot), effect: { kind: 'play', item: chosen.item, token: started.token } };
      } catch (error) { return failed(error); }
    },
    // 从上次歌曲播放：记录曲 → 第一首 → 空列表只提示。
    async resume(index) {
      try {
        const snapshot = await sync();
        const plan = session.restore(index);
        if (plan.kind === 'empty') return { ...view(snapshot), effect: { kind: 'hint', hint: plan.hint } };
        const started = session.beginPlay(index, session.lease(), plan.item);
        await session.settled();
        return { ...view(snapshot), effect: { kind: 'play', item: plan.item, token: started.token } };
      } catch (error) { return failed(error); }
    },
    // 宿主真的开播之后才落记录与当前列表；令牌过期（账号换了、列表被清空）就一个字段都不写。
    // 先取一次快照：账号若在播放期间换了，attach 会推进代次，旧代次的令牌随即失效，
    // 于是旧账号的结果不可能写进新账号的列表，也不会改写旧账号的记录。
    async commitPlayEffect(token, confirmed) {
      try {
        const snapshot = await attach();
        const lease = session.lease();
        if (confirmed) {
          const { item, items } = session.playIntent(token, lease);
          const key = entries => JSON.stringify(entries.map(({ source, hash }) => [source, hash]));
          const expected = key(confirmed.queue);
          if (confirmed.accountId !== accountId || key(snapshot.queue) !== expected ||
              snapshot.current?.hash !== item.hash || snapshot.current?.source !== item.source) {
            throw failure('宿主歌曲或队列已变化：请重新从列表播放', 'stale-queue');
          }
          if (key(items) !== expected) {
            const activated = await capability('activate-list-queue', { accountId, expected, items, track: item });
            if (activated?.ok !== true) throw failure(activated?.error ?? '无法切换播放队列', activated?.kind);
            queueRevision += 1;
            queue = activated.queue;
            session.observeQueue();
            pendingAdopt = null;
          }
        }
        session.commitPlay(token, lease);
        lastTrack = trackKey(snapshot.current);
        await session.settled();
        const result = view(snapshot);
        return { ok: true, lists: result.lists, current: result.current, offer: result.offer, save: result.save, pending: result.pending };
      } catch (error) { return failed(error); }
    },
    async rename(index, name) {
      try {
        const snapshot = await sync();
        const saved = session.rename(index, name, session.lease());
        await session.settled();
        return { ...view(snapshot), name: saved };
      } catch (error) { return failed(error); }
    },
    // 菜单打开的瞬间取租约（不 await：菜单项要同步出现），点击时再拿它来对账（规格 9）。
    lease() { return currentLease(); },
    // 菜单点选：往目标列表末尾追加。三态回报——加好了 / 已经有了 / 需要选来源。
    // 任何一次写都在租约校验之后，过期上下文一个字段都写不进去（验收 6）。
    async addTo(index, song, lease, choice) {
      try {
        assertCurrent(lease);
        await session.settled();
        const snapshot = await attach();
        // 快照可能刚刚发现账号变了：attach 已推进代次，这里必须再校验一次。
        assertCurrent(lease);
        const outcome = choice
          ? session.resolve(index, song, session.lease(), choice)
          : session.append(index, song, session.lease());
        await session.settled();
        return { ...view(snapshot), outcome };
      } catch (error) { return failed(error); }
    },
    // 拖动排序：只动列表顺序，不碰播放（规格 17）。
    async reorder(index, item, to) {
      try {
        const snapshot = await sync();
        session.move(index, item, to, session.lease());
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 普通移除：不打断当前播放、不删任何文件（规格 17）。
    async removeSong(index, item) {
      try {
        const snapshot = await sync();
        const outcome = session.remove(index, item, session.lease());
        await session.settled();
        return { ...view(snapshot), removed: outcome };
      } catch (error) { return failed(error); }
    },
    // 清空第一步：只申请令牌，不动任何数据（规格 17：未确认前不清）。
    async requestClear(index) {
      try {
        const snapshot = await sync();
        const request = session.requestClear(index, session.lease());
        await session.settled();
        return { ...view(snapshot), request };
      } catch (error) { return failed(error); }
    },
    // 清空第二步：确认后清条目与记录。清的是**当前**列表时先让宿主停下，
    // 否则歌还在放、列表却空了；清其他列表不碰播放（验收 11）。
    async confirmClear(token, index) {
      try {
        let snapshot = await sync();
        const lease = session.lease();
        if (session.checkClear(token, lease) !== index) throw new Error('列表选择已变化，请重新确认');
        const stopping = index === session.current();
        if (stopping) {
          const paused = await capability('pause', { accountId: lease.id });
          if (paused?.ok !== true) throw new Error('暂停失败，未清空列表');
          snapshot = await attach();
          assertCurrent(lease);
          if (snapshot.playing !== false) throw new Error('未确认播放已停止，未清空列表');
        }
        const cleared = session.confirmClear(token, lease);
        await session.settled();
        return { ...view(snapshot), cleared, stopped: stopping };
      } catch (error) { return failed(error); }
    },
    // 宿主把整个队列换掉时（原生「播放全部」、换队列）：同步一次再回报，view.offer 就是面板要弹的选取器。
    // 判定依据是条目身份与顺序的前后对比，不是调用次数、也不是哪个函数被调过（要求 2）；
    // 这里**不写任何列表**——弹出选取器本身不是写操作（要求 1）。
    // 默认只读。只有面板确认没有在途命令，且宿主确实换到另一首时，才跟进当前列表的记录。
    async queueOffer(canRecord = null) {
      try {
        const revision = queueRevision;
        const snapshot = await attach(undefined, revision);
        await session.settled();
        if (revision !== queueRevision) throw failure('队列观测已过期', 'stale-queue');
        noteQueue();
        if (canRecord?.()) await observePlayback(snapshot);
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    async currentListCover(song, needSinger, retry) {
      // Native playback can also come from outside the plugin. Only look up
      // metadata for an online song that belongs to the current plugin list.
      try { session.selectSong(session.current(), song, session.lease()); } catch { return null; }
      return coverFor(song.hash, song.name, song.source, needSinger, retry);
    },
    // 用户选定之后：整份覆盖那**一个**列表，其余四个与当前/浏览列表一概不动（要求 3）。
    // 先按弹出时的租约对账再取快照，快照发现账号变了也再对一次：两处都不许把旧账号的选择写进新账号（要求 8）。
    async adoptQueue(index, lease, key, options = {}) {
      try {
        assertCurrent(lease);
        await session.settled();
        const staged = key?.startsWith('playlist:');
        const snapshot = await attach(staged ? undefined : { includeQueueMetadata: true });
        assertCurrent(lease);
        if (staged) return await adoptPlaylist(index, lease, key, snapshot);
        const outcome = session.adoptQueue(index, session.lease(), options, key);
        await session.settled();
        if (outcome.status === 'adopted' && session.status().ok && accountId === lease.id && generation === lease.generation) {
          await rememberAdoptedMetadata(index, snapshot, lease);
        }
        // 只有真的落地才清掉待办：超限或还缺来源选择时，选取器要能留在原地让用户改。
        if (outcome.status === 'adopted' || outcome.status === 'empty') pendingAdopt = null;
        return { ...view(snapshot), outcome };
      } catch (error) {
        const result = failed(error);
        // 队列在「弹出选取器」与「用户点确认」之间变了：adapter 按 key 复查后拒绝
        // （「队列已变化：拒绝同步」）。那条保护逻辑一个字都不改，这里只把它归成可判定的
        // 类别，好让面板讲成人话、并按现状重读列表与队列（#17）。
        if (String(error?.message ?? error).includes('队列已变化')) result.kind = 'stale';
        return result;
      }
    },
    // 取消：记下「这次替换已经问过了」，同一次替换不再反复弹（要求 5）。取消不写任何列表。
    // #21：作废标记必须在入口就同步落地，不能等 sync() 回来。取消自己也要走一轮 attach/settled 才
    // 把 asked 记进 adapter，这段窗口里迟到（甚至后发先至）的观测应答会把同一份 offer 又挂回来，
    // 面板那边 adoptOffer 已被 Esc 清空，于是重新弹出并卡住。标记按 queueKey 记，
    // 队列真的换成另一份（新 key）时照旧会问——那是新事件。
    async dismissQueue(key) {
      try {
        if (typeof key === 'string' && key !== '') cancelledKeys.add(key);
        if (key?.startsWith('playlist:')) {
          await capability('playlist-choice', { key, play: false });
          const snapshot = await attach();
          return { ...view(snapshot), dismissed: true };
        }
        const snapshot = await sync();
        lastTrack = trackKey(snapshot.current);
        const dismissed = session.dismissQueue(key);
        if (dismissed) pendingAdopt = null;
        await session.settled();
        return { ...view(snapshot), dismissed };
      } catch (error) { return failed(error); }
    },
    async ensureSaved() {
      await session.settled();
      const status = session.status();
      if (!status.ok || status.pending) throw new Error('列表尚未保存，无法导出。请先处理保存错误。');
    },
    async close() {
      await session.close();
    },
    // 播放前取封面：命中缓存就不发请求；任何失败都只是 null，调用方照常播放（票 #27 验收 3、4）。
    // 非在线来源直接回 null，连等都不等（票面只授权在线歌走 /privilege/lite）。
    // #31（7u）：除这条播放路径外没有第二个调用点——面板画列表时不再预热。
    cover: (hash, name, source) => coverFor(hash, name, source)
  };
}
