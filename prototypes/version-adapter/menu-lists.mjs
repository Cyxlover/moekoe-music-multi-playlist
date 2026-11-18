// 在线歌曲右键菜单里的「添加到播放列表」子菜单。只做 DOM：拿宿主已经渲染出来的 .context-menu，
// 在它的 <ul> 末尾加一项，右侧展开 5 个列表名。
//
// 为什么是 DOM 而不是改组件：宿主唯一的在线右键入口是 ContextMenu 组件 exposed 的 openContextMenu
// （源码核对见 docs/validation/ticket-4-online-menu-and-lists.md），组件模板里没有插槽，
// 而隔离世界与页面共享同一份 DOM。往真实菜单节点里加子节点，既不动宿主组件状态，也不必重写样式。
// 子项从宿主自己的「添加到歌单」项克隆结构，所以图标、间距、明暗主题都跟宿主一致。
export const ITEM_ATTR = 'data-moekoe-online-menu';
export const ENTRY_ATTR = 'data-moekoe-list';
export const HINT_ATTR = 'data-moekoe-menu-hint';
export const CONFLICT_ATTR = 'data-moekoe-menu-conflict';
export const ITEM_LABEL = '添加到播放列表';

// 宿主自己那两项的文案（i18n `tian-jia-ge-dan` / `qing-xian-deng-lu`）：只用来挑一个可克隆的模板，
// 不参与任何身份判断。找不到就退回菜单里的第一项。
const HOST_LABELS = /添加到歌单|请先登录/;
const SCOPE_PREFIX = 'data-v-';

function scopeAttributes(node) {
  if (!node || typeof node.attributes !== 'object') return [];
  return [...node.attributes].filter(attr => attr.name.startsWith(SCOPE_PREFIX)).map(attr => [attr.name, attr.value]);
}

function copyScope(target, source) {
  for (const [name, value] of scopeAttributes(source)) target.setAttribute(name, value);
  return target;
}

function stripText(node) {
  for (const child of [...node.childNodes]) if (child.nodeType === 3) child.remove();
}

// 克隆宿主项、换掉文案、去掉可能带上来的子菜单：保留图标与箭头，视觉一致由宿主样式表负责。
export function buildItem(document, root, lists) {
  const candidates = [...root.querySelectorAll('ul > li')];
  const template = candidates.find(item => HOST_LABELS.test(item.textContent || '')) ?? candidates[0] ?? null;
  const item = template ? template.cloneNode(true) : document.createElement('li');
  syncAttributes(document, item, root, candidates);
  for (const nested of [...item.querySelectorAll('ul')]) nested.remove();
  // 文案要放回原来文字所在的位置（图标之后、箭头之前），所以先记下「文字后面那个节点」当参照，
  // 再清掉文字节点。不能在清完之后拿被清掉的那个节点当参照——它已不是子节点，真实 DOM 会抛
  // NotFoundError（先在 Electron 场景里踩到，随后把假 DOM 也改成照抛，避免同类错误再溜过去）。
  const at = [...item.childNodes].findIndex(child => child.nodeType === 3);
  const anchor = at >= 0 ? item.childNodes[at + 1] ?? null : null;
  stripText(item);
  const label = document.createTextNode(ITEM_LABEL);
  if (anchor) item.insertBefore(label, anchor); else item.append(label);
  item.setAttribute(ITEM_ATTR, '');
  item.setAttribute('tabindex', '0');
  return item;
}

// 注入节点必须带宿主的 scoped 属性：`.context-menu li[data-v-…]` 的悬停与内边距规则靠它命中，
// 暗色规则 `html.dark .context-menu ul` 也只在菜单内部生效。属性从真实节点上原样抄，不写死作用域名。
function syncAttributes(document, item, root, candidates) {
  const source = candidates.find(node => scopeAttributes(node).length > 0) ?? root;
  copyScope(item, source);
  return item;
}

