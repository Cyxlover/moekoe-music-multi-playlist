import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFLICT_ATTR, ENTRY_ATTR, HINT_ATTR, ITEM_ATTR, ITEM_LABEL, buildItem, createOnlineMenu
} from '../menu-lists.mjs';

// 手写的极简 DOM：menu-lists.mjs 只用到 createElement / createTextNode / setAttribute /
// getAttribute / cloneNode / append / insertBefore / remove / addEventListener /
// querySelector(':scope > ul') / querySelectorAll('ul > li' | 'ul' | '[attr]') 这些。
// 选择器只实现这几种形状，遇到别的直接抛错，免得假 DOM 悄悄「通过」真实浏览器里不成立的行为。
// 真实浏览器 DOM 的覆盖由 Electron 场景 lists-online-menu 负责。
function createDom() {
  const makeText = text => ({ nodeType: 3, textContent: String(text), parent: null, remove() { detach(this); } });

  const detach = node => {
    if (!node.parent) return;
    const at = node.parent.childNodes.indexOf(node);
    if (at >= 0) node.parent.childNodes.splice(at, 1);
    node.parent = null;
  };

  const matches = (node, sel) => {
    if (node.nodeType !== 1) return false;
    if (sel === 'ul' || sel === 'li') return node.tagName === sel.toUpperCase();
    if (sel.startsWith('[')) return node.getAttribute(sel.slice(1, -1)) !== null;
    throw new Error('假 DOM 不支持的选择器：' + sel);
  };

  const descendants = node => {
    const out = [];
    const walk = current => { for (const kid of current.childNodes) { if (kid.nodeType === 1) { out.push(kid); walk(kid); } } };
    walk(node);
    return out;
  };

  // 真 DOM 的 style 是 CSSStyleDeclaration：没设过的属性读出来是空字符串。这里用 Proxy 照做，
  // 否则「从没写过 top」在假 DOM 里是 undefined，会把「关闭时被清空」与「本来就没写」混成一件事。
  const makeStyle = () => new Proxy({}, { get: (bag, key) => (key in bag ? bag[key] : '') });

  // `ul > li` 与浏览器一致：子树里任何一个 ul 的直接 li 子节点都算命中（含嵌套子菜单里的）。
  const select = (node, sel) => {
    if (sel === ':scope > ul') return node.childNodes.filter(kid => matches(kid, 'ul'));
    if (sel === 'ul > li') {
      const uls = [node, ...descendants(node)].filter(kid => matches(kid, 'ul'));
      return uls.flatMap(ul => ul.childNodes.filter(kid => matches(kid, 'li')));
    }
    if (sel === 'ul') return descendants(node).filter(kid => matches(kid, 'ul'));
    return descendants(node).filter(kid => matches(kid, sel));
  };

  function element(tag) {
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      childNodes: [],
      attributes: [],
      style: makeStyle(),
      listeners: {},
      parent: null,
      focused: false,
      get textContent() { return this.childNodes.map(kid => kid.textContent).join(''); },
      set textContent(value) {
        this.childNodes = [];
        if (value !== '' && value != null) { const text = makeText(value); text.parent = this; this.childNodes.push(text); }
      },
      setAttribute(name, value) {
        const found = this.attributes.find(attr => attr.name === name);
        if (found) found.value = String(value); else this.attributes.push({ name, value: String(value) });
      },
      getAttribute(name) {
        const found = this.attributes.find(attr => attr.name === name);
        return found ? found.value : null;
      },
      // 真 DOM 里 `el.className = 'x'` 就是写 class 属性，这里照做，免得模块用 className 时假 DOM 看不出来。
      get className() { return this.getAttribute('class') ?? ''; },
      set className(value) { this.setAttribute('class', value); },
      append(...kids) { for (const kid of kids) { if (kid.parent) detach(kid); kid.parent = this; this.childNodes.push(kid); } },
      insertBefore(kid, before) {
        if (kid.parent) detach(kid);
        kid.parent = this;
        // 真 DOM 的 insertBefore 在参照节点不是自己子节点时抛 NotFoundError。这里照抛：
        // 否则「拿一个已经被移除的节点当参照」这种错误在假 DOM 里会悄悄通过（已在 Electron 场景里踩到）。
        if (before == null) { this.childNodes.push(kid); return; }
        const at = this.childNodes.indexOf(before);
        if (at < 0) throw new Error("NotFoundError: The node before which the new node is to be inserted is not a child of this node.");
        this.childNodes.splice(at, 0, kid);
      },
      remove() { detach(this); },
      cloneNode(deep) {
        const copy = element(this.tagName.toLowerCase());
        for (const attr of this.attributes) copy.attributes.push({ name: attr.name, value: attr.value });
        for (const [name, value] of Object.entries(this.style)) copy.style[name] = value;
        // 真 DOM 的 cloneNode 不复制事件监听：这里也不复制，否则「克隆不会带回宿主行为」就成了假象。
        if (deep) for (const kid of this.childNodes) {
          const clone = kid.nodeType === 3 ? makeText(kid.textContent) : kid.cloneNode(true);
          clone.parent = copy;
          copy.childNodes.push(clone);
        }
        return copy;
      },
      addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); },
      querySelectorAll(sel) { return select(this, sel); },
      querySelector(sel) { return select(this, sel)[0] ?? null; },
      focus() { this.focused = true; },
      get isConnected() { let node = this; while (node.parent) node = node.parent; return node === body; },
      // 冒泡派发：与浏览器一致，事件沿祖先往上走，stopPropagation 之后不再继续。
      dispatch(name, event = {}) {
        const walk = node => {
          for (const fn of node.listeners[name] ?? []) fn(event);
          if (event.stoppedPropagation) return;
          if (node.parent) walk(node.parent);
        };
        walk(this);
        return event;
      }
    };
    return el;
  }

  const body = element('body');
  // 视口：menu-lists.mjs 从 document.defaultView 取 window.innerHeight（真浏览器里就是这个页面的 window），
  // 这里给一个假的，省得为了量视口去改工厂签名。
  const view = { innerHeight: 900 };
  const document = { body, defaultView: view, createElement: tag => element(tag), createTextNode: makeText };
  const mount = node => { node.parent = body; body.childNodes.push(node); return node; };
  return { document, element, mount, view };
}

