/* Home, Projects and Settings pages. Runs last, then starts the router. */
(() => {
  'use strict';
  const CC = window.CC;
  const $ = CC.$;

  const TYPES = {
    hardware: { icon: '🔌', label: 'Hardware', open: (id) => { CC.hw.openProject(id); CC.router.go('hardware'); } },
    app: { icon: '💻', label: 'App', open: (id) => { CC.studio.openProject(id); CC.router.go('apps'); } },
  };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(text, cls, onClick) {
    const b = el('button', `btn ${cls || ''}`.trim(), text);
    b.type = 'button';
    b.onclick = onClick;
    return b;
  }

  // ---------- project cards (used on Home and Projects) ----------
  function card(p, { compact = false } = {}) {
    const t = TYPES[p.type];
    const c = el('article', `pcard ${p.type}`);
    const top = el('button', 'pcard-open');
    top.type = 'button';
    top.onclick = () => t.open(p.id);
    top.append(el('span', 'pcard-icon', t.icon), el('span', 'pcard-name', p.name));
    const meta = el('div', 'pcard-meta', `${t.label} · edited ${CC.timeAgo(p.updated)}`);
    c.append(top, meta);
    if (!compact) {
      const row = el('div', 'pcard-actions');
      row.append(
        btn('Open', 'small accent', () => t.open(p.id)),
        btn('Rename', 'small', async () => {
          const name = await CC.dialog.prompt('Rename project', p.name);
          if (name) { CC.projects.rename(p.id, name); refreshOpenNames(); }
        }),
        btn('Duplicate', 'small', () => { CC.projects.duplicate(p.id); CC.toast('Copied!'); }),
        btn('Delete', 'small danger-text', async () => {
          const ok = await CC.dialog.confirm(`Delete “${p.name}”?`, 'This can’t be undone. Export your projects first if you want a backup.', { okText: 'Delete', danger: true });
          if (!ok) return;
          const wasOpen = (p.type === 'hardware' ? CC.hw.currentId() : CC.studio.currentId()) === p.id;
          CC.projects.remove(p.id);
          if (wasOpen) {
            // Open another project of that type, or make a fresh one.
            const next = CC.projects.list(p.type)[0];
            if (p.type === 'hardware') next ? CC.hw.openProject(next.id) : CC.hw.newProject('My robot');
            else next ? CC.studio.openProject(next.id) : CC.studio.newProject('My app');
          }
        }),
      );
      c.append(row);
    }
    return c;
  }

  function refreshOpenNames() {
    const hw = CC.projects.meta(CC.hw.currentId());
    const st = CC.projects.meta(CC.studio.currentId());
    if (hw) $('hwName').textContent = hw.name;
    if (st) $('stName').textContent = st.name;
  }

  // ---------- Home ----------
  function renderHome() {
    const list = $('homeRecent');
    list.textContent = '';
    const recent = CC.projects.list().slice(0, 6);
    if (!recent.length) list.append(el('p', 'muted', 'Your projects will show up here.'));
    for (const p of recent) list.append(card(p, { compact: true }));
  }
  document.querySelectorAll('[data-idea]').forEach((b) => b.addEventListener('click', () => {
    const [where, text] = [b.dataset.where, b.dataset.idea];
    if (where === 'apps') CC.studio.ask(text); else CC.hw.ask(text);
  }));
  $('homeAsk').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('homeAskInput').value.trim();
    if (!text) return;
    $('homeAskInput').value = '';
    if ($('homeAskWhere').value === 'apps') CC.studio.ask(text); else CC.hw.ask(text);
  });

  // ---------- Projects ----------
  let filter = 'all';
  function renderProjects() {
    const grid = $('projGrid');
    grid.textContent = '';
    const list = CC.projects.list(filter === 'all' ? undefined : filter);
    if (!list.length) grid.append(el('p', 'muted', 'No projects here yet.'));
    for (const p of list) grid.append(card(p));
    document.querySelectorAll('.proj-filter').forEach((b) => b.classList.toggle('active', b.dataset.filter === filter));
  }
  document.querySelectorAll('.proj-filter').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; renderProjects(); }));
  $('projNewHw').addEventListener('click', async () => {
    const name = await CC.dialog.prompt('New robot project', 'My robot', { okText: 'Create' });
    if (name) { CC.hw.newProject(name); CC.router.go('hardware'); }
  });
  $('projNewApp').addEventListener('click', async () => {
    const name = await CC.dialog.prompt('New app project', 'My app', { okText: 'Create' });
    if (name) { CC.studio.newProject(name, 'blank'); CC.router.go('apps'); }
  });
  const exportAll = () => CC.download('code-creater-projects.json', JSON.stringify(CC.projects.exportAll(), null, 2));
  const importAll = async () => {
    const text = await CC.pickFile('.json,application/json');
    if (!text) return;
    try { const n = CC.projects.importAll(JSON.parse(text)); CC.toast(`Imported ${n} project${n === 1 ? '' : 's'}.`); }
    catch (err) { CC.dialog.alert('Could not import', err.message); }
  };
  $('projExport').addEventListener('click', exportAll);
  $('projImport').addEventListener('click', importAll);

  // ---------- Settings ----------
  const fields = [
    ['setTheme', 'theme', (v) => v],
    ['setFont', 'editorFont', Number],
    ['setBlocks', 'blockScale', Number],
    ['setAnim', 'animSpeed', (v) => v],
    ['setAiStyle', 'aiStyle', (v) => v],
  ];
  for (const [id, key, parse] of fields) {
    $(id).value = String(CC.settings.get(key));
    $(id).addEventListener('change', (e) => CC.settings.set(key, parse(e.target.value)));
  }
  for (const [id, key] of [['setSounds', 'sounds'], ['setRobotMsgs', 'robotMessages']]) {
    $(id).checked = !!CC.settings.get(key);
    $(id).addEventListener('change', (e) => CC.settings.set(key, e.target.checked));
  }
  CC.settings.onChange((k, v) => { if (k === 'animSpeed') $('setAnim').value = v; });

  // AI key (only off claude.ai)
  $('aiKeyClaude').hidden = !CC.onClaudeAi;
  $('aiKeyRow').hidden = CC.onClaudeAi;
  const showKeyState = () => { $('aiKeyState').textContent = CC.ai.getKey() ? 'A key is saved in this browser.' : 'No key saved yet.'; };
  showKeyState();
  $('aiKeySave').addEventListener('click', () => {
    const k = $('aiKeyInput').value.trim();
    if (!k) return;
    CC.ai.setKey(k); $('aiKeyInput').value = ''; showKeyState(); CC.toast('Key saved in this browser.');
  });
  $('aiKeyForget').addEventListener('click', () => { CC.ai.setKey(''); showKeyState(); CC.toast('Key removed.'); });

  $('setExport').addEventListener('click', exportAll);
  $('setImport').addEventListener('click', importAll);
  $('setReset').addEventListener('click', async () => {
    const ok = await CC.dialog.confirm('Delete everything?', 'All projects and settings in this browser will be erased. This can’t be undone.', { okText: 'Erase everything', danger: true });
    if (!ok) return;
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('cc.')).forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
    location.hash = 'home';
    location.reload();
  });

  // ---------- start ----------
  CC.projects.onChange(() => { renderHome(); renderProjects(); });
  CC.router.onShow((page) => { if (page === 'home') renderHome(); if (page === 'projects') renderProjects(); });
  renderHome();
  renderProjects();
  CC.router.start();
})();
