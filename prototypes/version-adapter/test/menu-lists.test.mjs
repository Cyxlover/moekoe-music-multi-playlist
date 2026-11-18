import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
      // 假 DOM 不排版，也没有滚动容器：scrollTop 只是个数字，由用例自己按几何决定要不要动它。
      scrollTop: 0,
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
      // 真 DOM 的 removeAttribute 会让这个属性彻底消失（读回来是 null，不是空串）。#50 的
      // 「这次没夹挤」标记就靠它清，用 '' 清不掉是因为空串仍然算「有值」。
      removeAttribute(name) {
        const at = this.attributes.findIndex(attr => attr.name === name);
        if (at >= 0) this.attributes.splice(at, 1);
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
      // 真 DOM 的 contains 连自己也算在内（`node.contains(node) === true`）。#44 的命中用例要用它。
      contains(node) { let cur = node; while (cur) { if (cur === this) return true; cur = cur.parent; } return false; },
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
  const document = {
    body,
    defaultView: view,
    createElement: tag => element(tag),
    createTextNode: makeText,
    // 命中的定义与浏览器一致：点在谁身上返回谁（最深的那个）。只有装了矩形桩的元素才「有盒子」，
    // 没装的那些在假 DOM 里等于没有排版，和真实浏览器里 display:none 的节点一样取不到。
    elementFromPoint(x, y) {
      let hit = null;
      const walk = node => {
        for (const kid of node.childNodes) {
          if (kid.nodeType !== 1) continue;
          if (typeof kid.getBoundingClientRect === 'function') {
            const box = kid.getBoundingClientRect();
            if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) hit = kid;
          }
          walk(kid);
        }
      };
      walk(body);
      return hit;
    }
  };
  const mount = node => { node.parent = body; body.childNodes.push(node); return node; };
  return { document, element, mount, view };
}

// 假 DOM 没有排版：元素默认连 getBoundingClientRect 都没有（模块量不到就不许动样式）。
// 要几何的用例用 stubRect 装一块会跟着内联样式动的矩形：位置随 style.top 平移，高度被 style.max-height 压住，
// 与浏览器里这两条声明的作用一致。于是「上移之后底边还在不在视口里」是量出来的，不是把期望值抄一遍。
// root 给了就再跟着菜单本体的内联 top 与 scrollTop 走（子菜单挂在插件项里，插件项在菜单里）。
function stubRect(el, box, root = null) {
  el.getBoundingClientRect = () => {
    const own = Number.parseFloat(el.style.top) || 0;
    const shift = root ? rootShift(root) : 0;
    const cap = Number.parseFloat(el.style.maxHeight);
    const height = Number.isFinite(cap) ? Math.min(box.height, cap) : box.height;
    const top = box.top + own + shift - (root?.scrollTop || 0);
    return { top, bottom: top + height, height, left: box.left, right: box.right, width: box.width };
  };
  return el;
}

// 菜单本体（宿主 .context-menu）的几何与子菜单不同：它的内联 top 是宿主的**绝对**定位值
// （ContextMenu 的 p() 写 top:<clientY>px），不是相对锚点的偏移。桩照这个语义写：有内联 top 就以内联值为准。
function stubMenuRect(el, box) {
  el.__top0 = box.top;
  el.getBoundingClientRect = () => {
    const own = Number.parseFloat(el.style.top);
    const top = Number.isFinite(own) ? own : box.top;
    const cap = Number.parseFloat(el.style.maxHeight);
    const height = Number.isFinite(cap) ? Math.min(box.height, cap) : box.height;
    return { top, bottom: top + height, height, left: box.left, right: box.right, width: box.width };
  };
  return el;
}

const rootShift = root => {
  const own = Number.parseFloat(root.style.top);
  return Number.isFinite(own) ? own - root.__top0 : 0;
};