// 假 DOM 没有排版：元素默认连 getBoundingClientRect 都没有（模块量不到就不许动样式）。
// 要几何的用例用 stubRect 装一块会跟着内联样式动的矩形：位置随 style.top 平移，高度被 style.max-height 压住，
// 与浏览器里这两条声明的作用一致。于是「上移之后底边还在不在视口里」是量出来的，不是把期望值抄一遍。
function stubRect(el, box) {
  el.getBoundingClientRect = () => {
    const shift = Number.parseFloat(el.style.top) || 0;
    const cap = Number.parseFloat(el.style.maxHeight);
    const height = Number.isFinite(cap) ? Math.min(box.height, cap) : box.height;
    const top = box.top + shift;
    return { top, bottom: top + height, height, left: box.left, right: box.right, width: box.width };
  };
  return el;
}

// 直接子项（不用 `ul > li`，因为那条选择器会把嵌套子菜单里的 li 也算进来）。
const directItems = node => node.childNodes.filter(kid => kid.nodeType === 1 && kid.tagName === 'LI');
const FIVE_LISTS = ['通勤', '深夜', '列表 3', '列表 4', '列表 5'].map((name, index) => ({ index, name, count: 0, record: null }));

// 宿主真实菜单的形状（源码核对：a.value 为真时渲染 div.context-menu > ul > li…，
// 「添加到歌单」那一项带 data-v-272840cd 作用域属性并内嵌 ul.submenu）。
function hostMenu(dom) {
  const root = dom.element('div');
  root.setAttribute('class', 'context-menu');
  root.setAttribute('data-v-272840cd', '');
  const ul = dom.element('ul');
  ul.setAttribute('data-v-272840cd', '');

  const playlist = dom.element('li');
  playlist.setAttribute('data-v-272840cd', '');
  // 宿主模板是 li > i.fa-plus + 文案 + i.fa-chevron-right（源码核对见证据文档）：
  // 文案夹在两个图标之间，注入项必须保持这个次序，否则图标会跑到文字后面。
  playlist.append(dom.element('i'), dom.document.createTextNode('添加到歌单'), dom.element('i'));
  const nested = dom.element('ul');
  nested.setAttribute('class', 'submenu');
  const nestedItem = dom.element('li');
  nestedItem.textContent = '宿主自己的歌单';
  nested.append(nestedItem);
  playlist.append(nested);

  const share = dom.element('li');
  share.setAttribute('data-v-272840cd', '');
  share.textContent = '分享';
  const next = dom.element('li');
  next.setAttribute('data-v-272840cd', '');
  next.textContent = '添加到下一首';

  ul.append(playlist, share, next);
  root.append(ul);
  return { root, ul, playlist, share, next };
}