// ---- 子菜单的纵向落点（票 #34）----
// 宿主样式表只给子菜单做了横向翻转：`.context-menu.submenu-left .submenu{left:auto;right:100%}`，
// 纵向一个兜底都没有（`.submenu` 是 `position:absolute; top:0; left:100%`）。宿主自己的子菜单挂在
// 第一项「添加到歌单」上，很少靠到底边；我们的挂在最后一项，右键靠近底边的歌时必然整块漏到视口外，
// 用户点不到。宿主没有子菜单定位 API，所以这件事只能在我们注入的节点上做：内联样式天然优先于类选择器，
// 不用 !important，也不改宿主 CSS 与 DOM 结构。横向仍然交给宿主的 .submenu-left，这里只碰纵向。
const EDGE = 8; // 离视口上下沿留的余量

// ---- 「在视口里」不等于「点得到」（票 #50）----
// 宿主把 .context-menu 挂在带 will-change:opacity 的祖先里，那个祖先会形成层叠上下文，把菜单的
// z-index:1000 关在里面；播放条（position:fixed、z-index:98、横跨视口底部）在这个子树之外，照样压在
// 菜单上面。于是矩形明明在视口内的插件项 / 子菜单项，elementFromPoint 命中的却是播放条：hover 收不到、
// 点击也落空（真机现场：菜单夹成 707–904、插件项 864–903，插件项中心 883 命中的是播放条）。
// 这里不写死任何宿主类名当边界（宿主改个类名就静默失效），只用命中测试问浏览器「这个点现在归谁」：
// 命中的不是我们自己，就整体上移「被盖住的深度 + EDGE」；挪不动了就收高度，并如实记下哪里没够着。
const FIT_ATTR = 'data-moekoe-fit';
const UNREACHABLE_ATTR = 'data-moekoe-unreachable';
const ATTEMPTS = 3; // 迭代上限：到顶就认账，不许假装调得动

function boxOf(node) {
  const rect = node?.getBoundingClientRect?.();
  if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return null;
  return rect;
}

function centreOf(rect) {
  const x = Number.isFinite(rect.left) && Number.isFinite(rect.right) ? (rect.left + rect.right) / 2 : 0;
  return { x, y: (rect.top + rect.bottom) / 2 };
}

// 这个点现在归谁。返回 null 表示量不出来（没有盒子 / 环境不支持），一律当作「没被盖住」——
// 宁可什么都不做，也不许凭空虚构一个遮挡物。
function hitAt(document, rect) {
  if (typeof document?.elementFromPoint !== 'function') return null;
  const { x, y } = centreOf(rect);
  return document.elementFromPoint(x, y) ?? null;
}

// 命中测试：目标中心点上最上层的是谁。命中的不在我们自己的子树里，就说明这一点被别的层盖住了，
// 返回「被盖住的深度」= 目标底边到遮挡物顶边的那一段。遮挡物量不到就至少挪一个 EDGE（已经知道被
// 盖住了，总得动一下），挪完还不行就交给迭代上限。
function coverDepth(document, rect, subtree) {
  if (!rect) return 0; // 没有盒子（假 DOM / display:none）：不判、不动
  const hit = hitAt(document, rect);
  if (!hit || subtree.contains(hit)) return 0; // 命中的是我们自己（或量不出来）：这一点真的归我们
  const cover = boxOf(hit);
  if (!cover || !Number.isFinite(cover.top)) return EDGE;
  return Math.max(0, Math.ceil(rect.bottom - cover.top)) + EDGE;
}

// 真 DOM 里子项要先滚进子菜单的可见框才算「现在点得到」：被 max-height 切到框外的，elementFromPoint
// 在那个位置取到的不是它。这里按矩形判，不自己实现滚动。
function insideBox(rect, box) {
  if (!rect) return true; // 量不到就不判死
  const slack = 0.5; // 亚像素取整
  return !box || (rect.top >= box.top - slack && rect.bottom <= box.bottom + slack);
}

function reachableIn(document, entry, submenu, subtree) {
  const rect = boxOf(entry);
  if (!rect) return true; // 量不到就不判死
  if (!insideBox(rect, boxOf(submenu))) return false;
  if (!coverDepth(document, rect, subtree)) return true;
  return false;
}

function clearFit(submenu) {
  submenu.style.top = '';
  submenu.style.maxHeight = '';
  submenu.removeAttribute?.(UNREACHABLE_ATTR);
}

