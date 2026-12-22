/* AI chat used by Hardware coding and App Studio.
 *
 * CC.ai.createChat({ root, title, instructions, tools, greeting, chips, snapshot, restore })
 *   builds a chat inside `root`. Claude can call the given tools (read code, write code, run it…).
 *
 * Two ways to reach Claude:
 *   - On claude.ai (the hosted artifact) the page asks Claude through the platform: claude.use("sample").
 *   - Anywhere else each person adds their own Anthropic API key in Settings. It is kept in their
 *     browser and sent only to Anthropic.
 */
(() => {
  'use strict';
  const CC = window.CC;
  const MODEL = 'claude-opus-5-5';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.17.0/+esm';
  const KEY_STORE = 'cc.anthropicKey';
  const onClaudeAi = CC.onClaudeAi;

  const getKey = () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } };
  const setKey = (k) => { try { k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE); } catch { /* ignore */ } };

  const STYLE = {
    simple: 'Talk like a friendly coding coach for beginners and kids: short sentences, simple words, encouraging, at most a few sentences per reply.',
    detailed: 'The person is comfortable with code: be concise but precise, and mention the key ideas or trade-offs in the code you wrote.',
  };

  let clientPromise = null;
  async function apiClient() {
    const key = getKey();
    if (!key) throw Object.assign(new Error('Add your Anthropic API key in ⚙️ Settings first.'), { code: 'no_key' });
    clientPromise = clientPromise || import(SDK_URL).then((m) => m.default);
    const Anthropic = await clientPromise;
    return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function createChat(opts) {
    const { root, title, tools, greeting, chips = [], snapshot, restore, codeLangOf, putCode } = opts;

    // ----- build the UI -----
    root.textContent = '';
    root.classList.add('chat');
    const head = el('div', 'panel-head');
    const actions = el('div', 'panel-actions');
    const newBtn = el('button', 'btn small', 'New chat'); newBtn.type = 'button';
    actions.append(newBtn);
    head.append(el('span', '', title), actions);
    const log = el('div', 'messages'); log.setAttribute('aria-live', 'polite');
    const chipRow = el('div', 'chips');
    for (const c of chips) {
      const b = el('button', 'chip', c.label); b.type = 'button';
      b.onclick = () => ask(c.ask);
      chipRow.append(b);
    }
    const form = el('form', 'ask');
    const input = el('textarea'); input.rows = 2; input.placeholder = opts.placeholder || 'Tell me what you want to make…';
    input.setAttribute('aria-label', 'Message the AI helper');
    const send = el('button', 'btn accent', 'Send'); send.type = 'submit';
    const stopBtn = el('button', 'btn danger', 'Stop'); stopBtn.type = 'button'; stopBtn.hidden = true;
    form.append(input, send, stopBtn);
    root.append(head, log, chipRow, form);

    let busy = false, abort = null, textHistory = [], apiMessages = [], undoShown = false, snap = null;

    const scroll = () => { log.scrollTop = log.scrollHeight; };
    function bubble(role) { const d = el('div', `msg ${role}`); log.append(d); scroll(); return d; }
    function note(text) { const d = bubble('note'); d.textContent = text; return d; }

    // Plain text with ``` code fences. Everything goes in as text, never HTML.
    function renderInto(div, text) {
      div.textContent = '';
      const parts = String(text).split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
      for (let i = 0; i < parts.length; i += 3) {
        if (parts[i].trim()) div.append(el('p', '', parts[i].trim()));
        if (i + 2 < parts.length) {
          div.append(el('pre', '', parts[i + 2].replace(/\n$/, '')));
          if (putCode) {
            const btn = el('button', 'btn small', 'Put in editor'); btn.type = 'button';
            const code = parts[i + 2], lang = parts[i + 1];
            btn.onclick = () => { const s = snapshot?.(); putCode(code, codeLangOf ? codeLangOf(lang) : lang); undoChip(s); };
            div.append(btn);
          }
        }
      }
      scroll();
    }

    function undoChip(s) {
      if (!s || !restore) return;
      const d = bubble('note');
      const btn = el('button', 'btn small', '↩ Undo'); btn.type = 'button';
      btn.onclick = () => { restore(s); btn.disabled = true; btn.textContent = 'Undone'; };
      d.append('I changed your project. ', btn);
    }

    async function runTool(name, toolInput) {
      const tool = tools.find((t) => t.name === name);
      if (!tool) throw new Error(`Unknown tool ${name}`);
      note(`🔧 ${tool.label || name}…`);
      const result = await tool.run(toolInput || {});
      if (tool.changes && !undoShown) { undoShown = true; undoChip(snap); }
      return result;
    }

    const instructions = () => `${opts.instructions()}\n\nHow to talk: ${STYLE[CC.settings.get('aiStyle')] || STYLE.simple}`;

    async function viaClaudeAi(text, out) {
      const sample = await window.claude.use('sample');
      if (!sample) throw Object.assign(new Error('The AI helper is not available on this page right now.'), { code: 'unavailable' });
      textHistory.push({ role: 'user', content: text });
      const messages = textHistory.map((m, i) => (i === 0 ? { role: 'user', content: `${instructions()}\n\n---\n\n${m.content}` } : m));
      const res = await sample(messages, {
        modelTier: 'default',
        cache: false,
        signal: abort.signal,
        onText: ({ text: t }) => renderInto(out, t || 'Thinking…'),
        tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema, execute: (i) => runTool(t.name, i) })),
      });
      textHistory.push({ role: 'assistant', content: res.text || '(no answer)' });
      return res.text;
    }

    async function viaApiKey(text, out) {
      const client = await apiClient();
      apiMessages.push({ role: 'user', content: text });
      const toolDefs = tools.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
      for (let turn = 0; turn < (opts.maxTurns || 15); turn++) {
        renderInto(out, 'Thinking…');
        const response = await client.beta.messages.create({
          model: MODEL,
          max_tokens: 16000,
          system: instructions(),
          output_config: { effort: 'medium' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          tools: toolDefs,
          messages: apiMessages,
        }, { signal: abort.signal });

        apiMessages.push({ role: 'assistant', content: response.content });
        const said = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
        if (response.stop_reason === 'refusal') return said || "Sorry, I can't help with that one. Try a different idea!";
        if (response.stop_reason !== 'tool_use') return said || '(no answer)';
        if (said) { renderInto(out, said); out = bubble('assistant'); }

        const results = [];
        for (const block of response.content.filter((b) => b.type === 'tool_use')) {
          try {
            const r = await runTool(block.name, block.input);
            results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(r) });
          } catch (err) {
            results.push({ type: 'tool_result', tool_use_id: block.id, content: String(err.message || err), is_error: true });
          }
        }
        apiMessages.push({ role: 'user', content: results });
      }
      return 'That took a lot of steps, so I stopped here. Tell me what to do next!';
    }

    function setBusy(on) {
      busy = on;
      send.hidden = on; stopBtn.hidden = !on; input.disabled = on;
      if (!on) input.focus();
    }

    async function ask(text) {
      text = String(text || '').trim();
      if (!text || busy) return;
      opts.onAsk?.();
      bubble('user').textContent = text;
      snap = snapshot?.();
      undoShown = false;
      const out = bubble('assistant');
      out.textContent = 'Thinking…';
      abort = new AbortController();
      setBusy(true);
      try {
        const answer = onClaudeAi ? await viaClaudeAi(text, out) : await viaApiKey(text, out);
        renderInto(out, answer);
      } catch (err) {
        out.classList.add('error');
        if (err.name === 'AbortError' || abort.signal.aborted) out.textContent = 'Stopped.';
        else if (err.code === 'no_key') {
          out.textContent = 'To chat with me here, add an Anthropic API key in Settings. ';
          const b = el('button', 'btn small accent', 'Open Settings'); b.type = 'button';
          b.onclick = () => CC.router.go('settings');
          out.append(b);
        } else if (err.code === 'not_granted') out.textContent = 'AI access was not allowed, so I can’t answer. You can allow it the next time you ask.';
        else if (err.code === 'rate_limited' || err.status === 429) out.textContent = 'Too many questions at once. Wait a minute, then try again.';
        else if (err.status === 401) out.textContent = 'That API key didn’t work. Check it in Settings.';
        else out.textContent = `Something went wrong: ${err.message || err}`;
        // Drop a dangling turn so the conversation stays valid for the API.
        while (apiMessages.length && apiMessages[apiMessages.length - 1].role === 'user') apiMessages.pop();
        if (textHistory.length && textHistory[textHistory.length - 1].role === 'user') textHistory.pop();
      } finally {
        setBusy(false);
      }
    }

    function reset() {
      if (busy) return;
      textHistory = []; apiMessages = []; log.textContent = '';
      bubble('assistant').append(el('p', '', greeting));
      if (!onClaudeAi && !getKey()) {
        const d = note('To chat with me here, add an Anthropic API key in Settings. It stays in this browser and is sent only to Anthropic. ');
        const b = el('button', 'btn small', 'Open Settings'); b.type = 'button';
        b.onclick = () => CC.router.go('settings');
        d.append(b);
      }
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value; input.value = ''; ask(t); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    stopBtn.onclick = () => abort?.abort();
    newBtn.onclick = reset;
    reset();

    return { ask, reset, isBusy: () => busy, tools };
  }

  CC.ai = { createChat, getKey, setKey, onClaudeAi, MODEL };
})();