const addedItem = ul => directItems(ul).find(item => item.getAttribute(ITEM_ATTR) !== null);
const hintText = item => item.querySelectorAll('[' + HINT_ATTR + ']').map(node => node.textContent).join('');
const tick = () => new Promise(resolve => setImmediate(resolve));
const click = node => node.dispatch('click', { preventDefault() {}, stopPropagation() {} });

test('the added item sits last in the real menu, copies its scope attribute and lists the five real names', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);

  assert.equal(menu.show(host.root, FIVE_LISTS, { hash: 'X', name: 'X' }), true);

  const top = directItems(host.ul);
  assert.deepEqual(top.slice(0, 3).map(item => item.textContent), ['添加到歌单宿主自己的歌单', '分享', '添加到下一首'], '原菜单项一个不少、顺序不变');
  assert.equal(top.length, 4, '只在末尾加了一项');
  const added = top[3];
  assert.equal(added.getAttribute(ITEM_ATTR), '');
  assert.equal(added.getAttribute('data-v-272840cd'), '', '作用域属性抄自真实节点，明暗主题与宿主一致');
  assert.match(added.textContent, /添加到播放列表/);
  // 文案位置要与宿主一致：图标在前、箭头在后（源码里是 i.fa-plus → 文案 → i.fa-chevron-right）。
  const shape = [...added.childNodes].map(node => node.nodeType === 3 ? node.textContent : node.tagName.toLowerCase());
  assert.deepEqual(shape.slice(0, 3), ['i', ITEM_LABEL, 'i'], '文案仍在两个图标之间');
  assert.equal(added.querySelectorAll('ul').length, 1, '克隆带上来的宿主子菜单已去掉，只剩我们自己的');
  assert.equal(added.querySelectorAll('ul')[0].getAttribute('class'), 'submenu');

  const entries = added.querySelectorAll('[' + ENTRY_ATTR + ']');
  assert.deepEqual(entries.map(entry => entry.textContent), FIVE_LISTS.map(list => list.name));
  assert.deepEqual(entries.map(entry => entry.getAttribute(ENTRY_ATTR)), ['0', '1', '2', '3', '4']);
  assert.equal(entries[0].getAttribute('data-v-272840cd'), '', '子项同样带宿主作用域属性');
});

test('the submenu is closed until the parent is entered and the parent stays put when the pointer moves into it', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  assert.equal(submenu.style.display, 'none', '未悬停时不展开');

  added.dispatch('mouseenter', {});
  assert.equal(submenu.style.display, 'block');
  assert.equal(added.focused, true);

  // 移到子菜单里：子菜单是这一项的后代，所以父项仍在文档里、子菜单仍挂在父项里（DOM containment）。
  const first = added.querySelectorAll('[' + ENTRY_ATTR + ']')[0];
  assert.equal(first.parent, submenu);
  assert.equal(added.isConnected, true);
  assert.equal(added.childNodes.includes(submenu), true);

  added.dispatch('mouseleave', {});
  assert.equal(submenu.style.display, 'none');
});

