/* Circuit simulation: makes the circuit drawn in circuit.js run.
 *
 * Electricity: every net (group of joined pins) is a node. Parts add resistances, voltage
 * sources and diodes (nodal analysis, solved with Gaussian elimination). LEDs, transistors and
 * relays switch on and off, so the solve repeats until nothing changes any more.
 * Code: Arduino-style C++ (or JavaScript with setup()/loop()) is turned into async JavaScript and
 * runs on the page, driving the pins of one microcontroller. delay() really waits.
 * Exposes CC.circuitSim = { start, SIM, transpile, EXAMPLES, defaultCode, isProgrammable }.
 */
(() => {
  'use strict';
  const CC = window.CC;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- boards ----------
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const BOARDS = {
    uno: { serial: ['D0', 'D1'], vl: 5, adc: 1023, builtin: 13, led: [240, 50], pwm: [3, 5, 6, 9, 10, 11], num: (n) => (n >= 14 && n <= 19 ? `A${n - 14}` : `D${n}`) },
    nano: { serial: ['RX0', 'TX1'], vl: 5, adc: 1023, builtin: 13, pwm: [3, 5, 6, 9, 10, 11], num: (n) => (n === 0 ? 'RX0' : n === 1 ? 'TX1' : n >= 14 && n <= 21 ? `A${n - 14}` : `D${n}`) },
    mega: { serial: ['D0', 'D1'], vl: 5, adc: 1023, builtin: 13, pwm: [...range(2, 13), 44, 45, 46], num: (n) => (n >= 54 && n <= 69 ? `A${n - 54}` : `D${n}`) },
    esp32: { serial: ['RX', 'TX'], vl: 3.3, adc: 4095, builtin: 2, num: (n) => ({ 1: 'TX', 3: 'RX', 36: 'VP', 39: 'VN' }[n] || `D${n}`), analog: (k) => ({ A0: 'VP', A3: 'VN', A4: 'D32', A5: 'D33', A6: 'D34', A7: 'D35' }[k]) },
    pico: { vl: 3.3, adc: 65535, builtin: 25, led: [24, 26], num: (n) => `GP${n}`, analog: (k) => ({ A0: 'GP26', A1: 'GP27', A2: 'GP28' }[k]) },
    microbit: { vl: 3.3, adc: 1023, num: (n) => `P${n}`, analog: (k) => ({ A0: 'P0', A1: 'P1', A2: 'P2' }[k]) },
    rpi: { vl: 3.3, adc: 0, num: (n) => `GPIO${n}` },
  };
  const isProgrammable = (type) => !!BOARDS[type];
  const isGnd = (n) => /^A?GND\d*$/.test(n);
  const is5V = (n) => /^(5V\d*|VBUS|VSYS)$/.test(n);
  const is3V = (n) => /^(3V3\d*|3V|3\.3V)$/.test(n);

  // ---------- what each part does ----------
  // stamp(c): add its electrical behaviour. visual(c): work out how it looks (c.vis) after a solve.
  // controls: sliders shown while running. interact: what clicking the part does while running.
  const LED_COLORS = { red: '#ff3b30', green: '#34c759', blue: '#0a84ff', yellow: '#ffd60a', orange: '#ff9500', white: '#f2f2f2' };
  const LED_VF = { red: 1.8, orange: 2, yellow: 2, green: 2.1, blue: 3, white: 3 };
  const glowOf = (I) => clamp(Math.sqrt(Math.max(0, I) / 0.015), 0, 1);
  const ohms = (v) => { const m = String(v).match(/^([\d.]+)\s*([kM]?)/); return m ? parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'M' ? 1e6 : 1) : 220; };
  const mA = (I) => `${Math.round(Math.abs(I) * 1000)} mA`;

  function ledLike(c, key, I, what) {
    if (I > 0.05) c.st[`burnt_${key}`] = true;
    if (c.st[`burnt_${key}`]) { c.warn(`${c.id}: ${what} burnt out (${mA(Math.max(I, c.st[`peak_${key}`] || 0))} went through it). A real one would be broken now: put a 220Ω resistor in series with it.`); return -1; }
    c.st[`peak_${key}`] = Math.max(I, c.st[`peak_${key}`] || 0);
    return glowOf(I);
  }
  const powered = (c, plus, minus, min) => c.dv(plus, minus) > min;
  // Sensors whose output is a voltage set by a slider.
  const analogSensor = (out, vcc, gnd, control, f) => ({
    controls: [control],
    stamp(c) { const v = c.dv(vcc, gnd); if (v > 2) c.src(out, gnd, v * f(c.inp[control.k]), 1000); },
    visual(c) { c.vis.tag = `${c.inp[control.k]}${control.unit || ''}`; },
  });
  const digitalSensor = (out, vcc, gnd, key, label, activeLow) => ({
    interact: { toggle: key, label },
    stamp(c) { const v = c.dv(vcc, gnd); if (v > 2) c.src(out, gnd, (!!c.inp[key] !== !!activeLow) ? Math.min(v, 5) : 0, 200); },
    visual(c) { c.vis.tag = c.inp[key] ? label : ''; },
  });

  const SIM = {
    // power
    battery9v: { stamp: (c) => c.src('+', '-', 9, 1, `${c.id} (9V battery)`) },
    aa2: { stamp: (c) => c.src('+', '-', 3, 0.3, `${c.id} (battery pack)`) },
    aa4: { stamp: (c) => c.src('+', '-', 6, 0.5, `${c.id} (battery pack)`) },
    coincell: { stamp: (c) => c.src('+', '-', 3, 15, `${c.id} (coin cell)`) },
    lipo: { stamp: (c) => c.src('+', '-', 3.7, 0.1, `${c.id} (LiPo battery)`) },
    barrel: { stamp: (c) => c.src('+', '-', 9, 0.2, `${c.id} (barrel jack)`) },
    bbpower: { stamp: (c) => { c.g('GND', 'GND2', 1e3); c.src('5V', 'GND', 5, 0.1, `${c.id} 5V`); c.src('3V3', 'GND', 3.3, 0.1, `${c.id} 3.3V`); } },
    solar: { controls: [{ k: 'light', label: 'Sunlight', min: 0, max: 100, def: 100, unit: '%' }], stamp: (c) => c.src('+', '-', 6 * c.inp.light / 100, 60), visual(c) { c.vis.tag = `☀ ${c.inp.light}%`; } },

    // basic parts
    resistor: { stamp: (c) => c.g('1', '2', 1 / ohms(c.props.value)) },
    fuse: { stamp: (c) => c.g('1', '2', 20) },
    diode: { stamp: (c) => c.diode('d', 'anode', 'cathode', 0.7, 0.5) },
    led: {
      stamp(c) { if (!c.st.burnt_d) c.diode('d', 'anode', 'cathode', LED_VF[c.props.color] || 2, 12); },
      visual(c) { const b = ledLike(c, 'd', c.I('d'), 'LED'); c.vis.b = Math.max(0, b); c.vis.burnt = b < 0; },
    },
    rgbled: {
      stamp(c) { [['R', 1.8], ['G', 2.1], ['B', 3]].forEach(([k, vf]) => { if (!c.st[`burnt_${k}`]) c.diode(k, k, 'GND', vf, 12); }); },
      visual(c) { for (const k of ['R', 'G', 'B']) c.vis[k] = Math.max(0, ledLike(c, k, c.I(k), `${k === 'R' ? 'red' : k === 'G' ? 'green' : 'blue'} part of the RGB LED`)); },
    },
    pot: {
      controls: [{ k: 'pos', label: 'Knob', min: 0, max: 100, def: 50, unit: '%' }],
      stamp(c) { const R = 10000, p = c.inp.pos / 100; c.g('left', 'wiper', 1 / (R * p + 1)); c.g('wiper', 'right', 1 / (R * (1 - p) + 1)); },
      visual(c) { c.vis.dom = { knob: `rotate(${(c.inp.pos - 50) * 2.7} 10 -6)` }; },
    },
    npn: {
      stamp(c) { c.diode('be', 'B', 'E', 0.7, 50); const ib = c.I('be'); if (ib > 2e-5) c.g('C', 'E', clamp(ib * 100 / 0.5, 1e-6, 0.5)); },
    },
    mosfet: { stamp(c) { if (c.dv('G', 'S') > 2.5) c.g('D', 'S', 20); } },
    regulator: { stamp(c) { if (c.dv('IN', 'GND') > 6.5) c.src('OUT', 'GND', 5, 0.1, `${c.id} (5V regulator)`); } },

    // buttons & inputs
    button: {
      interact: { hold: 'pressed', label: 'pressed' },
      stamp(c) { if (c.inp.pressed) c.g('1a', '2a', 100); },
      visual(c) { c.vis.pressed = !!c.inp.pressed; },
    },
    slideswitch: { interact: { toggle: 'right', label: 'switched' }, stamp(c) { c.g('common', c.inp.right ? 'right' : 'left', 100); }, visual(c) { c.vis.dom = { knob: c.inp.right ? 'translate(12 0)' : '' }; } },
    toggle: { interact: { toggle: 'right', label: 'flipped' }, stamp(c) { c.g('common', c.inp.right ? 'right' : 'left', 100); }, visual(c) { c.vis.dom = { knob: c.inp.right ? 'translate(20 0) scale(-1 1)' : '' }; } },
    tilt: { interact: { toggle: 'tipped', label: 'tipped over' }, stamp(c) { if (!c.inp.tipped) c.g('1', '2', 100); }, visual(c) { c.vis.tag = c.inp.tipped ? 'tipped over' : 'upright'; } },
    keypad: {
      interact: { hold: 'key', keyAt: (x, y) => { const col = Math.floor((x - 8) / 25), r = Math.floor((y - 8) / 24); return col >= 0 && col < 4 && r >= 0 && r < 4 ? r * 4 + col : null; }, label: 'key pressed' },
      stamp(c) { const k = c.inp.key; if (k != null && k !== false) c.g(`R${Math.floor(k / 4) + 1}`, `C${(k % 4) + 1}`, 100); },
      visual(c) { const k = c.inp.key; c.vis.key = k == null || k === false ? null : k; },
    },
    joystick: {
      controls: [{ k: 'x', label: 'Left ↔ right', min: 0, max: 100, def: 50 }, { k: 'y', label: 'Down ↕ up', min: 0, max: 100, def: 50 }],
      interact: { hold: 'pressed', label: 'button pressed' },
      stamp(c) { const v = c.dv('+5V', 'GND'); if (v > 2) { c.src('VRx', 'GND', v * c.inp.x / 100, 1000); c.src('VRy', 'GND', v * c.inp.y / 100, 1000); } if (c.inp.pressed) c.g('SW', 'GND', 100); },
      visual(c) { c.vis.dom = { stick: `translate(${(c.inp.x - 50) / 6} ${(50 - c.inp.y) / 6})` }; },
    },
    encoder: { interact: { hold: 'pressed', label: 'pressed' }, stamp(c) { if (c.inp.pressed) c.g('SW', 'GND', 100); } },
    touch: digitalSensor('SIG', 'VCC', 'GND', 'touched', '👆 touched'),

    // sensors
    pir: digitalSensor('OUT', 'VCC', 'GND', 'motion', '🚶 motion'),
    linesensor: digitalSensor('OUT', 'VCC', 'GND', 'line', '⬛ on the line'),
    hall: digitalSensor('OUT', 'VCC', 'GND', 'magnet', '🧲 magnet near', true),
    irrecv: { stamp(c) { const v = c.dv('VCC', 'GND'); if (v > 2) c.src('OUT', 'GND', v, 1000); } },
    ldr: { controls: [{ k: 'light', label: 'Light', min: 0, max: 100, def: 50, unit: '%' }], stamp(c) { c.g('1', '2', 1 / (300 + 200000 * (1 - c.inp.light / 100) ** 3)); }, visual(c) { c.vis.tag = `☀ ${c.inp.light}%`; } },
    flex: { controls: [{ k: 'bend', label: 'Bend', min: 0, max: 100, def: 0, unit: '%' }], stamp(c) { c.g('1', '2', 1 / (25000 + 75000 * c.inp.bend / 100)); }, visual(c) { c.vis.tag = `bend ${c.inp.bend}%`; } },
    fsr: { controls: [{ k: 'force', label: 'Press', min: 0, max: 100, def: 0, unit: '%' }], stamp(c) { c.g('1', '2', c.inp.force > 0 ? c.inp.force / 100000 : 1e-8); }, visual(c) { c.vis.tag = `press ${c.inp.force}%`; } },
    tmp36: {
      controls: [{ k: 'temp', label: 'Temperature', min: -40, max: 125, def: 22, unit: ' °C' }],
      stamp(c) { if (c.dv('+Vs', 'GND') > 2.6) c.src('Vout', 'GND', 0.5 + c.inp.temp / 100, 100); },
      visual(c) { c.vis.tag = `${c.inp.temp} °C`; },
    },
    dht11: { controls: [{ k: 'temp', label: 'Temperature', min: 0, max: 50, def: 24, unit: ' °C' }, { k: 'hum', label: 'Humidity', min: 20, max: 90, def: 55, unit: '%' }], visual(c) { c.vis.tag = `${c.inp.temp} °C · ${c.inp.hum}%`; } },
    ultrasonic: { controls: [{ k: 'dist', label: 'Distance', min: 2, max: 400, def: 50, unit: ' cm' }], visual(c) { c.vis.tag = `↔ ${c.inp.dist} cm`; } },
    soil: analogSensor('AO', 'VCC', 'GND', { k: 'wet', label: 'Wetness', min: 0, max: 100, def: 40, unit: '%' }, (x) => x / 100 * 0.95),
    water: analogSensor('S', '+', '-', { k: 'level', label: 'Water level', min: 0, max: 100, def: 0, unit: '%' }, (x) => x / 100 * 0.9),
    sound: {
      controls: [{ k: 'loud', label: 'Loudness', min: 0, max: 100, def: 10, unit: '%' }],
      stamp(c) { const v = c.dv('VCC', 'GND'); if (v > 2) { c.src('AO', 'GND', v * c.inp.loud / 100, 1000); c.src('DO', 'GND', c.inp.loud > 60 ? v : 0, 1000); } },
      visual(c) { c.vis.tag = `🔊 ${c.inp.loud}%`; },
    },
    gas: {
      controls: [{ k: 'gas', label: 'Smoke / gas', min: 0, max: 100, def: 5, unit: '%' }],
      stamp(c) { const v = c.dv('VCC', 'GND'); if (v > 2) { c.src('AO', 'GND', v * c.inp.gas / 100, 1000); c.src('DO', 'GND', c.inp.gas > 50 ? 0 : v, 1000); } },
      visual(c) { c.vis.tag = `💨 ${c.inp.gas}%`; },
    },

    // lights, sound & displays
    buzzer: {
      stamp(c) { c.g('+', '-', 1 / 2000); },
      visual(c) { const f = c.toneOn('+'); const on = f > 0 || c.dv('+', '-') > 1.5; c.vis.sound = on ? (f || 2000) : 0; },
    },
    speaker: {
      stamp(c) { c.g('+', '-', 1 / 8); },
      visual(c) { const f = c.toneOn('+'); const on = f > 0 || Math.abs(c.dv('+', '-')) > 0.5; c.vis.sound = on ? (f || 440) : 0; },
    },
    seg7: {
      stamp(c) { c.g('COM', 'COM2', 1e3); for (const s of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']) if (!c.st[`burnt_${s}`]) c.diode(s, s, 'COM', 1.8, 12); },
      visual(c) { c.vis.segs = {}; for (const s of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']) c.vis.segs[s] = Math.max(0, ledLike(c, s, c.I(s), `segment ${s}`)); },
    },
    ledbar: {
      stamp(c) { for (let i = 1; i <= 10; i++) if (!c.st[`burnt_${i}`]) c.diode(String(i), `A${i}`, `K${i}`, 1.8, 12); },
      visual(c) { c.vis.bars = range(1, 10).map((i) => Math.max(0, ledLike(c, String(i), c.I(String(i)), `LED ${i} of the bar`))); },
    },
    lcd16x2: { stamp(c) { c.g('VDD', 'VSS', 1 / 5000); }, visual(c) { c.vis.on = c.dv('VDD', 'VSS') > 4; c.vis.light = c.dv('A', 'K') > 2; c.vis.lcd = c.lcd(); } },
    lcdi2c: { stamp(c) { c.g('VCC', 'GND', 1 / 5000); }, visual(c) { c.vis.on = c.dv('VCC', 'GND') > 4; c.vis.light = true; c.vis.lcd = c.lcd(); } },
    neopixel: { stamp(c) { c.g('5V', 'GND', 1 / 1000); }, visual(c) { c.vis.on = c.dv('5V', 'GND') > 3; c.vis.pixels = c.pixels(); } },

    // motors & drivers
    dcmotor: { stamp: (c) => c.g('1', '2', 1 / 20), visual(c) { c.vis.speed = clamp(c.dv('1', '2') / 6, -1.5, 1.5); } },
    gearmotor: { stamp: (c) => c.g('1', '2', 1 / 30), visual(c) { c.vis.speed = clamp(c.dv('1', '2') / 6, -1.5, 1.5); } },
    vibration: { stamp: (c) => c.g('+', '-', 1 / 30), visual(c) { c.vis.speed = clamp(c.dv('+', '-') / 3, 0, 1.5); } },
    servo: {
      stamp: (c) => c.g('V+', 'GND', 1 / 500),
      visual(c) {
        const on = c.dv('V+', 'GND') > 3;
        const target = c.servoAngle('SIG');
        if (on && target != null) c.st.target = target;
        const cur = c.st.angle ?? 90, goal = on ? (c.st.target ?? cur) : cur;
        c.vis.angle = cur; c.vis.goal = goal; c.vis.on = on;
      },
      animate(c, dt) { const cur = c.st.angle ?? 90, goal = c.vis.goal ?? cur; const step = 400 * dt; c.st.angle = Math.abs(goal - cur) <= step ? goal : cur + Math.sign(goal - cur) * step; c.vis.dom = { horn: `rotate(${90 - c.st.angle} 40 4)` }; },
    },
    l298n: {
      stamp(c) {
        const vs = c.dv('12V', 'GND');
        if (vs > 6.5) c.src('5V', 'GND', 5, 0.5, `${c.id} 5V out`);
        if (vs < 2) return;
        for (const [en, ins] of [['ENA', [['IN1', 'OUT1'], ['IN2', 'OUT2']]], ['ENB', [['IN3', 'OUT3'], ['IN4', 'OUT4']]]]) {
          const e = c.floating(en) ? 1 : c.level(en, 'GND');
          if (e <= 0) continue;
          for (const [i, o] of ins) c.src(o, 'GND', c.level(i, 'GND') >= 0.5 ? Math.max(0, vs - 1.5) * e : 0, 1);
        }
      },
    },
    l293d: {
      stamp(c) {
        ['GND2', 'GND3', 'GND4'].forEach((g) => c.g('GND', g, 1e3));
        const vs = c.dv('VS', 'GND');
        if (vs < 2) return;
        for (const [en, ins] of [['EN1', [['IN1', 'OUT1'], ['IN2', 'OUT2']]], ['EN2', [['IN3', 'OUT3'], ['IN4', 'OUT4']]]]) {
          const e = c.floating(en) ? 1 : c.level(en, 'GND');
          if (e <= 0) continue;
          for (const [i, o] of ins) c.src(o, 'GND', c.level(i, 'GND') >= 0.5 ? Math.max(0, vs - 1.4) * e : 0, 2);
        }
      },
    },
    relay: {
      stamp(c) { c.g('VCC', 'GND', 1 / 70); const on = c.dv('VCC', 'GND') > 4 && c.dv('IN', 'GND') > 2.5; c.st.on = on; c.g('COM', on ? 'NO' : 'NC', 100); },
      visual(c) { c.vis.on = !!c.st.on; },
    },
    opto: { stamp(c) { c.diode('d', 'A', 'K', 1.2, 20); if (c.I('d') > 0.001) c.g('C', 'E', 1 / 50); } },
    ne555: {
      timed: true,
      stamp(c) { const v = c.dv('VCC', 'GND'); const run = v > 4.5 && (c.floating('RESET') || c.dv('RESET', 'GND') > 0.7); c.src('OUT', 'GND', run && Math.floor(c.time() * 2) % 2 === 0 ? v - 1.5 : 0, 10); },
    },
    hc595: {
      stamp(c) {
        const v = c.dv('VCC', 'GND');
        const enabled = v > 2 && (c.floating('OE') || c.dv('OE', 'GND') < 1);
        const bits = c.st.latch || 0;
        for (let i = 0; i < 8; i++) if (enabled) c.src(`Q${i}`, 'GND', (bits >> i) & 1 ? v : 0, 50);
      },
    },
  };
  const capVal = (v) => { const m = String(v).match(/^([\d.]+)\s*(pF|nF|µF|uF|mF)/); return m ? parseFloat(m[1]) * { pF: 1e-12, nF: 1e-9, 'µF': 1e-6, uF: 1e-6, mF: 1e-3 }[m[2]] : 1e-7; };
  const capSim = (a, b) => ({
    timed: true,
    stamp(c) { c.src(a, b, c.st.vc || 0, Math.max(1e-4, c.dt() / capVal(c.props.value))); },
    advance(c) { c.st.vc = c.dv(a, b); },
    visual(c) { const v = c.st.vc || 0; c.vis.tag = Math.abs(v) > 0.05 ? `${v.toFixed(2)} V` : ''; if (a === '+' && v < -1) c.warn(`${c.id}: the electrolytic capacitor is connected backwards (the − leg should be at the lower voltage). A real one could burst!`); },
  });
  SIM.capacitor = capSim('1', '2');
  SIM.ecap = capSim('+', '-');
  const sayAs = (what) => (v, h) => h.say(`📱 ${what}: ${v}`);
  SIM.hc05 = {
    stamp: (c) => c.g('VCC', 'GND', 1 / 600),
    visual(c) { const on = c.dv('VCC', 'GND') > 3; c.vis.tag = on ? 'discoverable' : ''; },
    actions: [{ label: 'Send from phone', input: 'Message from your phone…', run: (v, h, id) => h.feed(id, v) }],
  };
  SIM.esp01 = {
    controls: [{ k: 'wifi', type: 'check', label: 'Wi-Fi network “HomeNet” is in range', def: true }],
    stamp(c) { c.g('3V3', 'GND', 1 / 100); if (c.dv('3V3', 'GND') > 3.7) c.st.burnt = true; },
    visual(c) { if (c.st.burnt) c.warn(`${c.id}: the ESP-01 only takes 3.3V and was given ${c.dv('3V3', 'GND').toFixed(1)}V. It is burnt out!`); c.vis.tag = c.st.burnt ? 'burnt' : c.dv('3V3', 'GND') > 2.7 ? (c.st.joined ? 'online' : 'on') : ''; },
  };
  SIM.rfid = {
    stamp(c) { c.g('3.3V', 'GND', 1 / 200); if (c.dv('3.3V', 'GND') > 3.7) c.st.burnt = true; },
    visual(c) { if (c.st.burnt) c.warn(`${c.id}: the RC522 only takes 3.3V and was given more. It is burnt out!`); c.vis.tag = c.st.card ? '💳 card on reader' : ''; },
    actions: [
      { label: 'Tap card A', run: (v, h, id) => { const st = h.st(id); st.card = [0x4a, 0x3b, 0x2c, 0x1d]; st.fresh = true; } },
      { label: 'Tap card B', run: (v, h, id) => { const st = h.st(id); st.card = [0xde, 0xad, 0xbe, 0xef]; st.fresh = true; } },
      { label: 'Remove card', run: (v, h, id) => { const st = h.st(id); st.card = null; st.fresh = false; } },
    ],
  };
  for (const t of Object.keys(BOARDS)) SIM[t] = { board: true };
  SIM.esp32 = { board: true, controls: [{ k: 'wifi', type: 'check', label: 'Wi-Fi network “HomeNet” is in range', def: true }],
    actions: [{ label: 'Send from phone (Bluetooth)', input: 'Message from your phone…', run: (v, h, id) => h.feed(id, v) }] };
  SIM.uno.actions = SIM.nano.actions = SIM.mega.actions = null;

  // ---------- drawing what the simulation shows (on top of the parts) ----------
  function mix(hex, t, to = [34, 34, 34]) {
    const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return `rgb(${c.map((v, i) => Math.round(to[i] + (v - to[i]) * t)).join(',')})`;
  }
  const glow = (x, y, r, col, b) => (b > 0.02 ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity="${(0.2 + 0.6 * b).toFixed(2)}" filter="url(#circGlow)"/>` : '');
  const DOME = 'M-5 4 L-5 -5 A10 10 0 0 1 15 -5 L15 4 Z';
  const SEGS = { A: [12, 10, 16, 3], B: [27, 12, 3, 16], C: [27, 31, 3, 16], D: [12, 46, 16, 3], E: [10, 31, 3, 16], F: [10, 12, 3, 16], G: [12, 28, 16, 3] };
  const OVER = {
    led(v, p) {
      const col = LED_COLORS[p.color] || '#ff3b30', name = LED_COLORS[p.color] ? p.color : 'red';
      if (v.burnt) return `<path d="${DOME}" fill="#2b2b2b"/><path d="M0 -6 l10 6 M10 -6 l-10 6" stroke="#777" stroke-width="1.4"/>`;
      return `<path d="${DOME}" fill="#000" opacity="${(0.32 * (1 - v.b)).toFixed(2)}"/>${glow(5, -3, 9 + 9 * v.b, col, v.b)}<path d="${DOME}" fill="url(#gl-${name})" opacity="${(0.9 * v.b).toFixed(2)}"/><ellipse cx="5" cy="-3" rx="5" ry="6" fill="#fff" opacity="${(0.75 * v.b).toFixed(2)}"/><ellipse cx="0.5" cy="-6.5" rx="2.2" ry="4" fill="#fff" opacity=".5"/>`;
    },
    rgbled(v) {
      const b = Math.max(v.R, v.G, v.B);
      const col = `rgb(${[v.R, v.G, v.B].map((x) => Math.round(70 + 185 * x)).join(',')})`;
      return `<path d="M-4 4 L-4 -6 A19 12 0 0 1 34 -6 L34 4 Z" fill="${b > 0.02 ? col : '#d8d8d8'}" opacity=".95"/>${glow(15, -4, 12 + 10 * b, col, b)}`;
    },
    seg7(v) {
      return Object.entries(SEGS).map(([k, [x, y, w, h]]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${v.segs[k] > 0.02 ? '#ff3b30' : '#3a1515'}"/>${glow(x + w / 2, y + h / 2, 6, '#ff3b30', v.segs[k] * 0.7)}`).join('')
        + `<circle cx="35" cy="48" r="2" fill="${v.segs.DP > 0.02 ? '#ff3b30' : '#3a1515'}"/>`;
    },
    ledbar(v) { return v.bars.map((b, i) => `<rect x="${i * 10 - 3}" y="9" width="6" height="12" rx="1" fill="${b > 0.02 ? mix('#ff3b30', 0.5 + 0.5 * b) : '#3a1515'}"/>${glow(i * 10, 15, 6, '#ff3b30', b * 0.6)}`).join(''); },
    button(v) { return v.pressed ? '<circle cx="10" cy="15" r="7" fill="#000" opacity=".5"/><circle cx="10" cy="15" r="9" fill="none" stroke="#3ecf8e" stroke-width="1.5"/>' : ''; },
    keypad(v) { if (v.key == null) return ''; const x = 8 + (v.key % 4) * 25, y = 8 + Math.floor(v.key / 4) * 24; return `<rect x="${x}" y="${y}" width="20" height="19" rx="3" fill="#000" opacity=".35" stroke="#3ecf8e" stroke-width="1.5"/>`; },
    buzzer(v, p, t) { return v.sound ? [0, 1].map((i) => `<path d="M${24 + i * 6} ${-15 - i * 3} q${6 + i * 3} ${9 + i * 3} 0 ${18 + i * 6}" fill="none" stroke="#ffd60a" stroke-width="1.6" stroke-linecap="round" opacity="${(0.35 + 0.5 * Math.abs(Math.sin(t * 8 + i))).toFixed(2)}"/>`).join('') : ''; },
    speaker(v, p, t) { return v.sound ? [0, 1].map((i) => `<path d="M${62 + i * 6} ${18 - i * 3} q${6 + i * 3} ${12 + i * 3} 0 ${24 + i * 6}" fill="none" stroke="#ffd60a" stroke-width="1.8" stroke-linecap="round" opacity="${(0.35 + 0.5 * Math.abs(Math.sin(t * 8 + i))).toFixed(2)}"/>`).join('') : ''; },
    dcmotor(v) { return `<g transform="rotate(${v.ang || 0} 48 -30)"><rect x="46" y="-44" width="4" height="28" rx="2" fill="#666"/><rect x="34" y="-32" width="28" height="4" rx="2" fill="#888"/></g><circle cx="48" cy="-30" r="2.5" fill="#333"/>`; },
    gearmotor(v) { return `<g transform="rotate(${v.ang || 0} 32 -36)">${[0, 60, 120].map((a) => `<rect x="30" y="-56" width="4" height="40" rx="2" fill="#333" transform="rotate(${a} 32 -36)"/>`).join('')}</g><circle cx="32" cy="-36" r="5" fill="#ffd60a" stroke="#333"/>`; },
    vibration(v) { return v.speed > 0.1 ? `<path d="M-12 -30 q-4 8 0 16 M22 -30 q4 8 0 16" fill="none" stroke="#ffd60a" stroke-width="1.5" opacity="${0.4 + Math.random() * 0.5}"/>` : ''; },
    relay(v) { return v.on ? `${glow(62, 32, 8, '#ff3b30', 1)}<circle cx="62" cy="32" r="3" fill="#ff8a80"/><text x="27" y="58" font-size="7" fill="#fff" text-anchor="middle" font-family="system-ui">ON</text>` : ''; },
    lcd16x2: (v) => lcdOver(v, '#8fbf3f', '#55702a', '#1b2a0c'),
    lcdi2c: (v) => lcdOver(v, '#6fb8ff', '#2a4f80', '#0b2a55'),
    neopixel(v) { return (v.pixels || []).map((c, i) => { const on = v.on && c && (c[0] || c[1] || c[2]); const col = on ? `rgb(${c.join(',')})` : '#555'; return `<circle cx="${12.5 + i * 19}" cy="12.5" r="4.5" fill="${col}"/>${on ? glow(12.5 + i * 19, 12.5, 9, col, 0.9) : ''}`; }).join(''); },
  };
  function lcdOver(v, lit, dark, ink) {
    const bg = v.on ? (v.light ? lit : dark) : '#3c4a2a';
    let s = `<rect x="10" y="10" width="180" height="38" rx="3" fill="${bg}"/>`;
    if (v.on && v.lcd?.display !== false) {
      v.lcd?.lines.forEach((ln, r) => {
        s += [...ln].map((ch, i) => `<rect x="${16 + i * 10.6}" y="${15 + r * 16}" width="9.2" height="13" fill="${ink}" opacity=".08"/>${ch !== ' ' ? `<text x="${20.6 + i * 10.6}" y="${25.5 + r * 16}" font-size="11.5" fill="${ink}" text-anchor="middle" font-family="ui-monospace,Consolas,monospace">${esc(ch)}</text>` : ''}`).join('');
      });
    }
    return s;
  }

  // ---------- Arduino code → JavaScript ----------
  const TYPES = '(?:unsigned\\s+long\\s+long|unsigned\\s+long|unsigned\\s+int|unsigned\\s+char|unsigned|long\\s+long|signed\\s+char|int|long|short|float|double|bool|boolean|byte|char|word|String|size_t|uint8_t|uint16_t|uint32_t|uint64_t|int8_t|int16_t|int32_t|int64_t|auto)';
  const LIBS = ['Servo', 'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_NeoPixel', 'DHT', 'SoftwareSerial', 'BluetoothSerial', 'HTTPClient', 'MFRC522'];

  function matchClose(s, i, open, close) { // index of the bracket matching s[i]
    let depth = 0;
    for (let k = i; k < s.length; k++) { if (s[k] === open) depth++; else if (s[k] === close && --depth === 0) return k; }
    return -1;
  }

  function transpile(src) {
    // 1. Hide strings and comments so the rewrites below can't touch them.
    const strs = [];
    let s = '';
    for (let i = 0; i < src.length;) {
      const ch = src[i], nx = src[i + 1];
      if (ch === '/' && nx === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (ch === '/' && nx === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; s += src.slice(i, end).replace(/[^\n]/g, ''); i = end; continue; }
      if (ch === '"' || ch === "'" || ch === '`') {
        let j = i + 1;
        while (j < src.length && src[j] !== ch && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
        strs.push(src.slice(i, j + 1));
        s += `__S${strs.length - 1}__`;
        i = j + 1;
        continue;
      }
      s += ch; i++;
    }
    s = s.replace(/\r/g, '');
    s = s.replace(/\bMFRC522::MIFARE_Key\s+(\w+)\s*;/g, 'let $1 = { keyByte: new Array(6).fill(255) };').replace(/\b(\w+)::(\w+)/g, '$1.$2');
    // 2. Preprocessor lines.
    s = s.replace(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+(.+)$/gm, 'const $1 = $2;').replace(/^[ \t]*#.*$/gm, '');
    s = s.replace(/\bsizeof\s*\(\s*(\w+)\s*\)\s*\/\s*sizeof\s*\(\s*\1\s*\[\s*0\s*\]\s*\)/g, '$1.length').replace(/\bsizeof\s*\(\s*(\w+)\s*\)/g, '$1.length');
    // 3. Library objects: "Servo arm;" → "let arm = new Servo();"
    for (const L of LIBS) {
      s = s.replace(new RegExp(`\\b${L}\\s+(\\w+(?:\\s*,\\s*\\w+)+)\\s*;`, 'g'), (m, names) => `let ${names.split(',').map((n) => `${n.trim()} = new ${L}()`).join(', ')};`);
      s = s.replace(new RegExp(`\\b${L}\\s+(\\w+)\\s*(?:\\(([^;]*)\\))?\\s*;`, 'g'), (m, name, args) => `let ${name} = new ${L}(${args || ''});`);
    }
    // 4. Functions become async so delay() can wait.
    const asyncNames = new Set(['delay']);
    s = s.replace(/\bfunction\s+(\w+)\s*\(/g, (m, n) => { asyncNames.add(n); return `async function ${n}(`; });
    s = s.replace(new RegExp(`(^|[\\n;{}])([ \\t]*)(?:(?:static|inline|const)\\s+)*(?:${TYPES}|void)\\s*[*&]?\\s+(\\w+)\\s*\\(([^()]*)\\)\\s*;`, 'g'), '$1'); // prototypes
    s = s.replace(new RegExp(`(^|[\\n;{}])([ \\t]*)(?:(?:static|inline)\\s+)*(?:${TYPES}|void)\\s*[*&]?\\s+(\\w+)\\s*\\(([^()]*)\\)(\\s*)(?=\\{)`, 'g'), (m, pre, ind, name, params, sp) => {
      asyncNames.add(name);
      const ps = params.trim() === 'void' ? [] : params.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
        const mm = p.replace(/=.*$/, '').trim().match(/(\w+)\s*(\[\s*\])?$/);
        return mm ? mm[1] : p;
      });
      return `${pre}${ind}async function ${name}(${ps.join(', ')})${sp}`;
    });
    // 5. Arrays: "int pins[] = {2, 3};" → "let pins = [2, 3];"  "int vals[5];" → "let vals = new Array(5).fill(0);"
    s = s.replace(new RegExp(`\\b(const\\s+)?(?:(?:static|volatile)\\s+)*${TYPES}\\s+(\\w+)\\s*((?:\\[[^\\]]*\\]\\s*)+)=\\s*\\{`, 'g'), (m, isConst, name) => `${isConst ? 'const' : 'let'} ${name} = \u0001`);
    for (let i = s.indexOf('\u0001'); i >= 0; i = s.indexOf('\u0001')) {
      const brace = i;
      const t = s.slice(0, brace) + '{' + s.slice(brace + 1);
      const end = matchClose(t, brace, '{', '}');
      const inner = t.slice(brace, end + 1).replace(/\{/g, '[').replace(/\}/g, ']');
      s = t.slice(0, brace) + inner + t.slice(end + 1);
    }
    s = s.replace(new RegExp(`\\b(?:(?:static|volatile)\\s+)*${TYPES}\\s+(\\w+)\\s*\\[([^\\]]+)\\]\\s*;`, 'g'), 'let $1 = new Array($2).fill(0);');
    // 6. Casts and declarations.
    s = s.replace(new RegExp(`\\(\\s*${TYPES}\\s*\\)\\s*`, 'g'), '');
    s = s.replace(/\b(?:int|long|byte|word)\s*\(/g, 'Math.trunc(').replace(/\b(?:float|double)\s*\(/g, 'Number(');
    s = s.replace(new RegExp(`\\bconst\\s+(?:(?:static|volatile)\\s+)*${TYPES}\\s+(?=[A-Za-z_])`, 'g'), 'const ');
    s = s.replace(new RegExp(`\\b(?:(?:static|volatile)\\s+)*${TYPES}\\s+(?=[A-Za-z_])`, 'g'), 'let ');
    s = s.replace(/\.length\(\)/g, '.length');
    // 7. await the functions that can wait.
    const names = [...asyncNames].filter((n) => /^\w+$/.test(n));
    s = s.replace(new RegExp(`(?<![.\\w])(?<!function\\s+)(${names.join('|')})\\s*\\(`, 'g'), 'await $1(');
    // 8. Loops yield now and then so a loop with no delay() can't freeze the page.
    let out = '';
    for (let i = 0; i < s.length;) {
      const m = /\b(while|for)\s*\(|\bdo\s*\{/g;
      m.lastIndex = i;
      const r = m.exec(s);
      if (!r) { out += s.slice(i); break; }
      if (r[0].startsWith('do')) { out += s.slice(i, r.index + r[0].length) + ' await __tick();'; i = r.index + r[0].length; continue; }
      const open = r.index + r[0].length - 1;
      const close = matchClose(s, open, '(', ')');
      if (close < 0) { out += s.slice(i); break; }
      let j = close + 1;
      while (/\s/.test(s[j] || '')) j++;
      out += s.slice(i, close + 1);
      if (s[j] === '{') { out += s.slice(close + 1, j + 1) + ' await __tick();'; i = j + 1; }
      else if (s[j] === ';') {
        // "while (x);" — but not the "while" ending a do…while loop
        const before = out.replace(/\s+$/, '');
        const isDoWhile = r[1] === 'while' && before.slice(0, before.length - (close + 1 - r.index)).trimEnd().endsWith('}');
        out += isDoWhile ? s.slice(close + 1, j + 1) : ' { await __tick(); }';
        i = j + 1;
      } else i = close + 1;
    }
    // 9. Put the strings back.
    return out.replace(/__S(\d+)__/g, (m, n) => strs[+n]);
  }

  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const STOP = Symbol('stop');

  // ---------- examples ----------
  const EXAMPLES = {
    blink: { label: 'Blink an LED', code: `// Blink: turn the LED on pin 13 on and off.
// (Pin 13 also lights the little "L" LED on the Uno.)
void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);  // on
  delay(500);              // wait half a second
  digitalWrite(13, LOW);   // off
  delay(500);
}
` },
    button: { label: 'Button lights an LED', code: `// Press the button (pin 2 → button → GND) to light the LED on pin 13.
void setup() {
  pinMode(2, INPUT_PULLUP);  // reads HIGH until the button joins it to GND
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  if (digitalRead(2) == LOW) {
    digitalWrite(13, HIGH);
    Serial.println("Pressed!");
  } else {
    digitalWrite(13, LOW);
  }
  delay(50);
}
` },
    fade: { label: 'Fade an LED (PWM)', code: `// Fade an LED on pin 9 (a ~ PWM pin) up and down.
int brightness = 0;
int step = 5;

void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  analogWrite(9, brightness);
  brightness = brightness + step;
  if (brightness <= 0 || brightness >= 255) {
    step = -step;
  }
  delay(30);
}
` },
    knob: { label: 'Read a knob', code: `// Turn the potentiometer (wiper → A0): the LED on pin 9 follows it.
void setup() {
  Serial.begin(9600);
  pinMode(9, OUTPUT);
}

void loop() {
  int value = analogRead(A0);             // 0 to 1023
  int brightness = map(value, 0, 1023, 0, 255);
  analogWrite(9, brightness);
  Serial.print("Knob: ");
  Serial.println(value);
  delay(200);
}
` },
    servo: { label: 'Sweep a servo', code: `// Swing a servo (signal on pin 9) back and forth.
#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(9);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 5) {
    arm.write(angle);
    delay(30);
  }
  for (int angle = 180; angle >= 0; angle -= 5) {
    arm.write(angle);
    delay(30);
  }
}
` },
    melody: { label: 'Play a tune', code: `// Play a little tune on a buzzer (+ on pin 8, − to GND).
int notes[] = {262, 294, 330, 349, 392, 440, 494, 523};

void setup() {
  for (int i = 0; i < 8; i++) {
    tone(8, notes[i], 200);
    delay(250);
  }
}

void loop() {
}
` },
    traffic: { label: 'Traffic lights', code: `// Red on 13, yellow on 12, green on 11 (each through a resistor).
void setup() {
  pinMode(13, OUTPUT);
  pinMode(12, OUTPUT);
  pinMode(11, OUTPUT);
}

void light(int pin, int ms) {
  digitalWrite(pin, HIGH);
  delay(ms);
  digitalWrite(pin, LOW);
}

void loop() {
  light(11, 3000);  // green
  light(12, 1000);  // yellow
  light(13, 3000);  // red
}
` },
    night: { label: 'Night light', code: `// Light sensor (LDR + 10k divider) on A0. When it gets dark, the LED on pin 9 turns on.
void setup() {
  Serial.begin(9600);
  pinMode(9, OUTPUT);
}

void loop() {
  int light = analogRead(A0);
  Serial.println(light);
  if (light < 400) {
    digitalWrite(9, HIGH);
  } else {
    digitalWrite(9, LOW);
  }
  delay(200);
}
` },
    distance: { label: 'Measure distance', code: `// Ultrasonic sensor: TRIG on pin 9, ECHO on pin 10.
const int trigPin = 9;
const int echoPin = 10;

void setup() {
  Serial.begin(9600);
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
}

void loop() {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH);
  int cm = duration / 58;
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  delay(500);
}
` },
    lcd: { label: 'Hello on an I2C LCD', code: `// LCD with I2C backpack: SDA → A4, SCL → A5, VCC → 5V, GND → GND.
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("Hello, world!");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("Time: ");
  lcd.print(millis() / 1000);
  lcd.print("s   ");
  delay(250);
}
` },
    rainbow: { label: 'NeoPixel rainbow', code: `// NeoPixel strip: DIN on pin 6, 5V and GND.
#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
int start = 0;

void setup() {
  strip.begin();
}

void loop() {
  for (int i = 0; i < 8; i++) {
    strip.setPixelColor(i, strip.ColorHSV((start + i * 8192) % 65536));
  }
  strip.show();
  start += 2048;
  delay(60);
}
` },
  };
  EXAMPLES.interrupt = { label: "Button interrupt", lang: "cpp", code: "// The button on pin 2 (to GND) calls a function the moment it is pressed,\n// even while loop() is busy waiting.\nvolatile int presses = 0;\n\nvoid onPress() {\n  presses++;\n}\n\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(2, INPUT_PULLUP);\n  attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);\n}\n\nvoid loop() {\n  Serial.print(\"Presses so far: \");\n  Serial.println(presses);\n  delay(1000);   // presses are still counted during this wait\n}\n" };
  EXAMPLES.bluetooth = { label: "Bluetooth (HC-05)", lang: "cpp", code: "// HC-05: TXD → pin 10, RXD → pin 11. Select it while the simulation runs\n// and use \"Send from phone\": send 1 to turn the LED on, 0 to turn it off.\n#include <SoftwareSerial.h>\n\nSoftwareSerial bt(10, 11);   // RX, TX\n\nvoid setup() {\n  pinMode(13, OUTPUT);\n  Serial.begin(9600);\n  bt.begin(9600);\n  bt.println(\"Hello from the Arduino!\");\n}\n\nvoid loop() {\n  if (bt.available()) {\n    char c = bt.read();\n    Serial.print(\"Phone says: \");\n    Serial.println(c);\n    if (c == '1') digitalWrite(13, HIGH);\n    if (c == '0') digitalWrite(13, LOW);\n  }\n}\n" };
  EXAMPLES.rfid = { label: "RFID card reader", lang: "cpp", code: "// RC522 on 3.3V. While running, select the reader and tap a card.\n#include <SPI.h>\n#include <MFRC522.h>\n\nMFRC522 rfid(10, 9);\n\nvoid setup() {\n  Serial.begin(9600);\n  SPI.begin();\n  rfid.PCD_Init();\n  pinMode(13, OUTPUT);\n  Serial.println(\"Tap a card…\");\n}\n\nvoid loop() {\n  if (!rfid.PICC_IsNewCardPresent()) return;\n  if (!rfid.PICC_ReadCardSerial()) return;\n\n  Serial.print(\"Card UID:\");\n  for (byte i = 0; i < rfid.uid.size; i++) {\n    Serial.print(rfid.uid.uidByte[i] < 0x10 ? \" 0\" : \" \");\n    Serial.print(rfid.uid.uidByte[i], HEX);\n  }\n  Serial.println();\n\n  // Only card A (4A 3B 2C 1D) opens the door (the LED).\n  if (rfid.uid.uidByte[0] == 0x4A) {\n    Serial.println(\"Access granted\");\n    digitalWrite(13, HIGH);\n    delay(1500);\n    digitalWrite(13, LOW);\n  } else {\n    Serial.println(\"Access denied\");\n  }\n  rfid.PICC_HaltA();\n}\n" };
  EXAMPLES.wifi = { label: "Wi-Fi (ESP32)", lang: "cpp", code: "// ESP32: connect to Wi-Fi and fetch a web page.\n// Untick \"Wi-Fi network in range\" on the board to see it fail.\n#include <WiFi.h>\n#include <HTTPClient.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  WiFi.begin(\"HomeNet\", \"password\");\n  Serial.print(\"Connecting\");\n  while (WiFi.status() != WL_CONNECTED) {\n    delay(500);\n    Serial.print(\".\");\n    if (millis() > 6000) {\n      Serial.println(\" failed!\");\n      return;\n    }\n  }\n  Serial.println();\n  Serial.print(\"Connected, IP: \");\n  Serial.println(WiFi.localIP());\n\n  HTTPClient http;\n  http.begin(\"http://example.com/api\");\n  int code = http.GET();\n  Serial.print(\"HTTP code: \");\n  Serial.println(code);\n  Serial.println(http.getString());\n  http.end();\n}\n\nvoid loop() {\n}\n" };
  EXAMPLES.pi_blink = { label: "Raspberry Pi: blink (RPi.GPIO)", lang: "python", code: "# Raspberry Pi: LED (with a resistor) on GPIO17.\nimport RPi.GPIO as GPIO\nimport time\n\nGPIO.setmode(GPIO.BCM)\nGPIO.setup(17, GPIO.OUT)\n\nfor i in range(100):\n    GPIO.output(17, GPIO.HIGH)\n    print(\"on\")\n    time.sleep(0.5)\n    GPIO.output(17, GPIO.LOW)\n    print(\"off\")\n    time.sleep(0.5)\n" };
  EXAMPLES.pi_button = { label: "Raspberry Pi: button + LED (gpiozero)", lang: "python", code: "# Button (GPIO2 → button → GND) and LED (GPIO17).\nfrom gpiozero import LED, Button\nfrom signal import pause\n\nled = LED(17)\nbutton = Button(2)\n\nbutton.when_pressed = led.on\nbutton.when_released = led.off\nprint(\"Press the button!\")\npause()\n" };
  EXAMPLES.pico_blink = { label: "Pico / ESP32: blink (MicroPython)", lang: "python", code: "# MicroPython: LED (with a resistor) on GP15 (Pico) or D15 (ESP32).\nfrom machine import Pin\nimport time\n\nled = Pin(15, Pin.OUT)\n\nwhile True:\n    led.toggle()\n    print(\"LED is\", led.value())\n    time.sleep(0.5)\n" };
  EXAMPLES.pico_fade = { label: "Pico: fade an LED (PWM)", lang: "python", code: "# Fade an LED on GP15 with PWM.\nfrom machine import Pin, PWM\nimport time\n\npwm = PWM(Pin(15))\npwm.freq(1000)\n\nwhile True:\n    for duty in range(0, 65536, 2048):\n        pwm.duty_u16(duty)\n        time.sleep(0.03)\n    for duty in range(65535, -1, -2048):\n        pwm.duty_u16(duty)\n        time.sleep(0.03)\n" };
  const defaultCode = () => EXAMPLES.blink.code;

  // ---------- running a circuit ----------
  function start({ state, code, boardId, lang, onSerial, onError }) {
    const { DEFS, computeNets } = CC.circuit;
    const netOf = computeNets(state);
    const partById = new Map(state.parts.map((p) => [p.id, p]));
    const typeOfKey = (k) => partById.get(k.split('.')[0])?.type;
    const t0 = performance.now();
    let skew = 0; // microseconds that delayMicroseconds() "waited" without really waiting
    const now = () => performance.now() - t0 + skew / 1000;
    let curDt = 0.016;

    const rts = state.parts.filter((p) => DEFS[p.type]).map((p) => {
      const def = DEFS[p.type], sim = SIM[p.type] || {};
      const inp = {};
      for (const c of sim.controls || []) inp[c.k] = c.def;
      return { part: p, def, sim, props: { ...p.props }, inp, st: {}, vis: {}, io: sim.board ? { mode: {}, level: {}, pwm: {}, tone: {}, servo: {} } : null };
    });
    const rtById = new Map(rts.map((r) => [r.part.id, r]));
    const boards = rts.filter((r) => r.io);
    const target = rtById.get(boardId)?.io ? rtById.get(boardId) : boards[0] || null;

    // nodes
    const netIndex = new Map();
    const nodeOf = (key) => { const g = netOf.get(key); if (!g) return -1; let i = netIndex.get(g); if (i === undefined) { i = netIndex.size; netIndex.set(g, i); } return i; };
    let V = [];
    const volt = (i) => (i < 0 ? 0 : V[i] || 0);
    let stamps = [], diodes = [], sources = [];
    const dstate = new Map(), dcur = new Map();
    let warnings = [];
    let dirty = true;

    // Board pins in the same net as a part's pin.
    const boardPinsAt = (key) => {
      const out = [];
      for (const k of netOf.get(key) || []) { const r = rtById.get(k.split('.')[0]); if (r?.io) out.push([r, k.slice(k.indexOf('.') + 1)]); }
      return out;
    };
    const lcdBufs = new Map(), pixelBufs = new Map();

    function ctx(r) {
      const id = r.part.id;
      const node = (pin) => nodeOf(`${id}.${pin}`);
      return {
        id, props: r.props, inp: r.inp, st: r.st, vis: r.vis,
        v: (pin) => volt(node(pin)),
        dv: (a, b) => volt(node(a)) - volt(node(b)),
        // A logic level 0..1 at a pin: a PWM pin gives its duty, otherwise HIGH above 2.3V.
        level(pin, ref) { for (const [b, bp] of boardPinsAt(`${id}.${pin}`)) if (b.io.mode[bp] === 'out') return b.io.level[bp] || 0; return volt(node(pin)) - volt(node(ref)) > 2.3 ? 1 : 0; },
        g: (a, b, g) => stamps.push({ a: node(a), b: node(b), g, i: 0 }),
        src(a, b, v, R, label, gpio) { const s = { a: node(a), b: node(b), g: 1 / R, i: v / R, v, label, gpio, id }; stamps.push(s); if (label) sources.push(s); },
        diode(k, a, c, vf, ron) {
          const key = `${id}:${k}`, on = dstate.get(key) || false;
          const d = { key, a: node(a), c: node(c), vf, ron, on };
          diodes.push(d);
          stamps.push(on ? { a: d.a, b: d.c, g: 1 / ron, i: vf / ron } : { a: d.a, b: d.c, g: 1e-9, i: 0 });
        },
        I: (k) => dcur.get(`${id}:${k}`) || 0,
        floating: (pin) => !(netOf.get(`${id}.${pin}`) || []).some((k) => !k.startsWith(`${id}.`) && !DEFS[typeOfKey(k)]?.isBoard),
        time: () => now() / 1000,
        dt: () => curDt,
        warn: (m) => warnings.push(m),
        toneOn(pin) { for (const [b, bp] of boardPinsAt(`${id}.${pin}`)) { const t = b.io.tone[bp]; if (t && t.until > now()) return t.f; } return 0; },
        servoAngle(pin) { for (const [b, bp] of boardPinsAt(`${id}.${pin}`)) if (b.io.servo[bp] != null) return b.io.servo[bp]; return null; },
        lcd: () => lcdBufs.get(id) || null,
        pixels: () => pixelBufs.get(id) || null,
      };
    }
    const ctxs = new Map(rts.map((r) => [r, ctx(r)]));

    function stampBoard(r, c) {
      const cfg = BOARDS[r.part.type];
      const names = r.def.pins.map((p) => p[0]);
      const gnds = names.filter(isGnd), g0 = gnds[0];
      if (!g0) return;
      gnds.slice(1).forEach((n) => c.g(g0, n, 1e3));
      names.filter(is5V).forEach((n) => c.src(n, g0, 5, 0.1, `${r.part.id} ${n} pin`));
      names.filter(is3V).forEach((n) => c.src(n, g0, 3.3, 0.5, `${r.part.id} ${n} pin`));
      for (const [pin, m] of Object.entries(r.io.mode)) {
        if (!r.def.pinMap[pin]) continue;
        if (m === 'out') c.src(pin, g0, (r.io.tone[pin]?.until > now() ? 0.5 : r.io.level[pin] || 0) * cfg.vl, 25, `${r.part.id} pin ${pin}`, true);
        else if (m === 'pullup') c.src(pin, g0, cfg.vl, 35000);
        else if (m === 'pulldown') c.src(pin, g0, 0, 35000);
      }
    }

    function solveLinear(n) {
      const A = new Float64Array(n * n), b = new Float64Array(n);
      for (let k = 0; k < n; k++) A[k * n + k] = 1e-9;
      for (const s of stamps) {
        const { a, b: c, g, i } = s;
        if (a >= 0) { A[a * n + a] += g; b[a] += i; }
        if (c >= 0) { A[c * n + c] += g; b[c] -= i; }
        if (a >= 0 && c >= 0) { A[a * n + c] -= g; A[c * n + a] -= g; }
      }
      for (let col = 0; col < n; col++) {
        let p = col, m = Math.abs(A[col * n + col]);
        for (let r = col + 1; r < n; r++) { const v = Math.abs(A[r * n + col]); if (v > m) { m = v; p = r; } }
        if (m < 1e-30) continue;
        if (p !== col) { for (let k = col; k < n; k++) { const t = A[col * n + k]; A[col * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[col]; b[col] = b[p]; b[p] = t; }
        const d = A[col * n + col];
        for (let r = col + 1; r < n; r++) {
          const f = A[r * n + col] / d;
          if (!f) continue;
          for (let k = col; k < n; k++) A[r * n + k] -= f * A[col * n + k];
          b[r] -= f * b[col];
        }
      }
      const x = new Array(n).fill(0);
      for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k]; const d = A[r * n + r]; x[r] = Math.abs(d) < 1e-30 ? 0 : s / d; }
      return x;
    }

    function solve() {
      dirty = false;
      for (let it = 0; it < 40; it++) {
        stamps = []; diodes = []; sources = [];
        for (const r of rts) { const c = ctxs.get(r); if (r.io) stampBoard(r, c); else r.sim.stamp?.(c); }
        const x = solveLinear(netIndex.size);
        let changed = false;
        for (const d of diodes) {
          const vd = (d.a < 0 ? 0 : x[d.a]) - (d.c < 0 ? 0 : x[d.c]);
          if (d.on) { const I = (vd - d.vf) / d.ron; dcur.set(d.key, Math.max(0, I)); if (I < -1e-7) { dstate.set(d.key, false); changed = true; } }
          else { dcur.set(d.key, 0); if (vd > d.vf + 1e-6) { dstate.set(d.key, true); changed = true; } }
        }
        let delta = 0;
        for (let i = 0; i < x.length; i++) delta = Math.max(delta, Math.abs(x[i] - (V[i] || 0)));
        V = x;
        if (!changed && delta < 1e-4 && it > 0) break;
      }
      warnings = [];
      for (const s of sources) {
        const I = (s.v - (volt(s.a) - volt(s.b))) * s.g;
        if (s.gpio && Math.abs(I) > 0.04) warnings.push(`${s.label} is giving ${mA(I)}: a board pin can only give about 20 mA. Add a resistor, or use a transistor or driver for motors.`);
        else if (!s.gpio && Math.abs(I) > 1.5) warnings.push(`Short circuit! ${s.label} is pushing ${Math.abs(I).toFixed(1)} A: + is joined straight to −.`);
      }
      for (const r of rts) { const c = ctxs.get(r); r.vis.dom = null; r.vis.tag = ''; r.sim.visual?.(c); }
      if (target) for (const m of target.st.hints || []) warnings.push(m);
    }

    // ---------- sound ----------
    let audio = null;
    const voices = new Map();
    function updateSound() {
      const want = new Map();
      for (const r of rts) if (r.vis.sound) want.set(r.part.id, r.vis.sound);
      if (want.size && !audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no sound */ } }
      for (const [id, v] of voices) if (!want.has(id)) { v.gain.gain.setTargetAtTime(0, audio.currentTime, 0.01); v.osc.stop(audio.currentTime + 0.05); voices.delete(id); }
      if (!audio || CC.settings?.get?.('sound') === false) return;
      for (const [id, f] of want) {
        let v = voices.get(id);
        if (!v) {
          const osc = audio.createOscillator(), gain = audio.createGain();
          osc.type = 'square'; gain.gain.value = 0.035;
          osc.connect(gain).connect(audio.destination);
          osc.start();
          v = { osc, gain };
          voices.set(id, v);
        }
        v.osc.frequency.setTargetAtTime(f, audio.currentTime, 0.005);
      }
    }

    // ---------- the board program ----------
    let running = true;
    const serialIn = [];
    const io = target?.io;
    const cfg = target && BOARDS[target.part.type];
    const hint = (m) => { target.st.hints = target.st.hints || []; if (!target.st.hints.includes(m)) { target.st.hints.push(m); dirty = true; } };
    function pinName(p) {
      if (typeof p === 'string') {
        if (target.def.pinMap[p]) return p;
        if (/^A\d+$/.test(p)) return cfg.analog?.(p) || p;
        if (/^\d+$/.test(p)) p = +p;
        else return p;
      }
      p = Math.trunc(Number(p));
      if (p === cfg.builtin && cfg.led && !target.def.pinMap[cfg.num(p)]) return `LED${p}`;
      return cfg.num(p);
    }
    const shown = (p) => (typeof p === 'number' ? p : String(p));
    function onWrite(pin, lv, old) {
      // 74HC595 shift registers watch their clock and latch pins.
      for (const r of rts) {
        if (r.part.type !== 'hc595') continue;
        const inNet = (pp) => (netOf.get(`${r.part.id}.${pp}`) || []).includes(`${target.part.id}.${pin}`);
        const ds = () => { for (const [b, bp] of boardPinsAt(`${r.part.id}.DS`)) if (b.io.mode[bp] === 'out') return b.io.level[bp] >= 0.5 ? 1 : 0; return 0; };
        if (lv >= 0.5 && old < 0.5 && inNet('SHCP')) r.st.reg = (((r.st.reg || 0) << 1) | ds()) & 255;
        if (lv >= 0.5 && old < 0.5 && inNet('STCP')) { r.st.latch = r.st.reg || 0; dirty = true; }
      }
    }
    function readV(pin) {
      if (dirty) solve();
      const g = target.def.pins.find((p) => isGnd(p[0]))?.[0];
      return volt(nodeOf(`${target.part.id}.${pin}`)) - (g ? volt(nodeOf(`${target.part.id}.${g}`)) : 0);
    }
    const isFloating = (pin) => (netOf.get(`${target.part.id}.${pin}`) || []).every((k) => k.startsWith(`${target.part.id}.`) || DEFS[typeOfKey(k)]?.isBoard);
    const partOnPin = (pin, type, ppin) => {
      for (const k of netOf.get(`${target.part.id}.${pin}`) || []) { const r = rtById.get(k.split('.')[0]); if (r?.part.type === type && (!ppin || k.endsWith(`.${ppin}`))) return r; }
      return null;
    };
    const firstOf = (type) => rts.find((r) => r.part.type === type) || null;
    const fmt = (x, f) => {
      if (typeof x === 'boolean') return x ? '1' : '0';
      if (typeof x !== 'number') return String(x);
      if (Number.isInteger(x)) return [2, 8, 16].includes(f) ? x.toString(f).toUpperCase() : String(x);
      return x.toFixed(f == null || f > 9 ? 2 : f);
    };
    let tickCount = 0;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    async function __tick() {
      if (!running) throw STOP;
      if (++tickCount % 400 === 0) { await sleep(0); if (!running) throw STOP; }
    }
    const irqs = [];
    const level = (pin) => (io.mode[pin] === 'out' ? ((io.level[pin] || 0) >= 0.5 ? 1 : 0) : readV(pin) > cfg.vl / 2 ? 1 : 0);
    function checkIrqs() {
      for (const q of irqs) {
        const now1 = level(q.pin), was = q.last;
        q.last = now1;
        const fire = q.mode === 1 ? now1 !== was : q.mode === 3 ? now1 > was : q.mode === 2 ? now1 < was : q.mode === 0 ? now1 === 0 && was !== 0 : false;
        if (!fire) continue;
        try { const r = q.fn(); if (r?.catch) r.catch((e) => { if (e !== STOP) onError(`Interrupt handler failed: ${e?.message || e}`); }); } catch (e) { onError(`Interrupt handler failed: ${e?.message || e}`); }
      }
    }
    // ----- wireless modules and other devices wired to the board -----
    const host = {
      say: (t) => onSerial(t, true, 'info'),
      feed: (id, text) => { const r = rtById.get(id); if (r) (r.st.inbuf = r.st.inbuf || []).push(...String(text)); },
      st: (id) => rtById.get(id)?.st || {},
    };
    const findSerialDevice = (rx, tx) => partOnPin(rx, 'hc05', 'TXD') || partOnPin(tx, 'hc05', 'RXD') || partOnPin(rx, 'esp01', 'TX') || partOnPin(tx, 'esp01', 'RX') || null;
    const devPowered = (d) => (d.part.type === 'esp01' ? ctxs.get(d).dv('3V3', 'GND') > 2.7 && !d.st.burnt : ctxs.get(d).dv('VCC', 'GND') > 3);
    function deliver(dev, text) {
      if (!dev) return;
      if (!devPowered(dev)) return;
      if (dev.part.type === 'hc05') { host.say(`📱 Phone received: ${String(text).replace(/[\r\n]+$/, '')}`); return; }
      if (dev.part.type === 'esp01') atCommand(dev, String(text));
    }
    function atCommand(dev, text) {
      const st = dev.st;
      st.inbuf = st.inbuf || [];
      const reply = (...lines) => { for (const l of lines) st.inbuf.push(...`${l}\r\n`); };
      if (st.sendLeft > 0) {
        st.sendLeft -= text.length;
        if (st.sendLeft <= 0) { st.sendLeft = 0; reply('Recv bytes', '', 'SEND OK', '+IPD,67:HTTP/1.1 200 OK', 'Content-Type: text/plain', '', 'Hello from the simulated server!', 'CLOSED'); }
        return;
      }
      st.line = (st.line || '') + text;
      let i;
      while ((i = st.line.indexOf('\n')) >= 0) {
        const cmd = st.line.slice(0, i).replace(/\r/g, '').trim();
        st.line = st.line.slice(i + 1);
        if (!cmd) continue;
        reply(cmd); // ESP-01 echoes commands by default
        if (cmd === 'AT') reply('OK');
        else if (cmd === 'ATE0') reply('OK');
        else if (cmd === 'AT+RST') { st.joined = false; reply('OK', '', 'ready'); }
        else if (cmd === 'AT+GMR') reply('AT version:1.7.4.0', 'OK');
        else if (/^AT\+CWMODE/.test(cmd) || /^AT\+CIPMUX/.test(cmd) || /^AT\+CIPMODE/.test(cmd)) reply('OK');
        else if (/^AT\+CWLAP/.test(cmd)) reply('+CWLAP:(3,"HomeNet",-52,"aa:bb:cc:dd:ee:ff",1)', 'OK');
        else if (/^AT\+CWJAP/.test(cmd)) { if (dev.inp.wifi) { st.joined = true; reply('WIFI CONNECTED', 'WIFI GOT IP', '', 'OK'); } else reply('+CWJAP:3', '', 'FAIL'); }
        else if (/^AT\+CIFSR/.test(cmd)) reply('+CIFSR:STAIP,"192.168.1.57"', 'OK');
        else if (/^AT\+CIPSTART/.test(cmd)) { if (st.joined) reply('CONNECT', '', 'OK'); else reply('ERROR'); }
        else if (/^AT\+CIPSEND=(\d+)/.test(cmd)) { st.sendLeft = +cmd.match(/=(\d+)/)[1]; reply('OK', '>'); }
        else if (/^AT\+CIPCLOSE/.test(cmd)) reply('CLOSED', '', 'OK');
        else reply('ERROR');
      }
    }
    const hwDev = cfg?.serial ? findSerialDevice(cfg.serial[0], cfg.serial[1]) : null;
    const drainHw = () => { if (hwDev?.st.inbuf?.length) serialIn.push(...hwDev.st.inbuf.splice(0)); };
    const bufReader = (get) => ({
      available: () => get().length,
      read: () => (get().length ? get().shift() : -1),
      peek: () => (get().length ? get()[0] : -1),
      readString: () => get().splice(0).join(''),
      readStringUntil: (ch) => { const b = get(); const i = b.indexOf(ch); return b.splice(0, i < 0 ? b.length : i + 1).join('').replace(ch, ''); },
      parseInt: () => parseInt(get().splice(0).join(''), 10) || 0,
      parseFloat: () => parseFloat(get().splice(0).join('')) || 0,
    });
    const api = target && {
      HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, INPUT_PULLDOWN: 3, LED_BUILTIN: cfg.builtin ?? 13, MSBFIRST: 1, LSBFIRST: 0,
      DEC: 10, HEX: 16, BIN: 2, OCT: 8, PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, CHANGE: 1, RISING: 3, FALLING: 2,
      NEO_GRB: 0, NEO_RGB: 0, NEO_KHZ800: 0, DHT11: 11, DHT22: 22, true: true, false: false,
      ...Object.fromEntries(range(0, 15).map((i) => [`A${i}`, `A${i}`])),
      __tick,
      pinMode(p, m) { const pin = pinName(p); io.mode[pin] = m === 1 ? 'out' : m === 2 ? 'pullup' : m === 3 ? 'pulldown' : 'in'; if (m === 1) io.level[pin] = io.level[pin] || 0; dirty = true; },
      digitalWrite(p, v) {
        const pin = pinName(p), old = io.mode[pin] === 'out' ? io.level[pin] || 0 : 0;
        if (io.mode[pin] !== 'out') {
          // A real Arduino turns on the pull-up resistor instead, so the LED only glows faintly.
          if (v) { io.mode[pin] = 'pullup'; hint(`Pin ${shown(p)} was set HIGH but never made an OUTPUT, so it only glows faintly. Add pinMode(${shown(p)}, OUTPUT); in setup().`); }
          else if (io.mode[pin] === 'pullup') io.mode[pin] = 'in';
          dirty = true;
          return;
        }
        const lv = v ? 1 : 0;
        if (lv !== old || io.pwm[pin]) { io.level[pin] = lv; io.pwm[pin] = false; dirty = true; onWrite(pin, lv, old); }
      },
      digitalRead(p) {
        const pin = pinName(p);
        if (io.mode[pin] === 'out') return (io.level[pin] || 0) >= 0.5 ? 1 : 0;
        if ((io.mode[pin] || 'in') === 'in' && isFloating(pin)) hint(`Pin ${shown(p)} isn't connected to anything, so it "floats": a real board would read random HIGH and LOW. Connect it to a button, sensor, or use INPUT_PULLUP.`);
        return readV(pin) > cfg.vl / 2 ? 1 : 0;
      },
      analogRead(p) {
        let pin = typeof p === 'number' && p < 16 && cfg.vl === 5 ? `A${p}` : p;
        pin = pinName(pin);
        if (!cfg.adc) return 0;
        return Math.round(clamp(readV(pin) / cfg.vl, 0, 1) * cfg.adc);
      },
      analogWrite(p, v) {
        const pin = pinName(p);
        io.mode[pin] = 'out';
        let duty = clamp(Number(v) || 0, 0, 255) / 255;
        const n = typeof p === 'number' ? p : null;
        if (cfg.pwm && n != null && !cfg.pwm.includes(n)) { duty = duty >= 0.5 ? 1 : 0; hint(`Pin ${n} can't fade: on this board only pins ${cfg.pwm.join(', ')} (marked ~) can do analogWrite. It just turns fully on or off.`); }
        const old = io.level[pin] || 0;
        io.level[pin] = duty; io.pwm[pin] = duty > 0 && duty < 1; dirty = true; onWrite(pin, duty, old);
      },
      tone(p, f, d) { const pin = pinName(p); io.mode[pin] = 'out'; io.tone[pin] = { f: Number(f) || 440, until: d ? now() + Number(d) : Infinity }; dirty = true; },
      noTone(p) { delete io.tone[pinName(p)]; dirty = true; },
      async delay(ms) { if (!running) throw STOP; await sleep(Math.max(0, Number(ms) || 0)); if (!running) throw STOP; },
      delayMicroseconds(us) { skew += Math.max(0, Number(us) || 0); },
      millis: () => Math.floor(now()),
      micros: () => Math.floor(now() * 1000),
      pulseIn(p) {
        const pin = pinName(p);
        const us = partOnPin(pin, 'ultrasonic', 'ECHO');
        if (!us) return 0;
        const c = ctxs.get(us);
        if (dirty) solve();
        const dur = c.dv('VCC', 'GND') > 4 ? Math.round(us.inp.dist * 58.3) : 0;
        skew += dur;
        return dur;
      },
      shiftOut(d, c, order, val) {
        for (let i = 0; i < 8; i++) {
          const bit = order === 1 ? (val >> (7 - i)) & 1 : (val >> i) & 1;
          api.digitalWrite(d, bit); api.digitalWrite(c, 1); api.digitalWrite(c, 0);
        }
      },
      attachInterrupt(p, fn, mode) { const pin = pinName(p); irqs.push({ pin, fn, mode, last: level(pin) }); if (io.mode[pin] === undefined) io.mode[pin] = 'in'; },
      detachInterrupt(p) { const pin = pinName(p); const i = irqs.findIndex((q) => q.pin === pin); if (i >= 0) irqs.splice(i, 1); },
      interrupts() {}, noInterrupts() {},
      digitalPinToInterrupt: (p) => p,
      map: (x, a, b, c, d) => Math.trunc(((x - a) * (d - c)) / (b - a) + c),
      constrain: (x, a, b) => Math.min(Math.max(x, a), b),
      abs: Math.abs, min: Math.min, max: Math.max, pow: Math.pow, sqrt: Math.sqrt, sq: (x) => x * x, sin: Math.sin, cos: Math.cos, tan: Math.tan,
      floor: Math.floor, ceil: Math.ceil, round: Math.round, isnan: Number.isNaN,
      random: (a, b) => (b === undefined ? Math.floor(Math.random() * a) : Math.floor(a + Math.random() * (b - a))),
      randomSeed() {},
      bitRead: (x, n) => (x >> n) & 1, bitSet: (x, n) => x | (1 << n), bitClear: (x, n) => x & ~(1 << n), bitWrite: (x, n, b) => (b ? x | (1 << n) : x & ~(1 << n)),
      lowByte: (x) => x & 255, highByte: (x) => (x >> 8) & 255,
      F: (s) => s,
      Serial: {
        begin() {}, end() {}, flush() {},
        print: (x, f) => { const t = fmt(x, f); onSerial(t, false); deliver(hwDev, t); },
        println: (x = '', f) => { const t = fmt(x, f); onSerial(t, true); deliver(hwDev, `${t}\r\n`); },
        write: (x) => { const t = typeof x === 'number' ? String.fromCharCode(x) : String(x); onSerial(t, false); deliver(hwDev, t); },
        available: () => { drainHw(); return serialIn.length; },
        read: () => { drainHw(); return serialIn.length ? serialIn.shift() : -1; },
        peek: () => { drainHw(); return serialIn.length ? serialIn[0] : -1; },
        readString: () => { drainHw(); return serialIn.splice(0).join(''); },
        readStringUntil: (ch) => { drainHw(); const i = serialIn.indexOf(ch); return serialIn.splice(0, i < 0 ? serialIn.length : i + 1).join('').replace(ch, ''); },
        parseInt: () => { drainHw(); const s = serialIn.splice(0).join(''); return parseInt(s, 10) || 0; },
        parseFloat: () => { drainHw(); const s = serialIn.splice(0).join(''); return parseFloat(s) || 0; },
        setTimeout() {}, valueOf: () => 1,
      },
      Wire: { begin() {}, beginTransmission() {}, endTransmission() { return 0; }, write() {}, requestFrom() { return 0; }, read() { return 0; }, available() { return 0; } },
      console: { log: (...a) => onSerial(a.join(' '), true), error: (...a) => onSerial(a.join(' '), true), warn: (...a) => onSerial(a.join(' '), true) },
      Servo: class {
        attach(p) { this.pin = pinName(p); io.mode[this.pin] = 'out'; io.servo[this.pin] = io.servo[this.pin] ?? 90; dirty = true; return 1; }
        write(a) { if (this.pin == null) return; const v = Number(a) || 0; io.servo[this.pin] = v > 200 ? clamp((v - 544) / (2400 - 544) * 180, 0, 180) : clamp(v, 0, 180); dirty = true; }
        writeMicroseconds(us) { this.write(clamp((us - 544) / (2400 - 544) * 180, 0, 180)); }
        read() { return Math.round(io.servo[this.pin] ?? 90); }
        attached() { return this.pin != null; }
        detach() { if (this.pin != null) delete io.servo[this.pin]; this.pin = null; }
      },
      LiquidCrystal: null, LiquidCrystal_I2C: null, Adafruit_NeoPixel: null, DHT: null,
      String: (x) => (x == null ? '' : globalThis.String(x)),
      SPI: { begin() {}, end() {}, beginTransaction() {}, endTransaction() {}, transfer: (x) => x, setClockDivider() {}, setBitOrder() {}, setDataMode() {} },
      ESP: { restart() { hint('ESP.restart() isn\'t simulated: press Stop and Start instead.'); } },
      WL_CONNECTED: 3, WL_DISCONNECTED: 6, WL_NO_SSID_AVAIL: 1, WIFI_STA: 1, WIFI_AP: 2,
      WiFi: {
        begin() { target.st.wifiStart = now(); },
        mode() {}, disconnect() { target.st.wifiStart = null; }, setAutoReconnect() {},
        isConnected() { return api.WiFi.status() === 3; },
        status() { if (target.st.wifiStart == null) return 255; if (now() - target.st.wifiStart < 1500) return 6; return target.inp.wifi ? 3 : 1; },
        localIP: () => '192.168.1.42', RSSI: () => -55, SSID: () => 'HomeNet', macAddress: () => 'AA:BB:CC:DD:EE:FF',
      },
      HTTPClient: class {
        begin(url) { this.url = String(url); }
        GET() { this.body = JSON.stringify({ url: this.url, temp: 21.5, message: 'Hello from the simulated internet!' }); return api.WiFi.status() === 3 ? 200 : -1; }
        POST() { return this.GET(); }
        getString() { return this.body || ''; }
        getSize() { return (this.body || '').length; }
        addHeader() {} end() {}
      },
      SoftwareSerial: class {
        constructor(rx, tx) { this.rx = pinName(rx); this.tx = pinName(tx); io.mode[this.tx] = 'out'; io.level[this.tx] = 1; io.mode[this.rx] = io.mode[this.rx] || 'in'; Object.assign(this, bufReader(() => this.dev?.st.inbuf || (this.dev ? (this.dev.st.inbuf = []) : []))); }
        begin() { this.dev = findSerialDevice(this.rx, this.tx); if (!this.dev) hint(`SoftwareSerial on pins ${this.rx} and ${this.tx} isn't wired to a Bluetooth or Wi-Fi module (module TX → ${this.rx}, module RX ← ${this.tx}).`); dirty = true; }
        listen() { return true; } isListening() { return true; } end() {} flush() {} overflow() { return false; }
        print(x, f) { deliver(this.dev, fmt(x, f)); return 1; }
        println(x = '', f) { deliver(this.dev, `${fmt(x, f)}\r\n`); return 1; }
        write(x) { deliver(this.dev, typeof x === 'number' ? String.fromCharCode(x) : String(x)); return 1; }
      },
      BluetoothSerial: class {
        constructor() { Object.assign(this, bufReader(() => target.st.inbuf || (target.st.inbuf = []))); }
        begin(name) { this.on = true; host.say(`📶 Bluetooth "${name || 'ESP32'}" is visible to phones.`); }
        hasClient() { return true; } connected() { return true; } end() {} flush() {} disconnect() {}
        print(x, f) { host.say(`📱 Phone received: ${fmt(x, f)}`); return 1; }
        println(x = '', f) { host.say(`📱 Phone received: ${fmt(x, f)}`); return 1; }
        write(x) { host.say(`📱 Phone received: ${typeof x === 'number' ? String.fromCharCode(x) : x}`); return 1; }
      },
      MFRC522: class {
        constructor() { this.part = firstOf('rfid'); this.uid = { size: 0, uidByte: new Array(10).fill(0), sak: 0 }; }
        PCD_Init() { dirty = true; }
        get on() { return !!this.part && ctxs.get(this.part).dv('3.3V', 'GND') > 2.7 && !this.part.st.burnt; }
        PCD_DumpVersionToSerial() { onSerial(this.on ? 'Firmware Version: 0x92 = v2.0' : 'WARNING: Communication failure, is the MFRC522 properly connected?', true); }
        PCD_PerformSelfTest() { return this.on; }
        PICC_IsNewCardPresent() { return this.on && !!this.part.st.card && !!this.part.st.fresh; }
        PICC_ReadCardSerial() { if (!this.on || !this.part.st.card) return false; const b = this.part.st.card; this.uid.size = b.length; b.forEach((v, i) => { this.uid.uidByte[i] = v; }); this.uid.sak = 8; return true; }
        PICC_HaltA() { if (this.part) this.part.st.fresh = false; return 0; }
        PCD_StopCrypto1() {}
        PICC_GetType() { return 4; }
        PICC_GetTypeName() { return 'MIFARE 1KB'; }
        PCD_AntennaOn() {} PCD_AntennaOff() {} PCD_SoftPowerDown() {} PCD_Reset() {}
        static PICC_TYPE_MIFARE_MINI = 1; static PICC_TYPE_MIFARE_1K = 4; static PICC_TYPE_MIFARE_4K = 5; static PICC_TYPE_MIFARE_UL = 3;
      },
    };
    if (api) {
      class LCD {
        constructor(part) { this.part = part; this.buf = { lines: [' '.repeat(16), ' '.repeat(16)], display: true }; this.c = 0; this.r = 0; if (part) lcdBufs.set(part.part.id, this.buf); }
        begin() {} init() {} backlight() {} noBacklight() {} blink() {} noBlink() {} cursor() {} noCursor() {} createChar() {}
        display() { this.buf.display = true; dirty = true; } noDisplay() { this.buf.display = false; dirty = true; }
        clear() { this.buf.lines = [' '.repeat(16), ' '.repeat(16)]; this.c = 0; this.r = 0; dirty = true; }
        home() { this.c = 0; this.r = 0; }
        setCursor(c, r) { this.c = clamp(Math.trunc(c), 0, 39); this.r = clamp(Math.trunc(r), 0, 1); }
        print(x, f) {
          for (const ch of fmt(x, f)) {
            if (this.c < 16) { const ln = this.buf.lines[this.r]; this.buf.lines[this.r] = ln.slice(0, this.c) + ch + ln.slice(this.c + 1); }
            this.c++;
          }
          dirty = true;
          return 1;
        }
        write(x) { return this.print(typeof x === 'number' ? String.fromCharCode(x) : x); }
        println(x) { this.print(x); }
      }
      api.LiquidCrystal = class extends LCD { constructor(rs) { super(partOnPin(pinName(rs), 'lcd16x2', 'RS') || firstOf('lcd16x2') || firstOf('lcdi2c')); } };
      api.LiquidCrystal_I2C = class extends LCD { constructor() { super(firstOf('lcdi2c') || firstOf('lcd16x2')); } };
      const packed = (r, g, b) => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
      const hsv = (h, s = 255, v = 255) => {
        h = ((Math.trunc(h) % 65536) + 65536) % 65536 / 65536 * 6; s /= 255; v /= 255;
        const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
        const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
        return packed(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
      };
      api.Adafruit_NeoPixel = class {
        constructor(n = 8, pin = 6) { this.n = Math.trunc(n); this.pin = pinName(pin); this.px = new Array(this.n).fill(0); this.bright = 255; }
        begin() { io.mode[this.pin] = 'out'; this.part = partOnPin(this.pin, 'neopixel', 'DIN') || firstOf('neopixel'); }
        numPixels() { return this.n; }
        setBrightness(b) { this.bright = clamp(b, 0, 255); }
        setPixelColor(i, r, g, b) { if (i < 0 || i >= this.n) return; this.px[i] = g === undefined ? r >>> 0 : packed(r, g, b); }
        getPixelColor(i) { return this.px[i] || 0; }
        fill(c = 0, first = 0, count) { const end = count ? first + count : this.n; for (let i = first; i < end && i < this.n; i++) this.px[i] = c; }
        clear() { this.px.fill(0); }
        show() {
          if (!this.part) this.begin();
          if (this.part) { const k = this.bright / 255; pixelBufs.set(this.part.part.id, this.px.slice(0, 8).map((c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((x) => Math.round(x * k)))); dirty = true; }
        }
        Color(r, g, b) { return packed(r, g, b); }
        ColorHSV(h, s, v) { return hsv(h, s, v); }
        gamma32(c) { return c; }
        static Color(r, g, b) { return packed(r, g, b); }
        static ColorHSV(h, s, v) { return hsv(h, s, v); }
      };
      api.DHT = class {
        constructor(pin) { this.pin = pinName(pin); }
        begin() { this.part = partOnPin(this.pin, 'dht11', 'DATA'); }
        powered() { if (!this.part) this.begin(); if (!this.part) return false; if (dirty) solve(); return ctxs.get(this.part).dv('VCC', 'GND') > 2.5; }
        readTemperature(f) { if (!this.powered()) return NaN; const t = this.part.inp.temp; return f ? t * 9 / 5 + 32 : t; }
        readHumidity() { return this.powered() ? this.part.inp.hum : NaN; }
      };
    }

    async function runProgram() {
      if (!target) { if (code.trim()) onSerial('(No microcontroller in the circuit, so the code isn\'t running. The electricity still is!)', true, 'info'); return; }
      if (target.part.type === 'rpi' || lang === 'python') {
        if (!CC.circuitPy) { onError('The Python runner did not load.'); return; }
        const t = target.part.type;
        const pinOf = (n, boardMode) => {
          if (typeof n === 'string' && target.def.pinMap[n]) return n;
          if (t === 'rpi' && boardMode) { const p = target.def.pins.find((q) => q[3] === `physical pin ${n}`); return p ? p[0] : `GPIO${n}`; }
          return cfg.num(Math.trunc(Number(n)));
        };
        const byPin = (pin, type, pp) => partOnPin(pin, type, pp);
        const bridge = {
          running: () => running, say: (t2) => onSerial(String(t2), true), error: (m) => onError(String(m)),
          board: t, vl: cfg.vl, pin: pinOf,
          mode: (pin, m) => api.pinMode(pin, m), write: (pin, v) => api.digitalWrite(pin, v ? 1 : 0), read: (pin) => api.digitalRead(pin),
          adc: (pin) => clamp(readV(pin) / cfg.vl, 0, 1),
          pwm(pin, freq, duty) {
            io.mode[pin] = 'out'; dirty = true;
            const sv = byPin(pin, 'servo', 'SIG');
            if (sv) { const ms = duty * 1000 / (freq || 50); io.servo[pin] = clamp((ms - 0.544) / (2.4 - 0.544) * 180, 0, 180); return; }
            if (duty > 0 && freq >= 20 && (byPin(pin, 'buzzer', '+') || byPin(pin, 'speaker', '+'))) { io.tone[pin] = { f: freq, until: Infinity }; return; }
            delete io.tone[pin];
            const old = io.level[pin] || 0;
            io.level[pin] = clamp(duty, 0, 1); io.pwm[pin] = duty > 0 && duty < 1; onWrite(pin, io.level[pin], old);
          },
          servoAngle: (pin, a) => { io.mode[pin] = 'out'; io.servo[pin] = clamp(a, 0, 180); dirty = true; },
          irq: (pin, mode, fn) => api.attachInterrupt(pin, fn, mode),
          distance: () => (firstOf('ultrasonic')?.inp.dist ?? 400) / 100,
          neopixel: (pin, n) => { const px = new api.Adafruit_NeoPixel(n, pin); px.pin = pin; px.begin(); return px; },
          ms: () => Math.floor(now()), us: () => Math.floor(now() * 1000),
        };
        await CC.circuitPy.run({ code, bridge, onSerial, onError, isRunning: () => running });
        return;
      }
      let fn;
      try { fn = new AsyncFunction('__api', `with (__api) {\n${transpile(code)}\n;return { setup: typeof setup === 'function' ? setup : null, loop: typeof loop === 'function' ? loop : null };\n}`); }
      catch (e) { onError(`Your code has a mistake the simulator can't read: ${e.message}`); return; }
      try {
        const prog = await fn(api);
        if (!running) return;
        if (!prog.setup && !prog.loop) { onError('No setup() or loop() found. Arduino code needs void setup() { … } and void loop() { … }.'); return; }
        if (prog.setup) await prog.setup();
        while (running && prog.loop) { await prog.loop(); await sleep(0); }
      } catch (e) {
        if (e === STOP || !running) return;
        onError(`Stopped: ${e?.message || e}`);
      }
    }

    // ---------- frames ----------
    let lastT = performance.now();
    const timed = rts.some((r) => r.sim.timed);
    function frame() {
      const t = performance.now(), dt = Math.min(0.1, (t - lastT) / 1000);
      lastT = t;
      if (boards.some((b) => Object.values(b.io.tone).some((x) => x.until <= now()))) { for (const b of boards) for (const [k, x] of Object.entries(b.io.tone)) if (x.until <= now()) delete b.io.tone[k]; dirty = true; }
      curDt = clamp(dt, 0.002, 0.05);
      if (dirty || timed) solve();
      if (timed) for (const r of rts) if (r.sim.advance) r.sim.advance(ctxs.get(r));
      if (target && irqs.length) checkIrqs();
      for (const r of rts) {
        if (r.vis.speed) r.vis.ang = ((r.vis.ang || 0) + r.vis.speed * dt * 900) % 360;
        r.sim.animate?.(ctxs.get(r), dt);
      }
      updateSound();
    }

    solve();
    runProgram();

    function overlay() {
      const t = now() / 1000;
      let s = '';
      for (const r of rts) {
        const p = r.part, v = r.vis;
        let inner = '';
        if (OVER[p.type] && Object.keys(v).length) inner += OVER[p.type](v, r.props, t);
        if (r.io && cfg && r === target) {
          const bc = BOARDS[p.type];
          if (bc.led) { const lv = io.mode[pinName(bc.builtin)] === 'out' ? io.level[pinName(bc.builtin)] || 0 : 0; if (lv > 0.02) inner += `${glow(bc.led[0], bc.led[1], 10, '#ffb020', lv)}<circle cx="${bc.led[0]}" cy="${bc.led[1]}" r="4" fill="#ffd27a"/>`; }
        }
        if (v.tag) { const [x0, y0] = r.def.box; inner += `<g transform="translate(${x0} ${y0 - 14})"><rect width="${8 + v.tag.length * 5.4}" height="12" rx="6" fill="#111" opacity=".8"/><text x="4" y="8.6" font-size="8" fill="#fff" font-family="system-ui,sans-serif">${esc(v.tag)}</text></g>`; }
        if (inner) s += `<g transform="translate(${p.x} ${p.y}) rotate(${p.rot || 0})">${inner}</g>`;
      }
      return s;
    }

    // ---------- talking to the editor ----------
    return {
      frame, overlay,
      get warnings() { return warnings; },
      get target() { return target?.part.id || null; },
      dom: () => rts.filter((r) => r.vis.dom).map((r) => [r.part.id, r.vis.dom]),
      voltage(key) {
        const g = boards[0] ? boards[0].def.pins.find((p) => isGnd(p[0]))?.[0] : null;
        const ref = g ? volt(nodeOf(`${boards[0].part.id}.${g}`)) : Math.min(0, ...V);
        return volt(nodeOf(key)) - ref;
      },
      controls(id) { const r = rtById.get(id); return r ? { controls: r.sim.controls || [], interact: r.sim.interact || null, actions: r.sim.actions || null, inp: r.inp } : null; },
      runAction(id, i, value) { const r = rtById.get(id); const a = r?.sim.actions?.[i]; if (a) { a.run(value, host, id); dirty = true; } },
      setInput(id, k, v) { const r = rtById.get(id); if (r) { r.inp[k] = v; dirty = true; } },
      press(id, lx, ly) {
        const r = rtById.get(id), it = r?.sim.interact;
        if (!it) return false;
        if (it.hold) r.inp[it.hold] = it.keyAt ? it.keyAt(lx, ly) : true;
        else if (it.toggle) r.inp[it.toggle] = !r.inp[it.toggle];
        dirty = true;
        return true;
      },
      release(id) { const r = rtById.get(id), it = r?.sim.interact; if (it?.hold) { r.inp[it.hold] = it.keyAt ? null : false; dirty = true; } },
      serialSend(text) { for (const ch of text) serialIn.push(ch); },
      stop() {
        running = false;
        for (const v of voices.values()) { try { v.osc.stop(); } catch { /* already stopped */ } }
        voices.clear();
        audio?.close?.();
      },
      // A short description of what is happening, for the AI helper.
      report() {
        const parts = {};
        for (const r of rts) {
          const v = r.vis, t = r.part.type;
          let d = null;
          if (t === 'led') d = v.burnt ? 'burnt out' : v.b > 0.02 ? `on (${Math.round(v.b * 100)}% bright)` : 'off';
          else if (t === 'rgbled') d = `red ${Math.round(v.R * 100)}%, green ${Math.round(v.G * 100)}%, blue ${Math.round(v.B * 100)}%`;
          else if (t === 'seg7') d = `lit segments: ${Object.entries(v.segs || {}).filter(([, b]) => b > 0.02).map(([k]) => k).join('') || 'none'}`;
          else if (t === 'ledbar') d = `lit: ${(v.bars || []).map((b, i) => (b > 0.02 ? i + 1 : null)).filter(Boolean).join(',') || 'none'}`;
          else if (['dcmotor', 'gearmotor', 'vibration'].includes(t)) d = Math.abs(v.speed) > 0.05 ? `spinning ${v.speed > 0 ? 'forwards' : 'backwards'} at ${Math.round(Math.abs(v.speed) * 100)}%` : 'stopped';
          else if (t === 'servo') d = v.on ? `at ${Math.round(r.st.angle ?? 90)}°` : 'no power';
          else if (t === 'buzzer' || t === 'speaker') d = v.sound ? `sounding ${Math.round(v.sound)} Hz` : 'silent';
          else if (t === 'capacitor' || t === 'ecap') d = `charged to ${(r.st.vc || 0).toFixed(2)} V`;
          else if (t === 'relay') d = v.on ? 'on (COM–NO joined)' : 'off (COM–NC joined)';
          else if (t === 'lcd16x2' || t === 'lcdi2c') d = v.on ? `shows "${(v.lcd?.lines || ['', '']).map((l) => l.trimEnd()).join(' / ')}"` : 'no power';
          else if (t === 'neopixel') d = v.on ? `colours ${JSON.stringify(v.pixels || [])}` : 'no power';
          if (d) parts[r.part.id] = d;
        }
        const pins = target ? Object.fromEntries(Object.entries(io.mode).map(([p, m]) => [p, m === 'out' ? (io.pwm[p] ? `PWM ${Math.round(io.level[p] * 255)}` : io.level[p] ? 'HIGH' : 'LOW') : m])) : {};
        return { board_running_code: target?.part.id || null, board_pins: pins, parts, warnings: [...new Set(warnings)] };
      },
    };
  }

  CC.circuitSim = { start, SIM, transpile, EXAMPLES, defaultCode, isProgrammable };
})();
