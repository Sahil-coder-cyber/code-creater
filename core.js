/* Core: storage, settings, saved projects, page routing, dialogs, toasts and downloads.
 * Everything else hangs off window.CC.
 */
window.CC = window.CC || {};
(() => {
  'use strict';
  const CC = window.CC;
  const $ = (id) => document.getElementById(id);

  // ---------- storage (always wrapped: it can be missing or throw) ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
    },
    remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  };
  CC.store = store;

  // ---------- settings ----------
  const DEFAULTS = {
    theme: 'dark',          // dark | light
    editorFont: 14,
    blockScale: 0.75,
    animSpeed: '1',
    sounds: true,
    robotMessages: true,    // robot sends short messages (bumps, done…)
    aiStyle: 'simple',      // simple | detailed
  };
  const settings = { ...DEFAULTS, ...store.get('cc.settings', {}) };
  const settingListeners = new Set();
  CC.settings = {
    DEFAULTS,
    get: (k) => settings[k],
    all: () => ({ ...settings }),
    set(k, v) {
      settings[k] = v;
      store.set('cc.settings', settings);
      settingListeners.forEach((fn) => fn(k, v));
    },
    onChange(fn) { settingListeners.add(fn); },
  };
  const applyTheme = () => { document.documentElement.dataset.ccTheme = settings.theme; };
  applyTheme();
  CC.settings.onChange((k) => { if (k === 'theme') applyTheme(); });

  // ---------- projects ----------
  // Index of projects in 'cc.projects'; each project's content in 'cc.project.<id>'.
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const index = () => store.get('cc.projects', []);
  const saveIndex = (list) => store.set('cc.projects', list);
  const projectListeners = new Set();
  const changed = () => projectListeners.forEach((fn) => fn());

  CC.projects = {
    list(type) {
      return index().filter((p) => !type || p.type === type).sort((a, b) => b.updated - a.updated);
    },
    meta: (id) => index().find((p) => p.id === id) || null,
    get: (id) => store.get(`cc.project.${id}`, null),
    create(type, name, data) {
      const p = { id: uid(), type, name: name || 'Untitled', created: Date.now(), updated: Date.now() };
      store.set(`cc.project.${p.id}`, data || {});
      saveIndex([...index(), p]);
      changed();
      return p;
    },
    save(id, data) {
      const ok = store.set(`cc.project.${id}`, data);
      const list = index();
      const p = list.find((x) => x.id === id);
      if (p) { p.updated = Date.now(); saveIndex(list); }
      return ok;
    },
    rename(id, name) {
      const list = index();
      const p = list.find((x) => x.id === id);
      if (p && name) { p.name = name; p.updated = Date.now(); saveIndex(list); changed(); }
    },
    duplicate(id) {
      const p = CC.projects.meta(id);
      if (!p) return null;
      return CC.projects.create(p.type, `${p.name} (copy)`, CC.projects.get(id));
    },
    remove(id) {
      store.remove(`cc.project.${id}`);
      saveIndex(index().filter((p) => p.id !== id));
      changed();
    },
    exportAll() {
      return { app: 'code-creater', version: 1, exported: new Date().toISOString(),
        projects: index().map((p) => ({ ...p, data: CC.projects.get(p.id) })) };
    },
    importAll(obj) {
      if (!obj || !Array.isArray(obj.projects)) throw new Error('That file is not a Code Creater export.');
      let n = 0;
      for (const p of obj.projects) {
        if (!['hardware', 'app'].includes(p.type)) continue;
        CC.projects.create(p.type, String(p.name || 'Imported'), p.data || {});
        n++;
      }
      return n;
    },
    onChange(fn) { projectListeners.add(fn); },
  };

  // ---------- routing between pages (#home, #hardware, #apps, #projects, #settings) ----------
  const PAGES = ['home', 'hardware', 'apps', 'projects', 'settings'];
  const pageListeners = new Set();
  let currentPage = null;
  function go(page, { replace = false } = {}) {
    if (!PAGES.includes(page)) page = 'home';
    currentPage = page;
    document.querySelectorAll('.page').forEach((s) => s.classList.toggle('active', s.id === `page-${page}`));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
    if (location.hash.slice(1) !== page) {
      try { replace ? history.replaceState(null, '', `#${page}`) : (location.hash = page); } catch { /* ignore */ }
    }
    pageListeners.forEach((fn) => fn(page));
  }
  CC.router = {
    go,
    current: () => currentPage,
    onShow(fn) { pageListeners.add(fn); },
    start() {
      window.addEventListener('hashchange', () => { const p = location.hash.slice(1); if (p !== currentPage) go(p); });
      document.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
      go(location.hash.slice(1) || 'home', { replace: true });
    },
  };

  // ---------- dialogs (built into the page; the claude.ai frame blocks confirm/prompt) ----------
  function modal({ title, message, input, okText = 'OK', cancelText = 'Cancel', danger = false }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      const box = document.createElement('div');
      box.className = 'modal';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      const h = document.createElement('h3'); h.textContent = title || '';
      const p = document.createElement('p'); p.textContent = message || '';
      box.append(h);
      if (message) box.append(p);
      let field = null;
      if (input !== undefined) {
        field = document.createElement('input');
        field.type = 'text'; field.value = input; field.className = 'modal-input';
        box.append(field);
      }
      const row = document.createElement('div'); row.className = 'modal-row';
      const cancel = document.createElement('button'); cancel.className = 'btn'; cancel.type = 'button'; cancel.textContent = cancelText;
      const ok = document.createElement('button'); ok.className = `btn ${danger ? 'danger' : 'accent'}`; ok.type = 'button'; ok.textContent = okText;
      if (cancelText) row.append(cancel);
      row.append(ok);
      box.append(row);
      back.append(box);
      document.body.append(back);
      const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(field ? null : false); }
        if (e.key === 'Enter' && (field || document.activeElement === ok)) { e.preventDefault(); done(field ? field.value.trim() : true); }
      };
      document.addEventListener('keydown', onKey, true);
      cancel.onclick = () => done(field ? null : false);
      ok.onclick = () => done(field ? field.value.trim() : true);
      back.addEventListener('mousedown', (e) => { if (e.target === back) done(field ? null : false); });
      setTimeout(() => (field ? (field.focus(), field.select()) : ok.focus()), 0);
    });
  }
  CC.dialog = {
    confirm: (title, message, opts = {}) => modal({ title, message, ...opts }),
    prompt: (title, value = '', opts = {}) => modal({ title, input: value, okText: 'Save', ...opts }),
    alert: (title, message) => modal({ title, message, cancelText: '' }),
  };

  // ---------- toast ----------
  CC.toast = (text) => {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
  };

  // ---------- downloads & file import ----------
  CC.onClaudeAi = typeof window.claude?.use === 'function';
  CC.download = async (filename, data) => {
    if (CC.onClaudeAi) {
      try {
        const downloads = await window.claude.use('downloads');
        if (!downloads) throw new Error('unavailable');
        await downloads.save({ filename, data });
        return true;
      } catch { CC.toast('The file was not saved.'); return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  };
  CC.pickFile = (accept) => new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept || '';
    inp.onchange = async () => resolve(inp.files[0] ? await inp.files[0].text() : null);
    inp.click();
  });

  CC.timeAgo = (t) => {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(t).toLocaleDateString();
  };
  CC.$ = $;
})();
