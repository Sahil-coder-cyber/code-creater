/* Code Creater — block coding + text coding + a robot to drive, in one page.
 *
 * Blocks view:  drag Blockly blocks; they're turned into JavaScript or Python as you go.
 * Code view:    write code by hand in a CodeMirror editor.
 * Run:          code runs in a Web Worker (Python through Pyodide). Robot commands are simulated
 *               there and animated on the stage (see robot.js).
 * AI helper:    see ai.js. It uses the functions exported at the bottom as CC.app.
 */
(() => {
  'use strict';

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const storage = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
    },
  };
  const R = window.CC.robot;

  const LANGS = {
    javascript: { label: 'JavaScript', mode: 'javascript', ext: 'js', generator: () => javascript.javascriptGenerator },
    python:     { label: 'Python',     mode: 'python',     ext: 'py', generator: () => python.pythonGenerator },
  };

  const EXAMPLES = {
    javascript: {
      hello: `console.log("Hello, world!");\n`,
      loop: `let total = 0;\nfor (let i = 1; i <= 10; i++) {\n  total += i;\n  console.log("i =", i, "total =", total);\n}\n`,
      func: `function greet(name) {\n  return "Hi " + name + "!";\n}\n\nfor (const n of ["Ada", "Linus", "Grace"]) {\n  console.log(greet(n));\n}\n`,
      square: `// Draw a square with the robot's pen\nrobot.light("green");\nrobot.penDown();\nfor (let i = 0; i < 4; i++) {\n  robot.forward(50);\n  robot.turnRight(90);\n}\nrobot.say("Done!");\n`,
      avoid: `// Drive around and turn away from walls and boxes\nrobot.light("green");\nfor (let i = 0; i < 60; i++) {\n  if (robot.distance() < 25) {\n    robot.light("red");\n    robot.beep("C5", 0.1);\n    robot.turnRight(90);\n    robot.light("green");\n  }\n  robot.forward(15);\n}\n`,
      line: `// Follow the black line with the two line sensors\nrobot.setSpeed(40);\nrobot.light("blue");\nfor (let i = 0; i < 600; i++) {\n  if (robot.lineLeft()) robot.turnLeft(6);\n  else if (robot.lineRight()) robot.turnRight(6);\n  robot.forward(3);\n}\n`,
    },
    python: {
      hello: `print("Hello, world!")\n`,
      loop: `total = 0\nfor i in range(1, 11):\n    total += i\n    print("i =", i, "total =", total)\n`,
      func: `def greet(name):\n    return "Hi " + name + "!"\n\nfor n in ["Ada", "Linus", "Grace"]:\n    print(greet(n))\n`,
      square: `# Draw a square with the robot's pen\nrobot.light("green")\nrobot.pen_down()\nfor i in range(4):\n    robot.forward(50)\n    robot.turn_right(90)\nrobot.say("Done!")\n`,
      avoid: `# Drive around and turn away from walls and boxes\nrobot.light("green")\nfor i in range(60):\n    if robot.distance() < 25:\n        robot.light("red")\n        robot.beep("C5", 0.1)\n        robot.turn_right(90)\n        robot.light("green")\n    robot.forward(15)\n`,
      line: `# Follow the black line with the two line sensors\nrobot.set_speed(40)\nrobot.light("blue")\nfor i in range(600):\n    if robot.line_left():\n        robot.turn_left(6)\n    elif robot.line_right():\n        robot.turn_right(6)\n    robot.forward(3)\n`,
    },
  };

  // Starter: draw a small square with the pen.
  const STARTER_BLOCKS = `
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="robot_light" x="40" y="40"><field name="COLOR">green</field>
    <next><block type="robot_pen"><field name="STATE">down</field>
      <next><block type="controls_repeat_ext">
        <value name="TIMES"><shadow type="math_number"><field name="NUM">4</field></shadow></value>
        <statement name="DO">
          <block type="robot_move"><field name="DIR">forward</field>
            <value name="STEPS"><shadow type="math_number"><field name="NUM">50</field></shadow></value>
            <next><block type="robot_turn"><field name="DIR">right</field>
              <value name="DEG"><shadow type="math_number"><field name="NUM">90</field></shadow></value>
            </block></next>
          </block>
        </statement>
        <next><block type="robot_say">
          <value name="TEXT"><shadow type="text"><field name="TEXT">I drew a square!</field></shadow></value>
        </block></next>
      </block></next>
    </block></next>
  </block>
</xml>`;

  // ---------- state ----------
  const state = {
    view: 'blocks',
    side: storage.get('cc.side', 'ai'),
    lang: storage.get('cc.lang', 'javascript'),
    buffers: storage.get('cc.buffers', { javascript: EXAMPLES.javascript.square, python: EXAMPLES.python.square }),
  };
  if (!LANGS[state.lang]) state.lang = 'javascript';
  if (!['ai', 'robot', 'code'].includes(state.side)) state.side = 'ai';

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

  const theme = Blockly.Theme.defineTheme('codeCreaterDark', {
    name: 'codeCreaterDark',
    base: Blockly.Themes.Classic,
    componentStyles: {
      workspaceBackgroundColour: '#0f1115',
      toolboxBackgroundColour: '#171a21',
      toolboxForegroundColour: '#e6e8ee',
      flyoutBackgroundColour: '#1e222b',
      flyoutForegroundColour: '#cccccc',
      flyoutOpacity: 1,
      scrollbarColour: '#3a4050',
      scrollbarOpacity: 0.7,
      insertionMarkerColour: '#ffffff',
      insertionMarkerOpacity: 0.3,
      cursorColour: '#d0d0d0',
    },
  });

  // Make the "print" block produce console.log(...) in JavaScript instead of window.alert(...).
  javascript.javascriptGenerator.forBlock['text_print'] = (block, gen) => {
    const msg = gen.valueToCode(block, 'TEXT', javascript.Order.NONE) || "''";
    return `console.log(${msg});\n`;
  };

  const workspace = Blockly.inject('blocklyDiv', {
    toolbox,
    theme,
    renderer: 'zelos',
    media: 'media/', // Blockly's icons and sounds, kept in this repo
    trashcan: true,
    grid: { spacing: 24, length: 3, colour: '#252a35', snap: true },
    zoom: { controls: true, wheel: true, startScale: 0.75 },
    move: { scrollbars: true, drag: true, wheel: false },
  });

  // Restore saved blocks or load the starter program.
  function loadStarter() {
    workspace.clear();
    Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(STARTER_BLOCKS), workspace);
  }
  try {
    const saved = storage.get('cc.workspace', null);
    if (saved) Blockly.serialization.workspaces.load(saved, workspace);
    else loadStarter();
  } catch (err) {
    console.warn('Could not restore blocks:', err);
    loadStarter();
  }

  // ---------- CodeMirror editors ----------
  const editor = CodeMirror($('editorHost'), {
    value: state.buffers[state.lang] || '',
    mode: LANGS[state.lang].mode,
    theme: 'material-darker',
    lineNumbers: true,
    indentUnit: state.lang === 'python' ? 4 : 2,
    tabSize: 4,
    matchBrackets: true,
    extraKeys: {
      'Ctrl-Enter': () => run({ fromUser: true }),
      'Cmd-Enter': () => run({ fromUser: true }),
      Tab: (cm) => cm.execCommand(cm.somethingSelected() ? 'indentMore' : 'insertSoftTab'),
    },
  });
  editor.on('change', () => {
    state.buffers[state.lang] = editor.getValue();
    storage.set('cc.buffers', state.buffers);
  });

  const generatedView = CodeMirror($('generatedCode'), {
    value: '',
    mode: LANGS[state.lang].mode,
    theme: 'material-darker',
    readOnly: true,
    lineNumbers: true,
  });

  // ---------- blocks → code ----------
  function generateCode(lang = state.lang) {
    try {
      return LANGS[lang].generator().workspaceToCode(workspace);
    } catch (err) {
      return `${lang === 'python' ? '#' : '//'} Could not generate code: ${err.message}`;
    }
  }

  function updateGenerated() {
    const code = generateCode();
    generatedView.setValue(code || (state.lang === 'python' ? '# Drag blocks in to generate code' : '// Drag blocks in to generate code'));
  }

  workspace.addChangeListener((e) => {
    if (e.isUiEvent) return;
    updateGenerated();
    storage.set('cc.workspace', Blockly.serialization.workspaces.save(workspace));
  });

  // ---------- views, side panel & language ----------
  function setView(view) {
    state.view = view;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    if (view === 'blocks') Blockly.svgResize(workspace);
    else editor.refresh();
  }

  function setSide(side) {
    state.side = side;
    storage.set('cc.side', side);
    document.querySelectorAll('.side-tab').forEach((t) => t.classList.toggle('active', t.dataset.side === side));
    document.querySelectorAll('.side-pane').forEach((p) => p.classList.toggle('active', p.id === `side-${side}`));
    if (side === 'code') generatedView.refresh();
  }

  function setLang(lang) {
    state.lang = lang;
    storage.set('cc.lang', lang);
    $('language').value = lang;
    $('genLangLabel').textContent = LANGS[lang].label;
    editor.setOption('mode', LANGS[lang].mode);
    editor.setOption('indentUnit', lang === 'python' ? 4 : 2);
    editor.setValue(state.buffers[lang] || '');
    generatedView.setOption('mode', LANGS[lang].mode);
    updateGenerated();
  }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));
  document.querySelectorAll('.side-tab').forEach((t) => t.addEventListener('click', () => setSide(t.dataset.side)));
  $('language').addEventListener('change', (e) => setLang(e.target.value));

  new ResizeObserver(() => Blockly.svgResize(workspace)).observe($('blocklyDiv'));

  // ---------- buttons ----------
  $('toCodeBtn').addEventListener('click', () => {
    // Replaces the editor's code; Ctrl+Z in the editor brings the old code back.
    const code = generateCode();
    state.buffers[state.lang] = code;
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

  $('downloadBtn').addEventListener('click', async () => {
    const filename = `program.${LANGS[state.lang].ext}`;
    const data = editor.getValue();
    if (typeof window.claude?.use === 'function') {
      // On claude.ai, downloads go through the platform.
      try {
        const downloads = await window.claude.use('downloads');
        if (!downloads) throw new Error('unavailable');
        await downloads.save({ filename, data });
      } catch { flash($('downloadBtn'), 'Not saved'); }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('exampleSelect').addEventListener('change', (e) => {
    const ex = EXAMPLES[state.lang][e.target.value];
    e.target.value = '';
    if (ex) { editor.setValue(ex); setView('code'); } // undo with Ctrl+Z
  });

  $('clearCodeBtn').addEventListener('click', () => { editor.setValue(''); }); // undo with Ctrl+Z
  $('clearOutBtn').addEventListener('click', () => { $('output').textContent = ''; $('askAiBtn').hidden = true; });
  $('runBtn').addEventListener('click', () => { R.unlockAudio(); run({ fromUser: true }); });
  $('stopBtn').addEventListener('click', () => stop('Stopped.'));
  $('resetRobotBtn').addEventListener('click', () => { stop(); R.reset(); });
  $('animSpeed').addEventListener('change', (e) => R.setSpeed(e.target.value));
  $('askAiBtn').addEventListener('click', () => {
    window.CC.ai?.ask(`My program has this error:\n${lastError}\nCan you help me fix it?`);
  });

  function flash(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = old; }, 1200);
  }

  // ---------- output ----------
  const outputLines = [];
  let lastError = '';
  function print(text, cls) {
    const out = $('output');
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
    outputLines.push(text);
    if (outputLines.length > 200) outputLines.shift();
    if (cls === 'err') { lastError = text; $('askAiBtn').hidden = false; }
  }
  const setStatus = (s) => { $('status').textContent = s; };

  // ---------- running code ----------
  // Each language runs in its own Web Worker so a bad loop can't freeze the page.
  // Ops from the worker go to the stage, which prints output in step with the animation.
  const WORKER_COMMON = `
    const WORLD = ${JSON.stringify(R.WORLD)};
    ${R.createRobot.toString()}
    let buf = [];
    const flush = () => { if (buf.length) { postMessage({ type: 'ops', ops: buf }); buf = []; } };
    const emit = (op) => { buf.push(op); if (buf.length >= 400) flush(); };
  `;

  const JS_WORKER_SRC = `${WORKER_COMMON}
    const fmt = (args) => args.map((x) => {
      if (typeof x === 'string') return x;
      try { return JSON.stringify(x); } catch { return String(x); }
    }).join(' ');
    console.log = console.info = console.debug = console.warn = (...a) => emit({ t: 'out', text: fmt(a) });
    console.error = (...a) => emit({ t: 'err', text: fmt(a) });
    self.window = self;
    self.alert = (m) => emit({ t: 'out', text: String(m) });
    self.prompt = (m) => { emit({ t: 'err', text: 'prompt() is not available here.' }); return ''; };
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    onmessage = async (e) => {
      const robot = createRobot(emit, WORLD);
      try { await new AsyncFunction('robot', e.data)(robot); }
      catch (err) { emit({ t: 'err', text: (err && err.name ? err.name + ': ' + err.message : String(err)) }); }
      emit({ t: 'done', summary: robot._summary() });
      flush();
    };
    postMessage({ type: 'ready' });
  `;

  const PY_WORKER_SRC = `${WORKER_COMMON}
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
      const robot = createRobot(emit, WORLD);
      const scope = py.globals.get('dict')();
      scope.set('robot', robot);
      try { await py.runPythonAsync(e.data, { globals: scope }); }
      catch (err) {
        // Keep the useful end of a Python traceback.
        const lines = String(err.message || err).trim().split('\\n');
        const from = lines.findIndex((l) => l.includes('File "<exec>"'));
        emit({ t: 'err', text: (from >= 0 ? lines.slice(from) : lines.slice(-3)).join('\\n') });
      }
      finally { scope.destroy(); }
      emit({ t: 'done', summary: robot._summary() });
      flush();
    };
  `;

  const TIMEOUT_MS = 10000;
  const workers = { javascript: null, python: null };
  let current = null; // the run in progress

  function makeWorker(lang) {
    const src = lang === 'python' ? PY_WORKER_SRC : JS_WORKER_SRC;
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
      ...extra,
    };
    if (r.robot.used || r.robot.light || r.robot.said) {
      out.robot = {
        start: { x: R.WORLD.start.x, y: R.WORLD.start.y, heading: 0 },
        end: { x: r.robot.x, y: r.robot.y, heading: r.robot.heading },
        bumps_into_walls_or_boxes: r.robot.bumps,
        animation_seconds: r.robot.seconds,
        last_light: r.robot.light || 'off',
        last_said: r.robot.said || '',
      };
    }
    return out;
  }

  function armTimeout(run) {
    clearTimeout(run.timer);
    run.timer = setTimeout(() => stop(`Stopped: took longer than ${TIMEOUT_MS / 1000}s (infinite loop?).`), TIMEOUT_MS);
  }

  /** Run the program. Resolves with a summary as soon as the code has finished (the animation may still be playing). */
  function run({ source, fromUser = false } = {}) {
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
        lang, source, worker, resolve, timer: null, workerDone: false,
        result: { output: [], errors: [], robot: { bumps: 0, used: false } },
      };
      $('runBtn').disabled = true;
      $('stopBtn').disabled = false;
      if (worker.ready) { setStatus('running…'); armTimeout(current); }
      else setStatus(lang === 'python' ? 'loading Python (first run takes a few seconds)…' : 'starting…');
      worker.postMessage(code);
    });
  }

  // The stage calls this for ops that aren't robot movement.
  R.setOnOp((op) => {
    if (op.t === 'out') print(op.text);
    else if (op.t === 'err') print(op.text, 'err');
    else if (op.t === 'done' && current && current.workerDone) finishUi();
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
    if (!run.workerDone) {
      run.worker.terminate();
      if (workers[run.lang] === run.worker) workers[run.lang] = null; // a fresh worker is made next time
    }
    R.halt();
    if (message) print(message, 'err');
    endRun(run, { stopped: message || 'Stopped because another run started.' });
  }

  // ---------- for the AI helper ----------
  function snapshot() {
    return {
      lang: state.lang,
      view: state.view,
      buffers: { ...state.buffers },
      blocks: Blockly.serialization.workspaces.save(workspace),
    };
  }

  function restore(s) {
    state.buffers = { ...s.buffers };
    storage.set('cc.buffers', state.buffers);
    workspace.clear();
    Blockly.serialization.workspaces.load(s.blocks, workspace);
    setLang(s.lang);
    setView(s.view);
  }

  window.CC.app = {
    getLang: () => state.lang,
    setSide,
    print,
    snapshot,
    restore,
    run,
    getWorkspace() {
      const blocks = JSON.stringify(Blockly.serialization.workspaces.save(workspace));
      return {
        language: state.lang,
        open_view: state.view,
        editor_code: editor.getValue(),
        blocks_json: blocks.length > 15000 ? blocks.slice(0, 15000) + '…(cut)' : blocks,
        code_from_blocks: generateCode(),
        recent_output: outputLines.slice(-20).join('\n'),
      };
    },
    setCode(lang, code) {
      if (!LANGS[lang]) throw new Error('language must be javascript or python');
      if (lang !== state.lang) setLang(lang);
      editor.setValue(String(code));
      setView('code');
      return { ok: true, language: lang, lines: editor.lineCount() };
    },
    loadBlocks(json) {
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
    },
  };

  // ---------- start ----------
  setLang(state.lang);
  setView('blocks');
  setSide(state.side);
})();