// ---- 票 #34（7x2）：子菜单不许从视口底边漏出去 ----
// 宿主 CSS 只给 .submenu 做了横向翻转（`.context-menu.submenu-left .submenu{left:auto;right:100%}`），
// 纵向一个兜底都没有。宿主的子菜单挂在第一项上，很少靠到底边；我们的挂在最后一项，靠底边时必然漏出去。
// 补的只是纵向的位置，而且只写在我们自己的节点上：横向照旧交给宿主，所以下面每一条都盯着 left/right 为空。
const EDGE_PX = 8;

test('a submenu hanging 120px below the viewport is lifted back inside it', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  // 靠近屏幕底部的歌：子菜单顶边 700、高 320，底边 1020，比 900 的视口多出 120。
  stubRect(submenu, { top: 700, height: 320, left: 0, right: 200, width: 200 });

  added.dispatch('mouseenter', {});

  const rect = submenu.getBoundingClientRect();
  assert.match(String(submenu.style.top), /^-\d+(\.\d+)?px$/, '底边漏在视口外时必须整体上移（内联 top 为负），实际：' + submenu.style.top);
  assert.ok(rect.bottom <= dom.view.innerHeight - EDGE_PX, '上移后底边仍在视口外：bottom=' + rect.bottom);
  assert.ok(rect.top >= EDGE_PX, '上移不能反过来把顶边顶出视口上沿：top=' + rect.top);
  assert.equal(submenu.style.maxHeight, '', '只上移就装得下，不该顺手收高度');
  assert.equal(submenu.style.left, '', '横向翻转是宿主 .submenu-left 的活，不许重复实现');
  assert.equal(submenu.style.right, '', '横向翻转是宿主 .submenu-left 的活，不许重复实现');
  assert.equal(String(submenu.style.top).includes('important'), false, '内联样式本来就优先于类选择器，不用 !important');
});

test('a submenu that already fits keeps no inline offset at all', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  // 空间绰绰有余：顶边 200、高 320，底边 520。
  stubRect(submenu, { top: 200, height: 320, left: 0, right: 200, width: 200 });
  assert.equal(submenu.getBoundingClientRect().bottom, 520, '夹具自检：这一块确实没超出视口');

  added.dispatch('mouseenter', {});

  assert.equal(submenu.style.top, '', '空间足够时不许无条件偏移');
  assert.equal(submenu.style.maxHeight, '', '空间足够时不该收高度');
});

test('closing clears the inline fit so the next open measures from zero again', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  stubRect(submenu, { top: 700, height: 320, left: 0, right: 200, width: 200 });

  added.dispatch('mouseenter', {});
  // 超出量 1020 - (900 - 8) = 128，所以正好上移 128。
  assert.equal(submenu.style.top, '-128px', '上移量应当等于超出量，实际：' + submenu.style.top);

  added.dispatch('mouseleave', {});
  assert.equal(submenu.style.display, 'none');
  assert.equal(submenu.style.top, '', '关闭时必须清掉内联 top，下一次从零开始量');
  assert.equal(submenu.style.maxHeight, '', '关闭时必须清掉内联 max-height');

  added.dispatch('mouseenter', {});
  assert.equal(submenu.style.top, '-128px', '再次打开不许在上一次的偏移上叠加');
  assert.ok(submenu.getBoundingClientRect().bottom <= dom.view.innerHeight - EDGE_PX, '再次打开仍要落在视口里');
});

