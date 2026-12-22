/* Hardware coding: blocks or code that drive the simulated robot (Sprite tab) or the board in a
 * circuit (Circuit & parts tab). The side tab picks the mode: Sprite mode uses Scratch-style robot
 * blocks and JavaScript/Python; Circuit mode uses Arduino blocks and Arduino C++ (see
 * arduino-blocks.js and circuitsim.js). Run runs whichever mode is open.
 *
 * Blocks view:  drag Blockly blocks; they're turned into JavaScript or Python as you go.
 * Code view:    write code by hand in a CodeMirror editor.
 * Run:          code runs in a Web Worker (Python through Pyodide). Robot commands are simulated
 *               there and animated on the stage (see robot.js).
 * Every change is saved into the open hardware project (see core.js).
 */
(() => {
  'use strict';
  const CC = window.CC;
  const $ = CC.$;
  const R = CC.robot;

  const LANGS = {
    javascript: { label: 'JavaScript', mode: 'javascript', ext: 'js', generator: () => javascript.javascriptGenerator },
    python:     { label: 'Python',     mode: 'python',     ext: 'py', generator: () => python.pythonGenerator },
    arduino:    { label: 'Arduino (C++)', mode: 'text/x-c++src', ext: 'ino', generator: null },
    pycircuit:  { label: 'Python (Pi / Pico)', mode: 'python', ext: 'py', generator: null },
  };

  const EXAMPLES = {
    javascript: {
      hello: `console.log("Hello, world!");\n`,
      loop: `let total = 0;\nfor (let i = 1; i <= 10; i++) {\n  total += i;\n  console.log("i =", i, "total =", total);\n}\n`,
      square: `// Draw a square with the robot's pen\nrobot.light("green");\nrobot.penDown();\nfor (let i = 0; i < 4; i++) {\n  robot.forward(50);\n  robot.turnRight(90);\n}\nrobot.send("I drew a square!");\n`,
      avoid: `// Drive around and turn away from walls and boxes\nrobot.light("green");\nrobot.onBump(() => robot.send("Ouch!"));\nfor (let i = 0; i < 60; i++) {\n  if (robot.somethingNear(25)) {\n    robot.light("red");\n    robot.beep("C5", 0.1);\n    robot.turnRight(90);\n    robot.light("green");\n  }\n  robot.forward(15);\n}\n`,
      line: `// Follow the black line with the two line sensors\nrobot.setSpeed(40);\nrobot.light("blue");\nwhile (robot.timer() < 20) {\n  if (robot.lineLeft()) robot.turnLeft(6);\n  else if (robot.lineRight()) robot.turnRight(6);\n  robot.forward(3);\n}\nrobot.melody("victory");\n`,
      dance: `// A little robot dance\nfor (let i = 0; i < 3; i++) {\n  robot.randomLight();\n  robot.spin(1);\n  robot.beep("E4", 0.2);\n  robot.forward(20);\n  robot.backward(20);\n}\nrobot.sayFor("Ta-da!", 2);\n`,
    },
    python: {
      hello: `print("Hello, world!")\n`,
      loop: `total = 0\nfor i in range(1, 11):\n    total += i\n    print("i =", i, "total =", total)\n`,
      square: `# Draw a square with the robot's pen\nrobot.light("green")\nrobot.pen_down()\nfor i in range(4):\n    robot.forward(50)\n    robot.turn_right(90)\nrobot.send("I drew a square!")\n`,
      avoid: `# Drive around and turn away from walls and boxes\nrobot.light("green")\nfor i in range(60):\n    if robot.something_near(25):\n        robot.light("red")\n        robot.beep("C5", 0.1)\n        robot.turn_right(90)\n        robot.light("green")\n    robot.forward(15)\n`,
      line: `# Follow the black line with the two line sensors\nrobot.set_speed(40)\nrobot.light("blue")\nwhile robot.timer() < 20:\n    if robot.line_left():\n        robot.turn_left(6)\n    elif robot.line_right():\n        robot.turn_right(6)\n    robot.forward(3)\nrobot.melody("victory")\n`,
      dance: `# A little robot dance\nfor i in range(3):\n    robot.random_light()\n    robot.spin(1)\n    robot.beep("E4", 0.2)\n    robot.forward(20)\n    robot.backward(20)\nrobot.say_for("Ta-da!", 2)\n`,
    },
  };

  // Starter: draw a small square with the pen.
  const STARTER_BLOCKS = {
    blocks: { languageVersion: 0, blocks: [{
      type: 'robot_when_start', x: 40, y: 40,
      next: { block: { type: 'robot_light', fields: { COLOR: 'green' },
        next: { block: { type: 'robot_pen', fields: { STATE: 'down' },
          next: { block: { type: 'robot_repeat', inputs: {
            TIMES: { shadow: { type: 'math_number', fields: { NUM: 4 } } },
            DO: { block: { type: 'robot_move', fields: { DIR: 'forward' }, inputs: { STEPS: { shadow: { type: 'math_number', fields: { NUM: 50 } } } },
              next: { block: { type: 'robot_turn', fields: { DIR: 'right' }, inputs: { DEG: { shadow: { type: 'math_number', fields: { NUM: 90 } } } } } } } },
          },
          next: { block: { type: 'robot_send', inputs: { TEXT: { shadow: { type: 'text', fields: { TEXT: 'I drew a square!' } } } } } } } } } } } },
    }] },
  };

  // New projects start empty: no blocks, no code, no parts.
  const EMPTY_BLOCKS = () => ({ blocks: { languageVersion: 0, blocks: [] } });
  const newProjectData = () => ({
    mode: 'sprite', scene: null, lang: 'javascript', view: 'blocks', blocks: EMPTY_BLOCKS(), circuitBlocks: EMPTY_BLOCKS(),
    buffers: { javascript: '', python: '', arduino: '', pycircuit: '' },
  });
  const modeOfSide = (side) => (side === 'robot' ? 'sprite' : side === 'circuit' ? 'circuit' : null);

  // ---------- state ----------
  const state = {
    projectId: null, view: 'blocks', side: CC.store.get('cc.side', 'robot'), lang: 'javascript', loading: false,
    mode: null, spriteLang: 'javascript', circuitLang: 'arduino', blocksByMode: { sprite: null, circuit: null }, buffers: { javascript: '', python: '', arduino: '', pycircuit: '' },
  };
  if (!['ai', 'robot', 'code', 'circuit'].includes(state.side)) state.side = 'robot';

  // ---------- Blockly ----------
  const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const txt = (t) => ({ shadow: { type: 'text', fields: { TEXT: t } } });
  const b = (type, inputs) => (inputs ? { kind: 'block', type, inputs } : { kind: 'block', type });

  const toolbox = {
    kind: 'categoryToolbox',
    contents: [
      ...R.TOOLBOX_CATEGORIES,
      { kind: 'sep' },
      { kind: 'category', name: 'Logic', categorystyle: 'logic_category', contents: [
        b('controls_if'), b('logic_compare'), b('logic_operation'), b('logic_negate'),
        b('logic_boolean'), b('logic_null'), b('logic_ternary'),
      ] },
      { kind: 'category', name: 'Loops', categorystyle: 'loop_category', contents: [
        b('controls_repeat_ext', { TIMES: num(10) }),
        b('controls_whileUntil'),
        b('controls_for', { FROM: num(1), TO: num(10), BY: num(1) }),
        b('controls_forEach'),
        b('controls_flow_statements'),
      ] },
      { kind: 'category', name: 'Math', categorystyle: 'math_category', contents: [
        b('math_number'),
        b('math_arithmetic', { A: num(1), B: num(1) }),
        b('math_single', { NUM: num(9) }),
        b('math_trig', { NUM: num(45) }),
        b('math_constant'),
        b('math_number_property', { NUMBER_TO_CHECK: num(0) }),
        b('math_round', { NUM: num(3.1) }),
        b('math_on_list'),
        b('math_modulo', { DIVIDEND: num(64), DIVISOR: num(10) }),
        b('math_constrain', { VALUE: num(50), LOW: num(1), HIGH: num(100) }),
        b('math_random_int', { FROM: num(1), TO: num(100) }),
        b('math_random_float'),
      ] },
      { kind: 'category', name: 'Text', categorystyle: 'text_category', contents: [
        b('text_print', { TEXT: txt('Hello!') }),
        b('text'),
        b('text_join'),
        b('text_append', { TEXT: txt('') }),
        b('text_length', { VALUE: txt('abc') }),
        b('text_isEmpty', { VALUE: txt('') }),
        b('text_indexOf', { FIND: txt('abc') }),
        b('text_charAt'),
        b('text_getSubstring'),
        b('text_changeCase', { TEXT: txt('abc') }),
        b('text_trim', { TEXT: txt('abc') }),
      ] },
      { kind: 'category', name: 'Lists', categorystyle: 'list_category', contents: [
        { kind: 'block', type: 'lists_create_with', extraState: { itemCount: 0 } },
        b('lists_create_with'),
        b('lists_repeat', { NUM: num(5) }),
        b('lists_length'), b('lists_isEmpty'), b('lists_indexOf'),
        b('lists_getIndex'), b('lists_setIndex'), b('lists_getSublist'),
        b('lists_split', { DELIM: txt(',') }),
        b('lists_sort'),
      ] },
      { kind: 'sep' },
      { kind: 'category', name: 'Variables', categorystyle: 'variable_category', custom: 'VARIABLE' },
      { kind: 'category', name: 'Functions', categorystyle: 'procedure_category', custom: 'PROCEDURE' },
    ],
  };

  const THEMES = {
    dark: Blockly.Theme.defineTheme('ccDark', {
      name: 'ccDark', base: Blockly.Themes.Classic, blockStyles: R.BLOCK_STYLES,
      componentStyles: {
        workspaceBackgroundColour: '#0f1115', toolboxBackgroundColour: '#171a21', toolboxForegroundColour: '#e6e8ee',
        flyoutBackgroundColour: '#1e222b', flyoutForegroundColour: '#cccccc', flyoutOpacity: 1,
        scrollbarColour: '#3a4050', scrollbarOpacity: 0.7, insertionMarkerColour: '#ffffff', insertionMarkerOpacity: 0.3, cursorColour: '#d0d0d0',
      },
    }),
    light: Blockly.Theme.defineTheme('ccLight', {
      name: 'ccLight', base: Blockly.Themes.Classic, blockStyles: R.BLOCK_STYLES,
      componentStyles: {
        workspaceBackgroundColour: '#f8fafc', toolboxBackgroundColour: '#ffffff', toolboxForegroundColour: '#1e293b',
        flyoutBackgroundColour: '#eef2f7', flyoutForegroundColour: '#334155', flyoutOpacity: 1,
        scrollbarColour: '#cbd5e1', scrollbarOpacity: 0.8, insertionMarkerColour: '#000000', insertionMarkerOpacity: 0.2, cursorColour: '#333333',
      },
    }),
  };
  const cmTheme = () => (CC.settings.get('theme') === 'light' ? 'default' : 'material-darker');

  // Make the "print" block produce console.log(...) in JavaScript instead of window.alert(...).
  javascript.javascriptGenerator.forBlock['text_print'] = (block, gen) => {
    const msg = gen.valueToCode(block, 'TEXT', javascript.Order.NONE) || "''";
    return `console.log(${msg});\n`;
  };

  const workspace = Blockly.inject('blocklyDiv', {
    toolbox,
    theme: THEMES[CC.settings.get('theme')] || THEMES.dark,
    renderer: 'zelos',
    media: 'media/', // Blockly's icons and sounds, kept in this repo
    trashcan: true,
    grid: { spacing: 24, length: 3, colour: '#8882', snap: true },
    zoom: { controls: true, wheel: true, startScale: Number(CC.settings.get('blockScale')) || 0.75 },
    move: { scrollbars: true, drag: true, wheel: false },
  });

  // ---------- CodeMirror editors ----------
  const editor = CodeMirror($('editorHost'), {
    value: '', mode: 'javascript', theme: cmTheme(), lineNumbers: true, indentUnit: 2, tabSize: 4, matchBrackets: true,
    extraKeys: {
      'Ctrl-Enter': () => run({ fromUser: true }),
      'Cmd-Enter': () => run({ fromUser: true }),
      Tab: (cm) => cm.execCommand(cm.somethingSelected() ? 'indentMore' : 'insertSoftTab'),
    },
  });
  editor.on('change', () => {
    state.buffers[state.lang] = editor.getValue();
    if (!state.loading && current) stop('■ Stopped: you changed the code.');
    scheduleSave();
  });

  const generatedView = CodeMirror($('generatedCode'), { value: '', mode: 'javascript', theme: cmTheme(), readOnly: true, lineNumbers: true });

  function applyEditorSettings() {
    const px = `${Number(CC.settings.get('editorFont')) || 14}px`;
    document.documentElement.style.setProperty('--editor-font', px);
    for (const cm of [editor, generatedView]) { cm.setOption('theme', cmTheme()); cm.refresh(); }
  }
  applyEditorSettings();
  CC.settings.onChange((k, v) => {
    if (k === 'theme') { workspace.setTheme(THEMES[v] || THEMES.dark); applyEditorSettings(); }
    if (k === 'editorFont') applyEditorSettings();
    if (k === 'blockScale') workspace.setScale(Number(v) || 0.75);
    if (k === 'animSpeed') { R.setSpeed(v); $('animSpeed').value = v; }
  });
  R.setSpeed(CC.settings.get('animSpeed'));
  $('animSpeed').value = CC.settings.get('animSpeed');

  // ---------- blocks → code ----------
  // Like Blockly's workspaceToCode, but event handlers ("when robot bumps") come first so they are
  // set up before the main program runs.
  function generateCode(lang = state.lang) {
    if (lang === 'arduino' || lang === 'pycircuit') {
      try { return CC.arduinoBlocks.generate(workspace); } catch (err) { return `// Could not generate code: ${err.message}`; }
    }
    const gen = LANGS[lang].generator();
    try {
      gen.init(workspace);
      const tops = workspace.getTopBlocks(true);
      tops.sort((a, c) => (c.type === 'robot_when_bump') - (a.type === 'robot_when_bump'));
      const parts = [];
      for (const block of tops) {
        let line = gen.blockToCode(block);
        if (Array.isArray(line)) line = gen.scrubNakedValue(line[0]);
        if (line) parts.push(line);
      }
      return gen.finish(parts.join('\n')).replace(/^\s+\n/, '').replace(/\n\s+$/, '\n').replace(/[ \t]+\n/g, '\n');
    } catch (err) {
      return `${lang === 'python' ? '#' : '//'} Could not generate code: ${err.message}`;
    }
  }

  function updateGenerated() {
    const code = generateCode();
    generatedView.setValue(code || (state.lang === 'python' ? '# Drag blocks in to generate code' : '// Drag blocks in to generate code'));
  }

  workspace.addChangeListener((e) => {
    if (e.isUiEvent || state.loading) return;
    // Changing the blocks that are running stops the run.
    if (current && current.source === 'blocks' && generateCode(current.lang) !== current.code) stop('■ Stopped: you changed the blocks.');
    updateGenerated();
    scheduleSave();
  });

  // ---------- projects ----------
  let saveTimer = null;
  // Nothing is created until there is something to keep: the first real change makes a project.
  function hasContent() {
    const has = (ws) => (ws?.blocks?.blocks || []).length > 0;
    const cur = Blockly.serialization.workspaces.save(workspace);
    const other = state.mode === 'circuit' ? state.blocksByMode.sprite : state.blocksByMode.circuit;
    return has(cur) || has(other) || Object.values(state.buffers).some((b) => String(b || '').trim()) || circuit.get().parts.length > 0;
  }
  function ensureProject() {
    if (state.projectId || state.loading || !hasContent()) return;
    state.projectId = CC.projects.create('hardware', 'My project', newProjectData()).id;
    CC.store.set('cc.hw.current', state.projectId);
    $('hwName').textContent = 'My project';
  }
  function scheduleSave() {
    if (state.loading) return;
    ensureProject();
    if (!state.projectId) return;
    clearTimeout(saveTimer);
    $('hwSaved').textContent = 'Saving…';
    saveTimer = setTimeout(saveNow, 500);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    if (!state.projectId) return;
    const cur = Blockly.serialization.workspaces.save(workspace);
    const ok = CC.projects.save(state.projectId, {
      mode: state.mode, scene: R.hasScenery() ? R.getScene() : null, lang: state.spriteLang, circuitLang: state.circuitLang, view: state.view, buffers: state.buffers,
      blocks: state.mode === 'circuit' ? state.blocksByMode.sprite : cur,
      circuitBlocks: state.mode === 'circuit' ? cur : state.blocksByMode.circuit,
      circuit: circuit.get(),
    });
    $('hwSaved').textContent = ok ? 'Saved ✓' : 'Not saved (storage full or blocked)';
  }

  function openProject(id) {
    const meta = CC.projects.meta(id);
    if (!meta || meta.type !== 'hardware') return false;
    if (state.projectId && state.projectId !== id) saveNow();
    stop();
    const data = { ...newProjectData(), ...(CC.projects.get(id) || {}) };
    state.loading = true;
    state.projectId = id;
    state.buffers = { javascript: '', python: '', arduino: '', pycircuit: '', ...data.buffers };
    state.blocksByMode = { sprite: data.blocks || EMPTY_BLOCKS(), circuit: data.circuitBlocks || EMPTY_BLOCKS() };
    state.spriteLang = data.lang === 'python' ? 'python' : 'javascript';
    state.circuitLang = data.circuitLang === 'pycircuit' ? 'pycircuit' : 'arduino';
    state.mode = null;
    setMode(modeOfSide(state.side) || (data.mode === 'circuit' ? 'circuit' : 'sprite'), true);
    setView(data.view === 'code' ? 'code' : 'blocks');
    circuit.set(data.circuit);
    setScene(data.scene);
    state.loading = false;
    $('hwName').textContent = meta.name;
    $('hwSaved').textContent = 'Saved ✓';
    CC.store.set('cc.hw.current', id);
    R.reset();
    updateGenerated();
    return true;
  }

  // Reopen the project that was open last. With none, start from a blank page (see ensureProject).
  function firstProject() {
    const list = CC.projects.list('hardware');
    const last = CC.store.get('cc.hw.current', null);
    if (last && list.some((p) => p.id === last)) return last;
    return null;
  }
  function openBlank() {
    stop();
    state.loading = true;
    state.projectId = null;
    state.buffers = { javascript: '', python: '', arduino: '', pycircuit: '' };
    state.blocksByMode = { sprite: EMPTY_BLOCKS(), circuit: EMPTY_BLOCKS() };
    state.spriteLang = 'javascript'; state.circuitLang = 'arduino';
    state.mode = null;
    setMode(modeOfSide(state.side) || 'sprite', true);
    setView('blocks');
    circuit.set(null);
    setScene(null);
    state.loading = false;
    $('hwName').textContent = 'New project';
    $('hwSaved').textContent = '';
    R.reset();
    updateGenerated();
  }

  $('hwRename').addEventListener('click', async () => {
    if (!state.projectId) { const n = await CC.dialog.prompt('Name your project', 'My project', { okText: 'Create' }); if (n) { state.projectId = CC.projects.create('hardware', n, newProjectData()).id; CC.store.set('cc.hw.current', state.projectId); $('hwName').textContent = n; saveNow(); } return; }
    const meta = CC.projects.meta(state.projectId);
    const name = await CC.dialog.prompt('Rename project', meta?.name || '');
    if (name) { CC.projects.rename(state.projectId, name); $('hwName').textContent = name; }
  });
  $('hwNew').addEventListener('click', async () => {
    const name = await CC.dialog.prompt('New hardware project', 'My project', { okText: 'Create' });
    if (!name) return;
    openProject(CC.projects.create('hardware', name, newProjectData()).id);
  });

  // ---------- views, side panel & language ----------
  function setView(view) {
    state.view = view;
    document.querySelectorAll('#page-hardware .tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
    document.querySelectorAll('#page-hardware .view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    if (view === 'blocks') Blockly.svgResize(workspace);
    else editor.refresh();
    scheduleSave();
  }

  function setSide(side) {
    state.side = side;
    CC.store.set('cc.side', side);
    document.querySelectorAll('#page-hardware .side-tab').forEach((t) => t.classList.toggle('active', t.dataset.side === side));
    document.querySelectorAll('#page-hardware .side-pane').forEach((p) => p.classList.toggle('active', p.id === `side-${side}`));
    if (side === 'code') generatedView.refresh();
    if (side === 'circuit') circuit.refresh();
    const mode = modeOfSide(side);
    if (mode) setMode(mode);
  }

  // Sprite mode: Scratch-style robot blocks, JavaScript or Python.
  // Circuit mode: Tinkercad-style Arduino blocks, Arduino C++, and Run simulates the circuit.
  function loadWorkspace(json, fallback) {
    workspace.clear();
    try { Blockly.serialization.workspaces.load(json || fallback, workspace); }
    catch (err) { console.warn('Could not load blocks:', err); workspace.clear(); Blockly.serialization.workspaces.load(fallback, workspace); }
  }
  function setMode(mode, force) {
    if (!force && mode === state.mode) return;
    if (current) stop();
    const was = state.loading;
    state.loading = true;
    if (state.mode) state.blocksByMode[state.mode] = Blockly.serialization.workspaces.save(workspace);
    state.mode = mode;
    const circ = mode === 'circuit';
    workspace.updateToolbox(circ ? CC.arduinoBlocks.toolbox : toolbox);
    loadWorkspace(state.blocksByMode[mode], EMPTY_BLOCKS());
    for (const o of $('language').options) { const c = o.value === 'arduino' || o.value === 'pycircuit'; o.hidden = circ ? !c : c; }
    $('serialForm').hidden = !circ;
    $('page-hardware').classList.toggle('circuit-mode', circ);
    setLang(circ ? state.circuitLang : state.spriteLang);
    state.loading = was;
    updateGenerated();
    scheduleSave();
  }
  function fillExamples() {
    const sel = $('exampleSelect');
    const list = state.mode === 'circuit'
      ? Object.entries(CC.circuitSim.EXAMPLES).filter(([, e]) => (state.lang === 'pycircuit') === (e.lang === 'python')).map(([k, e]) => [k, e.label])
      : [['square', 'Robot: draw a square'], ['avoid', 'Robot: avoid walls'], ['line', 'Robot: follow the line'], ['dance', 'Robot: dance'], ['hello', 'Hello world'], ['loop', 'Loop & math']];
    sel.innerHTML = '<option value="">Load example…</option>' + list.map(([k, l]) => `<option value="${k}">${CC.esc ? CC.esc(l) : l.replace(/&/g, '&amp;')}</option>`).join('');
  }

  function setLang(lang) {
    state.lang = lang;
    if (state.mode === 'circuit') state.circuitLang = lang; else state.spriteLang = lang;
    $('language').value = lang;
    $('genLangLabel').textContent = state.mode === 'circuit' ? 'Arduino (C++)' : LANGS[lang].label;
    fillExamples();
    const was = state.loading;
    state.loading = true; // setValue below fires 'change'
    editor.setOption('mode', LANGS[lang].mode);
    editor.setOption('indentUnit', lang === 'python' ? 4 : 2);
    editor.setValue(state.buffers[lang] || '');
    editor.clearHistory();
    state.loading = was;
    generatedView.setOption('mode', state.mode === 'circuit' ? 'text/x-c++src' : LANGS[lang].mode);
    updateGenerated();
    scheduleSave();
  }

  document.querySelectorAll('#page-hardware .tab').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));
  document.querySelectorAll('#page-hardware .side-tab').forEach((t) => t.addEventListener('click', () => setSide(t.dataset.side)));
  $('language').addEventListener('change', (e) => setLang(e.target.value));

  new ResizeObserver(() => Blockly.svgResize(workspace)).observe($('blocklyDiv'));
  CC.router.onShow((page) => {
    if (page !== 'hardware') { saveNow(); return; }
    setTimeout(() => { Blockly.svgResize(workspace); editor.refresh(); generatedView.refresh(); }, 0);
  });

  // ---------- buttons ----------
  $('toCodeBtn').addEventListener('click', () => {
    // Replaces the editor's code; Ctrl+Z in the editor brings the old code back.
    const code = generateCode();
    editor.setValue(code);
    setView('code');
    print('Code from your blocks is now in the editor (Ctrl+Z there to undo).', 'info');
  });

  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); flash(btn, 'Copied!'); }
    catch { flash(btn, 'Copy failed'); }
  }
  $('copyGenBtn').addEventListener('click', () => copy(generateCode(), $('copyGenBtn')));
  $('copyCodeBtn').addEventListener('click', () => copy(editor.getValue(), $('copyCodeBtn')));
  $('downloadBtn').addEventListener('click', () => {
    const name = (CC.projects.meta(state.projectId)?.name || 'program').replace(/[^\w-]+/g, '_');
    CC.download(`${name}.${LANGS[state.lang].ext}`, editor.getValue());
  });

  $('exampleSelect').addEventListener('change', (e) => {
    const ex = state.mode === 'circuit' ? CC.circuitSim.EXAMPLES[e.target.value]?.code : EXAMPLES[state.lang][e.target.value];
    e.target.value = '';
    if (ex) {
      // the line-following example needs a line to follow
      if (state.mode !== 'circuit' && /lineLeft|line_left/.test(ex) && !R.getScene().track.length) { setScene({ ...R.getScene(), line: 'oval' }); R.reset(); scheduleSave(); }
      editor.setValue(ex); setView('code');
    } // undo with Ctrl+Z
  });

  $('clearCodeBtn').addEventListener('click', () => { editor.setValue(''); }); // undo with Ctrl+Z
  $('clearOutBtn').addEventListener('click', () => { $('output').textContent = ''; $('askAiBtn').hidden = true; });
  $('runBtn').addEventListener('click', () => { R.unlockAudio(); run({ fromUser: true }); });
  $('stopBtn').addEventListener('click', () => stop('Stopped.'));
  // Shortcut: Ctrl + . (Cmd + . on a Mac) stops a running program, from anywhere on the Hardware page.
  document.addEventListener('keydown', (e) => {
    if (!(e.key === '.' && (e.ctrlKey || e.metaKey))) return;
    if (!current || !$('page-hardware').classList.contains('active') || document.querySelector('.modal-back')) return;
    e.preventDefault();
    stop('Stopped.');
  });
  $('resetRobotBtn').addEventListener('click', () => { stop(); R.reset(); });
  $('animSpeed').addEventListener('change', (e) => R.setSpeed(e.target.value));
  $('askAiBtn').addEventListener('click', () => {
    setSide('ai');
    chat.ask(`My program has this error:\n${lastError}\nCan you help me fix it?`);
  });

  function flash(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = old; }, 1200);
  }

  // ---------- output ----------
  const outputLines = [];
  let lastError = '';
  let serialOpen = false; // the last Output line is waiting for more Serial.print text
  function serialWrite(text, newline, cls) {
    const out = $('output');
    if (serialOpen && !cls && out.lastChild) {
      out.lastChild.textContent += text;
      outputLines[outputLines.length - 1] += text;
      out.scrollTop = out.scrollHeight;
    } else print(text, cls);
    serialOpen = !newline && !cls;
  }
  $('serialForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('serialIn').value;
    if (!circuit.simRunning()) { print('Start the simulation first, then send text to the board.', 'info'); return; }
    circuit.serialSend(`${t}\n`);
    $('serialIn').value = '';
  });
  function print(text, cls) {
    serialOpen = false;
    const out = $('output');
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    out.appendChild(line);
    while (out.children.length > 500) out.firstChild.remove();
    out.scrollTop = out.scrollHeight;
    outputLines.push(text);
    if (outputLines.length > 200) outputLines.shift();
    if (cls === 'err') { lastError = text; $('askAiBtn').hidden = false; }
  }
  const setStatus = (s) => { $('status').textContent = s; };

  // ---------- running code ----------
  // Each language runs in its own Web Worker so a bad loop can't freeze the page.
  // Ops from the worker go to the stage, which prints output in step with the animation.
  const workerCommon = () => `
    const WORLD = ${JSON.stringify(R.WORLD)};
    const MELODIES = ${JSON.stringify(R.MELODIES)};
    ${R.createRobot.toString()}
    let buf = [];
    const flush = () => { if (buf.length) { postMessage({ type: 'ops', ops: buf }); buf = []; } };
    const emit = (op) => { buf.push(op); if (buf.length >= 400) flush(); };
    // Turn the special stop signals into friendly messages.
    const report = (text) => {
      if (text.includes('__TIME_LIMIT__')) emit({ t: 'info', text: '⏱️ The robot ran for 5 minutes, which is the limit, so it stopped.' });
      else if (text.includes('__STOP__')) emit({ t: 'info', text: '■ The program stopped itself.' });
      else emit({ t: 'err', text });
    };
  `;

  const jsWorkerSrc = () => `${workerCommon()}
    const fmt = (args) => args.map((x) => {
      if (typeof x === 'string') return x;
      try { return JSON.stringify(x); } catch { return String(x); }
    }).join(' ');
    console.log = console.info = console.debug = console.warn = (...a) => emit({ t: 'out', text: fmt(a) });
    console.error = (...a) => emit({ t: 'err', text: fmt(a) });
    self.window = self;
    self.alert = (m) => emit({ t: 'out', text: String(m) });
    self.prompt = () => { emit({ t: 'err', text: 'prompt() is not available here.' }); return ''; };
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    onmessage = async (e) => {
      const robot = createRobot(emit, WORLD, MELODIES);
      try { await new AsyncFunction('robot', e.data)(robot); }
      catch (err) { report(err && err.name ? err.name + ': ' + err.message : String(err)); }
      robot._finish();
      emit({ t: 'done', summary: robot._summary() });
      flush();
    };
    postMessage({ type: 'ready' });
  `;

  const pyWorkerSrc = () => `${workerCommon()}
    importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');
    let py;
    const ready = (async () => {
      py = await loadPyodide();
      py.setStdout({ batched: (s) => emit({ t: 'out', text: s }) });
      py.setStderr({ batched: (s) => emit({ t: 'err', text: s }) });
      postMessage({ type: 'ready' });
    })().catch((err) => postMessage({ type: 'fatal', text: 'Could not load Python: ' + err }));
    onmessage = async (e) => {
      await ready;
      const robot = createRobot(emit, WORLD, MELODIES);
      const scope = py.globals.get('dict')();
      scope.set('robot', robot);
      try { await py.runPythonAsync(e.data, { globals: scope }); }
      catch (err) {
        const msg = String(err.message || err);
        if (msg.includes('__TIME_LIMIT__') || msg.includes('__STOP__')) report(msg);
        else {
          // Keep the useful end of a Python traceback.
          const lines = msg.trim().split('\\n');
          const from = lines.findIndex((l) => l.includes('File "<exec>"'));
          report((from >= 0 ? lines.slice(from) : lines.slice(-3)).join('\\n'));
        }
      }
      finally { scope.destroy(); }
      robot._finish();
      emit({ t: 'done', summary: robot._summary() });
      flush();
    };
  `;

  const TIMEOUT_MS = 10000;
  const workers = { javascript: null, python: null };
  // The workers carry a copy of the preview's line and boxes, so a changed scene needs fresh ones.
  function setScene(scene) {
    const before = JSON.stringify(R.getScene());
    const notes = R.setScene(scene);
    if (JSON.stringify(R.getScene()) !== before) for (const l of Object.keys(workers)) { try { workers[l]?.terminate(); } catch { /* gone */ } workers[l] = null; }
    return notes;
  }
  let current = null; // the run in progress

  function makeWorker(lang) {
    const src = lang === 'python' ? pyWorkerSrc() : jsWorkerSrc();
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.ready = false;
    w.onmessage = ({ data }) => {
      const run = current && current.worker === w ? current : null;
      if (data.type === 'ready') {
        w.ready = true;
        if (run) { setStatus('running…'); armTimeout(run); }
      } else if (data.type === 'fatal') {
        print(data.text, 'err');
        workers[lang] = null;
        if (run) endRun(run, { errors: [data.text] });
      } else if (data.type === 'ops' && run) {
        for (const op of data.ops) collect(run, op);
        R.enqueue(data.ops);
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (current && current.worker === w) { print(e.message || 'Worker error', 'err'); endRun(current, { errors: [e.message] }); }
    };
    return w;
  }

  // Build up the result the AI helper gets back from run_program.
  function collect(run, op) {
    const r = run.result;
    if (op.t === 'out') r.output.push(op.text);
    else if (op.t === 'err') r.errors.push(op.text);
    else if (op.t === 'info') r.notes.push(op.text);
    else if (op.t === 'msg') r.robot.messages.push(op.text);
    else if (op.t === 'bump') r.robot.bumps++;
    else if (op.t === 'f') r.robot.used = true;
    else if (op.t === 'light') r.robot.light = op.c;
    else if (op.t === 'say') r.robot.said = op.text;
    else if (op.t === 'done') {
      clearTimeout(run.timer);
      run.workerDone = true;
      Object.assign(r.robot, op.summary);
      run.resolve(finalResult(run));
    }
  }

  function finalResult(run, extra = {}) {
    const r = run.result;
    const out = {
      language: run.lang,
      source: run.source,
      output: r.output.slice(0, 80).join('\n') + (r.output.length > 80 ? `\n…(${r.output.length - 80} more lines)` : ''),
      errors: r.errors,
      notes: r.notes,
      ...extra,
    };
    if (r.robot && (r.robot.used || r.robot.light || r.robot.said || r.robot.messages.length)) {
      out.robot = {
        start: { x: R.WORLD.start.x, y: R.WORLD.start.y, heading: 0 },
        end: { x: r.robot.x, y: r.robot.y, heading: r.robot.heading },
        bumps_into_walls_or_boxes: r.robot.bumps,
        animation_seconds: r.robot.seconds,
        last_light: r.robot.light || 'off',
        last_said: r.robot.said || '',
        messages_sent: r.robot.messages.slice(0, 20),
      };
    }
    return out;
  }

  function armTimeout(run) {
    clearTimeout(run.timer);
    run.timer = setTimeout(() => stop(`Stopped: took longer than ${TIMEOUT_MS / 1000}s. Is there a loop that never waits or moves?`), TIMEOUT_MS);
  }

  /** Run the program. Resolves with a summary as soon as the code has finished (the animation may still be playing). */
  function run({ source, fromUser = false } = {}) {
    if (state.mode === 'circuit') return runCircuit({ source, fromUser });
    stop();
    const lang = state.lang;
    source = source || (state.view === 'blocks' ? 'blocks' : 'editor');
    const code = source === 'blocks' ? generateCode(lang) : editor.getValue();
    if (!code.trim()) {
      print('Nothing to run.', 'info');
      return Promise.resolve({ errors: ['There is no code to run yet.'] });
    }

    R.reset();
    $('askAiBtn').hidden = true;
    print(`— running ${LANGS[lang].label} (${source === 'blocks' ? 'from blocks' : 'from editor'}) —`, 'info');
    if (fromUser && /\brobot\./.test(code)) setSide('robot');

    if (!workers[lang]) workers[lang] = makeWorker(lang);
    const worker = workers[lang];

    return new Promise((resolve) => {
      current = {
        lang, source, worker, resolve, timer: null, workerDone: false, code,
        result: { output: [], errors: [], notes: [], robot: { bumps: 0, used: false, messages: [] } },
      };
      $('runBtn').disabled = true;
      $('stopBtn').disabled = false;
      if (worker.ready) { setStatus('running…'); armTimeout(current); }
      else setStatus(lang === 'python' ? 'loading Python (first run takes a few seconds)…' : 'starting…');
      worker.postMessage(code);
    });
  }

  // Circuit mode: simulate the circuit, with the code running on its board. It keeps running
  // until Stop, or until the circuit or the code changes.
  function runCircuit({ source, fromUser }) {
    stop();
    source = source || (state.view === 'blocks' ? 'blocks' : 'editor');
    const code = source === 'blocks' ? generateCode('arduino') : editor.getValue();
    const codeLang = source === 'blocks' ? 'arduino' : state.lang;
    $('askAiBtn').hidden = true;
    if (fromUser && state.side !== 'circuit') setSide('circuit');
    const run = { circuit: true, lang: 'arduino', source, code, resolve: null, timer: null, result: { output: [], errors: [], notes: [] } };
    const done = new Promise((res) => { run.resolve = res; });
    current = run;
    $('runBtn').disabled = true;
    $('stopBtn').disabled = false;
    setStatus('simulating…');
    print(`— simulating the circuit (code ${source === 'blocks' ? 'from blocks' : 'from editor'}) —`, 'info');
    if (!circuit.get().parts.length) print('The circuit is empty: add parts in the Circuit & parts tab.', 'info');
    else if (!code.trim()) print('No code yet: the circuit runs, but a board has nothing to do. Write code or drag blocks in.', 'info');
    const board = circuit.startSim(code, {
      lang: codeLang === 'pycircuit' ? 'python' : 'arduino',
      onSerial: (text, newline, cls) => { if (current === run) { serialWrite(text, newline, cls); run.result.output.push(text); } },
      onError: (m) => { if (current === run) { print(m, 'err'); run.result.errors.push(m); } },
    });
    if (board) run.result.notes.push(`The code runs on ${board}.`);
    // For the AI helper: report what is happening after a few seconds (the simulation keeps going).
    run.timer = setTimeout(() => run.resolve(finalResult(run, { simulation: circuit.simReport(), still_running: true })), 3000);
    return done;
  }

  // The stage calls this for ops that aren't robot movement, in step with the animation.
  R.setOnOp((op) => {
    if (op.t === 'out') print(op.text);
    else if (op.t === 'err') { print(op.text, 'err'); if (CC.settings.get('robotMessages')) R.feed('😵 My program hit an error.', 'bad'); }
    else if (op.t === 'info') { print(op.text, 'info'); R.feed(op.text); }
    else if (op.t === 'msg') print(`🤖 ${op.text}`, 'msg');
    else if (op.t === 'done') {
      if (CC.settings.get('robotMessages') && current?.result.robot.used && !current.result.errors.length) R.feed('✅ All done!', 'good');
      if (current && current.workerDone) finishUi();
    }
  });

  function finishUi() {
    current = null;
    $('runBtn').disabled = false;
    $('stopBtn').disabled = true;
    setStatus('');
  }

  function endRun(run, extra) {
    clearTimeout(run.timer);
    run.resolve(finalResult(run, extra)); // a promise ignores a second resolve
    if (current === run) finishUi();
  }

  function stop(message) {
    if (!current) return;
    const run = current;
    if (run.circuit) { circuit.stopSim(message || null); return; } // onSimEnd finishes the run
    if (!run.workerDone) {
      run.worker.terminate();
      if (workers[run.lang] === run.worker) workers[run.lang] = null; // a fresh worker is made next time
    }
    R.halt();
    if (message) print(message, 'err');
    endRun(run, { stopped: message || 'Stopped because another run started.' });
  }

  // ---------- AI helper ----------
  function snapshot() {
    return { mode: state.mode, spriteLang: state.spriteLang, circuitLang: state.circuitLang, view: state.view, buffers: { ...state.buffers }, blocksByMode: { ...state.blocksByMode, [state.mode]: Blockly.serialization.workspaces.save(workspace) }, circuit: circuit.get() };
  }
  function restore(s) {
    state.loading = true;
    state.buffers = { ...s.buffers };
    state.blocksByMode = { ...s.blocksByMode };
    state.spriteLang = s.spriteLang;
    state.circuitLang = s.circuitLang || 'arduino';
    state.mode = null;
    setMode(s.mode, true);
    if (modeOfSide(state.side) && modeOfSide(state.side) !== s.mode) setSide(s.mode === 'circuit' ? 'circuit' : 'robot');
    setView(s.view);
    circuit.set(s.circuit);
    state.loading = false;
    updateGenerated();
    saveNow();
  }
  function setCode(lang, code) {
    if (!LANGS[lang]) throw new Error('language must be javascript, python, arduino or pycircuit');
    if (lang === 'arduino' || lang === 'pycircuit') setSide('circuit');
    else if (state.mode === 'circuit') setSide('robot');
    if (lang !== state.lang) setLang(lang);
    editor.setValue(String(code));
    setView('code');
    return { ok: true, language: lang, lines: editor.lineCount() };
  }
  function loadBlocks(json) {
    if (typeof json === 'string') json = JSON.parse(json);
    if (json && Array.isArray(json.blocks)) json = { ...json, blocks: { languageVersion: 0, blocks: json.blocks } };
    const before = Blockly.serialization.workspaces.save(workspace);
    try {
      workspace.clear();
      Blockly.serialization.workspaces.load(json, workspace);
    } catch (err) {
      workspace.clear();
      Blockly.serialization.workspaces.load(before, workspace);
      throw new Error(`Those blocks could not be loaded: ${err.message}`);
    }
    setView('blocks');
    workspace.scrollCenter();
    return { ok: true, block_count: workspace.getAllBlocks(false).length, generated_code: generateCode() };
  }

  const HW_INSTRUCTIONS = () => `You are the friendly coding helper in the "Hardware coding" part of Code Creater, a website where people (often beginners and kids) make programs with drag-and-drop blocks or by typing JavaScript or Python to drive a simulated robot.

How to help:
- If the person hasn't said what they want, ask what they would like the robot to do. Ask at most one or two short questions when the idea is unclear; otherwise just build it.
- Build with your tools: build_blocks when they use blocks or are a beginner, write_code when they want typed code. Use get_workspace first if you need to see what they have, and keep their work unless they asked for something new.
- ALWAYS verify: after writing code or blocks, call run_program, read the output, errors, notes and robot result, and fix problems before saying it works. Never claim it works without running it.
- Then explain briefly what the program does and suggest one small next idea. Put code in \`\`\` fences only when showing code they should read; don't paste code you already put in the editor.

The robot world: arena 480 x 320 steps, origin top-left, y grows downward. Robot starts at x=240, y=250 facing right (direction 0; turning right increases direction; 90 = down, 270 = up). Robot radius 14. An oval black line loop: straights at y=70 and y=250 from x=150 to x=330, joined by half circles of radius 90 centred at (150,160) and (330,160); the robot starts ON the bottom straight. Orange boxes: x 215-265 y 135-185 (inside the loop), x 405-463 y 16-56, x 16-76 y 262-304. Walls around the edge. The robot stops a move when it bumps something.

Robot commands (JavaScript camelCase; Python uses the snake_case form, e.g. turn_left):
- Movement: forward(steps), backward(steps), forwardFor(seconds), turnLeft(deg), turnRight(deg), pointIn(direction), driveTo(x, y), driveUntilNear(steps), spin(times), setSpeed(1-100), changeSpeed(by), reset()
- The Sprite preview starts empty (just walls). To make a line-following track or boxes to bump into, call set_scene yourself (the preview is 480 wide and 320 high; the robot starts at x 240, y 250 facing right). Line sensors only see the black line you draw, and somethingNear()/distance() only see boxes and the walls, so set the scene BEFORE you write a line-following or obstacle program. People can simply ask you for "a maze", "a track", "some boxes" or "a figure of eight".
- Sensors: distance(), somethingNear(steps) -> bool, touching(), lineLeft(), lineCenter(), lineRight() (true when that floor sensor sees the black line), colorUnder() -> "black"|"white", x(), y(), heading(), speed(), timer() (seconds), resetTimer()
- Lights & sound: light("red"|"green"|"blue"|"yellow"|"purple"|"white"), lightOff(), randomLight(), blink(colour, times), beep("C4".."E5", seconds), melody("happy"|"sad"|"alarm"|"victory"), say(text), sayFor(text, seconds), think(text), send(text) (sends a short message to the robot's message feed)
- Pen: penDown(), penUp(), penColor(colour), penSize(n), changePenSize(by), stamp(), clearDrawing()
- Control: wait(seconds), stop(), onBump(function) (runs the function every time the robot bumps)
- A loop that never moves or waits will be stopped after 10 seconds; in code, put robot.wait(0.02) in such loops. Programs are simulated instantly then animated; there is a 5-minute animation limit (forever loops end there). console.log / print text appears in Output. prompt()/input() are not available.
- Line following that works: setSpeed(40), loop: if lineLeft() turnLeft(6) else if lineRight() turnRight(6); then forward(3).

Blocks (for build_blocks) use Blockly JSON serialization: {"blocks":{"languageVersion":0,"blocks":[ topBlock, ... ]},"variables":[{"name":"n","id":"v1"}]}. A block: {"type":..., "x":40, "y":40 (top blocks only), "fields":{...}, "inputs":{"NAME":{"block":{...}} or {"shadow":{...}}}, "next":{"block":{...}}}. Statement inputs (DO, ELSE) hold {"block":...} with a "next" chain. Number inputs use a shadow {"shadow":{"type":"math_number","fields":{"NUM":10}}}; text inputs {"shadow":{"type":"text","fields":{"TEXT":"hi"}}}. Start scripts with robot_when_start.
Robot blocks:
- Events: robot_when_start (hat, next chain is the program), robot_when_bump (statement DO runs on every bump)
- Movement: robot_move (fields DIR forward|backward; input STEPS), robot_move_secs (SECS), robot_turn (fields DIR right|left; input DEG), robot_point (DEG), robot_drive_to (X, Y), robot_drive_until (DIST), robot_spin (TIMES), robot_speed (SPEED), robot_change_speed (BY), robot_reset
- Sensors (values): robot_distance, robot_near (input DIST; boolean), robot_touching, robot_line (fields SIDE left|center|right; boolean), robot_color_under (text), robot_position (fields WHAT x|y|heading|speed), robot_timer; statement robot_reset_timer
- Lights & sound: robot_light (fields COLOR red|green|blue|yellow|purple|white), robot_light_off, robot_light_random, robot_blink (fields COLOR; input TIMES), robot_beep (fields NOTE C4..E5; input SECS), robot_melody (fields TUNE happy|sad|alarm|victory), robot_say (TEXT), robot_say_for (TEXT, SECS), robot_think (TEXT), robot_send (TEXT)
- Pen: robot_pen (fields STATE down|up), robot_pen_color (fields COLOR), robot_pen_size (SIZE), robot_change_pen_size (BY), robot_stamp, robot_clear
- Control & timing: robot_wait (SECS), robot_wait_until (COND boolean), robot_forever (statement DO; nothing can attach below), robot_repeat (TIMES, statement DO), robot_repeat_until (COND, DO), robot_if (COND, DO), robot_if_else (COND, DO, ELSE), robot_stop
Standard blocks: logic_compare (fields OP EQ|NEQ|LT|LTE|GT|GTE; inputs A B), logic_operation (OP AND|OR; A B), logic_negate (BOOL), logic_boolean (BOOL TRUE|FALSE), math_number (NUM), math_arithmetic (OP ADD|MINUS|MULTIPLY|DIVIDE|POWER; A B), math_random_int (FROM TO), text (TEXT), text_join (extraState {"itemCount":2}; ADD0 ADD1), text_print (TEXT), variables_set (fields VAR {"id":varId}; input VALUE), variables_get (fields VAR {"id":varId}), math_change (fields VAR {"id":varId}; input DELTA). Declare every variable in "variables" and refer to it by id.

Two modes, picked by the side tab:
- Sprite mode (the "Sprite" tab): the robot stage above, with Scratch-style robot blocks and JavaScript or Python.
- Circuit mode (the "Circuit & parts" tab): a Tinkercad-style board where people place real electronics parts, wire them, and press Run (or "Start simulation") to simulate it. Electricity really flows: LEDs light (and burn out without a resistor), motors spin, servos turn, buzzers beep, relays click, LCDs and NeoPixels show what the code sends. While it runs, people click buttons/switches and move sliders for sensors (knob, light, temperature, distance…). The board (Arduino Uno/Nano/Mega, ESP32, Pico, micro:bit) runs Arduino C++ from the code editor (language "arduino") or from Arduino blocks. Serial.print output appears in Output, and people can type into the serial box. Any change to the circuit, blocks or code stops the run.
Arduino code that works in the simulator: setup()/loop(), pinMode, digitalWrite, digitalRead, analogRead (0–1023 for 0–5V), analogWrite (PWM pins 3,5,6,9,10,11 on Uno), delay, millis, tone/noTone, pulseIn (ultrasonic ECHO), shiftOut (74HC595), map, constrain, random, Serial (print/println/available/read/readString/parseInt), Servo (attach/write), LiquidCrystal and LiquidCrystal_I2C (init/begin/backlight/clear/setCursor/print), Adafruit_NeoPixel (begin/setPixelColor/Color/ColorHSV/show/clear/fill/setBrightness), DHT (readTemperature/readHumidity). Pins are numbers (13) or A0–A5. A button wired pin → button → GND needs pinMode(pin, INPUT_PULLUP) and reads LOW when pressed. A floating input reads LOW.
Arduino blocks (circuit mode, for build_blocks): hats ard_on_start (next chain = setup) and ard_forever (statement DO = loop; loose stacks also go in loop). Output: ard_builtin_led (fields STATE HIGH|LOW), ard_digital_write (fields PIN "0".."13"|"A0".."A5", STATE), ard_analog_write (fields PIN "3"|"5"|"6"|"9"|"10"|"11"; input VALUE), ard_servo (fields PIN; input ANGLE), ard_tone (fields PIN; inputs FREQ, SECS), ard_no_tone (PIN), ard_rgb (fields R G B pins, COLOUR one of #ff0000 #00ff00 #0000ff #ffff00 #ff8000 #8000ff #ff40a0 #00ffff #ffffff #000000), ard_serial_print (input TEXT; fields NL "ln"|""), ard_lcd_print (input TEXT; fields ROW "0"|"1", COL number), ard_lcd_clear, ard_neopixel (input INDEX; fields PIN, COLOUR). Input (values): ard_digital_read (PIN), ard_button (PIN; boolean, uses INPUT_PULLUP), ard_analog_read (PIN "A0".."A5"), ard_ultrasonic (fields TRIG, ECHO, UNIT cm|in), ard_temp (PIN; TMP36 °C), ard_millis (UNIT ms|s), ard_serial_available, ard_serial_read. Notation: ard_comment (field TEXT). Control: ard_wait (input TIME; field UNIT s|ms), ard_wait_until (COND), controls_repeat_ext (TIMES, DO), controls_whileUntil (fields MODE WHILE|UNTIL; BOOL, DO), controls_if (IF0, DO0, extraState {"hasElse":true} adds ELSE), controls_for (fields VAR; FROM TO BY DO), controls_flow_statements. Math: ard_high_low (STATE), ard_map (VALUE FL FH TL TH), logic_*, math_number, math_arithmetic, math_modulo, math_constrain, math_random_int, math_single, math_round, text, text_join; variables_set/variables_get/math_change.
ASK BEFORE BUILDING A CIRCUIT. When someone asks for code or blocks "for a circuit" (for example "make code for a traffic light on an Arduino Uno"), give them the code or blocks only. Never call build_circuit on your own for that. First look at what is already on the board with get_circuit and write code that matches those pins. If the board is empty or doesn't match, finish the code, list the parts and the wiring in plain words (for example "red LED on pin 13 through 220Ω, cathodes to GND"), and then ask: "Do you want me to build this circuit on the board for you too?". Call build_circuit only when they clearly ask you to build, place, wire or draw the circuit, or when they answer yes to that question. Never replace or clear a circuit they already made without asking. Don't call run_program in circuit mode when the board is empty.
Building circuits (only once they have asked or agreed): use get_circuit to see it and build_circuit to make one. Good habits: a resistor (220 or 330) in series with every LED; LED anode (+) towards the pin, cathode (−) to GND; GND of every part joined to the board's GND; motors through a driver (l298n, l293d) or transistor/MOSFET with its own battery, never straight from a pin; 3.3V parts (esp01, rfid) on 3V3. Coordinates are in units where 10 = one breadboard hole; lay parts out left to right with space between them. Every pin takes ONE wire only (the editor refuses a second wire on the same pin, and build_circuit fails): to give several parts the same net use different pins of the board (it has several GND pins) or a breadboard rail/row. Wire colours: red for power, black for GND, others for signals. Simplest reliable layout: place parts apart and wire pin to pin directly; use a breadboard (holes like "bb1.a5"; every hole in a column is joined) whenever more than one thing must share a pin or GND/5V and the board has no spare pin. After building, read connected_groups to check every connection is what you meant, then write the code (write_code with language "arduino", or build_blocks with mode "circuit"), then run_program and read the simulation report (LED states, warnings, serial output) to check it really works.
Parts (type: name. pins):
${CC.circuit.catalogText()}`;

  // ---------- circuit builder (side panel) ----------
  const circuit = CC.circuit.create({
    root: $('side-circuit'),
    onChange: () => scheduleSave(),
    onRun: () => { setSide('circuit'); run({ fromUser: true }); },
    onStop: () => stop('■ Stopped.'),
    onSimEnd: (reason) => {
      const run = current;
      if (!run?.circuit) return;
      if (reason) print(reason, 'info');
      endRun(run, { simulation: null, stopped: reason || 'Stopped.' });
    },
  });

  const chat = CC.ai.createChat({
    root: $('side-ai'),
    title: 'AI coding helper',
    greeting: "Hi! I'm your hardware coding helper. I can make the sprite robot follow lines and draw, or build a real circuit with an Arduino and make it run. What do you want to make?",
    chips: [
      { label: '🛤️ Follow the line', ask: 'Make my robot follow the black line using blocks.' },
      { label: '🧱 Avoid walls', ask: 'Make my robot drive around forever without crashing, using blocks. It should send a message when it turns.' },
      { label: '⭐ Draw a star', ask: 'Make my robot draw a colourful star with the pen.' },
      { label: '💡 Blink an LED', ask: 'Build a circuit with an Arduino Uno, a resistor and an LED, and make the LED blink.' },
      { label: '✅ Check my program', ask: 'Check my program and tell me if it works.' },
    ],
    instructions: HW_INSTRUCTIONS,
    snapshot,
    restore,
    putCode: (code, lang) => setCode(LANGS[lang] ? lang : state.lang, code),
    codeLangOf: (fence) => (/py/i.test(fence) ? 'python' : /js|javascript/i.test(fence) ? 'javascript' : state.lang),
    onAsk: () => setSide('ai'),
    tools: [
      { name: 'get_workspace', label: 'Looking at your program',
        description: 'See what the person has: the mode (sprite or circuit), chosen language, open view (blocks or code), the editor code, the blocks (Blockly JSON), the code the blocks generate, and recent Output lines.',
        input_schema: { type: 'object', properties: {} },
        run: () => {
          const blocks = JSON.stringify(Blockly.serialization.workspaces.save(workspace));
          return {
            mode: state.mode, language: state.lang, open_view: state.view, editor_code: editor.getValue(),
            blocks_json: blocks.length > 15000 ? `${blocks.slice(0, 15000)}…(cut)` : blocks,
            code_from_blocks: generateCode(), recent_output: outputLines.slice(-20).join('\n'),
          };
        } },
      { name: 'get_scene', label: 'Looking at the preview',
        description: 'See what is in the Sprite preview: the black line (list of [x,y] points) and the boxes ({x,y,w,h}). The preview is 480 wide and 320 high; (0,0) is the top-left corner; the robot starts at x 240, y 250 facing right.',
        input_schema: { type: 'object', properties: {} },
        run: () => ({ width: 480, height: 320, robot_start: R.WORLD.start, ...R.getScene() }) },
      { name: 'set_scene', label: 'Setting up the preview', changes: true,
        description: 'Draw things in the Sprite preview, replacing what is there. "track" is the black line the line sensors can follow: a list of [x,y] points joined by straight segments (use many points for curves; ~30 units apart; the line is 10 wide, and the robot is about 28 wide, so keep turns gentle). "line":"oval" gives a ready-made oval loop instead. "obstacles" are boxes {x,y,w,h} (the robot bumps into them and distance()/somethingNear() see them); keep them off the robot start (240,250) and leave gaps of at least 50 for the robot to pass. Pass empty values to clear. Build a maze with boxes as walls. Use it BEFORE writing a program that needs a line or boxes.',
        input_schema: { type: 'object', properties: {
          line: { type: 'string', enum: ['oval'] },
          track: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
          obstacles: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['x', 'y', 'w', 'h'] } },
        } },
        run: (spec) => { stop(); const notes = setScene(spec || {}); R.reset(); setSide('robot'); scheduleSave(); return { ok: true, ...(notes.length ? { notes } : {}), ...R.getScene() }; } },
      { name: 'write_code', label: 'Writing code', changes: true,
        description: 'Replace the code in the text editor and switch to the Code view. language "arduino" is C++ for the board in the circuit and "pycircuit" is Python for a Raspberry Pi / Pico / ESP32 in the circuit (both switch to the Circuit & parts tab); javascript/python drive the sprite robot.',
        input_schema: { type: 'object', properties: { language: { type: 'string', enum: ['javascript', 'python', 'arduino', 'pycircuit'] }, code: { type: 'string', description: 'The complete program.' } }, required: ['language', 'code'] },
        run: ({ language, code }) => setCode(language, code) },
      { name: 'build_blocks', label: 'Building blocks', changes: true,
        description: 'Replace the block workspace with these blocks (Blockly JSON serialization) and switch to the Blocks view. mode "sprite" = robot blocks, "circuit" = Arduino blocks for the circuit (default: the mode that is open). Returns the code the blocks generate so you can check it.',
        input_schema: { type: 'object', properties: { workspace: { type: 'object', description: '{"blocks":{"languageVersion":0,"blocks":[...]},"variables":[...]}' }, mode: { type: 'string', enum: ['sprite', 'circuit'] } }, required: ['workspace'] },
        run: ({ workspace: ws, mode }) => { if (mode && mode !== state.mode) setSide(mode === 'circuit' ? 'circuit' : 'robot'); return loadBlocks(ws); } },
      { name: 'get_circuit', label: 'Looking at your circuit',
        description: 'See the circuit in the "Circuit & parts" panel: every part (id, type, position, rotation, props), every wire ("partId.pin" to "partId.pin"), and connected_groups: which part pins end up electrically joined (through wires, breadboard strips, or legs plugged into the same breadboard column).',
        input_schema: { type: 'object', properties: {} },
        run: () => ({ ...circuit.summary(), simulation: circuit.simReport() || 'not running' }) },
      { name: 'build_circuit', label: 'Building the circuit', changes: true,
        description: 'Replace the whole circuit in the "Circuit & parts" panel. ONLY call this when the person clearly asked you to build/place/wire the circuit, or said yes when you offered; never just because they asked for code. Give every part an id, a type from the parts list, and x/y (multiples of 10; leave about 40 units between parts). Wires join two pins written "partId.pin". Returns the new circuit with its connected groups so you can check it.',
        input_schema: { type: 'object', properties: {
          parts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, type: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rotation: { type: 'number', enum: [0, 90, 180, 270] }, props: { type: 'object' } }, required: ['id', 'type', 'x', 'y'] } },
          wires: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, color: { type: 'string', enum: Object.keys(CC.circuit.WIRE_COLORS) } }, required: ['from', 'to'] } },
        }, required: ['parts', 'wires'] },
        run: (spec) => { const r = circuit.build(spec); setSide('circuit'); return r; } },
      { name: 'run_program', label: 'Running it to check',
        description: "Run the program. Sprite mode: returns printed output, errors, notes and what the robot did. Circuit mode: starts the circuit simulation with the board's code and, after 3 seconds, returns serial output, errors, and a simulation report (each LED/motor/servo/buzzer/LCD state, the board's pin states, and warnings like burnt LEDs or too much current); it keeps running for the person. Runs the blocks or the editor code, whichever view is open, unless 'source' says which.",
        input_schema: { type: 'object', properties: { source: { type: 'string', enum: ['blocks', 'editor'] } } },
        run: ({ source } = {}) => run({ source }) },
    ],
  });

  // ---------- start ----------
  { const first = firstProject(); if (first) openProject(first); else openBlank(); }
  setSide(state.side);
  window.addEventListener('pagehide', saveNow);

  CC.hw = {
    openProject,
    newProject: (name) => openProject(CC.projects.create('hardware', name || 'My project', newProjectData()).id),
    currentId: () => state.projectId,
    tool: (name, input) => chat.tools.find((t) => t.name === name)?.run(input),
    ask: (text) => { CC.router.go('hardware'); setSide('ai'); chat.ask(text); },
    setSide,
    circuit,
    run,
    loadBlocks,
    generateCode,
  };
})();