// 菜单本体：内联 top 是宿主坐标系里的**绝对**定位值（ContextMenu 的 p() 写 top:<clientY>px），
// 挪动时只把差值加回宿主原本的值，不替宿主决定基准。
function setMenuTop(root, clientTop) {
  const rect = boxOf(root);
  if (!rect) return null;
  const base = Number.parseFloat(root.style.top);
  const origin = Number.isFinite(base) ? base : rect.top;
  root.style.top = origin + (clientTop - rect.top) + 'px';
  return root.style.top;
}

// 子菜单的内联 top 是相对 CSS 锚点（top:0）的**偏移**，只叠加差值。#34 的第一段也是这个语义。
function setSubmenuTop(submenu, clientTop) {
  const rect = boxOf(submenu);
  if (!rect) return null;
  const base = Number.parseFloat(submenu.style.top);
  submenu.style.top = (Number.isFinite(base) ? base : 0) + (clientTop - rect.top) + 'px';
  return submenu.style.top;
}

// view 由调用方给（真浏览器里就是 document.defaultView = 这个页面的 window），不在这里猜全局。
// options.entries / options.document / options.subtree 给了才做命中测试那一半（票 #50）。
function fitInViewport(submenu, view, options = {}) {
  // 每次从零开始量：上一次的偏移会跟着节点留着，不清掉就会越开越往上。
  clearFit(submenu);
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return;
  const rect = boxOf(submenu);
  if (!rect) return;

  const floor = innerHeight - EDGE; // 底边允许到的最下面
  let shift = 0;
  if (rect.bottom > floor) shift = Math.floor(floor - rect.bottom); // 负数：整体上移超出的那部分
  if (shift !== 0) {
    // 上移到装得下底边之后，顶边可能已经跑出上沿（矮窗口 / 子菜单很高）：夹回 8px，
    // 剩下的高度交给 max-height，滚动仍由宿主的 overflow:auto 负责。
    const lifted = rect.top + shift;
    if (lifted < EDGE) shift += Math.ceil(EDGE - lifted);
    const top = rect.top + shift;
    submenu.style.top = shift + 'px';
    if (rect.bottom + shift > floor) submenu.style.maxHeight = Math.max(0, floor - top) + 'px';
  }

  const { document, entries = [], subtree = submenu } = options;
  if (!document || !entries.length) return; // 没有可点项 / 没有命中测试能力：#34 的行为到此为止

  // 第二段（票 #50）：视口里装得下不等于点得到。被别的层盖住的，整体上移「被盖深度 + EDGE」。
  const blocked = () => entries.filter(entry => !reachableIn(document, entry, submenu, subtree));
  let stuck = blocked();
  for (let attempt = 0; attempt < ATTEMPTS && stuck.length; attempt += 1) {
    // 被自己的 max-height 切在可见框外的子项，整体挪多少都没用（框跟着一起动），只能收高度让它可滚。
    if (stuck.some(entry => !insideBox(boxOf(entry), boxOf(submenu)))) break;
    const victim = stuck[0];
    const depth = coverDepth(document, boxOf(victim), subtree);
    if (!depth) break;
    const target = boxOf(submenu).top - depth;
    if (target < EDGE) { setSubmenuTop(submenu, EDGE); stuck = blocked(); break; } // 到顶了，再挪就出上沿
    setSubmenuTop(submenu, target);
    stuck = blocked();
  }
  if (!stuck.length) return; // 全点得到

  // 迭代用完 / 到顶仍不够：把可见高度收到遮挡物顶边之上（能点的先能点），剩下的靠宿主的
  // overflow:auto 滚动 —— 我们不自己实现滚动 —— 并把「第 N 项现在点不到」如实写出来，不许假装成功。
  const box = boxOf(submenu);
  if (!box) return;
  let limit = floor;
  for (const entry of stuck) {
    const hit = hitAt(document, boxOf(entry));
    const cover = hit && !subtree.contains(hit) ? boxOf(hit) : null;
    if (cover && Number.isFinite(cover.top)) limit = Math.min(limit, cover.top);
  }
  const wanted = Math.max(0, Math.floor(limit) - box.top);
  const existing = Number.parseFloat(submenu.style.maxHeight);
  submenu.style.maxHeight = Math.min(Number.isFinite(existing) ? existing : wanted, wanted) + 'px';
  const still = blocked();
  if (still.length) submenu.setAttribute(UNREACHABLE_ATTR, still.map(entry => entries.indexOf(entry)).join(','));
}