test('a submenu taller than the room above it is pinned to the top edge and capped, not pushed off-screen', () => {
  const dom = createDom();
  dom.view.innerHeight = 300; // 窗口很矮：900 → 300，320 高的子菜单怎么上移都装不下
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  stubRect(submenu, { top: 200, height: 320, left: 0, right: 200, width: 200 });

  added.dispatch('mouseenter', {});

  const rect = submenu.getBoundingClientRect();
  assert.ok(Number.parseFloat(submenu.style.top) < 0, '仍然要往上移，实际：' + submenu.style.top);
  assert.equal(rect.top, EDGE_PX, '上移会把顶边顶出上沿，必须夹回 8px，实际：top=' + rect.top);
  assert.equal(submenu.style.maxHeight, (300 - 2 * EDGE_PX) + 'px', '可用高度 = 视口高 - 上下各 8px');
  assert.ok(rect.bottom <= 300 - EDGE_PX, '收高度后底边仍在视口外：bottom=' + rect.bottom);
  assert.equal(submenu.style.overflow, '', '滚动交给宿主已有的 overflow:auto，不自己实现');
});

test('menu arrow keys never reach the document-level player shortcut listener', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  // 宿主 PlayerControl 在挂载时 document.addEventListener('keydown', Sn)，冒泡阶段（源码核对见证据文档）。
  const reached = [];
  dom.document.body.addEventListener('keydown', event => reached.push(event.code));

  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  for (const code of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Enter', 'Space', 'Escape']) {
    const event = { code, prevented: 0, stopped: 0, stoppedPropagation: false, preventDefault() { this.prevented += 1; }, stopPropagation() { this.stopped += 1; this.stoppedPropagation = true; } };
    added.dispatch('keydown', event);
    assert.equal(event.prevented, 1, code + ' 必须 preventDefault');
    assert.equal(event.stopped, 1, code + ' 必须 stopPropagation');
  }
  assert.deepEqual(reached, [], '一次都没有冒泡到 document');

  // 方向键确实驱动了我们的子菜单，不是一个只吞事件的空壳。
  added.dispatch('keydown', { code: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
  assert.equal(submenu.style.display, 'block');
  added.dispatch('keydown', { code: 'ArrowLeft', preventDefault() {}, stopPropagation() {} });
  assert.equal(submenu.style.display, 'none');
});

test('picking a list reports what really happened: added, already there, or a source conflict', async () => {
  const dom = createDom();
  const picks = [];
  const decisions = [];
  const replies = [];
  const menu = createOnlineMenu({
    document: dom.document,
    onPick: async index => { picks.push(index); return replies.shift(); },
    onDecide: async (index, choice) => { decisions.push([index, choice]); return replies.shift(); }
  });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  const entries = added.querySelectorAll('[' + ENTRY_ATTR + ']');

  replies.push({ ok: true, outcome: { status: 'appended', length: 1 } });
  click(entries[0]);
  await tick();
  assert.deepEqual(picks, [0]);
  assert.equal(hintText(added), '已添加到「通勤」');

  replies.push({ ok: true, outcome: { status: 'duplicate', hint: '已存在' } });
  click(entries[0]);
  await tick();
  assert.equal(hintText(added), '已在「通勤」中，未重复添加');

  replies.push({ ok: true, outcome: { status: 'conflict', kind: 'conflict', existing: { source: 'online' }, at: 0 } });
  click(entries[1]);
  await tick();
  const conflict = added.querySelectorAll('[' + CONFLICT_ATTR + ']');
  assert.equal(conflict.length, 1, '冲突必须让用户明确选，而不是静默删或替换');
  assert.match(conflict[0].textContent, /「深夜」已用其他来源存在/);
  const choices = conflict[0].querySelectorAll('[' + CONFLICT_ATTR + '-choice]');
  assert.deepEqual(choices.map(button => button.textContent), ['保留原来源', '改用新来源', '取消']);
  assert.deepEqual(choices.map(button => button.getAttribute(CONFLICT_ATTR + '-choice')), ['keep', 'replace', 'cancel']);

  replies.push({ ok: true, outcome: { status: 'replaced', at: 0 } });
  click(choices[1]);
  await tick();
  assert.deepEqual(decisions, [[1, 'replace']]);
  assert.equal(added.querySelectorAll('[' + CONFLICT_ATTR + ']').length, 0, '选完就不再摆着');
  assert.equal(hintText(added), '已改用新来源');
});

test('a refused save is shown in the menu instead of looking like success', async () => {
  const dom = createDom();
  const menu = createOnlineMenu({
    document: dom.document,
    onPick: async () => ({ ok: false, error: '代次已过期：拒绝写入' }),
    onDecide: async () => ({ ok: true })
  });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  const added = addedItem(host.ul);
  click(added.querySelectorAll('[' + ENTRY_ATTR + ']')[0]);
  await tick();
  assert.equal(hintText(added), '添加失败：代次已过期：拒绝写入');
});

test('showing twice on the same menu adds one item, and a re-rendered menu gets one again', () => {
  const dom = createDom();
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  menu.show(host.root, FIVE_LISTS, { hash: 'Y' });
  assert.equal(directItems(host.ul).filter(item => item.getAttribute(ITEM_ATTR) !== null).length, 1, '同一次打开只注入一项');
  assert.deepEqual(menu.context(), { hash: 'Y' }, '上下文跟着最近一次菜单打开');

  // 宿主关掉菜单又打开：Vue 会把整个 div.context-menu 重建，旧节点不再连着文档。
  host.root.remove();
  const again = hostMenu(dom);
  dom.mount(again.root);
  menu.show(again.root, FIVE_LISTS, { hash: 'Z' });
  assert.equal(directItems(again.ul).filter(item => item.getAttribute(ITEM_ATTR) !== null).length, 1);
  assert.equal(menu.active(), true);

  menu.hide();
  assert.equal(again.ul.querySelectorAll('[' + ITEM_ATTR + ']').length, 0, 'hide 之后节点与提示都不留');
  assert.equal(menu.active(), false);
});

test('buildItem falls back to the first menu item and never invents a scope attribute', () => {
  const dom = createDom();
  const root = dom.element('div');
  root.setAttribute('class', 'context-menu');
  const ul = dom.element('ul');
  const only = dom.element('li');
  only.textContent = '播放 MV';
  ul.append(only);
  root.append(ul);
  dom.mount(root);

  const item = buildItem(dom.document, root, FIVE_LISTS);
  assert.match(item.textContent, /添加到播放列表/);
  assert.equal(item.attributes.filter(attr => attr.name.startsWith('data-v-')).length, 0, '没有作用域属性就不编一个');
});

// ---- 本票（#41）：右键写进去的必须是**这一次**右键的那首歌 ----
// 真机现场：右键「一生有你」→ 点「列表 4」，列表 4 里多出来的是上一次右键的「晴天」；
// 连续右键五行，面板上的 menu.context 五次全是同一首。根因是身份经模块级闭包传，
// 而宿主换行时可能复用同一个 .context-menu 节点。

test('the same menu node reused for another song rebinds the item instead of keeping the old song', async () => {
  const dom = createDom();
  const picked = [];
  const menu = createOnlineMenu({
    document: dom.document,
    onPick: async (index, bound) => { picked.push({ index, hash: bound.hash }); return { ok: true, outcome: { status: 'appended' } }; },
    onDecide: async () => ({ ok: true })
  });
  const host = hostMenu(dom);
  dom.mount(host.root);

  menu.show(host.root, FIVE_LISTS, { hash: 'A', name: 'A 歌' });
  assert.equal(menu.context().hash, 'A');
  const first = addedItem(host.ul);
  assert.equal(directItems(host.ul).filter(item => item.getAttribute(ITEM_ATTR) !== null).length, 1);

  // 宿主复用同一个 div.context-menu，只把里面的内容换成另一首（真机上的实际形状）。
  menu.show(host.root, FIVE_LISTS, { hash: 'B', name: 'B 歌' });
  assert.equal(menu.context().hash, 'B', '同一次打开里换了歌，上下文必须是新的那一首');
  assert.equal(directItems(host.ul).filter(item => item.getAttribute(ITEM_ATTR) !== null).length, 1, '仍然只有一项');
  const second = addedItem(host.ul);
  assert.notEqual(second, first, '换了歌就整项重建，不能留着旧项');

  click(second.querySelectorAll('[' + ENTRY_ATTR + ']')[0]);
  await tick();
  assert.deepEqual(picked, [{ index: 0, hash: 'B' }], '点的是 B 那一行，写进去的就必须是 B');
});

test('a menu item built for one song never writes another song even after the menu moves on', async () => {
  const dom = createDom();
  const picked = [];
  let releaseFirst = null;
  const menu = createOnlineMenu({
    document: dom.document,
    // 第一次点选故意挂在半路：这段窗口就是真机上「保存还没回来，用户又右键了另一行」。
    onPick: async (index, bound) => {
      picked.push({ index, hash: bound.hash });
      if (picked.length === 1) await new Promise(resolve => { releaseFirst = resolve; });
      return { ok: true, outcome: { status: 'appended' } };
    },
    onDecide: async () => ({ ok: true })
  });
  const host = hostMenu(dom);
  dom.mount(host.root);

  menu.show(host.root, FIVE_LISTS, { hash: 'A', name: 'A 歌' });
  const firstItem = addedItem(host.ul);
  click(firstItem.querySelectorAll('[' + ENTRY_ATTR + ']')[1]);
  await tick();

  // 保存还在飞的时候，宿主把菜单挪到了另一首上。
  menu.show(host.root, FIVE_LISTS, { hash: 'B', name: 'B 歌' });
  releaseFirst();
  await tick();

  assert.deepEqual(picked, [{ index: 1, hash: 'A' }], '写入目标在点击那一刻就定死了，之后换菜单也不改');
  assert.equal(hintText(addedItem(host.ul)), '', '旧应答不许把提示画到新菜单上');
});

test('a conflict row asked about one song never lingers on the next song', async () => {
  const dom = createDom();
  const decided = [];
  const menu = createOnlineMenu({
    document: dom.document,
    onPick: async () => ({ ok: true, outcome: { status: 'conflict', existing: { source: 'cloud' }, at: 0 } }),
    onDecide: async (index, choice, bound) => { decided.push({ index, choice, hash: bound.hash }); return { ok: true, outcome: { status: 'replaced' } }; }
  });
  const host = hostMenu(dom);
  dom.mount(host.root);

  menu.show(host.root, FIVE_LISTS, { hash: 'A', name: 'A 歌' });
  click(addedItem(host.ul).querySelectorAll('[' + ENTRY_ATTR + ']')[0]);
  await tick();
  const choices = addedItem(host.ul).querySelectorAll('[' + CONFLICT_ATTR + '-choice]');
  assert.equal(choices.length, 3, '先摆出三种选择');

  // 用户还没选，宿主把同一个菜单节点挪到了另一首上：A 的三选行必须整块消失，
  // 否则用户会对着 B 的菜单替 A 做决定。
  menu.show(host.root, FIVE_LISTS, { hash: 'B', name: 'B 歌' });
  const fresh = addedItem(host.ul);
  assert.equal(fresh.querySelectorAll('[' + CONFLICT_ATTR + ']').length, 0, '上一首的冲突行不许留在新菜单上');
  assert.equal(hintText(fresh), '', '上一首的提示也不许带过来');

  // 而真正点下去时，写的仍是当初问的那一首（绑定在注入那一刻就定死了）。
  click(choices[1]);
  await tick();
  assert.deepEqual(decided, [{ index: 0, choice: 'replace', hash: 'A' }], '冲突是对 A 问的，替换也只能替换 A');
});
