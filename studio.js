/* App Studio: build websites and apps with an AI helper.
 *
 * Files (index.html, style.css, script.js, …) live in the open app project. The preview joins them
 * into one page inside a sandboxed iframe and reports console messages, errors and the page's text
 * back here, so both the person and the AI can see whether the app works.
 */
(() => {
  'use strict';
  const CC = window.CC;
  const $ = CC.$;

  const TEMPLATES = {
    blank: {
      label: 'Blank page',
      files: {
        'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My app</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Hello! 👋</h1>
    <p>Ask the AI helper to turn this into anything you like.</p>
    <button id="btn">Click me</button>
    <p id="count">Clicked 0 times</p>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
        'style.css': `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #fef3c7;
  color: #1f2937;
}
main { text-align: center; padding: 16px; }
button {
  font: inherit;
  font-size: 18px;
  padding: 10px 20px;
  border: 0;
  border-radius: 10px;
  background: #f97316;
  color: white;
  cursor: pointer;
}
`,
        'script.js': `let clicks = 0;
document.getElementById('btn').addEventListener('click', () => {
  clicks++;
  document.getElementById('count').textContent = 'Clicked ' + clicks + ' times';
  console.log('Button clicked', clicks);
});
`,
      },
    },
    todo: {
      label: 'To-do list',
      files: {
        'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>To-do list</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>My to-do list</h1>
    <form id="form">
      <input id="task" placeholder="What do you need to do?" autocomplete="off">
      <button>Add</button>
    </form>
    <ul id="list"></ul>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
        'style.css': `body { margin: 0; font-family: system-ui, sans-serif; background: #eef2ff; color: #1e1b4b; }
main { max-width: 480px; margin: 40px auto; padding: 16px; }
form { display: flex; gap: 8px; }
input { flex: 1; font: inherit; padding: 10px; border: 1px solid #c7d2fe; border-radius: 8px; }
button { font: inherit; padding: 10px 16px; border: 0; border-radius: 8px; background: #4f46e5; color: white; cursor: pointer; }
ul { list-style: none; padding: 0; }
li { display: flex; align-items: center; gap: 8px; background: white; padding: 10px; border-radius: 8px; margin: 8px 0; }
li.done span { text-decoration: line-through; opacity: .5; }
li span { flex: 1; }
`,
        'script.js': `const form = document.getElementById('form');
const input = document.getElementById('task');
const list = document.getElementById('list');

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  const li = document.createElement('li');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.addEventListener('change', () => li.classList.toggle('done', box.checked));
  const span = document.createElement('span');
  span.textContent = text;
  const del = document.createElement('button');
  del.textContent = '✕';
  del.addEventListener('click', () => li.remove());
  li.append(box, span, del);
  list.append(li);
  input.value = '';
});
`,
      },
    },
    game: {
      label: 'Catch game',
      files: {
        'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Catch the star</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Catch the star! <span id="score">0</span></h1>
  <div id="area"><button id="star" aria-label="star">⭐</button></div>
  <script src="script.js"></script>
</body>
</html>
`,
        'style.css': `body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: white; text-align: center; }
#area { position: relative; height: 70vh; margin: 0 16px; border-radius: 16px; background: #1e293b; overflow: hidden; }
#star { position: absolute; font-size: 40px; background: none; border: 0; cursor: pointer; transition: left .2s, top .2s; }
`,
        'script.js': `const star = document.getElementById('star');
const area = document.getElementById('area');
let score = 0;

function moveStar() {
  const x = Math.random() * (area.clientWidth - 50);
  const y = Math.random() * (area.clientHeight - 50);
  star.style.left = x + 'px';
  star.style.top = y + 'px';
}

star.addEventListener('click', () => {
  score++;
  document.getElementById('score').textContent = score;
  moveStar();
});

setInterval(moveStar, 1200);
moveStar();
`,
      },
    },
  };

  const MODES = { html: 'htmlmixed', htm: 'htmlmixed', css: 'css', js: 'javascript', mjs: 'javascript', json: { name: 'javascript', json: true }, svg: 'xml', xml: 'xml' };
  const modeOf = (name) => MODES[(name.split('.').pop() || '').toLowerCase()] || 'text/plain';
  const cmTheme = () => (CC.settings.get('theme') === 'light' ? 'default' : 'material-darker');

  const state = { projectId: null, files: {}, active: 'index.html', loading: false, autoRefresh: CC.store.get('cc.st.auto', true), device: 'desktop' };

  // ---------- editor ----------
  const editor = CodeMirror($('stEditor'), {
    value: '', mode: 'htmlmixed', theme: cmTheme(), lineNumbers: true, indentUnit: 2, tabSize: 2, matchBrackets: true, lineWrapping: false,
    extraKeys: { Tab: (cm) => cm.execCommand(cm.somethingSelected() ? 'indentMore' : 'insertSoftTab'), 'Ctrl-S': () => refreshPreview(), 'Cmd-S': () => refreshPreview() },
  });
  editor.on('change', () => {
    if (state.loading) return;
    state.files[state.active] = editor.getValue();
    scheduleSave();
    if (state.autoRefresh) schedulePreview();
  });
  CC.settings.onChange((k) => { if (k === 'theme') editor.setOption('theme', cmTheme()); if (k === 'editorFont') editor.refresh(); });

  function renderTabs() {
    const bar = $('stFiles');
    bar.textContent = '';
    for (const name of Object.keys(state.files)) {
      const tab = document.createElement('div');
      tab.className = `file-tab${name === state.active ? ' active' : ''}`;
      const open = document.createElement('button');
      open.type = 'button'; open.textContent = name;
      open.onclick = () => openFile(name);
      tab.append(open);
      if (name !== 'index.html') {
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'x'; del.textContent = '×'; del.setAttribute('aria-label', `Delete ${name}`);
        del.onclick = async () => { if (await CC.dialog.confirm(`Delete ${name}?`, 'You can undo AI changes, but not this.', { okText: 'Delete', danger: true })) deleteFile(name); };
        tab.append(del);
      }
      bar.append(tab);
    }
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'file-add'; add.textContent = '+ File';
    add.onclick = async () => {
      const name = await CC.dialog.prompt('New file name', 'page2.html', { okText: 'Create' });
      if (!name) return;
      if (!/^[\w][\w.-]*\.[a-z0-9]+$/i.test(name)) { CC.dialog.alert('That name won’t work', 'Use letters, numbers, dashes or dots, and an ending like .html, .css or .js.'); return; }
      if (state.files[name] == null) state.files[name] = '';
      openFile(name);
      scheduleSave();
    };
    bar.append(add);
  }

  function openFile(name) {
    if (state.files[name] == null) return;
    state.active = name;
    state.loading = true;
    editor.setOption('mode', modeOf(name));
    editor.setValue(state.files[name]);
    editor.clearHistory();
    state.loading = false;
    renderTabs();
    editor.refresh();
  }

  function writeFile(name, content) {
    state.files[name] = String(content);
    if (name === state.active) { state.loading = true; editor.setValue(state.files[name]); state.loading = false; }
    renderTabs();
    scheduleSave();
  }

  function deleteFile(name) {
    if (name === 'index.html') throw new Error('index.html is the main page and cannot be deleted.');
    delete state.files[name];
    if (state.active === name) openFile('index.html'); else renderTabs();
    scheduleSave();
    schedulePreview();
  }

  // ---------- projects ----------
  let saveTimer = null;
  function scheduleSave() {
    if (state.loading || !state.projectId) return;
    clearTimeout(saveTimer);
    $('stSaved').textContent = 'Saving…';
    saveTimer = setTimeout(saveNow, 500);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    if (!state.projectId) return;
    const ok = CC.projects.save(state.projectId, { files: state.files, active: state.active });
    $('stSaved').textContent = ok ? 'Saved ✓' : 'Not saved (storage full or blocked)';
  }

  const newData = (template = 'blank') => ({ files: { ...TEMPLATES[template].files }, active: 'index.html' });

  function openProject(id) {
    const meta = CC.projects.meta(id);
    if (!meta || meta.type !== 'app') return false;
    if (state.projectId && state.projectId !== id) saveNow();
    const data = CC.projects.get(id) || newData();
    state.projectId = id;
    state.files = data.files && data.files['index.html'] != null ? { ...data.files } : newData().files;
    $('stName').textContent = meta.name;
    $('stSaved').textContent = 'Saved ✓';
    CC.store.set('cc.st.current', id);
    openFile(state.files[data.active] != null ? data.active : 'index.html');
    clearConsole();
    refreshPreview();
    return true;
  }

  function newProject(name, template = 'blank') {
    return openProject(CC.projects.create('app', name || 'My app', newData(template)).id);
  }

  function firstProject() {
    const list = CC.projects.list('app');
    const last = CC.store.get('cc.st.current', null);
    if (last && list.some((p) => p.id === last)) return last;
    if (list.length) return list[0].id;
    return CC.projects.create('app', 'My first app', newData('blank')).id;
  }

  $('stRename').addEventListener('click', async () => {
    const name = await CC.dialog.prompt('Rename app', CC.projects.meta(state.projectId)?.name || '');
    if (name) { CC.projects.rename(state.projectId, name); $('stName').textContent = name; }
  });
  $('stTemplate').addEventListener('change', async (e) => {
    const t = e.target.value;
    e.target.value = '';
    if (!TEMPLATES[t]) return;
    const name = await CC.dialog.prompt(`New app from “${TEMPLATES[t].label}”`, TEMPLATES[t].label, { okText: 'Create' });
    if (name) newProject(name, t);
  });

  // ---------- preview ----------
  const clean = (p) => p.replace(/^\.\//, '').split(/[?#]/)[0];
  const capture = (token) => `<script>(()=>{const T=${JSON.stringify(token)};const s=(level,args)=>{try{parent.postMessage({ccPreview:T,level,text:args.map(a=>{if(typeof a==='string')return a;try{return JSON.stringify(a)}catch(e){return String(a)}}).join(' ')},'*')}catch(e){}};['log','info','warn','error'].forEach(l=>{const o=console[l];console[l]=(...a)=>{s(l,a);try{o.apply(console,a)}catch(e){}}});addEventListener('error',e=>s('error',[(e.message||'Error')+(e.lineno?' (line '+e.lineno+')':'')]));addEventListener('unhandledrejection',e=>s('error',['Unhandled promise rejection: '+((e.reason&&e.reason.message)||e.reason)]));window.alert=m=>s('warn',['alert() is not shown in the preview: '+m]);window.confirm=()=>{s('warn',['confirm() is not available in the preview']);return false};window.prompt=()=>{s('warn',['prompt() is not available in the preview']);return null};addEventListener('load',()=>setTimeout(()=>{try{parent.postMessage({ccPreview:T,level:'page',title:document.title,text:(document.body?document.body.innerText:'').slice(0,2000),elements:document.getElementsByTagName('*').length},'*')}catch(e){}},400));})();</script>`;

  /** Join the project's files into one HTML page. */
  function buildHtml(token) {
    let html = state.files['index.html'] || '<!DOCTYPE html><html><body></body></html>';
    html = html.replace(/<link\b[^>]*>/gi, (tag) => {
      const href = (tag.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
      const css = href != null ? state.files[clean(href)] : null;
      return css != null && /stylesheet/i.test(tag) ? `<style>\n${css}\n</style>` : tag;
    });
    html = html.replace(/<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a, src, b) => {
      const js = state.files[clean(src)];
      if (js == null) return tag;
      const type = /type\s*=\s*["']module["']/i.test(a + b) ? ' type="module"' : '';
      return `<script${type}>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;
    });
    if (token) {
      const tag = capture(token);
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
    }
    return html;
  }

  let token = '', previewTimer = null, logs = [];
  const listeners = new Set();
  function refreshPreview() {
    token = Math.random().toString(36).slice(2);
    logs = [];
    clearConsole();
    $('stFrame').srcdoc = buildHtml(token);
  }
  function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(refreshPreview, 700); }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.ccPreview !== token || e.source !== $('stFrame').contentWindow) return;
    logs.push(d);
    if (d.level !== 'page') consoleLine(d.level, d.text);
    listeners.forEach((fn) => fn(d));
  });

  function consoleLine(level, text) {
    const c = $('stConsole');
    const line = document.createElement('div');
    line.className = level;
    line.textContent = (level === 'error' ? '✖ ' : level === 'warn' ? '⚠ ' : '› ') + text;
    c.append(line);
    while (c.children.length > 300) c.firstChild.remove();
    c.scrollTop = c.scrollHeight;
    const errs = logs.filter((l) => l.level === 'error').length;
    $('stConsoleCount').textContent = errs ? `${errs} error${errs > 1 ? 's' : ''}` : '';
    $('stFixBtn').hidden = !errs;
    $('stShowErrs').textContent = errs ? `⚠ ${errs}` : '';
  }
  function clearConsole() { $('stConsole').textContent = ''; $('stConsoleCount').textContent = ''; $('stFixBtn').hidden = true; $('stShowErrs').textContent = ''; }

  /** Reload the preview and collect what it reports, for the AI. */
  function checkPreview() {
    return new Promise((resolve) => {
      refreshPreview();
      const mine = token;
      let pageInfo = null;
      const finish = () => {
        listeners.delete(onMsg);
        const relevant = mine === token ? logs : []; // a newer refresh replaced this one
        resolve({
          errors: relevant.filter((l) => l.level === 'error').map((l) => l.text),
          warnings: relevant.filter((l) => l.level === 'warn').map((l) => l.text),
          console: relevant.filter((l) => l.level === 'log' || l.level === 'info').map((l) => l.text).slice(0, 40),
          page_title: pageInfo?.title ?? null,
          visible_text: pageInfo?.text ?? '(the page did not finish loading)',
          element_count: pageInfo?.elements ?? 0,
          files: Object.keys(state.files),
        });
      };
      const timer = setTimeout(finish, 4000);
      const onMsg = (d) => { if (d.level === 'page') { pageInfo = d; clearTimeout(timer); setTimeout(finish, 600); } };
      listeners.add(onMsg);
    });
  }

  $('stRefresh').addEventListener('click', refreshPreview);
  $('stAuto').checked = state.autoRefresh;
  $('stAuto').addEventListener('change', (e) => { state.autoRefresh = e.target.checked; CC.store.set('cc.st.auto', state.autoRefresh); });
  $('stDevice').addEventListener('click', () => {
    state.device = state.device === 'desktop' ? 'phone' : 'desktop';
    $('stPreviewBox').classList.toggle('phone', state.device === 'phone');
    $('stDevice').textContent = state.device === 'phone' ? '🖥️ Desktop' : '📱 Phone';
  });
  function showPreview(on) {
    $('page-apps').classList.toggle('show-preview', on);
    $('stShow').hidden = on;
    $('stFull').hidden = !on;
    if (!on && $('page-apps').classList.contains('full-preview')) $('stFull').click();
  }
  $('stShow').addEventListener('click', () => { showPreview(true); refreshPreview(); });
  $('stHide').addEventListener('click', () => showPreview(false));
  $('stFull').addEventListener('click', () => {
    const on = $('page-apps').classList.toggle('full-preview');
    $('stFull').textContent = on ? '↙ Exit full view' : '⤢ Full view';
  });
  $('stClearConsole').addEventListener('click', clearConsole);
  $('stExport').addEventListener('click', () => {
    const name = (CC.projects.meta(state.projectId)?.name || 'app').replace(/[^\w-]+/g, '_');
    CC.download(`${name}.html`, buildHtml(null));
  });
  $('stFixBtn').addEventListener('click', () => {
    const errs = logs.filter((l) => l.level === 'error').map((l) => l.text).join('\n');
    chat.ask(`My app shows these errors in the console:\n${errs}\nCan you fix them?`);
  });

  CC.router.onShow((page) => {
    if (page !== 'apps') { saveNow(); return; }
    setTimeout(() => editor.refresh(), 0);
  });

  // ---------- AI helper ----------
  const snapshot = () => ({ files: { ...state.files }, active: state.active });
  const restore = (s) => { state.files = { ...s.files }; openFile(s.files[s.active] != null ? s.active : 'index.html'); scheduleSave(); refreshPreview(); };

  const ST_INSTRUCTIONS = () => `You are the AI app builder inside "App Studio", part of Code Creater. People (often beginners) describe a website, app or game and you build it for them, like a small coding agent.

How to work:
- If the idea is unclear, ask one or two short questions (what it's for, what it should look like); otherwise start building right away with sensible choices.
- The project is plain HTML, CSS and JavaScript files. index.html is the main page; link other files relatively (<link rel="stylesheet" href="style.css">, <script src="script.js"></script>). Usually keep to index.html, style.css and script.js.
- Use list_files / read_file to see what's there before changing an existing app. write_file always writes the WHOLE file. Keep the person's work unless they ask for something new.
- ALWAYS verify: after writing files, call check_preview. It returns errors, warnings, console output and the page's visible text. Fix every error and check again until it is clean and the visible text shows the app working. Never say it works without checking.
- Then reply briefly: what you built, how to use it, and one idea to try next. Don't paste code you already wrote to files.

Rules for the preview: it runs in a sandboxed frame. alert(), confirm() and prompt() don't work (build messages and inputs into the page instead). localStorage may be unavailable, so wrap it in try/catch. fetch() to other websites is blocked. Libraries may be loaded only from https://cdnjs.cloudflare.com, https://cdn.jsdelivr.net/npm/ or https://unpkg.com with an exact version. Make layouts work on phones (viewport meta, flexible widths). Make it look good: a clear colour scheme, readable fonts, comfortable spacing, friendly design.`;

  const chat = CC.ai.createChat({
    root: $('stChat'),
    title: 'AI app builder',
    placeholder: 'Describe the app or website you want…',
    greeting: "Hi! I'm your app builder ✨ What do you want to make? A game, a quiz, a to-do list, a website about your favourite thing… Describe it and I'll build it, then test it in the preview.",
    chips: [
      { label: '🎮 A clicker game', ask: 'Make a fun clicker game with upgrades and a score.' },
      { label: '❓ A quiz', ask: 'Make a 5-question quiz about space with a score at the end.' },
      { label: '🌐 A personal website', ask: 'Make a colourful personal homepage with an about me section, my hobbies and a contact section.' },
      { label: '🔧 Fix errors', ask: 'Check my app for errors and fix them.' },
    ],
    instructions: ST_INSTRUCTIONS,
    snapshot,
    restore,
    maxTurns: 20,
    tools: [
      { name: 'list_files', label: 'Looking at your files',
        description: 'List the files in the app with their sizes.',
        input_schema: { type: 'object', properties: {} },
        run: () => Object.entries(state.files).map(([name, text]) => ({ name, characters: text.length })) },
      { name: 'read_file', label: 'Reading a file',
        description: 'Read one file of the app.',
        input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
        run: ({ path }) => {
          const p = clean(String(path));
          if (state.files[p] == null) throw new Error(`There is no file called ${p}. Files: ${Object.keys(state.files).join(', ')}`);
          return state.files[p];
        } },
      { name: 'write_file', label: 'Writing a file', changes: true,
        description: 'Create a file or replace its whole content. Use plain relative names like index.html, style.css, script.js.',
        input_schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string', description: 'The complete file content.' } }, required: ['path', 'content'] },
        run: ({ path, content }) => {
          const p = clean(String(path));
          if (!/^[\w][\w.-]*\.[a-z0-9]+$/i.test(p)) throw new Error('Use a plain file name like script.js (no folders).');
          writeFile(p, content);
          if (p !== state.active && p === 'index.html') openFile(p);
          return { ok: true, path: p, characters: String(content).length };
        } },
      { name: 'delete_file', label: 'Deleting a file', changes: true,
        description: 'Delete a file (not index.html).',
        input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
        run: ({ path }) => { deleteFile(clean(String(path))); return { ok: true }; } },
      { name: 'check_preview', label: 'Testing it in the preview',
        description: 'Reload the live preview and report errors, warnings, console output, the page title and its visible text. Use after every change to verify the app works.',
        input_schema: { type: 'object', properties: {} },
        run: () => checkPreview() },
    ],
  });

  // ---------- start ----------
  openProject(firstProject());
  window.addEventListener('pagehide', saveNow);

  CC.studio = {
    openProject,
    newProject,
    currentId: () => state.projectId,
    ask: (text) => { CC.router.go('apps'); chat.ask(text); },
    templates: () => Object.entries(TEMPLATES).map(([id, t]) => ({ id, label: t.label })),
    writeFile,
    checkPreview,
  };
})();