// ---- 宿主菜单本体的纵向落点（票 #44）----
// 上面那段只管我们自己的子菜单。可宿主菜单本体（.context-menu）也有同一个洞：宿主的 ContextMenu.p()
// 只夹它**创建时**的尺寸，我们这一项是之后 append 进 ul 的，宿主不会再夹一次。于是菜单自己整块
// 漏到视口底边外，插件项连 hover 都收不到（真机现场：菜单 [746,943]、插件项 [903,942]、innerHeight 912，
// 插件项中心 922 在视口外 → 没有 mouseenter → 子菜单永远不展开）。
// 这里在追加之后量一次，超出就把菜单整体上移，顶到上沿就改收 max-height；横向一律不碰。
function fitMenu(root, view, item, document) {
  const fit = { savedTop: root.style.top, savedMaxHeight: root.style.maxHeight, top: null, maxHeight: null, cramped: false };
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return fit;
  const floor = innerHeight - EDGE;

  // 第一段（票 #44）：按视口夹。
  const rect = boxOf(root);
  if (rect) {
    let shift = 0;
    if (rect.bottom > floor) shift = Math.floor(floor - rect.bottom); // 负数：整体上移超出的那部分
    if (shift !== 0) {
      // 上移之后顶边会出界，就只能夹回上沿，剩下的高度交给 max-height（滚动仍由宿主自己的 overflow 负责）。
      const lifted = rect.top + shift < EDGE;
      fit.top = setMenuTop(root, lifted ? EDGE : rect.top + shift);
      if (lifted) {
        fit.maxHeight = Math.max(0, floor - EDGE) + 'px';
        root.style.maxHeight = fit.maxHeight;
      }
    }
  }

  // 第二段（票 #50）：在视口里不等于点得到 —— 被别的层压住的照样 hover 不到、点不中。
  // 命中的不是插件项自己就整体上移「被盖深度 + EDGE」，最多 ATTEMPTS 次；到顶就夹回 EDGE 收高度。
  if (document && item) {
    const blocked = () => coverDepth(document, boxOf(item), item);
    for (let attempt = 0; attempt < ATTEMPTS && blocked(); attempt += 1) {
      const target = boxOf(root).top - blocked();
      if (target < EDGE) { // 再往上就把菜单顶出上沿：夹回 EDGE，高度交给 max-height
        fit.top = setMenuTop(root, EDGE);
        if (!fit.maxHeight) {
          fit.maxHeight = Math.max(0, floor - EDGE) + 'px';
          root.style.maxHeight = fit.maxHeight;
        }
        break;
      }
      fit.top = setMenuTop(root, target);
    }
    // 迭代用完还压着 / 到顶也出不来：如实记「空间不足」，不再假装调得动。
    fit.cramped = Boolean(boxOf(item)) && blocked() > 0;
    if (fit.cramped) item.setAttribute?.(FIT_ATTR, 'cramped');
    else item.removeAttribute?.(FIT_ATTR);
  }
  return fit;
}

// 收过高度 / 顶到上沿之后，插件项可能还落在可见区外（它在最后一项，正好是最靠下的那块）。
// 滚到可见用浏览器自己的 scrollIntoView，它会滚最近的可滚动祖先 —— 我们不自己算滚动。
function revealItem(item, view) {
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return;
  const rect = item.getBoundingClientRect?.();
  if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return;
  if (rect.top >= EDGE && rect.bottom <= innerHeight - EDGE) return; // 本来就看得见
  item.scrollIntoView?.({ block: 'nearest' });
}

