/* Robot: the world, the simulator, the robot blocks and the stage that animates it.
 *
 * How a robot program runs:
 *   1. The program runs in a Web Worker against createRobot(). Every command (move, turn, light…)
 *      is simulated instantly and recorded as a list of "ops" (one 'f' op = one animation frame).
 *   2. The ops stream back to the page, and the stage plays them at 60 frames per second.
 * Because sensors are read from the simulator, programs can use them in ordinary if/while code.
 */
window.CC = window.CC || {};
(() => {
  'use strict';

  // ---------- the world ----------
  // Track: an oval loop. Built from two straights and two half circles.
  function makeTrack() {
    const pts = [];
    const r = 90, cy = 160, lx = 150, rx = 330, n = 24;
    for (let i = 0; i <= n; i++) { const t = Math.PI / 2 - (Math.PI * i) / n; pts.push([rx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 - (Math.PI * i) / n; pts.push([lx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    pts.push(pts[0]);
    return pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  }

  const WORLD = {
    w: 480, h: 320,
    radius: 14,
    lineWidth: 10,
    start: { x: 240, y: 250, a: 0 }, // a = heading in degrees, 0 = facing right
    obstacles: [
      { x: 215, y: 135, w: 50, h: 50 },
      { x: 405, y: 16, w: 58, h: 40 },
      { x: 16, y: 262, w: 60, h: 42 },
    ],
    track: makeTrack(),
  };

  // ---------- the simulator ----------
  // This function is also copied into the Web Workers (via toString), so it must be self-contained.
  function createRobot(emit, W) {
    const R = W.radius, MAX_FRAMES = 18000; // 18000 frames = 5 minutes of animation
    let x = W.start.x, y = W.start.y, a = W.start.a, speed = 50, frames = 0;
    const rad = (d) => (d * Math.PI) / 180;
    const num = (v, what) => {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error(`${what} needs a number, but got ${JSON.stringify(v)}`);
      return n;
    };
    const blocked = (px, py) => {
      if (px < R || py < R || px > W.w - R || py > W.h - R) return true;
      return W.obstacles.some((o) => {
        const cx = Math.max(o.x, Math.min(px, o.x + o.w)), cy = Math.max(o.y, Math.min(py, o.y + o.h));
        return (px - cx) ** 2 + (py - cy) ** 2 < R * R;
      });
    };
    const solid = (px, py) => px < 0 || py < 0 || px > W.w || py > W.h ||
      W.obstacles.some((o) => px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h);
    const onLine = (px, py) => {
      const T = W.track, half = W.lineWidth / 2;
      for (let i = 0; i < T.length - 1; i++) {
        const [x1, y1] = T[i], [x2, y2] = T[i + 1];
        const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len));
        if ((px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2 <= half * half) return true;
      }
      return false;
    };
    const tick = () => {
      if (++frames > MAX_FRAMES) throw new Error('The robot reached the 5-minute time limit, so it was stopped.');
      emit({ t: 'f', x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round(a * 10) / 10 });
    };
    const move = (dist) => {
      const dir = Math.sign(dist), step = 1 + (speed / 100) * 4;
      let left = Math.abs(dist);
      while (left > 0) {
        const s = Math.min(step, left);
        const nx = x + Math.cos(rad(a)) * s * dir, ny = y + Math.sin(rad(a)) * s * dir;
        if (blocked(nx, ny)) { emit({ t: 'bump' }); tick(); return; }
        x = nx; y = ny; left -= s; tick();
      }
    };
    const turn = (deg) => {
      const dir = Math.sign(deg), step = 2 + (speed / 100) * 10;
      let left = Math.abs(deg);
      while (left > 0) { const s = Math.min(step, left); a = (((a + s * dir) % 360) + 360) % 360; left -= s; tick(); }
    };
    const wait = (sec) => {
      const n = Math.round(Math.max(0, num(sec, 'wait')) * 60);
      if (frames + n > MAX_FRAMES) throw new Error('The robot reached the 5-minute time limit, so it was stopped.');
      frames += n;
      if (n) emit({ t: 'wait', n });
    };
    const distance = () => {
      const dx = Math.cos(rad(a)), dy = Math.sin(rad(a));
      for (let d = 0; d < 600; d++) if (solid(x + dx * (R + d), y + dy * (R + d))) return d;
      return 600;
    };
    const sensor = (deg) => onLine(x + Math.cos(rad(a + deg)) * R, y + Math.sin(rad(a + deg)) * R);

    const api = {
      forward: (n) => move(num(n, 'move')),
      backward: (n) => move(-num(n, 'move')),
      turnLeft: (d) => turn(-num(d, 'turn')),
      turnRight: (d) => turn(num(d, 'turn')),
      setSpeed: (s) => { speed = Math.max(1, Math.min(100, num(s, 'speed'))); },
      reset: () => { x = W.start.x; y = W.start.y; a = W.start.a; tick(); },
      wait,
      distance,
      touching: () => blocked(x + Math.cos(rad(a)) * 2, y + Math.sin(rad(a)) * 2),
      lineLeft: () => sensor(-40),
      lineCenter: () => sensor(0),
      lineRight: () => sensor(40),
      x: () => Math.round(x),
      y: () => Math.round(y),
      heading: () => Math.round(a),
      light: (c) => emit({ t: 'light', c: String(c) }),
      beep: (note = 'C4', sec = 0.3) => { emit({ t: 'beep', note: String(note), sec: num(sec, 'beep') }); wait(sec); },
      say: (text) => emit({ t: 'say', text: text == null ? '' : String(text) }),
      penDown: () => emit({ t: 'pen', on: true }),
      penUp: () => emit({ t: 'pen', on: false }),
      penColor: (c) => emit({ t: 'penColor', c: String(c) }),
      // used by the page, not by programs
      _setPose: (nx, ny, na) => { x = nx; y = ny; a = na; },
      _summary: () => ({ x: Math.round(x), y: Math.round(y), heading: Math.round(a), seconds: Math.round(frames / 6) / 10 }),
    };
    // Python-style names for the same commands
    Object.assign(api, {
      turn_left: api.turnLeft, turn_right: api.turnRight, set_speed: api.setSpeed,
      line_left: api.lineLeft, line_center: api.lineCenter, line_right: api.lineRight,
      pen_down: api.penDown, pen_up: api.penUp, pen_color: api.penColor,
    });
    return api;
  }

  // ---------- blocks ----------
  const COL = { move: '#3b82f6', sense: '#0891b2', light: '#a855f7', pen: '#10b981', time: '#f59e0b' };
  const COLORS = [['red', 'red'], ['green', 'green'], ['blue', 'blue'], ['yellow', 'yellow'], ['purple', 'purple'], ['white', 'white'], ['off', 'off']];
  const NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'].map((n) => [n, n]);
  const stmt = { previousStatement: null, nextStatement: null, inputsInline: true };

  Blockly.common.defineBlocksWithJsonArray([
    { type: 'robot_move', message0: 'move %1 %2 steps', ...stmt, colour: COL.move,
      args0: [{ type: 'field_dropdown', name: 'DIR', options: [['forward', 'forward'], ['backward', 'backward']] },
              { type: 'input_value', name: 'STEPS', check: 'Number' }],
      tooltip: 'Drive the robot. The arena is 480 steps wide.' },
    { type: 'robot_turn', message0: 'turn %1 %2 degrees', ...stmt, colour: COL.move,
      args0: [{ type: 'field_dropdown', name: 'DIR', options: [['right ↻', 'right'], ['left ↺', 'left']] },
              { type: 'input_value', name: 'DEG', check: 'Number' }],
      tooltip: 'Spin the robot on the spot.' },
    { type: 'robot_speed', message0: 'set speed to %1 %', ...stmt, colour: COL.move,
      args0: [{ type: 'input_value', name: 'SPEED', check: 'Number' }], tooltip: 'From 1 (slow) to 100 (fast).' },
    { type: 'robot_reset', message0: 'go back to start', ...stmt, colour: COL.move },

    { type: 'robot_distance', message0: 'distance ahead', output: 'Number', colour: COL.sense,
      tooltip: 'How many steps until the robot would hit a wall or box.' },
    { type: 'robot_touching', message0: 'touching a wall?', output: 'Boolean', colour: COL.sense },
    { type: 'robot_line', message0: '%1 line sensor sees black?', output: 'Boolean', colour: COL.sense,
      args0: [{ type: 'field_dropdown', name: 'SIDE', options: [['left', 'left'], ['center', 'center'], ['right', 'right']] }],
      tooltip: 'Line sensors look at the floor just in front of the robot.' },
    { type: 'robot_position', message0: 'robot %1', output: 'Number', colour: COL.sense,
      args0: [{ type: 'field_dropdown', name: 'WHAT', options: [['x position', 'x'], ['y position', 'y'], ['direction', 'heading']] }] },

    { type: 'robot_light', message0: 'set light to %1', ...stmt, colour: COL.light,
      args0: [{ type: 'field_dropdown', name: 'COLOR', options: COLORS }] },
    { type: 'robot_beep', message0: 'play note %1 for %2 seconds', ...stmt, colour: COL.light,
      args0: [{ type: 'field_dropdown', name: 'NOTE', options: NOTES }, { type: 'input_value', name: 'SECS', check: 'Number' }] },
    { type: 'robot_say', message0: 'say %1', ...stmt, colour: COL.light, args0: [{ type: 'input_value', name: 'TEXT' }] },

    { type: 'robot_pen', message0: 'pen %1', ...stmt, colour: COL.pen,
      args0: [{ type: 'field_dropdown', name: 'STATE', options: [['down (draw)', 'down'], ['up (stop drawing)', 'up']] }] },
    { type: 'robot_pen_color', message0: 'set pen colour to %1', ...stmt, colour: COL.pen,
      args0: [{ type: 'field_dropdown', name: 'COLOR', options: COLORS.slice(0, 6) }] },

    { type: 'robot_wait', message0: 'wait %1 seconds', ...stmt, colour: COL.time,
      args0: [{ type: 'input_value', name: 'SECS', check: 'Number' }] },
  ]);

  // Code generators: [JavaScript name, Python name] for each robot command.
  const NAMES = {
    forward: ['forward', 'forward'], backward: ['backward', 'backward'],
    left: ['turnLeft', 'turn_left'], right: ['turnRight', 'turn_right'],
    speed: ['setSpeed', 'set_speed'], reset: ['reset', 'reset'], wait: ['wait', 'wait'],
    distance: ['distance', 'distance'], touching: ['touching', 'touching'],
    lineleft: ['lineLeft', 'line_left'], linecenter: ['lineCenter', 'line_center'], lineright: ['lineRight', 'line_right'],
    x: ['x', 'x'], y: ['y', 'y'], heading: ['heading', 'heading'],
    light: ['light', 'light'], beep: ['beep', 'beep'], say: ['say', 'say'],
    pendown: ['penDown', 'pen_down'], penup: ['penUp', 'pen_up'], pencolor: ['penColor', 'pen_color'],
  };

  function installGenerators(gen, mod, li) {
    const end = li === 0 ? ';\n' : '\n';
    const call = (name, args = '') => `robot.${NAMES[name][li]}(${args})`;
    const v = (block, input, dflt) => gen.valueToCode(block, input, mod.Order.NONE) || dflt;
    const q = (s) => JSON.stringify(s);
    const F = gen.forBlock;
    F.robot_move = (b) => call(b.getFieldValue('DIR'), v(b, 'STEPS', '0')) + end;
    F.robot_turn = (b) => call(b.getFieldValue('DIR'), v(b, 'DEG', '0')) + end;
    F.robot_speed = (b) => call('speed', v(b, 'SPEED', '50')) + end;
    F.robot_reset = () => call('reset') + end;
    F.robot_distance = () => [call('distance'), mod.Order.FUNCTION_CALL];
    F.robot_touching = () => [call('touching'), mod.Order.FUNCTION_CALL];
    F.robot_line = (b) => [call('line' + b.getFieldValue('SIDE')), mod.Order.FUNCTION_CALL];
    F.robot_position = (b) => [call(b.getFieldValue('WHAT')), mod.Order.FUNCTION_CALL];
    F.robot_light = (b) => call('light', q(b.getFieldValue('COLOR'))) + end;
    F.robot_beep = (b) => call('beep', `${q(b.getFieldValue('NOTE'))}, ${v(b, 'SECS', '0.5')}`) + end;
    F.robot_say = (b) => call('say', v(b, 'TEXT', "''")) + end;
    F.robot_pen = (b) => call(b.getFieldValue('STATE') === 'down' ? 'pendown' : 'penup') + end;
    F.robot_pen_color = (b) => call('pencolor', q(b.getFieldValue('COLOR'))) + end;
    F.robot_wait = (b) => call('wait', v(b, 'SECS', '1')) + end;
    gen.addReservedWords('robot');
  }
  installGenerators(javascript.javascriptGenerator, javascript, 0);
  installGenerators(python.pythonGenerator, python, 1);

  const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const txt = (t) => ({ shadow: { type: 'text', fields: { TEXT: t } } });
  const blk = (type, inputs) => (inputs ? { kind: 'block', type, inputs } : { kind: 'block', type });
  const TOOLBOX_CATEGORIES = [
    { kind: 'category', name: 'Movement', colour: COL.move, contents: [
      blk('robot_move', { STEPS: num(100) }), blk('robot_turn', { DEG: num(90) }),
      blk('robot_speed', { SPEED: num(50) }), blk('robot_reset'),
    ] },
    { kind: 'category', name: 'Sensors', colour: COL.sense, contents: [
      blk('robot_distance'), blk('robot_touching'), blk('robot_line'), blk('robot_position'),
    ] },
    { kind: 'category', name: 'Lights & Sound', colour: COL.light, contents: [
      blk('robot_light'), blk('robot_beep', { SECS: num(0.5) }), blk('robot_say', { TEXT: txt('Hello!') }),
    ] },
    { kind: 'category', name: 'Pen', colour: COL.pen, contents: [blk('robot_pen'), blk('robot_pen_color')] },
    { kind: 'category', name: 'Timing', colour: COL.time, contents: [blk('robot_wait', { SECS: num(1) })] },
  ];

  // ---------- the stage (canvas animation) ----------
  const PAINT = { red: '#ef4444', green: '#22c55e', blue: '#3b82f6', yellow: '#facc15', purple: '#a855f7', white: '#ffffff' };
  const NOTE_HZ = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25 };
  const SCALE = 2; // canvas pixels per world step

  const canvas = document.getElementById('stage');
  canvas.width = WORLD.w * SCALE;
  canvas.height = WORLD.h * SCALE;
  const ctx = canvas.getContext('2d');
  const trail = document.createElement('canvas');
  trail.width = canvas.width; trail.height = canvas.height;
  const tctx = trail.getContext('2d');
  const probe = createRobot(() => {}, WORLD); // used only to read sensors for the live readout

  let st; // what the stage is showing
  const queue = []; let qi = 0;
  let framesPerTick = 1, instant = false, onOp = () => {}, audio = null;

  function resetState() {
    st = { ...WORLD.start, light: 'off', say: '', pen: false, penColor: 'blue', bump: 0 };
    tctx.clearRect(0, 0, trail.width, trail.height);
  }

  function drawWorld(c) {
    c.fillStyle = '#eef1f5'; c.fillRect(0, 0, WORLD.w, WORLD.h);
    c.strokeStyle = '#dde2e9'; c.lineWidth = 1;
    for (let gx = 40; gx < WORLD.w; gx += 40) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, WORLD.h); c.stroke(); }
    for (let gy = 40; gy < WORLD.h; gy += 40) { c.beginPath(); c.moveTo(0, gy); c.lineTo(WORLD.w, gy); c.stroke(); }
    c.strokeStyle = '#16181d'; c.lineWidth = WORLD.lineWidth; c.lineJoin = c.lineCap = 'round';
    c.beginPath(); WORLD.track.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    for (const o of WORLD.obstacles) {
      c.fillStyle = '#f59e0b'; c.fillRect(o.x, o.y, o.w, o.h);
      c.strokeStyle = '#b45309'; c.lineWidth = 2; c.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
      c.beginPath(); c.moveTo(o.x + 4, o.y + 4); c.lineTo(o.x + o.w - 4, o.y + o.h - 4);
      c.moveTo(o.x + o.w - 4, o.y + 4); c.lineTo(o.x + 4, o.y + o.h - 4); c.stroke();
    }
    c.strokeStyle = '#475569'; c.lineWidth = 4; c.strokeRect(2, 2, WORLD.w - 4, WORLD.h - 4);
    c.setLineDash([4, 4]); c.strokeStyle = '#64748b'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(WORLD.start.x, WORLD.start.y, WORLD.radius + 4, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
  }

  function drawRobot(c) {
    c.save();
    c.translate(st.x, st.y); c.rotate((st.a * Math.PI) / 180);
    c.fillStyle = '#1f2937';
    c.fillRect(-9, -15, 16, 5); c.fillRect(-9, 10, 16, 5); // wheels
    c.fillStyle = '#2563eb'; c.strokeStyle = '#1e3a8a'; c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(-13, -11, 26, 22, 6); c.fill(); c.stroke();
    c.fillStyle = '#93c5fd'; c.fillRect(9, -8, 3, 16); // front sensor bar
    const lit = PAINT[st.light];
    c.beginPath(); c.arc(-2, 0, 5, 0, Math.PI * 2);
    c.fillStyle = lit || '#334155';
    if (lit) { c.shadowColor = lit; c.shadowBlur = 14; }
    c.fill(); c.shadowBlur = 0;
    if (st.bump > 0) { c.strokeStyle = `rgba(239,68,68,${st.bump / 12})`; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 19, 0, Math.PI * 2); c.stroke(); }
    c.restore();
    if (st.say) {
      c.font = '600 11px system-ui, sans-serif';
      const text = st.say.length > 40 ? st.say.slice(0, 39) + '…' : st.say;
      const w = c.measureText(text).width + 14;
      const bx = Math.max(4, Math.min(WORLD.w - w - 4, st.x - w / 2)), by = Math.max(4, st.y - 46);
      c.fillStyle = '#ffffff'; c.strokeStyle = '#334155'; c.lineWidth = 1;
      c.beginPath(); c.roundRect(bx, by, w, 22, 8); c.fill(); c.stroke();
      c.fillStyle = '#0f172a'; c.fillText(text, bx + 7, by + 15);
    }
  }

  function render() {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    drawWorld(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(trail, 0, 0);
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    drawRobot(ctx);
    updateReadouts();
  }

  function updateReadouts() {
    probe._setPose(st.x, st.y, st.a);
    const dot = (on) => (on ? '●' : '○');
    const r = document.getElementById('readouts');
    if (!r) return;
    r.querySelector('[data-r=dist]').textContent = probe.distance();
    r.querySelector('[data-r=touch]').textContent = probe.touching() ? 'yes' : 'no';
    r.querySelector('[data-r=line]').textContent = `${dot(probe.lineLeft())} ${dot(probe.lineCenter())} ${dot(probe.lineRight())}`;
    r.querySelector('[data-r=pos]').textContent = `${Math.round(st.x)}, ${Math.round(st.y)} · ${Math.round(st.a)}°`;
  }

  function beep(note, sec) {
    try {
      audio = audio || new AudioContext();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = NOTE_HZ[note] || 440;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + Math.max(0.05, sec));
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + Math.max(0.05, sec));
    } catch { /* no audio available */ }
  }

  // Apply one op. Returns how many animation frames it used.
  function apply(op, budget) {
    switch (op.t) {
      case 'f': {
        if (st.pen) {
          tctx.strokeStyle = PAINT[st.penColor] || st.penColor; tctx.lineWidth = 3 * SCALE; tctx.lineCap = 'round';
          tctx.beginPath(); tctx.moveTo(st.x * SCALE, st.y * SCALE); tctx.lineTo(op.x * SCALE, op.y * SCALE); tctx.stroke();
        }
        st.x = op.x; st.y = op.y; st.a = op.a;
        if (st.bump > 0) st.bump--;
        return 1;
      }
      case 'wait': {
        if (op.left == null) op.left = op.n;
        const used = Math.min(op.left, budget);
        op.left -= used;
        if (st.bump > 0) st.bump = Math.max(0, st.bump - used);
        return op.left > 0 ? -used : used; // negative = not finished yet
      }
      case 'light': st.light = op.c; return 0;
      case 'say': st.say = op.text; return 0;
      case 'pen': st.pen = op.on; return 0;
      case 'penColor': st.penColor = op.c; return 0;
      case 'bump': st.bump = 12; return 0;
      case 'beep': if (!instant) beep(op.note, op.sec); return 0;
      default: onOp(op); return 0; // out, err, done → handled by the page
    }
  }

  function loop() {
    if (qi < queue.length) {
      let budget = instant ? Infinity : framesPerTick;
      while (budget > 0 && qi < queue.length) {
        const used = apply(queue[qi], budget);
        if (used < 0) { budget += used; break; }
        budget -= used;
        qi++;
      }
      if (qi >= queue.length) { queue.length = 0; qi = 0; }
      render();
    }
    requestAnimationFrame(loop);
  }

  resetState();
  render();
  requestAnimationFrame(loop);

  window.CC.robot = {
    WORLD,
    createRobot,
    TOOLBOX_CATEGORIES,
    /** Start a fresh run: robot back to start, trail cleared, queue emptied. */
    reset() { queue.length = 0; qi = 0; resetState(); render(); },
    enqueue(ops) { for (const op of ops) queue.push(op); },
    /** Stop playing: drop what's left in the queue but keep the robot where it is. */
    halt() { queue.length = 0; qi = 0; },
    isPlaying: () => qi < queue.length,
    setOnOp(fn) { onOp = fn; },
    setSpeed(v) { instant = v === 'instant'; framesPerTick = instant ? 1 : Number(v) || 1; },
    unlockAudio() { try { audio = audio || new AudioContext(); audio.resume(); } catch { /* ignore */ } },
  };
})();
