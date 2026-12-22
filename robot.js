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
  const CC = window.CC;

  // ---------- the world ----------
  // Track: an oval loop built from two straights and two half circles.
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
    obstacles: [],
    track: [],
  };
  // The preview starts empty. The AI helper can fill it with a line to follow and boxes (see setScene).
  const SCENE_PRESETS = { oval: makeTrack };

  const MELODIES = {
    happy: [['C4', 0.15], ['E4', 0.15], ['G4', 0.15], ['C5', 0.3]],
    sad: [['G4', 0.3], ['F4', 0.3], ['E4', 0.3], ['D4', 0.3], ['C4', 0.6]],
    alarm: [['A4', 0.12], ['E4', 0.12], ['A4', 0.12], ['E4', 0.12], ['A4', 0.12], ['E4', 0.12]],
    victory: [['C4', 0.12], ['E4', 0.12], ['G4', 0.12], ['C5', 0.2], ['G4', 0.12], ['C5', 0.5]],
    beep: [['C5', 0.1]],
  };

  // ---------- the simulator ----------
  // This function is also copied into the Web Workers (via toString), so it must be self-contained.
  function createRobot(emit, W, MEL) {
    const R = W.radius, MAX_FRAMES = 18000; // 18000 frames = 5 minutes of animation
    const COLOURS = ['red', 'green', 'blue', 'yellow', 'purple', 'white'];
    let x = W.start.x, y = W.start.y, a = W.start.a, speed = 50, frames = 0, timerStart = 0;
    let pendingWait = 0, bumpHandler = null, inBump = false;
    const rad = (d) => (d * Math.PI) / 180;

    // Batch waits together so a long forever loop doesn't send one message per frame.
    const out = (op) => { if (pendingWait) { emit({ t: 'wait', n: pendingWait }); pendingWait = 0; } emit(op); };
    const timeUp = () => { throw new Error('__TIME_LIMIT__'); };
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
      if (++frames > MAX_FRAMES) timeUp();
      out({ t: 'f', x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round(a * 10) / 10 });
    };
    const wait = (sec) => {
      const n = Math.round(Math.max(0, num(sec, 'wait')) * 60);
      if (frames + n > MAX_FRAMES) timeUp();
      frames += n;
      pendingWait += n;
    };
    const yieldFrame = () => { if (++frames > MAX_FRAMES) timeUp(); pendingWait++; };
    const bump = () => {
      out({ t: 'bump' });
      tick();
      if (bumpHandler && !inBump) { inBump = true; try { bumpHandler(); } finally { inBump = false; } }
    };
    // Move `dist` steps (negative = backwards). Stops early on a bump. Returns false if it bumped.
    const move = (dist) => {
      const dir = Math.sign(dist), step = 1 + (speed / 100) * 4;
      let left = Math.abs(dist);
      while (left > 0) {
        const s = Math.min(step, left);
        const nx = x + Math.cos(rad(a)) * s * dir, ny = y + Math.sin(rad(a)) * s * dir;
        if (blocked(nx, ny)) { bump(); return false; }
        x = nx; y = ny; left -= s; tick();
      }
      return true;
    };
    const turn = (deg) => {
      const dir = Math.sign(deg), step = 2 + (speed / 100) * 10;
      let left = Math.abs(deg);
      while (left > 0) { const s = Math.min(step, left); a = (((a + s * dir) % 360) + 360) % 360; left -= s; tick(); }
    };
    const distance = () => {
      const dx = Math.cos(rad(a)), dy = Math.sin(rad(a));
      for (let d = 0; d < 600; d++) if (solid(x + dx * (R + d), y + dy * (R + d))) return d;
      return 600;
    };
    const sensor = (deg) => onLine(x + Math.cos(rad(a + deg)) * R, y + Math.sin(rad(a + deg)) * R);
    const say = (text, think = false) => out({ t: 'say', text: text == null ? '' : String(text), think });
    const note = (n, sec) => { out({ t: 'beep', note: String(n), sec: num(sec, 'note') }); wait(sec); };

    const api = {
      // Movement
      forward: (n) => { move(num(n, 'move')); },
      backward: (n) => { move(-num(n, 'move')); },
      forwardFor: (sec) => {
        const n = Math.round(Math.max(0, num(sec, 'drive')) * 60), step = 1 + (speed / 100) * 4;
        for (let i = 0; i < n; i++) if (!move(step)) return;
      },
      turnLeft: (d) => turn(-num(d, 'turn')),
      turnRight: (d) => turn(num(d, 'turn')),
      pointIn: (d) => { let delta = ((num(d, 'direction') - a) % 360 + 540) % 360 - 180; turn(delta); },
      driveTo: (tx, ty) => {
        tx = num(tx, 'x'); ty = num(ty, 'y');
        api.pointIn((Math.atan2(ty - y, tx - x) * 180) / Math.PI);
        move(Math.hypot(tx - x, ty - y));
      },
      driveUntilNear: (n = 20) => { const lim = num(n, 'distance'); let guard = 0; while (distance() > lim && guard++ < 2000) { if (!move(Math.min(5, distance() - lim) || 1)) return; } },
      spin: (times = 1) => turn(360 * num(times, 'spin')),
      setSpeed: (s) => { speed = Math.max(1, Math.min(100, num(s, 'speed'))); },
      changeSpeed: (d) => api.setSpeed(speed + num(d, 'speed')),
      reset: () => { x = W.start.x; y = W.start.y; a = W.start.a; tick(); },
      // Sensors
      distance,
      touching: () => blocked(x + Math.cos(rad(a)) * 2, y + Math.sin(rad(a)) * 2),
      somethingNear: (n) => distance() < num(n, 'distance'),
      lineLeft: () => sensor(-40),
      lineCenter: () => sensor(0),
      lineRight: () => sensor(40),
      colorUnder: () => (onLine(x, y) ? 'black' : 'white'),
      x: () => Math.round(x),
      y: () => Math.round(y),
      heading: () => Math.round(a),
      speed: () => speed,
      timer: () => Math.round(((frames - timerStart) / 60) * 10) / 10,
      resetTimer: () => { timerStart = frames; },
      // Lights & sound
      light: (c) => out({ t: 'light', c: String(c) }),
      lightOff: () => out({ t: 'light', c: 'off' }),
      randomLight: () => out({ t: 'light', c: COLOURS[Math.floor(Math.random() * COLOURS.length)] }),
      blink: (c, times = 3) => {
        for (let i = 0; i < Math.max(0, num(times, 'blink')); i++) { out({ t: 'light', c: String(c) }); wait(0.2); out({ t: 'light', c: 'off' }); wait(0.2); }
      },
      beep: (n = 'C4', sec = 0.3) => note(n, sec),
      melody: (name) => { for (const [n, s] of MEL[name] || MEL.beep) note(n, s); },
      say: (t) => say(t),
      sayFor: (t, sec = 2) => { say(t); wait(sec); say(''); },
      think: (t) => say(t, true),
      send: (t) => out({ t: 'msg', text: t == null ? '' : String(t) }),
      // Pen
      penDown: () => out({ t: 'pen', on: true }),
      penUp: () => out({ t: 'pen', on: false }),
      penColor: (c) => out({ t: 'penColor', c: String(c) }),
      penSize: (n) => out({ t: 'penSize', n: Math.max(1, Math.min(40, num(n, 'pen size'))) }),
      changePenSize: (d) => out({ t: 'penSizeBy', n: num(d, 'pen size') }),
      clearDrawing: () => out({ t: 'clear' }),
      stamp: () => out({ t: 'stamp' }),
      // Control & timing
      wait,
      stop: () => { throw new Error('__STOP__'); },
      onBump: (fn) => { bumpHandler = typeof fn?.copy === 'function' ? fn.copy() : fn; }, // .copy keeps a Python function alive
      // used by generated code and the page, not by people
      _yield: yieldFrame,
      _finish: () => { if (pendingWait) { emit({ t: 'wait', n: pendingWait }); pendingWait = 0; } },
      _setPose: (nx, ny, na) => { x = nx; y = ny; a = na; },
      _summary: () => ({ x: Math.round(x), y: Math.round(y), heading: Math.round(a), seconds: Math.round(frames / 6) / 10 }),
    };
    // Python-style names for every command: turnLeft → turn_left
    for (const k of Object.keys(api)) {
      const snake = k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
      if (snake !== k) api[snake] = api[k];
    }
    return api;
  }

  // ---------- blocks ----------
  const COL = { event: '#eab308', move: '#3b82f6', sense: '#0891b2', light: '#a855f7', pen: '#10b981', control: '#f97316' };
  const COLORS = [['red', 'red'], ['green', 'green'], ['blue', 'blue'], ['yellow', 'yellow'], ['purple', 'purple'], ['white', 'white']];
  const NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5'].map((n) => [n, n]);
  const TUNES = [['happy', 'happy'], ['sad', 'sad'], ['alarm', 'alarm'], ['victory', 'victory']];
  const S = { previousStatement: null, nextStatement: null, inputsInline: true };
  const N = (name) => ({ type: 'input_value', name, check: 'Number' });
  const V = (name) => ({ type: 'input_value', name });
  const B = (name) => ({ type: 'input_value', name, check: 'Boolean' });
  const D = (name, options) => ({ type: 'field_dropdown', name, options });
  const DO = (name = 'DO') => ({ type: 'input_statement', name });

  Blockly.common.defineBlocksWithJsonArray([
    // Events (hat blocks)
    { type: 'robot_when_start', message0: 'when ▶ Run is clicked', nextStatement: null, style: 'robot_event_hat',
      tooltip: 'Your program starts here.' },
    { type: 'robot_when_bump', message0: 'when robot bumps into something %1 %2', args0: [{ type: 'input_dummy' }, DO()],
      style: 'robot_event_hat', tooltip: 'These blocks run every time the robot bumps into a wall or box.' },

    // Movement
    { type: 'robot_move', message0: 'move %1 %2 steps', args0: [D('DIR', [['forward', 'forward'], ['backward', 'backward']]), N('STEPS')], ...S, colour: COL.move,
      tooltip: 'Drive the robot. The arena is 480 steps wide.' },
    { type: 'robot_move_secs', message0: 'drive forward for %1 seconds', args0: [N('SECS')], ...S, colour: COL.move },
    { type: 'robot_turn', message0: 'turn %1 %2 degrees', args0: [D('DIR', [['right ↻', 'right'], ['left ↺', 'left']]), N('DEG')], ...S, colour: COL.move },
    { type: 'robot_point', message0: 'point in direction %1', args0: [N('DEG')], ...S, colour: COL.move,
      tooltip: '0 = right, 90 = down, 180 = left, 270 = up' },
    { type: 'robot_drive_to', message0: 'drive to x %1 y %2', args0: [N('X'), N('Y')], ...S, colour: COL.move },
    { type: 'robot_drive_until', message0: 'drive forward until something is %1 steps away', args0: [N('DIST')], ...S, colour: COL.move },
    { type: 'robot_spin', message0: 'spin around %1 times', args0: [N('TIMES')], ...S, colour: COL.move },
    { type: 'robot_speed', message0: 'set speed to %1 %', args0: [N('SPEED')], ...S, colour: COL.move, tooltip: 'From 1 (slow) to 100 (fast).' },
    { type: 'robot_change_speed', message0: 'change speed by %1', args0: [N('BY')], ...S, colour: COL.move },
    { type: 'robot_reset', message0: 'go back to start', ...S, colour: COL.move },

    // Sensors
    { type: 'robot_distance', message0: 'distance ahead', output: 'Number', colour: COL.sense,
      tooltip: 'How many steps until the robot would hit a wall or box.' },
    { type: 'robot_near', message0: 'something closer than %1 steps?', args0: [N('DIST')], output: 'Boolean', inputsInline: true, colour: COL.sense },
    { type: 'robot_touching', message0: 'touching a wall?', output: 'Boolean', colour: COL.sense },
    { type: 'robot_line', message0: '%1 line sensor sees black?', args0: [D('SIDE', [['left', 'left'], ['center', 'center'], ['right', 'right']])], output: 'Boolean', colour: COL.sense,
      tooltip: 'Line sensors look at the floor just in front of the robot.' },
    { type: 'robot_color_under', message0: 'floor colour under robot', output: 'String', colour: COL.sense },
    { type: 'robot_position', message0: 'robot %1', args0: [D('WHAT', [['x position', 'x'], ['y position', 'y'], ['direction', 'heading'], ['speed', 'speed']])], output: 'Number', colour: COL.sense },
    { type: 'robot_timer', message0: 'timer', output: 'Number', colour: COL.sense, tooltip: 'Seconds since the program started (or since reset timer).' },
    { type: 'robot_reset_timer', message0: 'reset timer', ...S, colour: COL.sense },

    // Lights & sound
    { type: 'robot_light', message0: 'set light to %1', args0: [D('COLOR', COLORS)], ...S, colour: COL.light },
    { type: 'robot_light_off', message0: 'turn light off', ...S, colour: COL.light },
    { type: 'robot_light_random', message0: 'set light to a random colour', ...S, colour: COL.light },
    { type: 'robot_blink', message0: 'blink %1 light %2 times', args0: [D('COLOR', COLORS), N('TIMES')], ...S, colour: COL.light },
    { type: 'robot_beep', message0: 'play note %1 for %2 seconds', args0: [D('NOTE', NOTES), N('SECS')], ...S, colour: COL.light },
    { type: 'robot_melody', message0: 'play %1 tune', args0: [D('TUNE', TUNES)], ...S, colour: COL.light },
    { type: 'robot_say', message0: 'say %1', args0: [V('TEXT')], ...S, colour: COL.light },
    { type: 'robot_say_for', message0: 'say %1 for %2 seconds', args0: [V('TEXT'), N('SECS')], ...S, colour: COL.light },
    { type: 'robot_think', message0: 'think %1', args0: [V('TEXT')], ...S, colour: COL.light },
    { type: 'robot_send', message0: 'send message %1', args0: [V('TEXT')], ...S, colour: COL.light,
      tooltip: 'The robot sends a short message to the message feed under the arena.' },

    // Pen
    { type: 'robot_pen', message0: 'pen %1', args0: [D('STATE', [['down (draw)', 'down'], ['up (stop drawing)', 'up']])], ...S, colour: COL.pen },
    { type: 'robot_pen_color', message0: 'set pen colour to %1', args0: [D('COLOR', COLORS)], ...S, colour: COL.pen },
    { type: 'robot_pen_size', message0: 'set pen size to %1', args0: [N('SIZE')], ...S, colour: COL.pen },
    { type: 'robot_change_pen_size', message0: 'change pen size by %1', args0: [N('BY')], ...S, colour: COL.pen },
    { type: 'robot_stamp', message0: 'stamp robot shape', ...S, colour: COL.pen },
    { type: 'robot_clear', message0: 'erase all drawing', ...S, colour: COL.pen },

    // Control & timing
    { type: 'robot_wait', message0: 'wait %1 seconds', args0: [N('SECS')], ...S, colour: COL.control },
    { type: 'robot_wait_until', message0: 'wait until %1', args0: [B('COND')], ...S, colour: COL.control },
    { type: 'robot_forever', message0: 'forever %1 %2', args0: [{ type: 'input_dummy' }, DO()], previousStatement: null, colour: COL.control,
      tooltip: 'Repeat the blocks inside forever (the robot stops after 5 minutes).' },
    { type: 'robot_repeat', message0: 'repeat %1 times %2 %3', args0: [N('TIMES'), { type: 'input_dummy' }, DO()], ...S, colour: COL.control },
    { type: 'robot_repeat_until', message0: 'repeat until %1 %2 %3', args0: [B('COND'), { type: 'input_dummy' }, DO()], ...S, colour: COL.control },
    { type: 'robot_if', message0: 'if %1 then %2 %3', args0: [B('COND'), { type: 'input_dummy' }, DO()], ...S, colour: COL.control },
    { type: 'robot_if_else', message0: 'if %1 then %2 %3 else %4 %5', args0: [B('COND'), { type: 'input_dummy' }, DO(), { type: 'input_dummy' }, DO('ELSE')], ...S, colour: COL.control },
    { type: 'robot_stop', message0: 'stop program', previousStatement: null, colour: COL.control },
  ]);

  // Hat blocks get a rounded "cap" top.
  const BLOCK_STYLES = { robot_event_hat: { colourPrimary: COL.event, colourSecondary: '#fde68a', colourTertiary: '#a16207', hat: 'cap' } };

  // Code generators. Names are written in camelCase and turned into snake_case for Python.
  function installGenerators(gen, mod, py) {
    const end = py ? '\n' : ';\n';
    const name = (n) => (py ? n.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) : n);
    const call = (n, args = '') => `robot.${name(n)}(${args})`;
    const st = (n, args) => call(n, args) + end;
    const val = (n, args) => [call(n, args), mod.Order.FUNCTION_CALL];
    const v = (block, input, dflt) => gen.valueToCode(block, input, mod.Order.NONE) || dflt;
    const cond = (block, input) => gen.valueToCode(block, input, mod.Order.NONE) || (py ? 'False' : 'false');
    const body = (block, input = 'DO') => gen.statementToCode(block, input);
    const yieldLine = gen.INDENT + st('_yield');
    const q = (s) => JSON.stringify(s);
    const F = gen.forBlock;

    F.robot_when_start = () => '';
    F.robot_when_bump = (b) => {
      const inner = body(b);
      if (!py) return `robot.onBump(function () {\n${inner}});\n`;
      const vars = b.workspace.getAllVariables().map((m) => gen.getVariableName(m.getId()));
      const glob = vars.length ? `${gen.INDENT}global ${vars.join(', ')}\n` : '';
      return `def on_bump():\n${glob}${inner || gen.INDENT + 'pass\n'}robot.on_bump(on_bump)\n`;
    };

    F.robot_move = (b) => st(b.getFieldValue('DIR'), v(b, 'STEPS', '0'));
    F.robot_move_secs = (b) => st('forwardFor', v(b, 'SECS', '1'));
    F.robot_turn = (b) => st(b.getFieldValue('DIR') === 'left' ? 'turnLeft' : 'turnRight', v(b, 'DEG', '0'));
    F.robot_point = (b) => st('pointIn', v(b, 'DEG', '0'));
    F.robot_drive_to = (b) => st('driveTo', `${v(b, 'X', '240')}, ${v(b, 'Y', '160')}`);
    F.robot_drive_until = (b) => st('driveUntilNear', v(b, 'DIST', '20'));
    F.robot_spin = (b) => st('spin', v(b, 'TIMES', '1'));
    F.robot_speed = (b) => st('setSpeed', v(b, 'SPEED', '50'));
    F.robot_change_speed = (b) => st('changeSpeed', v(b, 'BY', '10'));
    F.robot_reset = () => st('reset');

    F.robot_distance = () => val('distance');
    F.robot_near = (b) => val('somethingNear', v(b, 'DIST', '30'));
    F.robot_touching = () => val('touching');
    F.robot_line = (b) => val({ left: 'lineLeft', center: 'lineCenter', right: 'lineRight' }[b.getFieldValue('SIDE')]);
    F.robot_color_under = () => val('colorUnder');
    F.robot_position = (b) => val(b.getFieldValue('WHAT'));
    F.robot_timer = () => val('timer');
    F.robot_reset_timer = () => st('resetTimer');

    F.robot_light = (b) => st('light', q(b.getFieldValue('COLOR')));
    F.robot_light_off = () => st('lightOff');
    F.robot_light_random = () => st('randomLight');
    F.robot_blink = (b) => st('blink', `${q(b.getFieldValue('COLOR'))}, ${v(b, 'TIMES', '3')}`);
    F.robot_beep = (b) => st('beep', `${q(b.getFieldValue('NOTE'))}, ${v(b, 'SECS', '0.5')}`);
    F.robot_melody = (b) => st('melody', q(b.getFieldValue('TUNE')));
    F.robot_say = (b) => st('say', v(b, 'TEXT', "''"));
    F.robot_say_for = (b) => st('sayFor', `${v(b, 'TEXT', "''")}, ${v(b, 'SECS', '2')}`);
    F.robot_think = (b) => st('think', v(b, 'TEXT', "''"));
    F.robot_send = (b) => st('send', v(b, 'TEXT', "''"));

    F.robot_pen = (b) => st(b.getFieldValue('STATE') === 'down' ? 'penDown' : 'penUp');
    F.robot_pen_color = (b) => st('penColor', q(b.getFieldValue('COLOR')));
    F.robot_pen_size = (b) => st('penSize', v(b, 'SIZE', '3'));
    F.robot_change_pen_size = (b) => st('changePenSize', v(b, 'BY', '1'));
    F.robot_stamp = () => st('stamp');
    F.robot_clear = () => st('clearDrawing');

    F.robot_wait = (b) => st('wait', v(b, 'SECS', '1'));
    F.robot_stop = () => st('stop');
    if (py) {
      F.robot_wait_until = (b) => `while not (${cond(b, 'COND')}):\n${yieldLine}`;
      F.robot_forever = (b) => `while True:\n${body(b)}${yieldLine}`;
      F.robot_repeat = (b) => {
        const i = gen.nameDB_.getDistinctName('i', Blockly.Names.NameType.VARIABLE);
        return `for ${i} in range(int(${v(b, 'TIMES', '10')})):\n${body(b) || gen.INDENT + 'pass\n'}`;
      };
      F.robot_repeat_until = (b) => `while not (${cond(b, 'COND')}):\n${body(b)}${yieldLine}`;
      F.robot_if = (b) => `if ${cond(b, 'COND')}:\n${body(b) || gen.INDENT + 'pass\n'}`;
      F.robot_if_else = (b) => `if ${cond(b, 'COND')}:\n${body(b) || gen.INDENT + 'pass\n'}else:\n${body(b, 'ELSE') || gen.INDENT + 'pass\n'}`;
    } else {
      F.robot_wait_until = (b) => `while (!(${cond(b, 'COND')})) ${st('_yield')}`;
      F.robot_forever = (b) => `while (true) {\n${body(b)}${yieldLine}}\n`;
      F.robot_repeat = (b) => {
        const i = gen.nameDB_.getDistinctName('i', Blockly.Names.NameType.VARIABLE);
        return `for (let ${i} = 0; ${i} < ${v(b, 'TIMES', '10')}; ${i}++) {\n${body(b)}}\n`;
      };
      F.robot_repeat_until = (b) => `while (!(${cond(b, 'COND')})) {\n${body(b)}${yieldLine}}\n`;
      F.robot_if = (b) => `if (${cond(b, 'COND')}) {\n${body(b)}}\n`;
      F.robot_if_else = (b) => `if (${cond(b, 'COND')}) {\n${body(b)}} else {\n${body(b, 'ELSE')}}\n`;
    }
    gen.addReservedWords('robot,on_bump');
  }
  installGenerators(javascript.javascriptGenerator, javascript, false);
  installGenerators(python.pythonGenerator, python, true);

  const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const txt = (t) => ({ shadow: { type: 'text', fields: { TEXT: t } } });
  const blk = (type, inputs, extra) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}), ...(extra || {}) });
  const TOOLBOX_CATEGORIES = [
    { kind: 'category', name: 'Events', colour: COL.event, contents: [blk('robot_when_start'), blk('robot_when_bump')] },
    { kind: 'category', name: 'Movement', colour: COL.move, contents: [
      blk('robot_move', { STEPS: num(100) }), blk('robot_move_secs', { SECS: num(1) }),
      blk('robot_turn', { DEG: num(90) }), blk('robot_point', { DEG: num(0) }),
      blk('robot_drive_to', { X: num(240), Y: num(160) }), blk('robot_drive_until', { DIST: num(20) }),
      blk('robot_spin', { TIMES: num(1) }), blk('robot_speed', { SPEED: num(50) }),
      blk('robot_change_speed', { BY: num(10) }), blk('robot_reset'),
    ] },
    { kind: 'category', name: 'Sensors', colour: COL.sense, contents: [
      blk('robot_distance'), blk('robot_near', { DIST: num(30) }), blk('robot_touching'), blk('robot_line'),
      blk('robot_color_under'), blk('robot_position'), blk('robot_timer'), blk('robot_reset_timer'),
    ] },
    { kind: 'category', name: 'Lights & Sound', colour: COL.light, contents: [
      blk('robot_light'), blk('robot_light_off'), blk('robot_light_random'), blk('robot_blink', { TIMES: num(3) }),
      blk('robot_beep', { SECS: num(0.5) }), blk('robot_melody'),
      blk('robot_say', { TEXT: txt('Hello!') }), blk('robot_say_for', { TEXT: txt('Hi!'), SECS: num(2) }),
      blk('robot_think', { TEXT: txt('Hmm…') }), blk('robot_send', { TEXT: txt('I found the line!') }),
    ] },
    { kind: 'category', name: 'Pen', colour: COL.pen, contents: [
      blk('robot_pen'), blk('robot_pen_color'), blk('robot_pen_size', { SIZE: num(3) }),
      blk('robot_change_pen_size', { BY: num(1) }), blk('robot_stamp'), blk('robot_clear'),
    ] },
    { kind: 'category', name: 'Control & Timing', colour: COL.control, contents: [
      blk('robot_wait', { SECS: num(1) }), blk('robot_wait_until'),
      blk('robot_forever'), blk('robot_repeat', { TIMES: num(10) }), blk('robot_repeat_until'),
      blk('robot_if'), blk('robot_if_else'), blk('robot_stop'),
      blk('robot_timer'), blk('robot_reset_timer'),
    ] },
  ];

  // ---------- the stage (canvas animation) ----------
  const PAINT = { red: '#ef4444', green: '#22c55e', blue: '#3b82f6', yellow: '#facc15', purple: '#a855f7', white: '#ffffff' };
  const NOTE_HZ = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25 };
  const SCALE = 2; // canvas pixels per world step

  const canvas = document.getElementById('stage');
  canvas.width = WORLD.w * SCALE;
  canvas.height = WORLD.h * SCALE;
  const ctx = canvas.getContext('2d');
  const trail = document.createElement('canvas');
  trail.width = canvas.width; trail.height = canvas.height;
  const tctx = trail.getContext('2d');
  const probe = createRobot(() => {}, WORLD, MELODIES); // used only to read sensors for the live readout

  let st; // what the stage is showing
  const queue = []; let qi = 0;
  let framesPerTick = 1, instant = false, onOp = () => {}, audio = null, frameNo = 0, lastBumpMsg = -999;

  function resetState() {
    st = { ...WORLD.start, light: 'off', say: '', think: false, autoSay: 0, pen: false, penColor: 'blue', penSize: 3, bump: 0 };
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

  function robotShape(c, s, ghost) {
    c.save();
    c.translate(s.x, s.y); c.rotate((s.a * Math.PI) / 180);
    c.globalAlpha = ghost ? 0.35 : 1;
    c.fillStyle = '#1f2937';
    c.fillRect(-9, -15, 16, 5); c.fillRect(-9, 10, 16, 5); // wheels
    c.fillStyle = '#2563eb'; c.strokeStyle = '#1e3a8a'; c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(-13, -11, 26, 22, 6); c.fill(); c.stroke();
    c.fillStyle = '#93c5fd'; c.fillRect(9, -8, 3, 16); // front sensor bar
    if (!ghost) {
      const lit = PAINT[s.light];
      c.beginPath(); c.arc(-2, 0, 5, 0, Math.PI * 2);
      c.fillStyle = lit || '#334155';
      if (lit) { c.shadowColor = lit; c.shadowBlur = 14; }
      c.fill(); c.shadowBlur = 0;
      if (s.bump > 0) { c.strokeStyle = `rgba(239,68,68,${s.bump / 12})`; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 19, 0, Math.PI * 2); c.stroke(); }
    }
    c.restore();
  }

  function drawBubble(c) {
    const text0 = st.say || (st.autoSay > 0 ? 'Oops! 💥' : '');
    if (!text0) return;
    c.font = '600 11px system-ui, sans-serif';
    const text = text0.length > 40 ? text0.slice(0, 39) + '…' : text0;
    const w = c.measureText(text).width + 14;
    const bx = Math.max(4, Math.min(WORLD.w - w - 4, st.x - w / 2)), by = Math.max(4, st.y - 46);
    c.fillStyle = '#ffffff'; c.strokeStyle = '#334155'; c.lineWidth = 1;
    c.beginPath(); c.roundRect(bx, by, w, 22, st.think ? 11 : 8); c.fill(); c.stroke();
    if (st.think) { c.beginPath(); c.arc(st.x, by + 28, 3, 0, Math.PI * 2); c.fill(); c.stroke(); }
    else { c.beginPath(); c.moveTo(st.x - 4, by + 22); c.lineTo(st.x, by + 29); c.lineTo(st.x + 4, by + 22); c.fill(); }
    c.fillStyle = '#0f172a'; c.fillText(text, bx + 7, by + 15);
  }

  function render() {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    drawWorld(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(trail, 0, 0);
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    robotShape(ctx, st, false);
    drawBubble(ctx);
    updateReadouts();
  }

  function updateReadouts() {
    const r = document.getElementById('readouts');
    if (!r) return;
    probe._setPose(st.x, st.y, st.a);
    const dot = (on) => (on ? '●' : '○');
    r.querySelector('[data-r=dist]').textContent = probe.distance();
    r.querySelector('[data-r=touch]').textContent = probe.touching() ? 'yes' : 'no';
    r.querySelector('[data-r=line]').textContent = `${dot(probe.lineLeft())} ${dot(probe.lineCenter())} ${dot(probe.lineRight())}`;
    r.querySelector('[data-r=pos]').textContent = `${Math.round(st.x)}, ${Math.round(st.y)} · ${Math.round(st.a)}°`;
  }

  // Robot message feed under the arena.
  function feed(text, kind = '') {
    const list = document.getElementById('robotFeed');
    if (!list) return;
    const li = document.createElement('li');
    if (kind) li.className = kind;
    li.textContent = text;
    list.prepend(li);
    while (list.children.length > 30) list.lastChild.remove();
  }

  function beep(note, sec) {
    if (!CC.settings?.get('sounds')) return;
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

  function line(x1, y1, x2, y2) {
    tctx.strokeStyle = PAINT[st.penColor] || st.penColor; tctx.lineWidth = st.penSize * SCALE; tctx.lineCap = 'round';
    tctx.beginPath(); tctx.moveTo(x1 * SCALE, y1 * SCALE); tctx.lineTo(x2 * SCALE, y2 * SCALE); tctx.stroke();
  }

  // Apply one op. Returns how many animation frames it used (negative = not finished yet).
  function apply(op, budget) {
    switch (op.t) {
      case 'f': {
        if (st.pen) line(st.x, st.y, op.x, op.y);
        st.x = op.x; st.y = op.y; st.a = op.a;
        if (st.bump > 0) st.bump--;
        if (st.autoSay > 0) st.autoSay--;
        frameNo++;
        return 1;
      }
      case 'wait': {
        if (op.left == null) op.left = op.n;
        const used = Math.min(op.left, budget);
        op.left -= used;
        st.bump = Math.max(0, st.bump - used);
        st.autoSay = Math.max(0, st.autoSay - used);
        frameNo += used;
        return op.left > 0 ? -used : used;
      }
      case 'light': st.light = op.c; return 0;
      case 'say': st.say = op.text; st.think = !!op.think; return 0;
      case 'pen': st.pen = op.on; if (op.on) line(st.x, st.y, st.x, st.y); return 0;
      case 'penColor': st.penColor = op.c; return 0;
      case 'penSize': st.penSize = op.n; return 0;
      case 'penSizeBy': st.penSize = Math.max(1, Math.min(40, st.penSize + op.n)); return 0;
      case 'clear': tctx.clearRect(0, 0, trail.width, trail.height); return 0;
      case 'stamp': tctx.save(); tctx.scale(SCALE, SCALE); robotShape(tctx, st, true); tctx.restore(); return 0;
      case 'bump':
        st.bump = 12;
        if (CC.settings?.get('robotMessages') && frameNo - lastBumpMsg > 90) {
          lastBumpMsg = frameNo;
          if (!st.say) st.autoSay = 45;
          feed(`💥 Bumped into something at (${Math.round(st.x)}, ${Math.round(st.y)})`, 'bump');
        }
        return 0;
      case 'msg': feed(`🤖 ${op.text}`); onOp(op); return 0;
      case 'beep': if (!instant) beep(op.note, op.sec); return 0;
      default: onOp(op); return 0; // out, err, info, done → handled by the page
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

  CC.robot = {
    WORLD,
    MELODIES,
    createRobot,
    TOOLBOX_CATEGORIES,
    BLOCK_STYLES,
    feed,
    /** Start a fresh run: robot back to start, trail cleared, queue emptied. */
    /** What is in the preview: {track: [[x,y],…] (the black line), obstacles: [{x,y,w,h}] (boxes)}. */
    getScene: () => ({ track: WORLD.track.map((p) => [...p]), obstacles: WORLD.obstacles.map((o) => ({ ...o })) }),
    /** Replace the scene. Bad values are dropped; returns notes about anything that was changed. */
    setScene(scene) {
      const notes = [];
      const W = WORLD.w, H = WORLD.h, cl = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) * 10) / 10));
      let track = [];
      const rawTrack = scene?.line === 'oval' ? SCENE_PRESETS.oval() : scene?.track;
      if (Array.isArray(rawTrack)) {
        track = rawTrack.filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).slice(0, 400).map((p) => [cl(p[0], 0, W), cl(p[1], 0, H)]);
        if (track.length < 2) { track = []; if (rawTrack.length) notes.push('the line needs at least 2 points'); }
      }
      const obstacles = [];
      for (const o of Array.isArray(scene?.obstacles) ? scene.obstacles.slice(0, 30) : []) {
        const x = cl(o?.x, 0, W - 4), y = cl(o?.y, 0, H - 4), w = cl(o?.w, 4, W - x), h = cl(o?.h, 4, H - y);
        const s = WORLD.start, r = WORLD.radius + 4;
        const dx = s.x - Math.max(x, Math.min(s.x, x + w)), dy = s.y - Math.max(y, Math.min(s.y, y + h));
        if (![o?.x, o?.y, o?.w, o?.h].every((v) => Number.isFinite(+v))) { notes.push('a box was skipped: it needs x, y, w and h'); continue; }
        if (dx * dx + dy * dy < r * r) { notes.push(`a box at ${x},${y} was skipped: it covers the robot's start (${s.x},${s.y})`); continue; }
        obstacles.push({ x, y, w, h });
      }
      WORLD.track = track; WORLD.obstacles = obstacles;
      render();
      return notes;
    },
    hasScenery: () => WORLD.obstacles.length > 0 || WORLD.track.length > 0,
    reset() { queue.length = 0; qi = 0; frameNo = 0; lastBumpMsg = -999; resetState(); render(); },
    enqueue(ops) { for (const op of ops) queue.push(op); },
    /** Stop playing: drop what's left in the queue but keep the robot where it is. */
    halt() { queue.length = 0; qi = 0; },
    isPlaying: () => qi < queue.length,
    setOnOp(fn) { onOp = fn; },
    setSpeed(v) { instant = v === 'instant'; framesPerTick = instant ? 1 : Number(v) || 1; },
    unlockAudio() { try { audio = audio || new AudioContext(); audio.resume(); } catch { /* ignore */ } },
  };
})();