// 只还原「当前内联值仍是我们写的那一份」的声明：宿主若在两次打开之间自己重新定位过，
// 让路，不许把宿主的新值抹掉（宁可留着我们的旧值也别破坏宿主状态）。
function restoreMenu(root, fit) {
  if (!fit) return;
  if (fit.top != null && root.style.top === fit.top) root.style.top = fit.savedTop;
  if (fit.maxHeight != null && root.style.maxHeight === fit.maxHeight) root.style.maxHeight = fit.savedMaxHeight;
}

export function createOnlineMenu({ document, onPick, onDecide }) {
  let current = null; // { root, item, submenu, hint, lists, context, menuFit }
  // 「这一次注入是给哪首歌的」只认注入时绑在 current 上的那份上下文，不再经调用方的闭包传
  // （#41 的真机现场：右键 A 却加进了上一次右键的 B）。注入按序号排队，晚到的旧应答一律作废。
  let ticket = 0;

  function removeNodes() {
    if (!current) return;
    // 先还宿主的定位，再摘节点：内联样式留在宿主菜单上会跟着它去下一次弹出。
    restoreMenu(current.root, current.menuFit);
    // 可达性标记是我们写在自家节点上的：节点虽然要摘了，但调用方可能还留着引用，别让旧状态留在上面。
    current.item.removeAttribute?.(FIT_ATTR);
    current.submenu.removeAttribute?.(UNREACHABLE_ATTR);
    current.item.remove();
    current.hint?.remove();
    current = null;
  }

  function setHint(text) {
    if (!current) return;
    if (!current.hint) {
      const li = document.createElement('li');
      li.setAttribute(HINT_ATTR, '');
      copyScope(li, current.item);
      li.textContent = text;
      current.hint = li;
      current.submenu.append(li);
    }
    current.hint.textContent = text;
  }

  function clearConflict() {
    if (!current) return;
    for (const node of [...current.submenu.querySelectorAll('[' + CONFLICT_ATTR + ']')]) node.remove();
  }

  // 跨来源同 hash：不静默删也不静默换，把三种选择摆出来让用户点（规格 10）。
  // 三个按钮跟这一项的子菜单项一样，只认注入时绑定的 bound —— 用户点「改用新来源」时，
  // 存进去的必须是当初右键的那一首，而不是此刻 current 指向的那一首。
  function askConflict(index, name, bound, token) {
    const li = document.createElement('li');
    li.setAttribute(CONFLICT_ATTR, '');
    copyScope(li, current.item);
    const question = document.createTextNode('「' + name + '」已用其他来源存在：');
    li.append(question);
    const choices = [['keep', '保留原来源'], ['replace', '改用新来源'], ['cancel', '取消']];
    for (const [choice, label] of choices) {
      const button = document.createElement('button');
      button.setAttribute(CONFLICT_ATTR + '-choice', choice);
      button.textContent = label;
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void decide(index, choice, bound, token);
      });
      li.append(button);
    }
    current.submenu.append(li);
  }

  // 保存/冲突选择都只写 bound 那一首：菜单在等待期间被换掉（用户又右键了另一行）时，
  // 写入目标不受影响。token 只决定「结果提示要不要画」——晚到的旧应答不许覆盖新菜单的提示。
  async function decide(index, choice, bound, token) {
    setHint('正在处理…');
    let outcome;
    try { outcome = await onDecide(index, choice, bound); } catch (error) { outcome = { ok: false, error: String(error?.message ?? error) }; }
    if (token !== ticket) return;
    if (outcome && outcome.ok === false) { setHint('保存失败：' + outcome.error); return; }
    clearConflict();
    const status = outcome?.outcome?.status ?? 'unknown';
    setHint(status === 'replaced' ? '已改用新来源' : status === 'kept' ? '保留原来源，未改动' : status === 'cancelled' ? '已取消，未改动' : '未改动');
  }

  async function pick(index, name, bound, token) {
    clearConflict();
    setHint('正在添加…');
    let outcome;
    try { outcome = await onPick(index, bound); } catch (error) { outcome = { ok: false, error: String(error?.message ?? error) }; }
    if (token !== ticket) return;
    if (outcome && outcome.ok === false) { setHint('添加失败：' + outcome.error); return; }
    const status = outcome?.outcome?.status ?? 'unknown';
    if (status === 'appended') { setHint('已添加到「' + name + '」'); return; }
    if (status === 'duplicate') { setHint('已在「' + name + '」中，未重复添加'); return; }
    if (status === 'conflict') { askConflict(index, name, bound, token); return; }
    setHint('未添加');
  }

  function toggleSubmenu(show) {
    if (!current) return;
    current.submenu.style.display = show ? 'block' : 'none';
    if (show) {
      fitInViewport(current.submenu, document?.defaultView ?? globalThis, {
        document, entries: current.entries, subtree: current.item
      });
    } else clearFit(current.submenu);
  }

  // 菜单方向键不能落到播放器快捷键上：PlayerControl 在 document 上挂了冒泡阶段的 keydown
  // （Space=播放/暂停、ArrowLeft/Right=上一首/下一首，源码见证据文档）。这里在目标节点上
  // 拦截并阻止冒泡，事件就不会到 document。
  function onKeydown(event) {
    const code = event.code || event.key;
    if (code === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); toggleSubmenu(true); return; }
    if (code === 'ArrowLeft' || code === 'Escape') { event.preventDefault(); event.stopPropagation(); toggleSubmenu(false); return; }
    if (code === 'ArrowDown' || code === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); return; }
    if (code === 'Enter' || code === 'Space') {
      event.preventDefault();
      event.stopPropagation();
      if (current?.entries?.length) current.entries[0].focus?.();
      else toggleSubmenu(true);
    }
  }

  function build(root, lists, bound, token) {
    const item = buildItem(document, root, lists);
    const submenu = document.createElement('ul');
    submenu.className = 'submenu';
    submenu.style.display = 'none';
    copyScope(submenu, item);
    const entries = lists.map(list => {
      const entry = document.createElement('li');
      entry.setAttribute(ENTRY_ATTR, String(list.index));
      copyScope(entry, item);
      entry.textContent = list.name;
      entry.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void pick(list.index, list.name, bound, token);
      });
      submenu.append(entry);
      return entry;
    });
    item.append(submenu);
    item.addEventListener('mouseenter', () => { item.focus?.(); toggleSubmenu(true); });
    item.addEventListener('mouseleave', () => toggleSubmenu(false));
    item.addEventListener('keydown', onKeydown);
    return { item, submenu, entries };
  }

  // 同一份上下文（同一首歌的同一个 hash）才算「同一次注入」：宿主换行时可能复用同一个
  // .context-menu 节点，只换里面的文字（#41 的真机现场），这时光看 root 相同会误判成没变。
  const sameContext = (left, right) => Boolean(left && right) && left.hash === right.hash && left.name === right.name;

  return {
    // 注入。同一个菜单节点上重复调用不会加第二项；换了歌就整项重建，绝不会留着上一首的身份。
    show(root, lists, context) {
      const ul = root.querySelector(':scope > ul') ?? root.querySelector('ul');
      if (!ul) return false;
      if (current && current.root === root && current.item.isConnected && sameContext(current.context, context)) {
        current.lists = lists;
        return true;
      }
      removeNodes();
      ticket += 1;
      // bound 是这一项注入时绑定的全部身份（hash/name/租约…），原样浅拷贝一份：
      // 调用方之后改自己的对象，不会改到已经在菜单上的这一项；也不凭空补它没给的字段。
      const bound = { ...(context && typeof context === 'object' ? context : {}) };
      bound.hash = bound.hash ?? '';
      const { item, submenu, entries } = build(root, lists, bound, ticket);
      ul.append(item);
      // 追加之后立刻夹：宿主 p() 早跑完了，只有这个时刻能补上。夹完再确认插件项自己看得见。
      const view = document?.defaultView ?? globalThis;
      const menuFit = fitMenu(root, view, item, document);
      revealItem(item, view);
      current = { root, item, submenu, entries, hint: null, context: bound, lists, menuFit };
      return true;
    },
    hide() { removeNodes(); },
    active() { return Boolean(current && current.item.isConnected); },
    context() { return current?.context ?? null; },
    names() { return (current?.lists ?? []).map(list => list.name); }
  };
}