// 插件项跟着菜单本体走：菜单被上移多少、内部滚了多少，它都跟着 —— 真 DOM 里这是排版给的，不是模块写的。
// offset 是插件项相对菜单顶边的偏移（真机现场：菜单顶 746、插件项顶 903，差 157）。
function stubItemRect(el, { root, offset, height }) {
  el.getBoundingClientRect = () => {
    const top = (Number.isFinite(Number.parseFloat(root.style.top)) ? Number.parseFloat(root.style.top) : root.__top0)
      + offset - (root.scrollTop || 0);
    return { top, bottom: top + height, height, left: 0, right: 200, width: 200 };
  };
  return el;
}

// 真浏览器里节点一插进文档就有排版。假 DOM 没有，所以在 ul.append 这一刻补上：
// 新插进来的插件项立刻量得到自己（这正是宿主 p() 夹不到它、而我们要夹的原因）。
function layoutOnAppend(ul, setup) {
  const append = ul.append.bind(ul);
  ul.append = (...kids) => { append(...kids); for (const kid of kids) if (kid.nodeType === 1) setup(kid); };
  return ul;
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

// ---- 票 #44（7x7）：插件项自己先被宿主菜单带出视口 ----
// 宿主只夹它自己创建时的尺寸（ContextMenu 的 p()，DA=8、OA=170）；插件项是之后追加进 ul 的，
// 宿主不会再夹一次。真机现场：菜单 [746,943]（高 197）、插件项 [903,942]、innerHeight 912 ——
// 插件项中心 922 在视口外，elementFromPoint 取不到它，mouseenter 不派发，子菜单根本没机会展开。
// 所以夹取必须发生在「追加之后、插件项自己还不可达」这个时刻。
const BOTTOM = { top: 746, height: 197, offset: 157, itemHeight: 39, innerHeight: 912 };

function bottomMenu(dom, options = {}) {
  const { top, height, offset, itemHeight, innerHeight } = { ...BOTTOM, ...options };
  dom.view.innerHeight = innerHeight;
  const menu = createOnlineMenu({ document: dom.document, onPick: async () => ({ ok: true }), onDecide: async () => ({ ok: true }) });
  const host = hostMenu(dom);
  dom.mount(host.root);
  stubMenuRect(host.root, { top, height, left: 0, right: 200, width: 200 });
  layoutOnAppend(host.ul, kid => {
    if (kid.getAttribute(ITEM_ATTR) === null) return;
    stubItemRect(kid, { root: host.root, offset, height: itemHeight });
    if (options.submenu) stubRect(kid.querySelectorAll('ul')[0], options.submenu, host.root);
    options.onItem?.(kid, host);
  });
  return { dom, menu, host };
}

test('the menu is lifted so the added item itself stays inside the viewport', () => {
  const { dom, menu, host } = bottomMenu(createDom());
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const rect = added.getBoundingClientRect();
  assert.ok(rect.bottom <= dom.view.innerHeight - EDGE_PX, '插件项底边仍在视口外：bottom=' + rect.bottom);
  assert.ok(rect.top >= EDGE_PX, '插件项顶边不许被顶出上沿：top=' + rect.top);
  // 现场数据核对：夹取前插件项是 [903,942]，中心 922 在 912 之外。
  assert.ok(903 + 39 > dom.view.innerHeight, '夹具自检：不夹的话插件项确实在视口外');
});

test('the menu is lifted by exactly the overshoot', () => {
  const { menu, host } = bottomMenu(createDom());
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const root = host.root.getBoundingClientRect();
  assert.equal(root.bottom, 912 - EDGE_PX, '夹取后菜单底边必须正好落在 innerHeight - EDGE，误差 0');
  assert.equal(host.root.style.top, '707px', '746 上移 39（= 943 − 904），内联 top 写绝对值');
  assert.equal(host.root.style.maxHeight, '', '只上移就装得下，不该顺手收高度');
  assert.equal(host.root.style.left, '', '横向不归我们管');
});

test('the added item is still hit-testable at its own centre after the clamp', () => {
  const { dom, menu, host } = bottomMenu(createDom());
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const rect = added.getBoundingClientRect();
  const y = (rect.top + rect.bottom) / 2;
  const hit = dom.document.elementFromPoint((rect.left + rect.right) / 2, y);
  assert.ok(y <= dom.view.innerHeight - EDGE_PX && y >= EDGE_PX, '插件项中心必须在视口内：y=' + y);
  assert.ok(hit === added || added.contains(hit), 'elementFromPoint 取不到插件项，hover 与 mouseenter 都不会发生');
});

test('a menu that already fits keeps no inline offset at all', () => {
  // 反向用例：菜单本来就整块在视口里（300..497，插件项 457..496，视口 912）时一条内联样式都不许写，
  // 也不许滚 —— 否则「无条件上移」这种写法也能让上面几条通过。
  const calls = [];
  const { dom, menu, host } = bottomMenu(createDom(), { top: 300, onItem: kid => { kid.scrollIntoView = options => calls.push(options); } });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  assert.equal(host.root.style.top, '', '装得下就不该写内联 top');
  assert.equal(host.root.style.maxHeight, '', '装得下就不该收高度');
  assert.deepEqual(calls, [], '装得下就不该滚');
  const rect = addedItem(host.ul).getBoundingClientRect();
  assert.ok(rect.top >= EDGE_PX && rect.bottom <= dom.view.innerHeight - EDGE_PX);
});

test('a menu taller than the viewport is pinned to the top edge and capped instead of pushed off', () => {
  // 矮窗口：900 → 300，320 高的菜单怎么上移都装不下（现场同类问题的极端版）
  const { menu, host } = bottomMenu(createDom(), { top: 200, height: 320, offset: 280, itemHeight: 40, innerHeight: 300 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const root = host.root.getBoundingClientRect();
  assert.equal(host.root.style.top, '8px', '上移会把菜单顶边顶出上沿，必须夹回 EDGE');
  assert.equal(host.root.style.maxHeight, (300 - 2 * EDGE_PX) + 'px', '可用高度 = 视口高 − 上下各 8px');
  assert.equal(root.top, EDGE_PX, '夹取后顶边正好在上沿');
  assert.ok(root.top >= EDGE_PX, '不许出现 top < EDGE');
  assert.ok(root.bottom <= 300 - EDGE_PX, '收高度后底边仍在视口外：bottom=' + root.bottom);
});

test('hiding the menu clears the inline clamp completely', () => {
  const { menu, host } = bottomMenu(createDom(), { top: 200, height: 320, offset: 280, itemHeight: 40, innerHeight: 300 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  assert.equal(host.root.style.top, '8px', '夹具自检：hide 之前确实写过内联样式');
  assert.equal(host.root.style.maxHeight, '284px', '夹具自检：hide 之前确实收过高度');

  menu.hide();

  assert.equal(host.root.style.top, '', 'hide 之后必须是空串，不是 0px / auto');
  assert.equal(host.root.style.maxHeight, '', 'hide 之后必须是空串，不是 0px / auto');
});

test('hiding puts the host own inline position back, and never clobbers a newer one', () => {
  const { menu, host } = bottomMenu(createDom());
  // 宿主 p() 自己写过的定位：夹取前先记下，hide 时要还回去，不能把宿主的定位抹成空串。
  host.root.style.top = '746px';
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  assert.equal(host.root.style.top, '707px');
  menu.hide();
  assert.equal(host.root.style.top, '746px', '还原宿主原本的内联 top');

  // 宿主在两次打开之间重新定位过（换了位置再弹一次）：我们的还原不许覆盖它。
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  assert.equal(host.root.style.top, '707px');
  host.root.style.top = '500px';
  menu.hide();
  assert.equal(host.root.style.top, '500px', '宿主已经写过新值，还原时必须让路');
});

test('a capped menu scrolls the added item into view', () => {
  const calls = [];
  const { dom, menu, host } = bottomMenu(createDom(), {
    top: 200, height: 320, offset: 280, itemHeight: 40, innerHeight: 300,
    // 真 DOM 的 scrollIntoView 会滚最近的可滚动祖先（这里就是被收了 max-height 的菜单本体）。
    // 现场算出来正好要滚 36px：插件项 288..328，可见底 292。
    onItem: (kid, menuHost) => { kid.scrollIntoView = options => { calls.push(options); menuHost.root.scrollTop = 36; }; }
  });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  assert.deepEqual(calls, [{ block: 'nearest' }], '夹完发现插件项还看不见，必须滚到可见');
  const added = addedItem(host.ul);
  const rect = added.getBoundingClientRect();
  assert.ok(rect.bottom <= 300 - EDGE_PX && rect.top >= EDGE_PX, '滚完插件项仍未完全可见：' + JSON.stringify(rect));
  const hit = dom.document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
  assert.ok(hit === added || added.contains(hit), '滚完之后中心点必须能取到插件项');
});

test('opening the submenu measures from the clamped menu position, not the original one', () => {
  // 子菜单（夹取前的坐标）底边 930 > 904：不夹菜单的话它自己还得再上移 26；
  // 菜单上移 39 之后它变成 831..891，已经在视口里，所以一条内联样式都不该写。
  const { menu, host } = bottomMenu(createDom(), { submenu: { top: 870, height: 60, left: 200, right: 400, width: 200 } });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });
  assert.equal(host.root.style.top, '707px', '夹具自检：菜单已经上移 39');

  addedItem(host.ul).dispatch('mouseenter', {});

  const submenu = addedItem(host.ul).querySelectorAll('ul')[0];
  assert.equal(submenu.style.display, 'block');
  assert.equal(submenu.style.top, '', '子菜单已经装得下，说明它量的是夹取之后的坐标系');
  assert.equal(submenu.style.maxHeight, '');
});

// ---- 票 #50（7x10）：「在视口里」不等于「点得到」----
// 真机现场：宿主把 .context-menu 挂在带 will-change 的祖先里（形成层叠上下文），菜单的 z-index:1000 被
// 关在里面；播放条（fixed、z-index:98、横跨视口底部 832–912）在子树之外，照样压在菜单上。于是 #44 把菜单
// 夹到 707–904、插件项 864–903 之后，插件项中心 883 上的 elementFromPoint 命中的仍是播放条 —— hover 收不到，
// 子菜单根本没展开。所以下界不能只用 innerHeight - EDGE，得用命中测试问「这个点现在归谁」。
const FIT_ATTR = 'data-moekoe-fit';
const UNREACHABLE_ATTR = 'data-moekoe-unreachable';

// 压在菜单上的别的层（真机里是播放条 DIV.player-container）。假 DOM 里就是 body 下排在菜单之后的盒子：
// elementFromPoint 取最后命中的那个，与「后画的在上面」一致。
function coverLayer(dom, box) {
  const layer = dom.element('div');
  dom.mount(layer);
  layer.getBoundingClientRect = () => ({
    top: box.top, bottom: box.bottom, height: box.bottom - box.top, left: 0, right: 4000, width: 4000
  });
  return layer;
}

// 子菜单里的列表项跟着子菜单走（真 DOM 里是排版给的）：子菜单挪多少、内部滚多少，子项都跟着。
// 不建模 overflow 裁剪：被 max-height 切到框外的子项由用例自己按矩形判断，与模块的判断口径一致。
function stubEntries(submenu, { height, gap = 0 }) {
  const entries = submenu.childNodes.filter(kid => kid.nodeType === 1);
  entries.forEach((entry, index) => {
    const offset = index * (height + gap);
    entry.getBoundingClientRect = () => {
      const box = submenu.getBoundingClientRect();
      const top = box.top + offset - (submenu.scrollTop || 0);
      return { top, bottom: top + height, height, left: box.left, right: box.right, width: box.width };
    };
  });
  return entries;
}

// 真机现场的数字：菜单 [746,943]、插件项 [903,942]、视口 912、播放条 832–912。#44 先把菜单夹成 707–904，
// 插件项跟着变成 864–903 —— 仍在播放条底下。
const FIELD = { top: 746, height: 197, offset: 157, itemHeight: 39, innerHeight: 912 };

function fieldMenu(dom) {
  const fixture = bottomMenu(dom, FIELD);
  coverLayer(dom, { top: 832, bottom: 912 });
  return fixture;
}

const hitOf = (dom, node) => {
  const rect = node.getBoundingClientRect();
  return dom.document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
};

test('the added item is lifted out from under the layer that covers it, not just into the viewport', () => {
  const { dom, menu, host } = fieldMenu(createDom());
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const rect = added.getBoundingClientRect();
  // 夹具自检：按 #44 的夹法它确实在视口里（864–903 都在 912 之内），只是被播放条盖住。
  assert.ok(rect.bottom <= dom.view.innerHeight, '夹具自检：视口这一关 #44 已经过了');
  const hit = hitOf(dom, added);
  assert.ok(hit === added || added.contains(hit),
    '插件项中心命中的是压在它上面的层（' + (hit ? hit.tagName : 'null') + '）：hover 与点击都落不到它身上');
});

test('the lift clears the covering layer entirely, and by exactly cover depth + EDGE', () => {
  const { dom, menu, host } = fieldMenu(createDom());
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const rect = added.getBoundingClientRect();
  assert.ok(rect.bottom <= 832, '插件项整块都得挪到遮挡物顶边之上，只挪中心点不算：bottom=' + rect.bottom);
  assert.equal(host.root.style.top, '628px', '707 再上移 79（= (903 − 832) + 8），内联 top 写绝对值');
  assert.equal(host.root.style.maxHeight, '', '上移就装得下，不该顺手收高度');
  assert.equal(added.getAttribute(FIT_ATTR), null, '夹成功就不该留「空间不足」标记');
});

test('every list in the submenu is hit-testable at its own centre after it opens', () => {
  // 子菜单 357–537（5 × 36），播放条从 480 起压上来：末两项本来会被盖住。
  const { dom, menu, host } = bottomMenu(createDom(), { top: 200, height: 197, offset: 157, itemHeight: 39, innerHeight: 912 });
  coverLayer(dom, { top: 480, bottom: 912 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  stubRect(submenu, { top: added.getBoundingClientRect().top, height: 180, left: 200, right: 400, width: 200 }, host.root);
  stubEntries(submenu, { height: 36 });
  added.dispatch('mouseenter', {});

  assert.equal(submenu.style.display, 'block', '夹具自检：子菜单已展开');
  for (const [index, entry] of submenu.childNodes.filter(kid => kid.nodeType === 1).entries()) {
    const hit = hitOf(dom, entry);
    assert.ok(hit === entry || entry.contains(hit),
      '第 ' + index + ' 项点不到，命中的是 ' + (hit ? hit.tagName : 'null'));
  }
  assert.ok((Number.parseFloat(submenu.style.top) || 0) < 0, '要上移才能全部点到，内联 top 应为负');
  assert.equal(submenu.style.maxHeight, '', '全点得到就不该收高度');
});

test('a submenu that cannot clear the layer is capped and says which rows are unreachable', () => {
  // 矮窗口 300、播放条从 60 起：上移到顶也不够，只能收高度让可滚，并如实写出哪几项要滚才点得到。
  const { dom, menu, host } = bottomMenu(createDom(), { top: 100, height: 197, offset: 157, itemHeight: 39, innerHeight: 300 });
  coverLayer(dom, { top: 60, bottom: 300 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  stubRect(submenu, { top: added.getBoundingClientRect().top, height: 180, left: 200, right: 400, width: 200 }, host.root);
  stubEntries(submenu, { height: 36 });
  added.dispatch('mouseenter', {});

  const box = submenu.getBoundingClientRect();
  assert.ok(box.top >= EDGE_PX, '上移到顶也得留在上沿以内：top=' + box.top);
  assert.equal(submenu.style.maxHeight, (60 - EDGE_PX) + 'px', '可用高度收到遮挡物顶边之上，剩下的交给宿主的 overflow:auto');
  assert.equal(submenu.getAttribute(UNREACHABLE_ATTR), '1,2,3,4', '要如实写出「第 N 项现在点不到」，不许假装成功');
  const first = submenu.childNodes.filter(kid => kid.nodeType === 1)[0];
  const hit = hitOf(dom, first);
  assert.ok(hit === first || first.contains(hit), '能点到的部分必须真的能点到');
});

test('a menu that cannot clear the layer records that it did not fit', () => {
  // 遮挡物从 100 起盖到底：怎么上移都出不来，就得夹在上沿收高度，并在插件项上留标记。
  const { dom, menu, host } = bottomMenu(createDom(), FIELD);
  coverLayer(dom, { top: 100, bottom: 912 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  assert.equal(added.getAttribute(FIT_ATTR), 'cramped', '夹不开就要留「空间不足」标记，不许假装调得动');
  assert.equal(host.root.style.top, '8px', '上移到顶只能夹回 EDGE');
  assert.equal(host.root.style.maxHeight, (912 - 2 * EDGE_PX) + 'px', '剩下的高度交给 max-height，滚动仍归宿主');
});

test('a menu that nothing covers is not moved an extra pixel', () => {
  // 反向用例：插件项本来就点得到，命中测试这一段一条内联样式都不许写，也不许留标记。
  const { dom, menu, host } = bottomMenu(createDom(), { top: 300 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  assert.equal(host.root.style.top, '', '点得到就不该动菜单');
  assert.equal(host.root.style.maxHeight, '');
  assert.equal(added.getAttribute(FIT_ATTR), null);
});

test('hiding clears the reachability markers along with the inline fit', () => {
  const { dom, menu, host } = bottomMenu(createDom(), { top: 100, height: 197, offset: 157, itemHeight: 39, innerHeight: 300 });
  coverLayer(dom, { top: 60, bottom: 300 });
  menu.show(host.root, FIVE_LISTS, { hash: 'X' });

  const added = addedItem(host.ul);
  const submenu = added.querySelectorAll('ul')[0];
  stubRect(submenu, { top: added.getBoundingClientRect().top, height: 180, left: 200, right: 400, width: 200 }, host.root);
  stubEntries(submenu, { height: 36 });
  added.dispatch('mouseenter', {});
  assert.equal(submenu.getAttribute(UNREACHABLE_ATTR), '1,2,3,4', '夹具自检：展开时确实不可达');

  menu.hide();

  assert.equal(submenu.getAttribute(UNREACHABLE_ATTR), null, 'hide 之后标记必须消失');
  assert.equal(added.getAttribute(FIT_ATTR), null);
  assert.equal(host.root.style.top, '', 'hide 之后必须是空串，不是 0px / auto');
  assert.equal(host.root.style.maxHeight, '');
});

test('the clamp never hard-codes a host class name as a boundary', async () => {
  // 票面硬要求：不许写死 .player-container / .player-bar 这类宿主内部类名当边界 —— 那是新的脆弱耦合，
  // 宿主改个类名就静默失效。边界只能来自命中测试。
  const source = await readFile(new URL('../menu-lists.mjs', import.meta.url), 'utf8');
  for (const name of ['player-container', 'player-bar', 'album-art', 'detail-page', 'page-route-view']) {
    assert.equal(source.includes(name), false, '边界不许写死宿主类名：' + name);
  }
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
