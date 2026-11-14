// PROTOTYPE: extends mounted native menus only; never invokes a music action.
export function nativeMenuProbe(adapter, document, onSelect) {
  const restorations = [], injected = new Set();
  let active = null, sequence = 0, disposed = false;
  const owners = adapter.components().filter(c => c.type?.__name === 'ContextMenu' && typeof c.exposed?.openContextMenu === 'function');
  if (!owners.length) throw new Error('当前路由没有活动原生菜单');
  function render() {
    if (disposed || !active) return;
    const menu = active.owner.subTree?.el;
    if (!menu?.isConnected || !menu.matches?.('.context-menu')) return;
    const ul = menu.querySelector(':scope > ul');
    if (!ul || ul.querySelector('[data-moekoe-prototype-menu]')) return;
    const li = document.createElement('li');
    li.dataset.moekoePrototypeMenu = 'true';
    const original = ul.querySelector('li');
    for (const name of original?.getAttributeNames() || []) if (name.startsWith('data-v-')) li.setAttribute(name, '');
    li.textContent = '添加到播放列表 ▶';
    li.tabIndex = 0;
    li.setAttribute('role', 'menuitem');
    li.setAttribute('aria-haspopup', 'menu');
    const submenu = document.createElement('ul');
    submenu.className = 'submenu';
    submenu.hidden = true;
    submenu.setAttribute('role', 'menu');
    submenu.style.cssText = 'position:absolute;left:100%;top:0;display:none;min-width:170px;background:var(--background-color,#fff);color:var(--text-color,#333);border:1px solid var(--border-color,#eee);border-radius:8px;padding:5px;box-shadow:0 4px 12px #0002;list-style:none';
    li.style.position = 'relative';
    const reveal = show => { submenu.hidden = !show; submenu.style.display = show ? 'block' : 'none'; li.setAttribute('aria-expanded', String(show)); };
    li.addEventListener('mouseenter', () => reveal(true));
    li.addEventListener('mouseleave', () => reveal(false));
    li.addEventListener('keydown', e => {
      if (['ArrowRight', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); reveal(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); reveal(false); }
    });
    // Click also exposes the submenu for this diagnostic harness and keyboards.
    li.addEventListener('click', e => { if (e.target === li) reveal(true); });
    const ticket = active;
    for (let index = 0; index < 5; index++) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = `列表 ${index + 1}`; button.setAttribute('role', 'menuitem');
      button.style.cssText = 'border:0;background:transparent;color:inherit;text-align:left;padding:8px 12px;width:100%;cursor:pointer';
      button.addEventListener('click', e => {
        e.stopPropagation();
        const now = adapter.account();
        if (active !== ticket || now.id !== ticket.lease.id || now.generation !== ticket.lease.generation) return onSelect({ rejected: 'stale-context' });
        onSelect({ index, song: ticket.song, lease: ticket.lease });
      });
      row.append(button); submenu.append(row);
    }
    li.append(submenu); ul.append(li); injected.add(li);
  }
  for (const owner of owners) {
    const original = owner.exposed.openContextMenu;
    function wrapped(...args) {
      const result = Reflect.apply(original, this, args);
      active = { owner, song: args[1], lease: adapter.account(), sequence: ++sequence };
      queueMicrotask(render);
      return result;
    }
    owner.exposed.openContextMenu = wrapped;
    restorations.push(() => { if (owner.exposed.openContextMenu === wrapped) owner.exposed.openContextMenu = original; });
  }
  const observer = new document.defaultView.MutationObserver(render);
  observer.observe(document.body, { childList: true, subtree: true });
  return {
    count: owners.length,
    dispose() { disposed = true; observer.disconnect(); active = null; restorations.forEach(fn => fn()); injected.forEach(el => el.remove()); }
  };
}
