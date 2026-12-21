/* AI helper: a chat that asks what you want to make, then writes code or blocks, runs them to check
 * they work, and explains what it did.
 *
 * Two ways to reach Claude:
 *   - On claude.ai (the hosted artifact) the page asks Claude through the platform: claude.use("sample").
 *   - Anywhere else (GitHub Pages, opening the file locally) each person can paste their own Anthropic
 *     API key. It is kept in their browser only and sent only to Anthropic.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = () => window.CC.app;
  const MODEL = 'claude-opus-5-5';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.17.0/+esm';
  const KEY_STORE = 'cc.anthropicKey';
  const onClaudeAi = typeof window.claude?.use === 'function';

  const INSTRUCTIONS = `You are the friendly coding helper inside "Code Creater", a website where people (often beginners and kids) make programs with drag-and-drop blocks or by typing JavaScript or Python, and can drive a simulated robot.

How to help:
- If the person hasn't said what they want, ask what they would like to make. Ask at most one or two short questions when the idea is unclear; otherwise just build it.
- Build things with your tools: build_blocks when they are using blocks or are a beginner, write_code when they want typed code. Use get_workspace first if you need to see what they already have, and keep their work unless they asked for something new.
- ALWAYS verify: after writing code or blocks, call run_program, read the output, errors and robot result, and fix problems before you say it works. Never claim it works without running it.
- Then explain briefly in plain, encouraging words what the program does and suggest one small next idea to try. Keep replies short (a few sentences). Put code in \`\`\` fences only when you are showing code they should read; don't paste code you already put in the editor.

The robot (same commands in JavaScript and Python; Python uses snake_case names):
- Arena 480 x 320 steps, origin top-left, y grows downward. Robot starts at x=240, y=250 facing right (heading 0; turning right increases heading). Robot radius 14.
- An oval black line loop: straight lines at y=70 and y=250 from x=150 to x=330, joined by half circles of radius 90 centred at (150,160) and (330,160). The robot starts ON the bottom straight.
- Orange boxes (obstacles): x 215-265 y 135-185 (inside the loop), x 405-463 y 16-56, x 16-76 y 262-304. Walls around the edge. The robot stops when it bumps something.
- Movement: robot.forward(steps), robot.backward(steps), robot.turnLeft(deg)/turn_left, robot.turnRight(deg)/turn_right, robot.setSpeed(1-100)/set_speed, robot.reset()
- Sensors: robot.distance() (steps to the nearest wall/box straight ahead), robot.touching(), robot.lineLeft()/line_left(), robot.lineCenter()/line_center(), robot.lineRight()/line_right() (true when that floor sensor sees the black line), robot.x(), robot.y(), robot.heading()
- Lights & sound: robot.light("red"|"green"|"blue"|"yellow"|"purple"|"white"|"off"), robot.beep("C4".."C5", seconds), robot.say(text)
- Pen: robot.penDown(), robot.penUp(), robot.penColor(colour)  (Python: pen_down, pen_up, pen_color)
- Timing: robot.wait(seconds)
- Line following that works: setSpeed(40), loop ~600 times: if lineLeft() turnLeft(6) else if lineRight() turnRight(6); then forward(3).
- Programs are simulated instantly then animated, so loops like "repeat 500 times" are fine; there is a 5-minute animation limit. console.log / print text appears in the Output panel. prompt()/input() are not available.

Blocks (for build_blocks) use Blockly JSON serialization: {"blocks":{"languageVersion":0,"blocks":[ topBlock, ... ]},"variables":[{"name":"n","id":"v1"}]}.
A block: {"type":..., "x":40, "y":40 (top blocks only), "fields":{...}, "inputs":{"NAME":{"block":{...}} or {"shadow":{...}}}, "next":{"block":{...}}}. Statement inputs (like DO) hold {"block":...} with a "next" chain. Number inputs should use a shadow: {"shadow":{"type":"math_number","fields":{"NUM":10}}}; text inputs {"shadow":{"type":"text","fields":{"TEXT":"hi"}}}.
Robot blocks:
- robot_move fields DIR "forward"|"backward", input STEPS (number)
- robot_turn fields DIR "right"|"left", input DEG
- robot_speed input SPEED; robot_reset (no inputs)
- robot_distance (number value), robot_touching (boolean value), robot_line fields SIDE "left"|"center"|"right" (boolean), robot_position fields WHAT "x"|"y"|"heading"
- robot_light fields COLOR red|green|blue|yellow|purple|white|off; robot_beep fields NOTE C4|D4|E4|F4|G4|A4|B4|C5, input SECS; robot_say input TEXT
- robot_pen fields STATE "down"|"up"; robot_pen_color fields COLOR; robot_wait input SECS
Standard blocks: controls_repeat_ext (input TIMES, statement DO), controls_whileUntil (fields MODE "WHILE"|"UNTIL", input BOOL, statement DO), controls_for (fields VAR {"id":varId}, inputs FROM TO BY, statement DO), controls_if (inputs IF0, DO0; for else add "extraState":{"hasElse":true} and statement ELSE; for else-if "extraState":{"elseIfCount":1} with IF1/DO1), logic_compare (fields OP EQ|NEQ|LT|LTE|GT|GTE, inputs A B), logic_operation (OP AND|OR, inputs A B), logic_negate (input BOOL), logic_boolean (field BOOL TRUE|FALSE), math_number (NUM), math_arithmetic (OP ADD|MINUS|MULTIPLY|DIVIDE|POWER, inputs A B), math_random_int (inputs FROM TO), text (TEXT), text_join (extraState {"itemCount":2}, inputs ADD0 ADD1), text_print (input TEXT), variables_set (fields VAR {"id":varId}, input VALUE), variables_get (fields VAR {"id":varId}), math_change (fields VAR {"id":varId}, input DELTA).
Always declare every variable in "variables" and refer to it by id.`;

  // ---------- tools the AI can use ----------
  const TOOLS = [
    {
      name: 'get_workspace',
      description: 'See what the person currently has: chosen language, open view (blocks or code), the text editor code, the blocks (Blockly JSON) and the code the blocks generate, plus recent Output lines.',
      input_schema: { type: 'object', properties: {} },
      run: () => app().getWorkspace(),
    },
    {
      name: 'write_code',
      description: 'Replace the code in the text editor and switch to the Code view. The person can press Ctrl+Z or the Undo button to get their old code back.',
      input_schema: {
        type: 'object',
        properties: {
          language: { type: 'string', enum: ['javascript', 'python'] },
          code: { type: 'string', description: 'The complete program.' },
        },
        required: ['language', 'code'],
      },
      run: ({ language, code }) => { const r = app().setCode(language, code); undoChip(); return r; },
    },
    {
      name: 'build_blocks',
      description: 'Replace the block workspace with these blocks (Blockly JSON serialization) and switch to the Blocks view. Returns the code the blocks generate so you can check it. The person can press Undo to get their old blocks back.',
      input_schema: {
        type: 'object',
        properties: { workspace: { type: 'object', description: 'Blockly serialization: {"blocks":{"languageVersion":0,"blocks":[...]},"variables":[...]}' } },
        required: ['workspace'],
      },
      run: ({ workspace }) => { const r = app().loadBlocks(workspace); undoChip(); return r; },
    },
    {
      name: 'run_program',
      description: "Run the person's program and return its printed output, any errors, and what the robot did (final position, heading, bumps into walls, seconds of animation). Runs the blocks or the editor code, whichever view is open, unless 'source' says which.",
      input_schema: { type: 'object', properties: { source: { type: 'string', enum: ['blocks', 'editor'] } } },
      run: ({ source } = {}) => app().run({ source, quiet: false }),
    },
  ];

  async function runTool(name, input) {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) throw new Error(`Unknown tool ${name}`);
    note(`🔧 ${{ get_workspace: 'Looking at your program…', write_code: 'Writing code…', build_blocks: 'Building blocks…', run_program: 'Running it to check…' }[name]}`);
    return tool.run(input || {});
  }

  // ---------- chat UI ----------
  const log = $('aiMessages');
  let busy = false, abort = null, snapshotForUndo = null;
  const textHistory = []; // [{role, content}] for claude.ai
  let apiMessages = [];   // full API messages for the API-key path

  function bubble(role) {
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }

  // Render plain text with ``` code fences. Everything goes in as text, never HTML.
  function renderInto(div, text) {
    div.textContent = '';
    const parts = String(text).split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
    for (let i = 0; i < parts.length; i += 3) {
      if (parts[i].trim()) { const p = document.createElement('p'); p.textContent = parts[i].trim(); div.appendChild(p); }
      if (i + 2 < parts.length) {
        const lang = /py/i.test(parts[i + 1]) ? 'python' : /js|javascript/i.test(parts[i + 1]) ? 'javascript' : null;
        const pre = document.createElement('pre'); pre.textContent = parts[i + 2].replace(/\n$/, '');
        div.appendChild(pre);
        const btn = document.createElement('button');
        btn.className = 'btn small'; btn.type = 'button'; btn.textContent = 'Put in editor';
        btn.onclick = () => { snapshotForUndo = app().snapshot(); app().setCode(lang || app().getLang(), parts[i + 2]); undoChip(); };
        div.appendChild(btn);
      }
    }
    log.scrollTop = log.scrollHeight;
  }

  const say = (role, text) => { const b = bubble(role); renderInto(b, text); return b; };
  const note = (text) => { const b = bubble('note'); b.textContent = text; };

  function undoChip() {
    if (!snapshotForUndo) return;
    const snap = snapshotForUndo;
    const b = bubble('note');
    const btn = document.createElement('button');
    btn.className = 'btn small'; btn.type = 'button'; btn.textContent = '↩ Undo this change';
    btn.onclick = () => { app().restore(snap); btn.disabled = true; btn.textContent = 'Undone'; };
    b.append('Changed your program. ', btn);
  }

  function setBusy(on) {
    busy = on;
    $('aiSend').hidden = on;
    $('aiStop').hidden = !on;
    $('aiInput').disabled = on;
    if (!on) $('aiInput').focus();
  }

  // ---------- talking to Claude ----------
  async function askViaClaudeAi(text, out) {
    const sample = await window.claude.use('sample');
    if (!sample) throw Object.assign(new Error('The AI helper is not available on this page right now.'), { code: 'unavailable' });
    textHistory.push({ role: 'user', content: text });
    const messages = textHistory.map((m, i) => (i === 0 ? { role: 'user', content: `${INSTRUCTIONS}\n\n---\n\n${m.content}` } : m));
    const res = await sample(messages, {
      modelTier: 'default',
      cache: false,
      signal: abort.signal,
      onText: ({ text: t }) => renderInto(out, t || 'Thinking…'),
      tools: TOOLS.map((t) => ({
        name: t.name, description: t.description, inputSchema: t.input_schema,
        execute: async (input) => runTool(t.name, input),
      })),
    });
    textHistory.push({ role: 'assistant', content: res.text || '(no answer)' });
    return res.text;
  }

  let clientPromise = null;
  async function apiClient() {
    const key = getKey();
    if (!key) throw Object.assign(new Error('Add your Anthropic API key first (🔑 button above).'), { code: 'no_key' });
    clientPromise = clientPromise || import(SDK_URL).then((m) => m.default);
    const Anthropic = await clientPromise;
    return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  }

  async function askViaApiKey(text, out) {
    const client = await apiClient();
    apiMessages.push({ role: 'user', content: text });
    const tools = TOOLS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
    for (let turn = 0; turn < 12; turn++) {
      renderInto(out, 'Thinking…');
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        system: INSTRUCTIONS,
        output_config: { effort: 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        tools,
        messages: apiMessages,
      }, { signal: abort.signal });

      apiMessages.push({ role: 'assistant', content: response.content });
      const said = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (response.stop_reason === 'refusal') return said || "Sorry, I can't help with that one. Try asking about a different program!";
      if (response.stop_reason !== 'tool_use') return said || '(no answer)';
      if (said) { renderInto(out, said); out = bubble('assistant'); }

      const results = [];
      for (const block of response.content.filter((b) => b.type === 'tool_use')) {
        try {
          const result = await runTool(block.name, block.input);
          results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) });
        } catch (err) {
          results.push({ type: 'tool_result', tool_use_id: block.id, content: String(err.message || err), is_error: true });
        }
      }
      apiMessages.push({ role: 'user', content: results });
    }
    return 'I took a lot of steps on that one, so I stopped. Tell me what to try next!';
  }

  async function ask(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    app().setSide('ai');
    say('user', text);
    snapshotForUndo = app().snapshot();
    const out = bubble('assistant');
    out.textContent = 'Thinking…';
    abort = new AbortController();
    setBusy(true);
    try {
      const answer = onClaudeAi ? await askViaClaudeAi(text, out) : await askViaApiKey(text, out);
      renderInto(out, answer);
    } catch (err) {
      out.classList.add('error');
      if (err.name === 'AbortError' || abort.signal.aborted) out.textContent = 'Stopped.';
      else if (err.code === 'not_granted') out.textContent = 'AI access was not allowed, so I can’t answer. You can allow it the next time you ask.';
      else if (err.code === 'rate_limited' || err.status === 429) out.textContent = 'Too many questions at once. Wait a minute, then try again.';
      else if (err.status === 401) out.textContent = 'That API key didn’t work. Check it with the 🔑 button.';
      else out.textContent = `Something went wrong: ${err.message || err}`;
      if (!onClaudeAi && apiMessages.length) apiMessages = trimToValid(apiMessages);
    } finally {
      setBusy(false);
    }
  }

  // After an error, drop a dangling turn so the conversation stays valid for the API.
  function trimToValid(msgs) {
    while (msgs.length && msgs[msgs.length - 1].role === 'user') msgs.pop();
    return msgs;
  }

  // ---------- API key (only off claude.ai) ----------
  function getKey() { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } }
  function setKey(k) { try { k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE); } catch { /* ignore */ } }

  function refreshKeyUi() {
    const has = !!getKey();
    $('aiKeyBtn').hidden = onClaudeAi;
    $('aiKeyBtn').textContent = has ? '🔑 Key saved' : '🔑 Add API key';
  }

  $('aiKeyBtn').addEventListener('click', () => { $('aiKeyBox').hidden = !$('aiKeyBox').hidden; $('aiKeyInput').value = ''; $('aiKeyInput').focus(); });
  $('aiKeySave').addEventListener('click', () => {
    const k = $('aiKeyInput').value.trim();
    if (k) { setKey(k); $('aiKeyBox').hidden = true; note('Key saved in this browser.'); }
    refreshKeyUi();
  });
  $('aiKeyForget').addEventListener('click', () => { setKey(''); $('aiKeyBox').hidden = true; note('Key removed from this browser.'); refreshKeyUi(); });

  // ---------- wiring ----------
  $('aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('aiInput').value;
    $('aiInput').value = '';
    ask(t);
  });
  $('aiInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('aiForm').requestSubmit(); }
  });
  $('aiStop').addEventListener('click', () => abort?.abort());
  document.querySelectorAll('[data-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.ask)));
  $('aiNew').addEventListener('click', () => {
    if (busy) return;
    textHistory.length = 0; apiMessages = []; log.textContent = ''; greet();
  });

  function greet() {
    say('assistant', "Hi! I'm your coding helper 🤖 What do you want to make today? A robot that follows the line, one that avoids walls, a drawing, a game… Tell me your idea, or tap one below.");
    if (!onClaudeAi && !getKey()) {
      note('To chat with me here, add an Anthropic API key with the 🔑 button. It stays in this browser and is only sent to Anthropic. (Get one at console.anthropic.com.)');
    }
  }

  refreshKeyUi();
  greet();

  window.CC.ai = { ask };
})();
