// Trusted UI layer. The panel, the list names, the songs and the user's click all live in this
// isolated world; anything that arrives through window messages is untrusted data and is never
// used as an instruction. A write only happens for a click on this extension's own node.
//
// 会话与持久化在 lists-bundle.js（build-isolated.mjs 从 adapter.mjs / list-store.mjs /
// cover-store.mjs / isolated-lists.mjs / menu-lists.mjs 生成）：MAIN 世界只有能力层
// （snapshot/context/play/pause），Worker 才有存储权。
(() => {
  'use strict';
  // 两处放行：本地夹具的 127.0.0.1，和真实客户端 mainnet 的 file:// 主窗口。
  // mainnet 走 appServices.js 的 mainWindow.loadFile(path.join(__dirname,'../dist/index.html'))，
  // 载入的是 <安装目录>/resources/app.asar/dist/index.html；这里按协议 + 安装同形路径判定，
  // 不使用任何测试夹具专用的全局钩子（真实客户端没有那些全局）。
  const fileMainWindow = location.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(location.pathname);
  if (location.hostname !== '127.0.0.1' && !fileMainWindow) return;
  // #35：歌词是宿主的**第二个** BrowserWindow，加载同一个 dist/index.html，只多一个 hash：
  //   electron/appServices.js:239-240 `lyricsWindow.loadFile(path.join(__dirname,'../dist/index.html'), { hash: 'lyrics' })`
  // → .../resources/app.asar/dist/index.html#lyrics。上面那条 matches 末尾的 `*`（#8 为查询串加的，
  // 删了主窗口就不注入）同时也放过了 `#lyrics`，而 match pattern 不能按 hash 过滤 —— 只能在这里判。
  // 那个窗口是 #/lyrics 路由、PlayerControl 没挂载：面板会挂在歌词窗口右下角，能力调用一路超时。
  // 判到就整个不启动：不建节点、不进 DOM、不轮询、不发能力调用、不读写存储。
  // 判据是「歌词窗口」而不是「hash 为空」：主窗口也可能带 hash 路由或查询串。
  const lyricsHash = typeof location.hash === 'string' ? location.hash : '';
  const lyricsRoute = lyricsHash.replace(/^#\/?/, '').split(/[?/]/)[0].trim().toLowerCase();
  if (lyricsRoute === 'lyrics') return;
  // 重复注入守卫：面板要等确认登录才进 DOM，所以「DOM 里查不到面板」在登录前根本不能证明没注入过。
  // 只靠 DOM 查重时，同页第二份注入会造出第二个面板、第二份 message 监听和第二个 MutationObserver
  // （验收 6）。这里在隔离世界自己的全局上打标记：注入一开始就占位，卸载时再让出来。
  const PANEL_MARK = '__moekoeWritablePanelInjected';
  if (globalThis[PANEL_MARK] === true) return;
  // A fresh isolated world may inherit the detached extension's DOM.
  const obsolete = document.querySelector('[data-moekoe-writable]');
  if (obsolete?.className === 'moekoe-panel') obsolete.remove();
  else if (obsolete) return;
  globalThis[PANEL_MARK] = true;
  const api = globalThis.__moekoeLists;
  if (!api || typeof api.createLists !== 'function') return;

  // 外观全部在 panel.css（manifest 的 isolated content_script 以 "css": ["panel.css"] 注入，
  // 不受宿主页面 CSP 的 script-src 限制）。这里只给节点贴类名，并把宿主的主色读成一个自定义属性；
  // 除了这一个属性之外，本文件不写任何内联样式 —— 内联样式既绕不过 CSP 的讨论，也让布局无法集中维护。
  //
  // 子节点顺序是既有契约，不能重排：#10 之后的 mv3 场景按
  // `[data-moekoe-writable] > div`[0]/[1] 取列表行与歌曲行，vm 测试按 children[2]/[3] 取。
  // 新增的收起按钮与入口把手一律追加在末尾。
  const box = document.createElement('aside');
  box.className = 'moekoe-panel';
  box.dataset.moekoeWritable = '';
  box.dataset.collapsed = 'false';
  const label = document.createElement('span');
  label.className = 'moekoe-panel__title';
  label.textContent = '列表';
  const hint = document.createElement('p');
  hint.className = 'moekoe-panel__hint';
  const rows = document.createElement('div');
  rows.className = 'moekoe-panel__lists';
  const songs = document.createElement('div');
  songs.className = 'moekoe-panel__songs';
  const nameInput = document.createElement('input');
  nameInput.className = 'moekoe-panel__input';
  nameInput.placeholder = '新名称';
  const renameButton = document.createElement('button');
  renameButton.className = 'moekoe-panel__rename';
  renameButton.type = 'button';
  renameButton.textContent = '重命名当前浏览的列表';
  const refreshButton = document.createElement('button');
  refreshButton.className = 'moekoe-panel__refresh';
  refreshButton.type = 'button';
  refreshButton.textContent = '刷新';
  const output = document.createElement('output');
  output.className = 'moekoe-panel__output';
  const collapseButton = document.createElement('button');
  collapseButton.className = 'moekoe-panel__collapse';
  collapseButton.type = 'button';
  collapseButton.textContent = '收起';
  const handle = document.createElement('button');
  handle.className = 'moekoe-panel__handle';
  handle.type = 'button';
  handle.textContent = '播放列表';
  // 宿主把队列整体换掉时的选取器。它是独立一层浮层（panel.css 里 position: fixed），
  // 只出现在 aside 末尾，既不参与面板的网格布局，也不改既有 data-* 的语义。
  const adoptBox = document.createElement('div');
  adoptBox.className = 'moekoe-panel__adopt';
  adoptBox.dataset.moekoeAdopt = '';
  adoptBox.hidden = true;
  // #17：div 默认不可聚焦。不给 tabindex 就永远拿不到焦点，元素级 keydown 也就永远收不到键
  // （#16 真机现场：按键确实到了页面，选取器却没关）。-1 = 可编程聚焦、不进 Tab 序列。
  adoptBox.tabIndex = -1;
  const adoptTitle = document.createElement('p');
  adoptTitle.className = 'moekoe-panel__adopt-title';
  adoptTitle.textContent = '宿主队列已整体替换';
  const adoptHint = document.createElement('p');
  adoptHint.className = 'moekoe-panel__adopt-hint';
  const adoptRows = document.createElement('div');
  adoptRows.className = 'moekoe-panel__adopt-rows';
  const adoptActions = document.createElement('div');
  adoptActions.className = 'moekoe-panel__adopt-actions';
  const adoptConfirm = document.createElement('button');
  adoptConfirm.className = 'moekoe-panel__adopt-confirm';
  adoptConfirm.type = 'button';
  adoptConfirm.textContent = '同步到这个列表';
  const adoptCancel = document.createElement('button');
  adoptCancel.className = 'moekoe-panel__adopt-cancel';
  adoptCancel.type = 'button';
  adoptCancel.textContent = '取消';
  adoptActions.append(adoptConfirm, adoptCancel);
  adoptBox.append(adoptTitle, adoptHint, adoptRows, adoptActions);
  box.append(label, hint, rows, songs, nameInput, renameButton, refreshButton, output, collapseButton, handle, adoptBox);

  // 收起/展开：只切 data-collapsed，全部显隐由 panel.css 决定。收起后留下的就是 handle 那个按钮。
  const setCollapsed = collapsed => {
    box.dataset.collapsed = collapsed ? 'true' : 'false';
    bindDocumentKeys(!collapsed || Boolean(adoptOffer));
    if (!collapsed) revealPlayingRow();
  };
  collapseButton.addEventListener('click', () => setCollapsed(true));
  handle.addEventListener('click', () => setCollapsed(false));

  // 主色：优先从宿主根元素的 CSS 变量继承（不同版本的宿主用的是不同的变量名，用户还能自选主题色，
  // 所以本插件不写死任何颜色）。读不到、读到的不是颜色、或者根本没有 documentElement 时什么都设，
  // 让 panel.css 的 var(--moekoe-panel-accent, <中性色>) 走降级路径。
  const ACCENT_VARIABLES = ['--el-color-primary', '--moekoe-theme-color', '--theme-color', '--primary-color'];
  const COLOR_LIKE = /^(?:#[0-9a-f]{3,8}|rgba?\([^()]*\)|hsla?\([^()]*\)|[a-z]{3,20})$/i;
  const inheritAccent = () => {
    try {
      const root = document.documentElement;
      if (!root || typeof getComputedStyle !== 'function') return;
      const styles = getComputedStyle(root);
      if (!styles || typeof styles.getPropertyValue !== 'function') return;
      for (const name of ACCENT_VARIABLES) {
        const value = String(styles.getPropertyValue(name) || '').trim();
        if (value && COLOR_LIKE.test(value)) {
          box.style.setProperty('--moekoe-panel-accent', value);
          return;
        }
      }
    } catch {
      // 读宿主样式失败不是错误：面板用 panel.css 里的中性色照样可读。
    }
  };
  inheritAccent();

  // 面板不在这里挂载：未登录时列表功能不启用，页面上不该出现列表（规格 7）。
  // 只有确认宿主已经登录，才把它挂上（见下面的 start 与 mount）。
  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    document.body.append(box);
  };

  // 多个请求同时在途是正常的（菜单点选与面板刷新可能重叠），所以按 id 记，而不是只留一个槽位。
  const pending = new Map();
  let ui = null;
  let view = null;
  let closed = false;
  let timer = null;
  const delay = ms => new Promise(resolve => { timer = setTimeout(resolve, ms); });

  // 这里的超时只清理桥消息。播放等待元数据的 600ms 在 perform 单独计时。
  const capability = (action, payload) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('bridge timeout'));
    }, action === 'cover' ? 10000 : 5000);
    pending.set(id, { action, resolve, reject, timeout });
    // targetOrigin 就是 location.origin：file 页实测是 'file://'，同窗口的 MAIN 桥能收到
    // （#7a 证据文档里的 targetOrigin 探针：'file://' 送达、不匹配的来源收不到，说明过滤生效）。
    // 接收侧看到的 event.origin 是序列化后的 'null'，所以桥那边按 trustedSource 兼容 —— 两件事分开处理。
    window.postMessage({ channel: 'moekoe-capability-request', id, action, payload }, location.origin);
  });

  // 应答按动作校验：快照必须有账号与队列，播放/暂停只要一个 ok，菜单上下文要么是 null 要么是两条字符串。
  const validResponse = (action, result) => {
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') return false;
    if (result.ok === false) return typeof result.error === 'string';
    if (action === 'snapshot') return typeof result.accountId === 'string' && Array.isArray(result.queue);
    if (action === 'context') return result.context === null || (result.context && typeof result.context.hash === 'string' && typeof result.context.name === 'string');
    return true;
  };

  // file 页的 location.origin 实测是字符串 'file://'，但同一个窗口收到的消息 event.origin 是 'null'
  // （不透明来源的序列化结果）。http 下两者相等，所以只在 file 页额外接受 'null'，不放宽本地夹具比较。
  const trustedSource = event => event.origin === location.origin || (location.protocol === 'file:' && event.origin === 'null');

  const receive = event => {
    const m = event.data;
    if (event.source !== window || !trustedSource(event)) return;
    if (m?.channel === 'moekoe-playlist-offer-changed') { void queueTick(); return; }
    if (!m || typeof m !== 'object' || m.channel !== 'moekoe-capability-response' || typeof m.id !== 'string') return;
    const entry = pending.get(m.id);
    if (!entry || !validResponse(entry.action, m.result)) return;
    pending.delete(m.id); clearTimeout(entry.timeout); entry.resolve(m.result);
  };
  window.addEventListener('message', receive);

  const invalidMessage = '插件已重新加载，旧面板已停用。请重新加载播放器页面或重启客户端。';
  let invalid = false;
  function invalidate() {
    if (invalid || closed) return;
    invalid = true;
    box.dataset.failed = 'extension-invalid';
    observer.disconnect();
    clearMutationTimers();
    resetPanel();
    bindDocumentKeys(false);
    refreshButton.disabled = true;
    hint.textContent = '';
    output.textContent = invalidMessage;
    delete globalThis[PANEL_MARK];
  }
  function connected() {
    if (invalid || closed) return false;
    try { if (chrome.runtime?.id) return true; } catch { /* detached */ }
    invalidate();
    return false;
  }
  const worker = async message => {
    if (!connected()) throw new Error(invalidMessage);
    try { return await chrome.runtime.sendMessage(message); }
    catch (error) {
      if (/extension context invalidated/i.test(String(error)) || !connected()) {
        invalidate();
        throw new Error(invalidMessage);
      }
      throw error;
    }
  };

  // 宿主「答应了」不等于「开播了」：断网时 kLoad 失败、宿主自己还在重试，而 play 调用先返回 ok
  // （证据见 docs/validation/ticket-7d-real-playback-and-system-entries.md §9.2）。
  // #18：还有更坏的一种——宿主的 currentSong 是**乐观**写的：addSongToQueue 在取到音频 URL 之前
  // 就把 currentSong.hash 改成目标歌（源码核对见 docs/validation/ticket-7i-play-confirmation.md）。
  // 所以「当前曲 == 目标」根本不是开播证据：半断网时它成立、playing 也可能报 true，但一点声音都
  // 没有。这里要求**正向的在出声证据**：快照报告 playing === true，且播放位置在两次采样之间严格
  // 递增（位置由能力层从宿主持久化的播放位置只读取得，见 capability-bridge.txt 的 position()）。
  // 只做「确认」：不重试播放、不加跳过策略、不改宿主的失败与重试规则（规格 18）。
  // 两次采样至少跨 600ms（一次 timeupdate 到下一次之间要真的走过时间），总预算 5.6s，与 §9.2
  // 记录里宿主那轮重试同一量级；上限是必须的，否则宿主一直不开播时面板会永远转下去。
  const PLAY_CONFIRM_INTERVAL_MS = 200;
  const PLAY_CONFIRM_SPAN_MS = 600;
  const PLAY_CONFIRM_BUDGET_MS = 5600;
  // 失败原因分三种，都落到同一句「宿主没有真正开始播放：…」，用户看得懂是哪一步没成。
  const NOT_STARTED = {
    current: '当前曲一直没切到这首',
    playing: '宿主报告的状态不是在播放',
    position: '播放位置没有推进',
    closed: '面板已卸载，没能确认'
  };
  // 身份 = 来源 + hash。本地条目额外要求真的落在本地播放路径上，不许被同 hash 的在线版本顶替（规格 13）。
  const sameSong = (current, item) => {
    if (!current || typeof current.hash !== 'string' || current.hash !== item.hash) return false;
    if (typeof item.source !== 'string') return true;
    return current.source === item.source;
  };
  // 只读确认：快照读不出来（未登录、桥超时、宿主正在重建播放器）只当「还没确认到」，继续等，
  // 不抛给调用方、不碰宿主的播放状态。
  // 采样跨度用**标称**累加（attempt × 间隔），不用 Date.now()：每一轮都真的 sleep 了一个间隔，
  // 真实耗时只会更长，所以标称值是实际跨度的下界 —— 它不会把「还没到 600ms」误判成到了。
  const PLAY_CONFIRM_SAMPLES = Math.floor(PLAY_CONFIRM_BUDGET_MS / PLAY_CONFIRM_INTERVAL_MS);
  const confirmStarted = async item => {
    let base = null;        // 第一次看到「目标曲 + 在放 + 位置可读」的采样
    let sawTarget = false;  // 只用来给出更准确的失败原因，不参与判定
    let sawPlaying = false;
    for (let attempt = 0; attempt <= PLAY_CONFIRM_SAMPLES; attempt += 1) {
      if (attempt > 0) await delay(PLAY_CONFIRM_INTERVAL_MS);
      if (closed) return { started: false, why: 'closed' };
      let snapshot = null;
      try { snapshot = await capability('snapshot'); } catch { continue; }
      if (!snapshot || snapshot.ok !== true) { base = null; continue; }
      // 身份不对（还没切到目标曲、或者已经自动切到下一首）就不算数，继续等。
      if (!sameSong(snapshot.current, item)) { base = null; continue; }
      sawTarget = true;
      if (snapshot.playing !== true) { base = null; continue; }
      sawPlaying = true;
      // 位置读不出来就不算证据：宁可判「没确认到」，也不拿 playing 单独当成功。
      const at = typeof snapshot.position === 'number' && Number.isFinite(snapshot.position) ? snapshot.position : null;
      if (at === null) { base = null; continue; }
      const waited = attempt * PLAY_CONFIRM_INTERVAL_MS;
      // 位置回退（换歌归零、用户拖动进度条）就重新取基准，绝不让一次回退也算成「推进」。
      if (base === null || at < base.at) { base = { at, waited }; continue; }
      if (at > base.at && waited - base.waited >= PLAY_CONFIRM_SPAN_MS) return { started: true, snapshot };
    }
    return { started: false, why: sawTarget ? (sawPlaying ? 'position' : 'playing') : 'current' };
  };

  // 封面与歌手只经会话层取（它持有缓存镜像、预算与「只有在线歌才查」的判断）：会话层没起来时
  // 两者都算「没有」。这里**不吞**会话层内部的判断，只保证播放不会因为一张图或一个歌手而失败或变慢。
  // #51（7y）：`ui.cover` 现在回 `{ url, singer }` —— 歌手与封面来自同一次 /privilege/lite，
  // 不再额外发请求；旧的字符串返回值一律当成「只有封面、没有歌手」，免得半旧半新时抛出。
  const coverOf = async item => {
    if (!ui || typeof ui.cover !== 'function') return null;
    try {
      const found = await ui.cover(item.hash, item.name, item.source);
      if (typeof found === 'string') return { url: found, singer: null };
      return found && typeof found === 'object' ? found : null;
    } catch { return null; }
  };

  const displayFields = cover => ({
    ...(typeof cover?.url === 'string' && cover.url ? { img: cover.url } : {}),
    ...(typeof cover?.singer === 'string' && cover.singer.trim() ? { author: cover.singer } : {})
  });

  async function coverBeforePlay(pendingCover) {
    let deadline;
    try {
      return await Promise.race([pendingCover, new Promise(resolve => { deadline = setTimeout(resolve, 600); })]);
    } finally {
      clearTimeout(deadline);
    }
  }

  async function applyLateCover(pendingCover, item, lease, whenReady = false) {
    const fields = displayFields(await pendingCover);
    if (!lease || !Object.keys(fields).length) return;
    const payload = { accountId: lease.id, hash: item.hash, ...fields, ...(whenReady ? { whenReady: true } : {}) };
    const deadline = Date.now() + 10000;
    do {
      const active = ui?.lease();
      if (closed || active?.id !== lease.id || active.generation !== lease.generation) return;
      const reply = await capability('fill-current-metadata', payload);
      if (!whenReady || reply?.preparing !== true) return;
      await delay(250);
    } while (Date.now() < deadline);
  }

  // 会话只给出播放意图；真正开播由本层经能力层执行，并如实回报结果（规格 16）。
  // 交出去的是持久化描述本身（不猜来源、不带 File），能力层按 source 决定走哪个宿主入口。
  // 失败原因（本地文件没了、权限失效、账号已切换……）原样带回来给用户看，不吞成一句「失败」。
  const perform = async effect => {
    if (!effect) return null;
    if (effect.kind === 'hint') return { kind: 'hint', hint: effect.hint };
    const item = effect.item;
    const lease = ui?.lease();
    const pendingCover = item.source === 'online' ? coverOf(item) : null;
    const cover = pendingCover ? await coverBeforePlay(pendingCover) : null;
    if (closed) return null;
    const played = await capability('play', {
      source: item.source, id: item.id, hash: item.hash, name: item.name,
      ...displayFields(cover)
    });
    if (played.ok !== true) return { kind: 'failed', reason: typeof played.kind === 'string' ? played.kind : null, error: typeof played.error === 'string' ? played.error : '播放失败' };
    // 宿主收下了调用，但记录与当前列表只能在看见它真的出声之后才提交：
    // 等不到就是失败，调用方因此不会 commit，存档一个字节都不变（规格 16/18）。
    const confirmation = await confirmStarted(item);
    if (!confirmation.started) {
      return { kind: 'failed', reason: 'not-started', error: '宿主没有真正开始播放：' + (NOT_STARTED[confirmation.why] || NOT_STARTED.position) };
    }
    // undefined means playback's wait expired, while the lookup still owns its reply.
    if (cover === undefined) void applyLateCover(pendingCover, item, lease).catch(() => {});
    return { kind: 'play', hash: item.hash, confirmed: confirmation.snapshot };
  };

  // 正在播放的那一条：只显示播放标记，不给删除按钮（规格 17）。
  const identityOf = item => item ? item.source + ':' + item.id : null;
  const metadataKey = (accountId, item) => item ? accountId + ':' + identityOf(item) : null;
  let lastMetadataTrack = null;
  // 会话层给的 currentSong 就是 describeSong 的形状（source/id/hash/name，见 isolated-lists.mjs:102）。
  // 点歌成功后就地更新当前曲时保持同一形状：identityOf 认的是 source + ':' + id，
  // 所以 id 必须原样带上（不是 hash），否则高亮认不出这一行。
  const describeItem = item => item
    ? { source: item.source, id: String(item.id), hash: item.hash || '', name: item.name || '' }
    : null;
  const playingIdentity = () => identityOf(view?.currentSong);
  let armedClear = null;
  let dragSource = null;
  // 选取器的结果提示（已取消同步 / 已同步到某列表）：放在 paint() 里统一书写，
  // 否则命令排队跑完后的重画会立刻把它盖掉。
  // #24（7o）：它和下面的 adoptProblem 一样，只属于那一次选取器动作 —— 生命周期见 command()。
  let adoptNotice = '';
  // #25（7q）：上一条**播放尝试**的失败原因。播放失败是持久事实，可它只存在一次命令的
  // 结果里（view.effect），而每条成功命令都会整体换掉 view —— 于是「点刷新/点列表名」这类
  // 与播放无关的成功命令会把它顺手冲掉。这里把它单独记一份，只有下一次播放尝试产生了
  // 新结果（成功 → 清空，失败 → 换成新原因）才替换。保存失败不需要这一份：
  // 会话层的 saveError 对同一账号本来就是粘性的，每次 view.save 都会照实带出来。
  let playProblem = '';

  let playingRow = null;
  function revealPlayingRow() {
    if (!playingRow || view.browsing !== view.current || box.dataset.collapsed === 'true' || !(songs.clientHeight > 0)) return;
    const row = playingRow.getBoundingClientRect();
    const top = songs.getBoundingClientRect().top + songs.clientTop;
    const bottom = top + songs.clientHeight;
    // Adjust only the song pane. scrollIntoView can move the MoeKoe page too.
    if (row.top < top) songs.scrollTop += row.top - top;
    else if (row.bottom > bottom) songs.scrollTop += row.bottom - bottom;
  }

  const paint = (reveal = false) => {
    if (!view || view.ok !== true) return;
    const playing = playingIdentity();
    const paintedOwner = ui.lease();
    rows.replaceChildren(...view.lists.map(list => {
      const row = document.createElement('div');
      const name = document.createElement('button');
      name.textContent = (list.index === view.current ? '* ' : '') + (list.index === view.browsing ? '> ' : '') + list.name + ' (' + list.count + ')';
      // 点列表名称：只浏览。不切歌，也不改当前列表。
      name.addEventListener('click', () => { void command(() => ui.browse(list.index)); });
      const resume = document.createElement('button');
      resume.textContent = '从上次歌曲播放';
      resume.addEventListener('click', () => { void command(() => ui.resume(list.index)); });
      // 清空要两步：先申请令牌（这一步不动数据），按钮变成「确认清空」后再点才真的清（规格 17）。
      const clear = document.createElement('button');
      const confirmation = armedClear?.index === list.index ? armedClear : null;
      clear.textContent = confirmation ? '确认清空' : '清空';
      clear.addEventListener('click', () => {
        if (commandDepth || !sameOwner(paintedOwner) || (confirmation && confirmation !== armedClear)) return;
        armedClear = null;
        void command(async () => {
          if (confirmation) return ui.confirmClear(confirmation.token, list.index);
          const result = await ui.requestClear(list.index);
          if (result.ok && sameOwner(paintedOwner)) armedClear = result.request;
          return result;
        }, { clear: true });
      });
      row.append(name, resume, clear);
      return row;
    }));
    playingRow = null;
    songs.replaceChildren(...view.items.map((item, position) => {
      const row = document.createElement('div');
      const button = document.createElement('button');
      const isPlaying = playing !== null && identityOf(item) === playing;
      button.textContent = '• ' + (item.name || item.id) + (isPlaying ? '（正在播放）' : '');
      // 点某首歌才把该列表设为当前列表，并从这首开始播放。
      button.addEventListener('click', () => { void command(() => ui.choose(view.browsing, item)); });
      // 拖动排序：只改列表顺序，不断音（规格 17）。
      button.draggable = true;
      button.addEventListener('dragstart', () => { dragSource = { index: view.browsing, item }; });
      button.addEventListener('dragover', event => event.preventDefault());
      button.addEventListener('drop', event => {
        event.preventDefault();
        if (!dragSource) return;
        const from = dragSource;
        dragSource = null;
        void command(() => ui.reorder(from.index, from.item, position));
      });
      row.append(button);
      if (isPlaying) {
        playingRow = row;
        const badge = document.createElement('span');
        badge.textContent = '正在播放';
        row.append(badge);
      } else {
        const remove = document.createElement('button');
        remove.textContent = '移除';
        // 普通移除：只改列表条目，不删任何文件、不打断当前播放（规格 17）。
        remove.addEventListener('click', () => { void command(() => ui.removeSong(view.browsing, item)); });
        row.append(remove);
      }
      return row;
    }));
    if (reveal) revealPlayingRow();
    // 保存失败与播放失败都必须让用户看见理由，而不是静默丢掉一次写入或一次点击。
    // 失败时条目照旧留在列表里（本层从不在失败路径删条目），用户可以从头再来。
    // 提示优先级：失败 > 保存失败 > 选取器刚给出的结果 > 首次导入（一次性提示，不该把
    // 「已取消同步 / 已同步到某列表」盖掉——用户刚做完一次选择，最想看到的就是它的结果）。
    // #24（7o）：优先级一个字没改，但「选取器刚给出的结果」这两位不再常驻 —— 它们只活到
    // 下一次成功命令（见 command()）或下一份选取器（见 queueTick()）为止；
    // 失败与保存失败是持久事实，仍然一直留到下一次同类结果。
    // #25（7q）：播放失败只在下一次**播放尝试**产生结果时才消失，所以提示链要读
    // playProblem（跨命令保留的那一份），而不是当前这一轮命令的 view.effect —— 后者对
    // 「点刷新/点列表名/拖动排序」这些命令一律是 null，读了就等于把失败事实吞掉。
    const failed = view.effect && view.effect.kind === 'failed'
      ? String(view.effect.error ?? '未知原因')
      : playProblem;
    hint.textContent = failed ? '播放失败：' + failed
      : view.save ? '保存失败：' + view.save
        : adoptProblem ? adoptProblem
          : adoptNotice ? adoptNotice
            : view.imported
              // 截断必须说出来（#40）：只报「导入了几首」而不提「少了多少首」，
              // 用户会以为整份队列都进来了。
              ? (view.imported.hint || '已把当前队列导入列表 1：' + view.imported.count + ' 首')
              : '';
    // #31（7u）：这里原来每画一次列表就调一次 ui.prewarm()，后台把整份列表的封面补齐。
    // 真机实测打开一个 491 首的列表会连发约 49 次 /privilege/lite、持续约 53 秒；
    // 用户决定「只在播放时读取就行了」，所以取图现在只发生在 perform() 里那一处。
  };

  // 命令串行排队：先点的先生效，后点的等前面做完再执行。
  // 这里不能用「忙就丢掉这次点击」——用户点了列表名却毫无反应，等于把操作吞了。
  let queue = Promise.resolve();
  // #33（7x）：面板跟随宿主换歌（见下方 followHostSong）。两条判断都靠这里：
  //  · commandDepth > 0 —— 有命令在飞，这一轮的重画由命令自己说了算，观测不许抢着改；
  //  · commandEpoch —— 每开始一条命令就 +1。观测发起之后只要又开过一条命令，它手里那份快照
  //    就是「命令之前的世界」，回来时一律不采信（否则旧观测会把命令刚标好的高亮改回去）。
  let commandDepth = 0;
  let commandEpoch = 0;
  // #17：拒绝也要说人话。会话层给的 reason 本来就是中文短句，这里只做兜底与归类，
  // 免得把整个结果对象当成用户文案（#16 现场：output 里糊着一段 JSON，hint 一个字都没有）。
  const STALE_ADOPT = '宿主队列已变化，已取消本次同步；请重新选择列表';
  // 列表层会把异常 catch 成 {ok:false, error}（error 是字符串，不是 Error），
  // 所以这里也必须走 reasonOf：否则 'bridge timeout' 这种内部英文会原样贴到面板上。
  const readable = result => (result && result.kind === 'stale' ? STALE_ADOPT : reasonOf(result?.error));
  // #25（7q）补：抛异常这条路径也得说人话。桥 5 秒不应答（页面正忙、MAIN 桥丢了、扩展刚重载
  // 还没刷页面）抛的是 `bridge timeout` —— 这六个英文单词对用户毫无意义，要换成能照做的句子。
  // 其余异常只取 message：绝不把对象 stringify 出来（#16 现场：结果行糊着一段 JSON）。
  // 顺带剥掉结构字符，保证结果行永远是给人看的一句话，不是一段数据。
  const BRIDGE_TIMEOUT = 'bridge timeout';
  const reasonOf = error => {
    // 桥超时既可能是 Error（capability 的 reject），也可能是列表层 catch 后回传的字符串
    // （isolated-lists 的 failed() 把 message 原样写进 result.error），两种都要翻成同一句话。
    const raw = String((error && error.message) || error || '').trim();
    if (raw === BRIDGE_TIMEOUT) return '与页面通信超时，请刷新页面后重试';
    const text = raw.replace(/[{}"]/g, '').trim();
    return text || '未知原因';
  };
  // #43（故事 13）：会话层把 list-store 的「列表为空」（list-store.mjs:393）原样带上来到
  // effect.hint，那是对内的短句，不是给用户看的整句。结果行只收中文人话，所以在这里翻。
  // 只翻已知的那一条；将来多出别的 hint 就原样透传，绝不让结果行出现 JSON。
  const hintText = hint => (hint === '列表为空'
    ? '这个列表还是空的：先添加几首歌，再从这里恢复播放'
    : String(hint || '这一轮没有可执行的动作'));
  // 面板状态的那份 JSON 只有一处写法（命令成功后写，跟随宿主换歌之后也写）：
  // 抄两份迟早会分叉，而它就是数据集里读面板状态的那一份。
  const publishView = () => {
    box.dataset.view = JSON.stringify({
      accountId: view.accountId, current: view.current, browsing: view.browsing,
      lists: view.lists, effect: view.effect, save: view.save, hint: hint.textContent,
      playing: view.playing, currentSong: view.currentSong
    });
  };
  // #43（故事 36）：菜单上下文只带 hash/name（capability-main.js 捕获的 lastContext），
    // 会话层按 describeSong 把它归一成 source 'online'、id = hash（adapter.mjs:590-611）；
    // 在线菜单本来就只对在线歌曲出现（ADR 0004），所以面板照同一条规则复算身份。
    // 比的是 source + ':' + id（#23/#33 的口径），不是名字，也不是把两个 hash 拼在一起。
    const identityOfAdded = added => identityOf({
      source: String(added.hash || '').startsWith('local_') ? 'local' : 'online',
      id: String(added.hash)
    });
  // 只有「加进去的正是当前正在播的那一首」才说这句话；返回空串表示这一轮没什么可说的。
  // 与「已经在列表里」并存时取信息量更大的那一条（票面要求）：既在播、也已经有了。
  // 它只写结果行 —— 状态行那句话的存活规则一个字都不动（#24/#25 定的）。
  const addNotice = (added, outcome) => {
    if (!outcome || !view || !Array.isArray(view.lists)) return '';
    const list = view.lists[added.index];
    if (!list) return '';
    const playing = playingIdentity();
    if (!playing || playing !== identityOfAdded(added)) return '';
    if (outcome.status === 'appended') return '正在播放，已添加到「' + list.name + '」';
    if (outcome.status === 'duplicate') return '正在播放，已在「' + list.name + '」中，未重复添加';
    return '';
  };
  function sameOwner(owner) {
    const live = ui?.lease();
    return !!owner && owner.id === live?.id && owner.generation === live.generation && owner.id === view?.accountId;
  }
  function resetPanel() {
    view = null;
    armedClear = dragSource = adoptOffer = adoptPick = adoptSource = playingRow = lastMetadataTrack = null;
    adoptProblem = adoptNotice = playProblem = '';
    nameInput.value = '';
    hint.textContent = output.textContent = '';
    rows.replaceChildren();
    songs.replaceChildren();
    backups.replaceChildren();
    menu?.hide();
    paintAdopt();
    for (const key of ['ready','view','probe','menu','adopt']) delete box.dataset[key];
  }
  function switchPanel(next) {
    resetPanel();
    if (!next.ok) {
      box.dataset.view = JSON.stringify(next);
      output.textContent = readable(next);
      return;
    }
    view = next;
    showBackups(next.accountId, false);
    box.dataset.ready = JSON.stringify({accountId:next.accountId, lists:next.lists});
    paint(true);
    publishView();
  }
  const command = (next, options) => {
    if (restoring || !connected()) return Promise.resolve();
    const owner = ui?.lease();
    if (!options?.clear) armedClear = null;
    // #24（7o）：选取器自己的两条命令（Esc/取消的 dismissQueue、确认同步的 adoptQueue）带
    // keepAdopt —— 它们在同一轮里刚写下的结论正是这一轮要显示的东西，
    // 在这里清掉就等于抹掉 #21 的「已取消同步」和成功后的「已同步到某列表」。
    const keepAdopt = Boolean(options && options.keepAdopt);
    // #43（故事 36）：这一轮是不是「从菜单往某个列表里加歌」，加的是哪一首也要带下来 ——
    // 不在命令里就地判断，是因为只有 command() 成功路径才知道这一轮到底成没成。
    const addTo = (options && options.addTo) || null;
    // #33（7x）：从这里起算「命令在飞」。计数在 run 落地时（成功或失败）放下 ——
    // 观测在命令期间读到的是命令开始之前的快照，采信它就会和命令自己那一次重画打架。
    commandDepth += 1;
    commandEpoch += 1;
    const run = queue.then(async () => {
      // #25（7q）补：这一轮想要做的播放意图。要提到 try 外面，catch 里才知道
      // 「刚才那一下是不是一次播放尝试」—— 是的话状态行也得跟着说实话。
      let requested = null;
      try {
        if (!options?.refresh && !sameOwner(owner)) return;
        const previousSong = playingIdentity();
        const previousBrowsing = view?.browsing;
        const result = await next();
        if (invalid || closed) return;
        if (result.kind === 'signed-out') { switchPanel(result); return result; }
        if (result.ok !== true) {
          if (view && ui.accountId() !== view.accountId) {
            const fresh = await ui.queueOffer();
            if (!invalid) switchPanel(fresh);
            return result;
          }
          box.dataset.view = JSON.stringify(result);
          output.textContent = readable(result);
          // 重画一次：拒绝之后界面不许停在旧画面上（列表与提示都要按当前 view 落地）。
          if (view) paint();
          return result;
        }
        requested = result.effect;
        // #25（7q）：结果行（output）只说「最近一次命令的直接结果」。这一轮成功了，
        // 上一条命令留下的那句拒绝说明就过期了 —— 必须在这里显式清空。
        // 旧代码只在失败路径写 output、成功路径一辈子不碰它，于是真机上「右下角那行」
        // 被一次被拒说明永久占住（ticket-7p-real-round3.md D 节）。
        // 终态失败「列表读取失败：…」与菜单错误写在 command() 之外，只在这一行真正
        // 跑过一次成功命令时才被清掉，符合「最近一次命令的直接结果」。
        output.textContent = '';
        let effect = await perform(requested);
        let committed = null;
        if (effect?.kind === 'play') {
          const { confirmed, ...played } = effect;
          committed = await ui.commitPlayEffect(requested.token, confirmed);
          effect = committed?.ok === true ? played : {
            kind: 'failed', reason: committed?.kind ?? null, error: committed?.error ?? '无法切换播放列表'
          };
        }
        // #25（7q）：播放失败只被「下一次播放尝试的结果」替换：
        // 真的把歌交给宿主（kind === 'play'）才算一次尝试 —— 成功就清掉上一条失败，
        // 失败就换成这次的原因；effect.kind === 'hint'（列表为空）根本没走到播放，
        // 不算尝试，上一条失败仍然成立，一个字都不动。
        // 与播放无关的成功命令（刷新/浏览/排序/重命名/移除/清空/选取器）一律不碰它。
        if (requested && requested.kind === 'play') {
          playProblem = effect && effect.kind === 'failed' ? String(effect.error ?? '未知原因') : '';
        }
        if (invalid || closed || result.accountId !== ui.accountId()) return;
        if (result.accountId !== view?.accountId) switchPanel(result);
        view = { ...result, effect };
        // #43（故事 13）：空列表的「列表为空」也是这一条命令的直接结果 —— 它只是写在
        // effect 里（isolated-lists 的 resume() 把 list-store 的 hint 原样带上来），
        // 而结果行在上一行刚被清空，于是点空列表时面板一个字都不说。
        // 这里把那一句翻成人话写回结果行：状态行一个字不动（它只说持久事实），
        // 也不新造存活规则 —— 下一条成功命令照样把它清掉，与 #25 的规则同一条。
        if (effect && effect.kind === 'hint') output.textContent = hintText(effect.hint);
        // #43（故事 36）：把正在播放的那一首加进列表时，结果行要说「正在播放」。
        // 只影响提示文字：添加本身已经照旧做完（result.outcome 就是它的结果），
        // 这里既不拒绝、也不写播放记录、更不动 view.current / view.browsing。
        if (addTo) {
          const notice = addNotice(addTo, result.outcome);
          if (notice) output.textContent = notice;
        }
        // #23（7n）：result 里的 currentSong 是命令**开始时** sync() 取到的快照，画的是点歌之前的那一首；
        // 而走到这里的 'play' 已经过了 confirmStarted（宿主真的出声了，规格 16/18）。
        // 此刻就把当前曲换成刚播的这一首，紧接着的 paint() 才能立刻把该行标成正在播放，
        // 不必等用户再点一次「刷新」。只在 'play' 之后更新：失败（宿主不收 / 没确认到出声）
        // 一律不动，高亮维持原样 —— 提前乐观更新就是 #18 修掉的「假开播」。
        if (view.effect && view.effect.kind === 'play' && requested && requested.item) {
          view = { ...view, currentSong: describeItem(requested.item) };
        }
        if (committed?.ok === true) {
          view = { ...view, lists: committed.lists, current: committed.current, offer: committed.offer, save: committed.save, pending: committed.pending };
          // Explicit playback already does the metadata lookup in perform().
          lastMetadataTrack = metadataKey(view.accountId, view.currentSong);
        }
        // #24（7o）：选取器的说明只绑那一次选取器动作，不许常驻面板底部。
        // 判据是这一轮命令成功（result.ok === true）—— effect.kind === 'hint'（空列表）也算成功，
        // 所以「点空列表」同样会清掉上一轮的「已取消同步」，这是刻意的（用例里钉死了）。
        // 只清这两位：view.effect / view.save 属于失败事实，一个字段都不许在这里动。
        if (!keepAdopt) { adoptProblem = ''; adoptNotice = ''; }
        paint(options?.refresh || effect?.kind === 'play' || previousSong !== playingIdentity() || previousBrowsing !== view.browsing);
        publishView();
        return view;
      } catch (error) {
        const failure = { ok: false, error: String(error && error.message || error) };
        // #25（7q）补：抛异常以前只写 dataset.view 就 return —— 不写结果行、不重画、
        // 不动 playProblem。桥 5 秒不应答时，用户看到的是「点了歌，然后什么都没发生」：
        // 结果行被成功路径清成空、状态行停在上一条内容、高亮不动。这就是本票要消灭的
        // 「失败了却什么都不说」。dataset.view 的既有形状（{ok:false,error}）保持不变。
        box.dataset.view = JSON.stringify(failure);
        const reason = reasonOf(error);
        output.textContent = '操作失败：' + reason;
        // 真的是一次播放尝试：状态行也要跟着说「播放失败：…」，不然只有底下那行在说话。
        // 不是播放尝试（例如刷新时桥超时）就一个字都不动 playProblem —— 上一条失败仍然成立。
        // 防御性守卫：今天进这里的只有播放超时，所以恒真、无用例可区分（#25 文档 §8.4 已记）。
        // 保留是因为列表层若将来让非播放异常穿透，这里就不能替上一次失败改口。
        if (requested && requested.kind === 'play') playProblem = reason;
        if (view) paint();
        return failure;
      }
    });
    // 命令一落地（成功或失败）就把「在飞」放下：下一轮观测才允许改显示。
    const settled = () => { commandDepth = Math.max(0, commandDepth - 1); };
    run.then(settled, settled);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  renameButton.addEventListener('click', () => {
    if (!view || view.ok !== true) return;
    const next = nameInput.value;
    nameInput.value = '';
    void command(() => ui.rename(view.browsing, next));
  });
  // 刷新：重取宿主快照并记录宿主自己播到哪首；不改当前列表，也不改浏览列表。
  // 顺便把 Worker 的实例令牌与应答计数放出来（只在内存里），好让隔离场景看得出 Worker 被回收过。
  refreshButton.addEventListener('click', () => {
    if (!ui) return;
    void command(async () => {
      try { box.dataset.probe = JSON.stringify(await worker({ action: 'alive', accountId: view.accountId })); } catch { box.dataset.probe = JSON.stringify({ ok: false }); }
      if (!connected()) throw new Error(invalidMessage);
      return ui.refresh();
    }, { refresh: true });
  });

  const probe = async () => {
    try { return await worker({ action: 'alive', accountId: view.accountId }); } catch { return { ok: false }; }
  };

  // ---- 宿主队列整体替换：选取器 ----------------------------------------------------------
  // 用户已经决定：宿主把队列整份换掉时，弹选取器让用户挑一个列表，选定的那个被新队列整份覆盖；
  // 不选就什么都不写。判定在会话层按条目身份与顺序做（不看调用次数），这里只负责问与不问。
  let adoptOffer = null;   // 会话层给出的待办：{key, lease, count, tooMany, conflict}
  // #21：用户取消过的那些 offer，按 queueKey 记住。在飞观测应答回来时按它丢弃，
  // 而不是去问「当前有没有 adoptOffer」——取消一落 adoptOffer 就没了，那个判断必然放行。
  const voidedKeys = new Set();
  const isVoided = key => typeof key === 'string' && key !== '' && voidedKeys.has(key);
  let adoptPick = null;    // 用户选中的列表号；没选就是 null
  let adoptSource = null;  // 跨来源同 hash 时用户选定的来源
  let adoptBusy = false;
  // 最近一次同步被拒的中文短句（#17）：有它就先显示它，且弹窗留在原地让用户按现状重选。
  let adoptProblem = '';

  const adoptCanConfirm = () => Boolean(adoptOffer) && !adoptBusy && adoptPick !== null
    && !adoptOffer.loading && !adoptOffer.error && !adoptOffer.tooMany && !(adoptOffer.conflict && !adoptSource);

  // 选取器自己的键盘事件一律不往上冒：宿主 PlayerControl 在 document 上按冒泡阶段注册 keydown，
  // 焦点在选取器里按空格/方向键绝不能变成播放、暂停或上一首。Esc 是明确的取消路径。
  const adoptKeydown = event => {
    event.stopPropagation();
    if (typeof event.preventDefault === 'function') event.preventDefault();
    const code = event.code || event.key;
    if (code === 'Escape' || code === 'Esc') closeAdopt(true);
  };
  adoptBox.addEventListener('keydown', adoptKeydown);

  // #17：焦点常常根本不在选取器里 —— 用户刚点完宿主的「播放全部」，焦点还留在宿主那一侧，
  // 于是元素级监听收不到那次 Esc（#16 真机现场 escSeen:1）。所以再挂一层 document 级监听，
  // 且必须挂在**捕获阶段**：宿主的 PlayerControl 是在 document 上按冒泡阶段注册的，
  // 冒泡阶段同处 document 时只能靠注册先后取胜，捕获阶段则必然先跑。
  // 先关闭承接选取器，再收起列表浮层。右键子菜单自己处理 Esc。
  const documentKeydown = event => {
    const code = event.code || event.key;
    if ((code !== 'Escape' && code !== 'Esc') || event.isComposing || event.defaultPrevented) return;
    if (!adoptOffer && event.target?.closest?.('[data-moekoe-online-menu]')) return;
    event.stopPropagation();
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (event.repeat) return;
    if (adoptOffer) closeAdopt(true);
    else {
      setCollapsed(true);
      handle.focus();
    }
  };
  // 列表展开或选取器开启时监听，收起后把 Esc 交回宿主。
  let documentBound = false;
  const bindDocumentKeys = on => {
    if (on === documentBound) return;
    documentBound = on;
    if (on) document.addEventListener('keydown', documentKeydown, true);
    else document.removeEventListener('keydown', documentKeydown, true);
  };

  function paintAdopt() {
    const active = Boolean(adoptOffer);
    const wasActive = adoptBox.hidden === false;
    adoptBox.hidden = !active;
    adoptTitle.textContent = adoptOffer?.playlist ? '选择要替换的播放列表' : '宿主队列已整体替换';
    // #17：弹出来就把焦点抢过来（先取消 hidden 再聚焦，隐藏元素聚焦无效）。
    // 元素级监听只覆盖「焦点已经在选取器里」，document 级监听才覆盖「焦点还在宿主那边」。
    if (active && !wasActive && typeof adoptBox.focus === 'function') adoptBox.focus();
    bindDocumentKeys(active || box.dataset.collapsed !== 'true');
    adoptRows.replaceChildren(...(active && Array.isArray(view?.lists) ? view.lists.map(list => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'moekoe-panel__adopt-row';
      // 列五个列表的**实际名称**与各自的歌曲数，用户才知道哪个会被覆盖。
      row.textContent = list.name + ' (' + list.count + ')';
      row.setAttribute('data-moekoe-adopt-row', String(list.index));
      if (list.index === adoptPick) row.setAttribute('aria-pressed', 'true');
      row.addEventListener('click', () => {
        if (!adoptOffer || adoptBusy) return;
        adoptPick = list.index;
        // 用户已经重新选过了，上一句「被拒」就没必要再挂在提示行里。
        adoptProblem = '';
        paintAdopt();
      });
      return row;
    }) : []));
    if (active) {
      // 超限只说明、不截断；跨来源同 hash 就必须让用户选一种来源，不静默合并。
      let words;
      if (adoptOffer.loading) words = '正在读取歌单…';
      else if (adoptOffer.error) words = adoptOffer.error;
      else if (adoptOffer.playlist) words = '选择一个列表，确认后用这 ' + adoptOffer.count + ' 首歌曲覆盖并播放';
      else if (adoptOffer.tooMany) words = '队列 ' + adoptOffer.count + ' 首超过上限 ' + adoptOffer.tooMany.limit + '，无法同步';
      else if (adoptOffer.conflict) words = '队列里有同一 hash 的不同来源，请选择采用哪一种';
      else words = '选一个列表，用这 ' + adoptOffer.count + ' 首整份覆盖它；其余列表不会变';
      // #17：被拒之后先说清刚才发生了什么，再说现在该做什么。N 与五个数字都已经是重读过的现状。
      adoptHint.textContent = adoptProblem ? adoptProblem + '　' + words : words;
      if (adoptOffer.conflict) {
        const choice = document.createElement('div');
        choice.className = 'moekoe-panel__adopt-sources';
        for (const source of adoptOffer.conflict.sources) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = source;
          button.setAttribute('data-moekoe-adopt-source', source);
          if (source === adoptSource) button.setAttribute('aria-pressed', 'true');
          button.addEventListener('click', () => {
            if (!adoptOffer || adoptBusy) return;
            adoptSource = source;
            paintAdopt();
          });
          choice.append(button);
        }
        adoptRows.append(choice);
      }
    } else {
      adoptHint.textContent = '';
      adoptPick = null;
      adoptSource = null;
    }
    adoptConfirm.disabled = !adoptCanConfirm();
    adoptCancel.disabled = !active || adoptBusy;
    // 新状态一律用新字段：既有 data-* 的语义一个都不改。
    box.dataset.adopt = JSON.stringify({
      active,
      key: active ? adoptOffer.key : null,
      count: active ? adoptOffer.count : null,
      tooMany: active ? adoptOffer.tooMany : null,
      conflict: active ? adoptOffer.conflict : null,
      pick: adoptPick,
      source: adoptSource,
      canConfirm: adoptCanConfirm(),
      names: Array.isArray(view?.lists) ? view.lists.map(list => list.name) : [],
      counts: Array.isArray(view?.lists) ? view.lists.map(list => list.count) : []
    });
  }

  function openAdopt(offer) {
    if (!offer || isVoided(offer.key)) { adoptOffer = null; paintAdopt(); return; }
    const same = adoptOffer && adoptOffer.key === offer.key;
    adoptOffer = offer;
    if (!same) {
      adoptPick = null;
      adoptSource = null;
      if (offer.playlist && box.dataset.collapsed === 'true') setCollapsed(false);
    }
    paintAdopt();
  }

  // 取消 = 什么都不写：先记下「这次替换已经问过了」（同一次替换不再反复弹），再收起选取器。
  function closeAdopt(dismiss) {
    if (!adoptOffer || (adoptOffer.playlist && adoptBusy)) return;
    const offer = adoptOffer;
    // #21：作废标记按 queueKey 记，且**不依赖 adoptOffer 是否为空**。Esc 一落 adoptOffer 就没了，
    // 而取消真正在会话层/adaptor 落地还要等一轮 attach/settled 往返；这段缝里，先前发起的那次观测
    // 应答会带着同一份 offer 回来，旧代码看到「当前没有 offer」就照开，之后 queueTick 又因为
    // `if (adoptOffer) return` 一路短路，弹窗再也关不掉（真机 >30s，还得再按一次 Esc）。
    if (typeof offer.key === 'string' && offer.key !== '') voidedKeys.add(offer.key);
    adoptOffer = null;
    adoptPick = null;
    adoptSource = null;
    adoptProblem = '';
    adoptNotice = '已取消同步';
    paintAdopt();
    // 立刻在面板上给出结果：提示由 paint() 统一书写，收起之后紧接着的命令排队不该让
    // 「已取消同步」迟到一拍才出现（用户按了 Esc，就该当场看到反馈）。
    if (view) paint();
    if (dismiss) void command(async () => {
      const result = await ui.dismissQueue(offer.key);
      adoptNotice = result.ok === true ? '已取消同步' : '取消失败：' + String(result.error ?? '未知原因');
      return result;
    // #24（7o）：这条命令自己就在写「已取消同步」，不许被成功路径的清空抹掉（#21 的即时反馈）。
    }, { keepAdopt: true });
  }

  const confirmAdopt = () => {
    if (!adoptCanConfirm()) return;
    const offer = adoptOffer;
    const index = adoptPick;
    const options = offer.conflict && adoptSource ? { sources: { [offer.conflict.hash]: adoptSource } } : {};
    adoptBusy = true;
    paintAdopt();
    void command(async () => {
      const result = await ui.adoptQueue(index, offer.lease, offer.key, options);
      adoptBusy = false;
      if (result.ok === true && result.outcome && (result.outcome.status === 'adopted' || result.outcome.status === 'empty')) {
        const picked = Array.isArray(result.lists) ? result.lists.find(list => list.index === index) : null;
        adoptNotice = '已同步到「' + String(picked ? picked.name : '列表 ' + (index + 1)) + '」' + (offer.playlist ? '并开始播放' : '');
        adoptProblem = '';
        adoptOffer = null;
        adoptPick = null;
        adoptSource = null;
      } else if (result.ok !== true) {
        // #17：这次同步被拒（队列在弹窗与确认之间变了、或账号切了）。保护逻辑照旧拒绝，
        // 但要①说清一句话，②按现状重读一次（五个列表数字与「用这 N 首」的 N 都可能是旧的），
        // ③弹窗留在原地，让用户按新数字重新选。
        adoptProblem = readable(result);
        adoptNotice = adoptProblem;
        const seen = await ui.queueOffer();
        if (seen.ok === true) {
          view = seen;
          openAdopt(seen.offer);
        }
        if (view) paint();
      }
      paintAdopt();
      return result;
    // #24（7o）：这条命令刚写下「已同步到某列表」或「被拒的原因」，两者都要活到下一次
    // 成功命令为止 —— 不许在同一条命令里被清掉（被拒的那句尤其要留着让用户读）。
    }, { keepAdopt: true });
  };
  adoptConfirm.addEventListener('click', confirmAdopt);
  adoptCancel.addEventListener('click', () => closeAdopt(true));

  // 观察 DOM 变化时顺手看一眼宿主队列有没有被整份换掉（原生「播放全部」就是这种）。
  // 同一时刻只允许一次观测在飞：既避免并发下把同一份队列问两遍，也避免观测自己触发的
  // 重画又把观测叫起来。已经有待办在问用户时直接返回——同一次替换不重复弹。
  // 但「忙」不等于「可以丢事件」：一次观测在飞的时候宿主又换了一份队列，那次 DOM 变化本身
  // 就是要问的新事件。丢了它，等在飞的应答回来时带的是换队列之前的那一份（会被作废标记正确拒收），
  // 之后就没有任何东西再去问，选取器一直不弹，直到用户碰巧又触发一次 DOM 变化（#21 的真机现场）。
  // 所以忙的时候只记一个待办，这一轮走完立刻补一次。
  let queueTickBusy = false;
  let queueTickPending = false;
  // #33（7x）：宿主自己换歌（它的「下一首」快捷键、它自己的队列）不经过面板任何入口 ——
  // queueTick 以前只问「队列是不是被整份换掉」，`view.currentSong` 于是永远停在打开/刷新/
  // 自己点歌的那一刻，用户必须先点一次「刷新」才看得见高亮跟过去。
  // 这里用**同一轮 queueOffer 已经拿回来的那份快照**（能力层本来就在里面回 current，
  // 见 capability-main.js:469 → current(host) → unref(host.player.currentSong)），
  // 同一个快照驱动高亮和滚动。在线歌曲缺资料时按需补齐播放栏。
  // 身份按 source + ':' + id 认（identityOf），不是 hash：同一首歌在宿主里可能有两个 hash
  // （FileHash / HQFileHash，见 ticket-7k-real-client-round.md 的对表陷阱）。
  const followHostSong = seen => {
    if (!view || view.ok !== true) return false;
    // 命令在飞：这一轮的重画由命令自己说了算，旧快照不许抢（会与 #23 刚标好的高亮打架）。
    if (commandDepth > 0) return false;
    // 换账号：上一个账号的歌名一首都不许留到新账号的面板上。
    const next = seen.accountId === view.accountId && seen.currentSong ? seen.currentSong : null;
    const before = identityOf(view.currentSong);
    const after = identityOf(next);
    // 没变就一个字节都不动：paint() 会重建歌曲列表，
    // 而这一轮跟着宿主的 DOM 变化跑，一秒能来好几次。
    if (before === after) return false;
    // 当前曲变空（宿主停止播放）时同样是「变了」：清掉标记，不留上一首的名字。
    view = { ...view, currentSong: next ? describeItem(next) : null };
    paint(true);
    publishView();
    return true;
  };
  function followHostMetadata(seen) {
    const song = seen.accountId === view.accountId ? seen.currentSong : null;
    const key = metadataKey(seen.accountId, song);
    if (key === lastMetadataTrack) return;
    lastMetadataTrack = key;
    const missing = seen.currentMetadataMissing;
    if (song?.source === 'online' && (missing?.author || missing?.img)) {
      const lease = ui.lease();
      const retry = async () => {
        await delay(350);
        if (closed || lastMetadataTrack !== key) return false;
        // DOM observation can lag a native track change. Read the live song
        // before issuing the retry rather than relying on the last rendered row.
        const snapshot = await capability('snapshot').catch(() => null);
        return !closed && snapshot?.ok === true && snapshot.accountId === lease?.id &&
          snapshot.current?.source === song.source && snapshot.current.hash === song.hash &&
          Boolean(snapshot.currentMetadataMissing?.author || snapshot.currentMetadataMissing?.img);
      };
      void applyLateCover(ui.currentListCover(song, missing.author, retry), song, lease, true).catch(() => {});
    }
  }
  const queueTick = async () => {
    if (restoring || !ui || !connected() || (!view && !mounted)) return;
    // 已经在问用户了，不再重复问。只有「还活着的」待办才拦得住观测：
    // 作废的那份留在 adoptOffer 上也绝不能把它永久短路（#21）。
    // #36：浮层开着也要继续观测。宿主「播放全部」是分批入队的（真机 332→60→94），
    // 停在屏幕上的 N 一旦过期就是在请用户确认一个不存在的队列，所以每轮观测都要把
    // 新快照交给 openAdopt：key 变了就重建候选、就地重画，浮层保持开着（不打断用户）。
    if (queueTickBusy) { queueTickPending = true; return; }
    queueTickBusy = true;
    // 观测发起时记下代次：应答回来时若已经开过新命令，它读到的就是「命令之前的世界」。
    const epoch = commandEpoch;
    try {
      const active = ui;
      const idle = () => !closed && !invalid && !restoring && active === ui && epoch === commandEpoch && commandDepth === 0;
      const seen = await active.queueOffer(idle);
      if (closed || invalid || restoring || active !== ui) return;
      if (seen.kind === 'signed-out' && view) { switchPanel(seen); return; }
      if (!seen.ok || seen.accountId !== ui.accountId()) return;
      if (seen.accountId !== view?.accountId) { switchPanel(seen); return; }
      if (idle() && (seen.save !== view.save || seen.lists[seen.current]?.record !== view.lists[seen.current]?.record)) {
        view = { ...view, lists: seen.lists, save: seen.save, pending: seen.pending };
        paint();
        publishView();
      }
      // 只采信「发起之后一条命令都没开始过」的观测（命令在飞同样跳过）。
      if (epoch === commandEpoch && commandDepth === 0) {
        followHostSong(seen);
        followHostMetadata(seen);
      }
      if (adoptBusy && adoptOffer?.playlist) return;
      if (seen.offer) {
        // 新的一次整体替换：上一轮留下的「被拒说明 / 取消回执」都不该跟着弹出来（#24 验收 4）。
        // 作废的那一份（#21）不算新事件：它的应答迟到落地时，面板上那句「已取消同步」必须留着。
        if (!isVoided(seen.offer.key)) { adoptProblem = ''; adoptNotice = ''; }
        openAdopt(seen.offer);
      } else if (adoptOffer && !isVoided(adoptOffer.key)) {
        // #36：队列已经不再是一份待确认的替换（例如用户刚同意、或宿主换了回来），
        // 那就不能再让旧数字留在屏幕上——浮层必须跟着消失。
        adoptOffer = null;
        adoptPick = null;
        adoptSource = null;
        paintAdopt();
      }
    } catch {
      // 观测失败不打扰用户：下一次 DOM 变化还会再试。
    } finally {
      queueTickBusy = false;
      // 补跑一次在飞期间被记下的观测。只补一次：这一轮里再来的变化会重新置位。
      if (queueTickPending && !closed) {
        queueTickPending = false;
        void queueTick();
      }
    }
  };

  // ---- 在线右键菜单：文档里出现宿主的 .context-menu 时，往里加一项「添加到播放列表」----
  // 载荷（hash/name）只在 MAIN 读得到，本层经能力层的 context 动作取回；列表名来自本层自己的会话，
  // 所以 MAIN 拿不到列表名，也替面板写不了列表。租约在注入那一刻抓，点击时过期就拒绝（规格 9）。
  //
  // #41：身份不再放在模块级变量里让回调去读。每次注入都把「这一项是给哪首歌的」和租约一起绑成
  // bound 交给菜单模块，回调收到的就是当初右键的那一首 —— 两次右键交叠时也不会串成上一首。
  const menu = typeof api.createOnlineMenu === 'function' ? api.createOnlineMenu({
    document,
    onPick: (index, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, undefined), { addTo: { index, hash: bound.hash } }),
    onDecide: (index, choice, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, choice), { addTo: { index, hash: bound.hash } })
  }) : null;
  let menuRoot = null;
  // 上一次问到的上下文：用来说明「菜单上这一项是谁」。仅用于取证与日志，不参与点击时的身份判断。
  let menuContext = null;
  let menuMissing = false;
  // 最近一次 context 询问的原始应答（取证用）。真机上报「有些行始终没有插件项」时，
  // 光看「没拿到」无法判断是包装没被调用、还是载荷里没有可用身份——这里把能力层的返回原样记下来。
  let menuProbe = null;
  // 上一次注入时 MAIN 报告的「宿主右键调用次数」。用它挡住一种地雷：这一次右键根本没经过
  // 我们的包装时，MAIN 手里留的还是上一行那首歌的身份；只要拿它去注入，用户点下去就写错歌。
  let menuInvocations = 0;

  const contextProbe = (answer, asked) => {
    const seen = answer && typeof answer === 'object' ? answer : {};
    const capture = seen.capture && typeof seen.capture === 'object' ? seen.capture : null;
    return {
      asked,
      ok: seen.ok === true,
      error: typeof seen.error === 'string' ? seen.error : null,
      context: seen.context && seen.context.hash
        ? { hash: String(seen.context.hash).slice(0, 64), name: String(seen.context.name ?? '').slice(0, 200) }
        : null,
      invocations: typeof seen.invocations === 'number' ? seen.invocations : null,
      capture: capture
        ? {
          calls: typeof capture.calls === 'number' ? capture.calls : null,
          rejected: typeof capture.rejected === 'number' ? capture.rejected : null,
          reason: typeof capture.reason === 'string' ? capture.reason.slice(0, 40) : '',
          keys: typeof capture.keys === 'string' ? capture.keys.slice(0, 200) : ''
        }
        : null
    };
  };

  const reportMenu = () => {
    if (!menu) return;
    const entries = [...document.querySelectorAll('[data-moekoe-list]')].map(node => ({ index: Number(node.getAttribute('data-moekoe-list')), name: node.textContent }));
    box.dataset.menu = JSON.stringify({
      active: menu.active(), root: Boolean(menuRoot && menuRoot.isConnected),
      names: entries.map(entry => entry.name), entries, context: menu.context(),
      // #41：拿不到上下文时把事实写出来（第一次右键没有插件项的真机取证）。
      contextMissing: menuMissing, seen: menuContext, probe: menuProbe
    });
  };

  // 拿不到身份时，必须把菜单上属于我们的东西和记着的身份一起撤掉。只置一个「拿不到」的标记、
  // 却留着上一行的身份，等于给将来任何一次重试留下一颗地雷：一旦补上插件项，用户点下去写的就是上一首。
  const abandonMenu = () => {
    menuMissing = true;
    menuContext = null;
    menuRoot = null;
    menu.hide();
    reportMenu();
  };

  // 一次右键里宿主的菜单节点刚出现、而 MAIN 的上下文还没被包装捕获到，是正常的时序差
  // （#41 真机现场：第一次右键没有插件项）。这里短重试两次，而不是一次拿不到就静默放弃。
  // 重试用的等待自己拿一个定时器句柄：面板启动轮询也用 delay()，共用同一个会让 pagehide 清错对象。
  const CONTEXT_RETRY_MS = 120;
  const CONTEXT_RETRIES = 2;
  let menuRetryTimer = null;
  const menuDelay = ms => new Promise(resolve => { menuRetryTimer = setTimeout(resolve, ms); });
  let menuTickBusy = false;
  const menuTick = async () => {
    if (menuTickBusy) return;
    if (!menu || closed || !view || view.ok !== true) return;
    const root = document.querySelector('.context-menu');
    if (!root) { if (menu.active()) { menu.hide(); menuRoot = null; menuContext = null; reportMenu(); } return; }
    // #41 返工（真机）：我们插进去的那一项本身也是一次 childList 变化，观察器会为它再响一次。
    // 这一拍不是新的右键：同一个菜单节点、我们的项还在，就只刷新取证——既不重新注入，
    // 也不能走「身份过期」那条路。否则插件项会在出现约 1s 后把自己删掉（真机实测）。
    // 注意判据必须看**节点还在不在**：宿主复用同一个 .context-menu 换行时会把我们的项冲掉，
    // 那时节点不在，仍然要往下问身份，不能拿同一份旧身份继续挂着。
    if (menuRoot === root && menu.active() && root.querySelector('[data-moekoe-online-menu]')) { reportMenu(); return; }
    menuTickBusy = true;
    try {
      let answer = null;
      let probe = null;
      for (let attempt = 0; attempt <= CONTEXT_RETRIES; attempt += 1) {
        const asked = await capability('context');
        probe = contextProbe(asked, attempt + 1);
        if (asked && asked.ok === true && asked.context && asked.context.hash) { answer = asked; break; }
        answer = null;
        if (attempt < CONTEXT_RETRIES) await menuDelay(CONTEXT_RETRY_MS);
        // 等的这段时间里用户可能已经关掉了菜单：那就不再为它忙了。
        if (closed) return;
      }
      // 无论后面怎么处理，先把这一次问到的原样落到取证里：真机上查「为什么这一行没有项」全靠它。
      menuProbe = probe;
      // 菜单不是从歌曲行开出来的（或始终没捕获到上下文）时什么都不加：宁可不出现，也不猜身份。
      // 这里连身份面板一起清空——留着上一行的 hash 比没有更糟。
      if (!answer) { abandonMenu(); return; }
      // 宿主在这段时间里可能已经换了一个菜单节点（关掉又打开、或换了一行重画）：
      // 迟到的应答只能作废，绝不能挂到此刻屏幕上的那个菜单上。
      if (document.querySelector('.context-menu') !== root) return;
      // 这一次右键有没有经过我们的包装？包装的调用计数没有涨，说明 MAIN 手里这个身份
      // 是上一次右键留下的——拿它注入就是把上一首歌写进列表。宁可没有项。
      const invocations = typeof answer.invocations === 'number' ? answer.invocations : null;
      if (invocations !== null && invocations <= menuInvocations) { abandonMenu(); return; }
      menuMissing = false;
      menuContext = { hash: answer.context.hash, name: answer.context.name };
      menuRoot = root;
      if (invocations !== null) menuInvocations = invocations;
      // 上下文与租约一起交给菜单模块，成为这一项自己的身份（#41）。
      menu.show(root, view.lists, { hash: answer.context.hash, name: answer.context.name, lease: ui.lease() });
      reportMenu();
    } catch (error) {
      // 真实错误不该静默：写进面板输出，测试与用户都看得到，而不是让菜单悄悄少一项。
      output.textContent = '菜单操作失败：' + reasonOf(error);
    } finally {
      menuTickBusy = false;
    }
  };

  // 没有 MutationObserver 的环境（Node 里的假 DOM）照样能跑面板，只是没有在线菜单这一项。
  //
  // #32（7v）用户决定（2026-11-17）：观测前加 300ms 去抖。宿主重画一次列表会连着丢出成串的
  // DOM 变化；原先每一条都立刻走一趟能力往返（每次还要读一遍整包脚本），等于让宿主替我们白忙，
  // 用户也看不到任何对应结果（审计表第 4 行）。去抖只改**触发端**：窗口内的多条变化合并成一次观测。
  // 在飞/待办那一层（queueTick 的 busy/pending）不替代去抖——它只在有观测正在执行时才起作用，
  // 空转时的连发仍会一条一条打出去；两层都留着，各管一段。
  const MUTATION_DEBOUNCE_MS = 300;
  const MUTATION_MAX_WAIT_MS = 1000;
  let mutationTimer = null;
  let mutationDeadline = null;
  const clearMutationTimers = () => {
    if (mutationTimer !== null) clearTimeout(mutationTimer);
    if (mutationDeadline !== null) clearTimeout(mutationDeadline);
    mutationTimer = null;
    mutationDeadline = null;
  };
  const observeChanges = () => {
    clearMutationTimers();
    if (closed) return;
    void menuTick().catch(() => {});
    void queueTick().catch(() => {});
  };
  const mutate = () => {
    if (closed) return;
    if (mutationTimer !== null) clearTimeout(mutationTimer);
    mutationTimer = setTimeout(observeChanges, MUTATION_DEBOUNCE_MS);
    // Continuous unrelated updates must not keep postponing track detection.
    if (mutationDeadline === null) mutationDeadline = setTimeout(observeChanges, MUTATION_MAX_WAIT_MS);
  };
  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver(mutate)
    : { observe() {}, disconnect() {} };

  // 未登录就启用插件时，列表功能不启用：不建列表、不显示面板、不接管任何播放入口。
  // 登录是宿主自己的事，隔离世界订阅不到页面 Store，只能轮询只读快照来发现「已经登录了」。
  // 真实客户端登录后多半会重载页面（新页面会重新注入），轮询只是兜底路径；这一点标注为待验证。
  const POLL_MS = 1000;
  let restoring = false;
  const backups = document.createElement('div');
  backups.className = 'moekoe-panel__backups';
  const backupRequest = async message => {
    const result = await worker(message);
    if (!result?.ok) throw new Error(result?.error || '存储不可用');
    return result;
  };
  async function checkOwner(id) {
    const state = await capability('snapshot');
    if (closed || (!state.ok && state.kind !== 'read-only') || state.accountId !== id) {
      throw new Error('账号已变化，请刷新后重试');
    }
    return state;
  }
  async function exportLists(id) {
    if (commandDepth || restoring) throw new Error('正在处理列表操作，请稍后导出');
    await checkOwner(id);
    await ui.ensureSaved();
    const { backup } = await backupRequest({ action: 'export', accountId: id });
    await checkOwner(id);
    if (commandDepth || restoring) throw new Error('列表正在变更，请重试');
    await ui.ensureSaved();
    const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
    const filename = 'MoeKoe-' + Date.now() + '.json';
    // Some hosts expose a native file picker; ordinary browser downloads do
    // not report whether their Save As dialog was cancelled.
    if (typeof window.showSaveFilePicker === 'function') {
      let handle;
      try { handle = await window.showSaveFilePicker({ suggestedName: filename }); }
      catch (error) {
        if (error.name === 'AbortError') { output.textContent = '已取消导出，可重新导出。'; return; }
        if (!['SecurityError','NotSupportedError'].includes(error.name)) throw error;
      }
      if (handle) {
        await checkOwner(id);
        const stream = await handle.createWritable();
        try { await stream.write(blob); await stream.close(); }
        catch (error) { await stream.abort().catch(() => {}); throw error; }
        output.textContent = '列表已保存。备份含账号编号和歌曲信息。';
        return;
      }
    }
    const link = document.createElement('a');
    link.download = filename;
    link.href = URL.createObjectURL(blob);
    try { link.click(); } finally { setTimeout(() => URL.revokeObjectURL(link.href), 60000); }
    output.textContent = '已打开保存请求，请确认文件已保存。取消后可重新导出。';
  }
  async function restoreLists(accountId, backup) {
    if (restoring || commandDepth || adoptOffer || view?.save || view?.pending) throw new Error('请先处理列表变更或保存错误');
    const before = await backupRequest({ action: 'export', accountId });
    if (backup?.accountId !== accountId || backup.format !== 'moekoe-lists/1' ||
        !Array.isArray(backup.account?.lists) || backup.account.lists.length !== 5) throw new Error('备份格式无效或不属于当前账号');
    const counts = backup.account.lists.map(list => list.items.length).join(' / ');
    if (!window.confirm('将覆盖当前账号的五个列表和播放记录。各列表曲数为 ' + counts + '。确认恢复？')) return;
    if (!(await checkOwner(accountId)).ok || view?.accountId !== accountId || commandDepth || adoptOffer || restoring) {
      throw new Error('当前无法恢复，请稍后重试');
    }
    restoring = true;
    try {
      await backupRequest({ action: 'restore', accountId, generation: before.generation, expected: before.backup.account, backup });
      resetPanel();
      await ui.close();
      await start();
      if (view?.accountId === accountId) output.textContent = '已恢复五个列表，原列表可通过「恢复上次」找回。';
    } finally { restoring = false; }
  }
  function showBackups(id, readOnly) {
    backups.replaceChildren();
    function add(label, run) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', event => {
        if (!event.isTrusted || restoring || !connected()) return;
        void run().catch(error => { output.textContent = error.message; });
      });
      backups.append(button);
    }
    add('导出列表', () => exportLists(id));
    if (!readOnly) {
      add('导入备份', async () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.addEventListener('change', async () => {
          try {
            const file = input.files[0];
            if (!file) return;
            if (file.size > 16 * 1024 * 1024) throw new Error('备份文件过大');
            await restoreLists(id, JSON.parse(await file.text()));
          } catch (error) { output.textContent = error instanceof SyntaxError ? '无法读取 JSON 备份' : error.message; }
        }, { once: true });
        input.click();
      });
      add('恢复上次', async () => restoreLists(id, (await backupRequest({ action: 'previous', accountId: id })).backup));
    }
    if (!backups.parentNode) box.append(backups);
  }

  // Never run the normal open/import path with a fabricated empty queue.
  async function readOnlyPanel() {
    const state = await capability('snapshot');
    if (state.kind !== 'read-only' || !/^[1-9]\d*$/.test(state.accountId)) throw new Error('请刷新页面重新检查播放器');
    const id = state.accountId;
    const { backup } = await backupRequest({ action: 'export', accountId: id });
    await checkOwner(id);
    box.dataset.failed = 'read-only';
    hint.textContent = state.error;
    for (const control of [nameInput, renameButton, refreshButton]) control.disabled = true;
    const show = list => songs.replaceChildren(...list.items.map(item => {
      const line = document.createElement('div');
      line.textContent = item.name;
      return line;
    }));
    rows.replaceChildren(...backup.account.lists.map(list => {
      const button = document.createElement('button');
      button.textContent = list.name + ' (' + list.items.length + ')';
      button.addEventListener('click', () => show(list));
      return button;
    }));
    show(backup.account.lists[backup.account.browsing]);
    showBackups(id, true);
    mount();
    while (!closed) {
      await delay(POLL_MS);
      try {
        if ((await checkOwner(id)).kind === 'read-only') continue;
      } catch { /* clear the old account immediately on a failed check */ }
      rows.replaceChildren();
      songs.replaceChildren();
      backups.replaceChildren();
      hint.textContent = '账号或播放器状态已变化，请刷新页面。';
      return;
    }
  }
  const start = async () => {
    ui = api.createLists({ capability, worker, confirmStarted });
    let opened = await ui.open();
    // PlayerControl may mount after document_idle. Do not stay in fallback
    // mode just because the first snapshot arrived before the component.
    for (let attempt = 0; !closed && opened.kind === 'read-only' && attempt < 3; attempt++) {
      await delay(350);
      if (!closed) opened = await ui.open();
    }
    while (opened.ok !== true && !closed) {
      // 只有「还没登录」值得等。存储读不出来（数据损坏、版本未知）是永久失败：
      // 继续轮询既不会好，也会让用户以为「列表是空的」——必须停下来并说明原因（验收 11）。
      if (opened.kind === 'read-only') return readOnlyPanel();
      if (opened.kind !== 'signed-out') {
        delete box.dataset.waiting;
        box.dataset.failed = typeof opened.kind === 'string' ? opened.kind : 'unavailable';
        box.dataset.ready = JSON.stringify(opened);
        mount();
        output.textContent = '列表读取失败：' + reasonOf(opened.error);
        return;
      }
      box.dataset.waiting = JSON.stringify(opened);
      await delay(POLL_MS);
      if (closed) return;
      opened = await ui.open();
    }
    if (closed) return;
    delete box.dataset.waiting;
    view = opened;
    showBackups(opened.accountId, false);
    // Worker 的实例令牌只在内存里：故意放出来，好让隔离场景看得出「Worker 被回收过、列表照样还在」。
    // Worker 对每个动作都要求合法账号标识，所以探活也要带上当前账号。
    const answer = await probe();
    mount();
    paint(true);
    paintAdopt();
    observer.observe(document.body, { childList: true, subtree: true });
    // 刚接管时先看一眼：宿主可能在本层起来之前就已经把队列换掉了。
    void queueTick().catch(() => {});
    box.dataset.ready = JSON.stringify({ accountId: opened.accountId, instance: answer?.instance ?? null, lists: opened.lists, imported: opened.imported });
  };

  const healthTimer = typeof window.setInterval === 'function' ? window.setInterval(() => {
    if (!connected()) window.clearInterval(healthTimer);
  }, 1500) : null;

  void start().catch(error => {
    box.dataset.ready = JSON.stringify({ ok: false, error: String(error && error.message || error) });
    // 启动阶段整个没起来时面板还没挂上，用户看到的是「什么都没出现」；
    // 先把面板挂出来，再在结果行说一句人话（dataset.ready 的形状不变）。
    mount();
    output.textContent = '列表读取失败：' + reasonOf(error);
  });

  window.addEventListener('pagehide', async () => {
    closed = true;
    if (healthTimer !== null) window.clearInterval(healthTimer);
    bindDocumentKeys(false);
    if (timer) clearTimeout(timer);
    clearMutationTimers();
    // 菜单上下文的重试等待也要停：页面都要走了，再醒来只会往一个已卸载的菜单上挂东西。
    if (menuRetryTimer) clearTimeout(menuRetryTimer);
    window.removeEventListener('message', receive);
    observer.disconnect();
    menu?.hide();
    menuRoot = null;
    menuContext = null;
    for (const entry of pending.values()) {
      clearTimeout(entry.timeout);
      entry.reject(new Error('页面已关闭'));
    }
    pending.clear();
    try { await ui?.close(); } catch { /* 卸载清理失败不影响页面 */ }
    box.remove();
    // 让出注入标记：同一页面若在 back/forward 缓存里被重新激活，新注入要能重新接管。
    try { delete globalThis[PANEL_MARK]; } catch { globalThis[PANEL_MARK] = false; }
  }, { once: true });
})();
