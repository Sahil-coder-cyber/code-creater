/* Circuit builder: a parts library (boards, breadboards, sensors, motors…) and a board where
 * parts are placed and wired together. Parts snap to a 10-unit grid, the same spacing as
 * breadboard holes, so a part dropped on a breadboard plugs into it.
 *
 * Saved data: { parts: [{id, type, x, y, rot, props}], wires: [{id, a: "part.pin", b: "part.pin", color}] }
 * Exposes CC.circuit = { create, DEFS, CATEGORIES }.
 */
(() => {
  'use strict';
  const CC = window.CC;

  // ---------- drawing helpers (local coordinates; pins sit on multiples of 10) ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FONT = 'font-family="system-ui,Segoe UI,sans-serif"';
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 8}" fill="${o.fill || '#fff'}" text-anchor="${o.anchor || 'middle'}" font-weight="${o.weight || 600}" ${FONT}>${esc(s)}</text>`;
  const R = (x, y, w, h, fill, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 2}" fill="${fill}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1}"` : ''}/>`;
  const C = (x, y, r, fill, o = {}) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1}"` : ''}/>`;
  const L = (x1, y1, x2, y2, stroke, sw = 1.6) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>`;
  const P = (d, fill, o = {}) => `<path d="${d}" fill="${fill}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1}"` : ''}/>`;
  const LEAD = '#b8bcc4';
  const EDGE = 'rgba(0,0,0,.45)';
  const row = (names, x0, y, dx = 10) => names.map((n, i) => [n, x0 + i * dx, y]);
  const range = (a, b, f = (i) => i) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i));

  function pinLabels(pins, h) {
    return pins.map(([n, x, y]) => {
      if (y <= 20) return `<text transform="translate(${x - 1.6} ${y + 6}) rotate(90)" font-size="4.6" fill="rgba(255,255,255,.8)" ${FONT}>${esc(n)}</text>`;
      if (y >= h - 20) return `<text transform="translate(${x + 1.6} ${y - 6}) rotate(-90)" font-size="4.6" fill="rgba(255,255,255,.8)" ${FONT}>${esc(n)}</text>`;
      return '';
    }).join('');
  }

  // A microcontroller / computer board with header pins.
  function board(o) {
    const { w, h, color } = o;
    return {
      pinStyle: 'header', box: [o.usbLeft ? -14 : 0, 0, w + (o.usbRight ? 14 : 0), h], ...o,
      body: () => R(0, 0, w, h, color, { rx: 8, stroke: EDGE }) + (o.deco ? o.deco() : '') + (o.noLabels ? '' : pinLabels(o.pins, h)),
    };
  }

  // A small breakout module: a coloured PCB with pins along the bottom (and optionally the top).
  function module(o) {
    const n = o.pins.length;
    const nt = (o.top || []).length;
    const w = o.w || Math.max(60, Math.ceil(((Math.max(n, nt) - 1) * 10 + 30) / 10) * 10);
    const h = o.h || 60;
    const x0 = Math.round((w - (n - 1) * 10) / 20) * 10;
    const bottom = row(o.pins, x0, h + 10);
    const top = nt ? row(o.top, Math.round((w - (nt - 1) * 10) / 20) * 10, -10) : [];
    const labelY = nt ? h / 2 + 3 : 11;
    return {
      ...o, w, h, pinStyle: 'lead', box: [0, nt ? -12 : 0, w, h + 12], pins: [...bottom, ...top],
      body: (props) => R(0, 0, w, h, o.color || '#1f5fa8', { rx: 5, stroke: EDGE })
        + bottom.map(([, x]) => L(x, h, x, h + 10, LEAD)).join('') + top.map(([, x]) => L(x, -10, x, 0, LEAD)).join('')
        + (o.deco ? o.deco(w, h, props) : (o.icon ? T(w / 2, h / 2 + 6, o.icon, { size: 16 }) : ''))
        + T(nt ? 8 : 6, labelY, o.label || '', { size: 7, anchor: 'start' })
        + bottom.map(([nm, x]) => `<text transform="translate(${x + 1.6} ${h - 3}) rotate(-90)" font-size="4.6" fill="rgba(255,255,255,.85)" ${FONT}>${esc(nm)}</text>`).join('')
        + top.map(([nm, x]) => `<text transform="translate(${x - 1.6} ${3}) rotate(90)" font-size="4.6" fill="rgba(255,255,255,.85)" ${FONT}>${esc(nm)}</text>`).join(''),
    };
  }

  // A DIP chip: pins 1..n/2 along the bottom left to right, the rest along the top right to left (0.3" apart).
  function dip(o) {
    const n = o.names.length, half = n / 2, len = (half - 1) * 10;
    const pins = [
      ...o.names.slice(0, half).map((nm, i) => [nm, i * 10, 30]),
      ...o.names.slice(half).map((nm, i) => [nm, len - i * 10, 0]),
    ];
    return {
      ...o, pins, pinStyle: 'lead', box: [-7, -3, len + 7, 33],
      body: () => range(0, half - 1, (i) => L(i * 10, 0, i * 10, 6, LEAD, 2.4) + L(i * 10, 24, i * 10, 30, LEAD, 2.4)).join('')
        + R(-6, 5, len + 12, 20, '#1d1d20', { rx: 2 }) + C(-6, 15, 3, '#555') + T(len / 2, 18, o.label, { size: 7, fill: '#ddd' }),
    };
  }

  const LED_COLORS = { red: '#ff3b30', green: '#34c759', blue: '#0a84ff', yellow: '#ffd60a', orange: '#ff9500', white: '#f2f2f2' };
  const BAND = ['#111', '#8b4513', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#9e9e9e', '#fafafa'];
  function ohms(v) { const m = String(v).match(/^([\d.]+)\s*([kM]?)/); return m ? parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'M' ? 1e6 : 1) : 220; }
  function bands(v) {
    const n = Math.round(ohms(v));
    const s = String(n);
    const d1 = +s[0], d2 = +(s[1] || 0), mult = Math.max(0, s.length - 2);
    return [BAND[d1], BAND[d2], BAND[Math.min(mult, 9)], '#c9a227'];
  }

  // ---------- the parts library ----------
  const CATEGORIES = [];
  const DEFS = {};
  function cat(name, icon, defs) {
    const list = [];
    for (const d of defs) {
      // Pin names must be unique inside a part: a second "GND" becomes "GND2".
      const seen = {};
      d.pins = d.pins.map(([nm, x, y, desc]) => {
        seen[nm] = (seen[nm] || 0) + 1;
        return [seen[nm] > 1 ? `${nm}${seen[nm]}` : nm, x, y, desc];
      });
      d.pinMap = Object.fromEntries(d.pins.map((p) => [p[0], p]));
      d.cat = name;
      DEFS[d.type] = d;
      list.push(d);
    }
    CATEGORIES.push({ name, icon, defs: list });
  }

  // Breadboards: a–e and f–j columns of 5 holes are joined; each power rail row is joined end to end.
  function breadboard(type, name, cols, rails, desc) {
    const pins = [], internal = [];
    const yA = rails ? 30 : 0;
    for (let c = 0; c < cols; c++) {
      const top = [], bot = [];
      'abcde'.split('').forEach((r, i) => { pins.push([`${r}${c + 1}`, c * 10, yA + i * 10]); top.push(`${r}${c + 1}`); });
      'fghij'.split('').forEach((r, i) => { pins.push([`${r}${c + 1}`, c * 10, yA + 70 + i * 10]); bot.push(`${r}${c + 1}`); });
      internal.push(top, bot);
    }
    if (rails) {
      const railRows = [['T+', 0], ['T-', 10], ['B+', 170], ['B-', 180]];
      for (const [p, y] of railRows) {
        const g = [];
        for (let c = 0; c < cols; c++) { pins.push([`${p}${c + 1}`, c * 10, y]); g.push(`${p}${c + 1}`); }
        internal.push(g);
      }
    }
    const right = (cols - 1) * 10;
    const bottom = rails ? 192 : yA + 122;
    return {
      type, name, desc, pins, internal, pinStyle: 'hole', isBoard: true, box: [-15, -12, right + 15, bottom],
      body: () => {
        let s = R(-15, -12, right + 30, bottom + 12, '#f1f0ea', { rx: 6, stroke: '#c8c6bd' });
        s += R(-15, yA + 45, right + 30, 10, '#dcdad2', { rx: 0 });
        if (rails) s += L(-8, -6, right + 8, -6, '#e53935', 1.2) + L(-8, 16, right + 8, 16, '#1e88e5', 1.2) + L(-8, 164, right + 8, 164, '#e53935', 1.2) + L(-8, 186, right + 8, 186, '#1e88e5', 1.2)
          + T(-10, 3, '+', { size: 8, fill: '#e53935' }) + T(-10, 13, '−', { size: 8, fill: '#1e88e5' }) + T(-10, 173, '+', { size: 8, fill: '#e53935' }) + T(-10, 183, '−', { size: 8, fill: '#1e88e5' });
        'abcde'.split('').forEach((r, i) => { s += T(-10, yA + i * 10 + 2, r, { size: 5, fill: '#888', weight: 400 }); });
        'fghij'.split('').forEach((r, i) => { s += T(-10, yA + 70 + i * 10 + 2, r, { size: 5, fill: '#888', weight: 400 }); });
        for (let c = 0; c < cols; c += c === 0 ? 4 : 5) s += T(c * 10, yA - 6, c + 1, { size: 5, fill: '#888', weight: 400 });
        return s;
      },
    };
  }

  const usb = (x, y, w = 24, h = 24) => R(x, y, w, h, '#c0c4cc', { rx: 2, stroke: '#888' });
  const chip = (x, y, w, h, label) => R(x, y, w, h, '#151518', { rx: 2 }) + (label ? T(x + w / 2, y + h / 2 + 2, label, { size: 5, fill: '#aaa', weight: 400 }) : '');

  cat('Microcontrollers', '🧠', [
    board({
      type: 'uno', name: 'Arduino Uno', desc: 'The classic beginner board. 14 digital pins (D0–D13, ~ = PWM on 3,5,6,9,10,11), 6 analog inputs (A0–A5), 5V and 3.3V power.',
      w: 270, h: 210, color: '#0f7c8f', usbLeft: true,
      pins: [...row(['AREF', 'GND', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8'], 100, 10), ...row(['D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], 190, 10),
        ...row(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN'], 90, 200), ...row(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'], 180, 200)],
      deco: () => usb(-14, 30, 44, 40) + R(-8, 150, 40, 40, '#1a1a1a', { rx: 3 }) + chip(140, 120, 100, 26, 'ATmega328P') + T(190, 85, 'UNO', { size: 26, fill: 'rgba(255,255,255,.9)' }) + C(240, 50, 6, '#d33'),
    }),
    board({
      type: 'nano', name: 'Arduino Nano', desc: 'A tiny Arduino that plugs straight into a breadboard. Same pins as the Uno plus A6 and A7.',
      w: 180, h: 80, color: '#1d5fa0', usbLeft: true,
      pins: [...row(['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'RX0', 'TX1'], 20, 10),
        ...row(['D13', '3V3', 'REF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST', 'GND', 'VIN'], 20, 70)],
      deco: () => usb(-14, 28, 26, 24) + chip(70, 30, 22, 22) + T(135, 44, 'NANO', { size: 10 }),
    }),
    board({
      type: 'mega', name: 'Arduino Mega 2560', desc: 'A big Arduino with 54 digital pins and 16 analog inputs, for projects with lots of parts.',
      w: 400, h: 210, color: '#0f7c8f', usbLeft: true,
      pins: [...row(['AREF', 'GND', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], 80, 10),
        ...row(range(14, 21, (i) => `D${i}`), 250, 10),
        ...range(0, 15, (i) => [`D${22 + i * 2}`, 370, 30 + i * 10]), ...range(0, 15, (i) => [`D${23 + i * 2}`, 380, 30 + i * 10]),
        ...row(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN'], 90, 200), ...row(range(0, 7, (i) => `A${i}`), 170, 200), ...row(range(8, 15, (i) => `A${i}`), 260, 200)],
      deco: () => usb(-14, 30, 44, 40) + R(-8, 150, 40, 40, '#1a1a1a', { rx: 3 }) + chip(180, 90, 70, 70, 'ATmega2560') + T(120, 80, 'MEGA', { size: 22, fill: 'rgba(255,255,255,.9)' }),
    }),
    board({
      type: 'esp32', name: 'ESP32 DevKit', desc: 'A fast board with built-in Wi-Fi and Bluetooth. Runs on 3.3V.',
      w: 200, h: 110, color: '#1b1b1f', usbRight: true,
      pins: [...row(['3V3', 'EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'GND', 'D13', 'D9', 'D10', 'D11', '5V'], 10, 10),
        ...row(['GND', 'D23', 'D22', 'TX', 'RX', 'D21', 'GND', 'D19', 'D18', 'D5', 'D17', 'D16', 'D4', 'D0', 'D2', 'D15', 'D8', 'D7', 'D6'], 10, 100)],
      deco: () => R(30, 32, 90, 46, '#b0b4ba', { rx: 3 }) + T(75, 59, 'ESP32', { size: 12, fill: '#333' }) + usb(190, 40, 24, 30),
    }),
    board({
      type: 'pico', name: 'Raspberry Pi Pico', desc: 'A small, cheap board programmed in MicroPython or C. 26 GPIO pins (GP0–GP28), 3.3V logic.',
      w: 210, h: 90, color: '#1d7a3e', usbLeft: true,
      pins: [...row(['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15'], 10, 80),
        ...row(['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16'], 10, 10)],
      deco: () => usb(-14, 33, 26, 24) + chip(90, 32, 26, 26, 'RP2040') + T(160, 49, 'Pico', { size: 10 }),
    }),
    board({
      type: 'microbit', name: 'micro:bit', desc: 'A pocket-sized board with a 5×5 LED screen and two buttons. Big pins 0, 1, 2, 3V and GND for crocodile clips.',
      w: 200, h: 160, color: '#222', pinStyle: 'lead', noLabels: true,
      pins: [['P0', 20, 150], ['P1', 60, 150], ['P2', 100, 150], ['3V', 140, 150], ['GND', 180, 150]],
      deco: () => range(0, 4, (r) => range(0, 4, (c) => C(80 + c * 10, 45 + r * 10, 2.6, '#ff3b30')).join('')).join('')
        + C(35, 65, 9, '#444') + T(35, 68, 'A', { size: 8 }) + C(165, 65, 9, '#444') + T(165, 68, 'B', { size: 8 })
        + [['0', 20], ['1', 60], ['2', 100], ['3V', 140], ['GND', 180]].map(([t, x]) => R(x - 12, 128, 24, 32, '#c9a227', { rx: 3 }) + C(x, 142, 5, '#222') + T(x, 124, t, { size: 7 })).join('')
        + T(100, 20, 'micro:bit', { size: 9 }),
    }),
    board({
      type: 'rpi', name: 'Raspberry Pi 4', desc: 'A complete small computer running Linux. 40-pin header with GPIO, I2C, SPI and UART.',
      w: 340, h: 230, color: '#2e8b57', noLabels: true,
      pins: (() => {
        const fn = ['3V3', '5V', 'GPIO2', '5V', 'GPIO3', 'GND', 'GPIO4', 'GPIO14', 'GND', 'GPIO15', 'GPIO17', 'GPIO18', 'GPIO27', 'GND', 'GPIO22', 'GPIO23', '3V3', 'GPIO24', 'GPIO10', 'GND',
          'GPIO9', 'GPIO25', 'GPIO11', 'GPIO8', 'GND', 'GPIO7', 'GPIO0', 'GPIO1', 'GPIO5', 'GND', 'GPIO6', 'GPIO12', 'GPIO13', 'GND', 'GPIO19', 'GPIO16', 'GPIO26', 'GPIO20', 'GND', 'GPIO21'];
        return fn.map((nm, i) => [nm, 60 + Math.floor(i / 2) * 10, i % 2 ? 10 : 20, `physical pin ${i + 1}`]);
      })(),
      deco: () => chip(110, 80, 60, 60, 'SoC') + chip(190, 90, 40, 40, 'RAM') + R(290, 20, 60, 50, '#c0c4cc', { rx: 3, stroke: '#888' }) + R(290, 85, 60, 50, '#c0c4cc', { rx: 3, stroke: '#888' }) + R(290, 150, 60, 55, '#c0c4cc', { rx: 3, stroke: '#888' })
        + T(150, 190, 'Raspberry Pi 4', { size: 13 }) + T(160, 36, 'GPIO header', { size: 6, fill: 'rgba(255,255,255,.7)', weight: 400 }),
    }),
  ]);

  cat('Breadboards & power', '🔋', [
    breadboard('breadboard', 'Breadboard (half)', 30, true, 'Push parts in without soldering. Each column of 5 holes (a–e, f–j) is connected; the long + and − rails along the edges carry power.'),
    breadboard('breadboard_mini', 'Breadboard (mini)', 17, false, 'A small breadboard without power rails. Each column of 5 holes is connected.'),
    { type: 'battery9v', name: '9V battery', desc: 'A 9-volt battery with snap terminals.', pinStyle: 'lead', box: [-5, -4, 45, 70],
      pins: [['+', 10, 0, 'positive'], ['-', 30, 0, 'negative']],
      body: () => R(-5, 6, 50, 64, '#1f2a44', { rx: 4 }) + R(-5, 40, 50, 30, '#d4a017', { rx: 0 }) + R(5, 0, 10, 7, '#c0c4cc') + C(30, 3, 5, '#c0c4cc') + T(20, 30, '9V', { size: 14 }) },
    { type: 'aa2', name: '2 × AA battery pack', desc: 'Two AA batteries in a holder: about 3V.', pinStyle: 'lead', box: [-5, -50, 70, 10],
      pins: [['+', 0, 0, 'red wire'], ['-', 10, 0, 'black wire']],
      body: () => R(0, -50, 70, 40, '#222', { rx: 4 }) + R(5, -45, 60, 13, '#3a7bd5', { rx: 6 }) + R(5, -29, 60, 13, '#3a7bd5', { rx: 6 }) + P('M0 0 C0 -6 4 -6 4 -10', 'none', { stroke: '#e53935', sw: 2 }) + P('M10 0 C10 -6 8 -6 8 -10', 'none', { stroke: '#333', sw: 2 }) + T(35, -35, 'AA', { size: 7 }) },
    { type: 'aa4', name: '4 × AA battery pack', desc: 'Four AA batteries in a holder: about 6V. Good for motors.', pinStyle: 'lead', box: [-5, -80, 70, 10],
      pins: [['+', 0, 0, 'red wire'], ['-', 10, 0, 'black wire']],
      body: () => R(0, -80, 70, 70, '#222', { rx: 4 }) + range(0, 3, (i) => R(5, -75 + i * 16, 60, 13, '#3a7bd5', { rx: 6 })).join('') + P('M0 0 C0 -6 4 -6 4 -10', 'none', { stroke: '#e53935', sw: 2 }) + P('M10 0 C10 -6 8 -6 8 -10', 'none', { stroke: '#333', sw: 2 }) },
    { type: 'coincell', name: 'Coin cell (CR2032)', desc: 'A flat 3V battery for small, low-power projects.', pinStyle: 'lead', box: [-12, -28, 22, 2],
      pins: [['+', 0, 0], ['-', 10, 0]], body: () => C(5, -14, 15, '#c9ccd2', { stroke: '#888' }) + T(5, -11, 'CR2032', { size: 5, fill: '#333' }) + L(0, 0, 0, -3, LEAD) + L(10, 0, 10, -3, LEAD) },
    { type: 'lipo', name: 'LiPo battery 3.7V', desc: 'A rechargeable flat battery.', pinStyle: 'lead', box: [-10, -60, 60, 2],
      pins: [['+', 0, 0, 'red wire'], ['-', 10, 0, 'black wire']], body: () => R(-10, -60, 70, 44, '#9aa3ad', { rx: 4 }) + T(25, -35, 'LiPo 3.7V', { size: 7, fill: '#222' }) + L(0, 0, 0, -16, '#e53935', 2) + L(10, 0, 10, -16, '#333', 2) },
    { type: 'barrel', name: 'DC barrel jack', desc: 'Plug in a wall adapter (usually 5–12V).', pinStyle: 'lead', box: [-6, -36, 16, 2],
      pins: [['+', 0, 0], ['-', 10, 0]], body: () => R(-6, -36, 22, 30, '#1a1a1a', { rx: 3 }) + C(5, -26, 6, '#555') + L(0, 0, 0, -6, LEAD) + L(10, 0, 10, -6, LEAD) },
    module({ type: 'bbpower', name: 'Breadboard power supply', desc: 'Plugs onto a breadboard and gives 5V or 3.3V from a USB or wall adapter.', label: 'POWER', color: '#1f6f4a', pins: ['5V', 'GND', '3V3', 'GND'], deco: (w) => usb(w - 30, 18, 22, 18) }),
    module({ type: 'solar', name: 'Solar panel', desc: 'Makes electricity from light. Brighter light gives more power.', label: 'SOLAR 6V', color: '#14305e', w: 100, h: 60, pins: ['+', '-'],
      deco: (w, h) => range(0, 3, (c) => range(0, 1, (r) => R(8 + c * 22, 16 + r * 16, 20, 14, '#2a5aa8', { rx: 1 })).join('')).join('') }),
  ]);

  cat('Basic parts', '🧩', [
    { type: 'resistor', name: 'Resistor', desc: 'Limits how much current flows. Put one (220Ω–330Ω) in series with every LED.', pinStyle: 'lead', box: [-3, -7, 43, 7],
      props: { value: { label: 'Resistance (Ω)', options: ['100', '220', '330', '470', '1k', '2.2k', '4.7k', '10k', '47k', '100k', '1M'], def: '220' } },
      pins: [['1', 0, 0], ['2', 40, 0]],
      body: (p) => { const b = bands(p.value); return L(0, 0, 40, 0, LEAD) + R(9, -5, 22, 10, '#e0c79d', { rx: 4 }) + b.map((c, i) => R(12 + i * 4.5 + (i === 3 ? 2 : 0), -5, 2.2, 10, c, { rx: 0 })).join(''); } },
    { type: 'pot', name: 'Potentiometer', desc: 'A knob that gives a variable voltage on its middle pin (wiper). Wire the outside pins to 5V and GND, and the wiper to an analog pin.', pinStyle: 'lead', box: [-12, -24, 32, 22],
      pins: [['left', 0, 20, 'one end'], ['wiper', 10, 20, 'middle: changing voltage'], ['right', 20, 20, 'other end']],
      body: () => range(0, 2, (i) => L(i * 10, 4, i * 10, 20, LEAD)).join('') + R(-12, -18, 44, 24, '#2b6cb0', { rx: 3 }) + C(10, -6, 10, '#ddd', { stroke: '#888' }) + '<g data-sim="knob">' + L(10, -6, 10, -15, '#555', 2) + '</g>' },
    { type: 'capacitor', name: 'Capacitor (ceramic)', desc: 'Stores a tiny bit of charge. Smooths out noise in power lines.', pinStyle: 'lead', box: [-6, -12, 16, 12],
      props: { value: { label: 'Capacitance', options: ['10pF', '100pF', '1nF', '10nF', '100nF', '1µF'], def: '100nF' } },
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 2, 0, LEAD) + L(10, 10, 8, 0, LEAD) + `<ellipse cx="5" cy="-3" rx="8" ry="7" fill="#e3a72f"/>` },
    { type: 'ecap', name: 'Capacitor (electrolytic)', desc: 'Stores more charge. It has a + side: the long leg; the stripe marks −.', pinStyle: 'lead', box: [-6, -22, 16, 22],
      props: { value: { label: 'Capacitance', options: ['1µF', '10µF', '47µF', '100µF', '470µF', '1000µF'], def: '100µF' } },
      pins: [['+', 0, 20, 'long leg'], ['-', 10, 20, 'short leg']],
      body: () => L(0, 4, 0, 20, LEAD) + L(10, 4, 10, 20, LEAD) + R(-6, -20, 22, 26, '#1f4e9c', { rx: 3 }) + R(10, -20, 6, 26, '#9db7e0', { rx: 1 }) },
    { type: 'diode', name: 'Diode', desc: 'Lets current flow one way only, from anode to cathode (the striped end).', pinStyle: 'lead', box: [-3, -6, 43, 6],
      pins: [['anode', 0, 0], ['cathode', 40, 0, 'striped end']], body: () => L(0, 0, 40, 0, LEAD) + R(11, -4.5, 18, 9, '#1a1a1a', { rx: 2 }) + R(24, -4.5, 3, 9, '#ccc', { rx: 0 }) },
    { type: 'led', name: 'LED', desc: 'A light. Current flows from the long leg (anode, +) to the short leg (cathode, −). Always use a resistor.', pinStyle: 'lead', box: [-7, -16, 17, 22],
      props: { color: { label: 'Colour', options: Object.keys(LED_COLORS), def: 'red' } },
      pins: [['cathode', 0, 20, 'short leg, −'], ['anode', 10, 20, 'long leg, +']],
      body: (p) => L(0, 6, 0, 20, LEAD) + P('M10 6 L10 12 L10 20', 'none', { stroke: LEAD, sw: 1.6 }) + R(-7, 3, 24, 4, LED_COLORS[p.color] || '#f33', { rx: 1 })
        + `<path d="M-5 4 L-5 -5 A10 10 0 0 1 15 -5 L15 4 Z" fill="${LED_COLORS[p.color] || '#f33'}" opacity=".88"/>` + `<ellipse cx="1" cy="-6" rx="2.5" ry="4" fill="#fff" opacity=".45"/>` },
    { type: 'rgbled', name: 'RGB LED', desc: 'Three LEDs (red, green, blue) in one. The longest leg is the common cathode (GND). Mix colours with PWM pins.', pinStyle: 'lead', box: [-7, -18, 37, 22],
      pins: [['R', 0, 20, 'red'], ['GND', 10, 20, 'common cathode (longest leg)'], ['G', 20, 20, 'green'], ['B', 30, 20, 'blue']],
      body: () => range(0, 3, (i) => L(i * 10, 6, i * 10, 20, LEAD)).join('') + R(-6, 3, 42, 4, '#ddd', { rx: 1 }) + `<path d="M-4 4 L-4 -6 A19 12 0 0 1 34 -6 L34 4 Z" fill="#f4f4f4" opacity=".9"/>` + C(8, -4, 3, '#ff3b30') + C(15, -8, 3, '#34c759') + C(22, -4, 3, '#0a84ff') },
    { type: 'npn', name: 'NPN transistor', desc: 'A switch you control with a small current. Use it to turn on motors or bright lights from a board pin. Pins: emitter, base, collector.', pinStyle: 'lead', box: [-5, -10, 25, 12],
      pins: [['E', 0, 10, 'emitter → GND'], ['B', 10, 10, 'base ← pin through 1k resistor'], ['C', 20, 10, 'collector ← load']],
      body: () => range(0, 2, (i) => L(i * 10, 2, i * 10, 10, LEAD)).join('') + P('M-4 3 L24 3 L24 -3 A14 10 0 0 0 -4 -3 Z', '#1a1a1a') + T(10, 1, 'NPN', { size: 5, fill: '#bbb', weight: 400 }) },
    { type: 'mosfet', name: 'MOSFET (N-channel)', desc: 'A power switch for motors and LED strips. Gate, Drain, Source.', pinStyle: 'lead', box: [-6, -30, 26, 22],
      pins: [['G', 0, 20, 'gate'], ['D', 10, 20, 'drain → load'], ['S', 20, 20, 'source → GND']], body: () => toHelp('MOSFET') },
    { type: 'regulator', name: 'Voltage regulator (7805)', desc: 'Turns a higher voltage (7–20V) into a steady 5V.', pinStyle: 'lead', box: [-6, -30, 26, 22],
      pins: [['IN', 0, 20], ['GND', 10, 20], ['OUT', 20, 20, '5V out']], body: () => toHelp('7805') },
    { type: 'crystal', name: 'Crystal (16 MHz)', desc: 'Keeps time for a microcontroller chip.', pinStyle: 'lead', box: [-6, -12, 16, 12],
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 0, 2, LEAD) + L(10, 10, 10, 2, LEAD) + R(-6, -10, 22, 13, '#c0c4cc', { rx: 6, stroke: '#888' }) + T(5, -2, '16M', { size: 5, fill: '#333' }) },
    { type: 'fuse', name: 'Fuse', desc: 'Breaks the circuit if too much current flows, to protect your parts.', pinStyle: 'lead', box: [-3, -6, 43, 6],
      pins: [['1', 0, 0], ['2', 40, 0]], body: () => L(0, 0, 40, 0, LEAD) + R(9, -5, 22, 10, 'rgba(220,230,240,.7)', { rx: 2, stroke: '#999' }) + R(9, -5, 3, 10, '#c0c4cc', { rx: 0 }) + R(28, -5, 3, 10, '#c0c4cc', { rx: 0 }) },
  ]);

  function toHelp(label) { // TO-220 package (MOSFET, regulator)
    return range(0, 2, (i) => L(i * 10, 4, i * 10, 20, LEAD, 2.2)).join('') + R(-6, -30, 32, 12, '#c0c4cc', { rx: 1 }) + C(10, -24, 3, '#888') + R(-6, -18, 32, 22, '#1a1a1a', { rx: 1 }) + T(10, -5, label, { size: 5, fill: '#bbb', weight: 400 });
  }

  cat('Buttons & inputs', '🔘', [
    { type: 'button', name: 'Push button', desc: 'Connects while pressed. Legs 1a–1b are always joined, and 2a–2b are always joined; pressing joins side 1 to side 2. Straddle the breadboard\'s middle gap.', pinStyle: 'lead', box: [-4, -4, 24, 34],
      pins: [['1a', 0, 0], ['2a', 20, 0], ['1b', 0, 30], ['2b', 20, 30]], internal: [['1a', '1b'], ['2a', '2b']],
      body: () => L(0, 0, 0, 30, LEAD) + L(20, 0, 20, 30, LEAD) + R(-3, 3, 26, 24, '#333', { rx: 2 }) + C(10, 15, 7, '#111', { stroke: '#555' }) },
    { type: 'slideswitch', name: 'Slide switch', desc: 'Slide to connect the middle pin to the left or right pin. Good as an on/off switch.', pinStyle: 'lead', box: [-6, -14, 26, 12],
      pins: [['left', 0, 10], ['common', 10, 10], ['right', 20, 10]], body: () => range(0, 2, (i) => L(i * 10, 2, i * 10, 10, LEAD)).join('') + R(-6, -6, 32, 10, '#999', { rx: 1 }) + '<g data-sim="knob">' + R(0, -13, 8, 8, '#333', { rx: 1 }) + '</g>' },
    { type: 'toggle', name: 'Toggle switch', desc: 'A chunky flip switch. Middle pin connects to one side or the other.', pinStyle: 'lead', box: [-6, -30, 26, 12],
      pins: [['left', 0, 10], ['common', 10, 10], ['right', 20, 10]], body: () => range(0, 2, (i) => L(i * 10, 2, i * 10, 10, LEAD)).join('') + R(-6, -8, 32, 12, '#c0c4cc', { rx: 2 }) + '<g data-sim="knob">' + L(10, -6, 4, -26, '#999', 4) + '</g>' },
    { type: 'tilt', name: 'Tilt switch', desc: 'Connects when it is upright and disconnects when tipped over.', pinStyle: 'lead', box: [-6, -24, 16, 12],
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 0, 0, LEAD) + L(10, 10, 10, 0, LEAD) + R(-5, -22, 20, 24, '#c0c4cc', { rx: 8, stroke: '#888' }) },
    module({ type: 'keypad', name: 'Keypad 4×4', desc: '16 buttons in rows and columns. Read it by scanning rows R1–R4 and columns C1–C4.', label: '', color: '#222', w: 110, h: 120, pins: ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'],
      deco: () => '123A456B789C*0#D'.split('').map((k, i) => R(8 + (i % 4) * 25, 8 + Math.floor(i / 4) * 24, 20, 19, /[A-D]/.test(k) ? '#c62828' : '#eee', { rx: 3 }) + T(18 + (i % 4) * 25, 21 + Math.floor(i / 4) * 24, k, { size: 9, fill: /[A-D]/.test(k) ? '#fff' : '#222' })).join('') }),
    module({ type: 'joystick', name: 'Joystick', desc: 'Two potentiometers (X and Y) plus a push button (SW). Read VRx and VRy on analog pins.', label: 'JOYSTICK', color: '#1a1a1a', w: 70, h: 70, pins: ['GND', '+5V', 'VRx', 'VRy', 'SW'],
      deco: () => C(35, 33, 18, '#444') + '<g data-sim="stick">' + C(35, 33, 11, '#222', { stroke: '#666' }) + '</g>' }),
    module({ type: 'encoder', name: 'Rotary encoder', desc: 'A knob that clicks round forever. CLK and DT tell you which way it turned; SW is a push button.', label: 'ENCODER', color: '#1f5fa8', pins: ['CLK', 'DT', 'SW', '+', 'GND'],
      deco: () => C(30, 28, 12, '#c0c4cc', { stroke: '#777' }) + C(30, 28, 5, '#555') }),
    module({ type: 'touch', name: 'Touch sensor', desc: 'A capacitive pad: SIG goes HIGH when you touch it.', label: 'TOUCH', color: '#b3261e', pins: ['SIG', 'VCC', 'GND'], deco: () => C(30, 30, 10, 'none', { stroke: '#fff', sw: 1.5 }) + C(30, 30, 4, '#fff') }),
  ]);

  cat('Sensors', '📡', [
    module({ type: 'ultrasonic', name: 'Ultrasonic distance sensor', desc: 'Measures distance with sound echoes (2–400 cm). Pulse TRIG, then time how long ECHO stays HIGH.', label: 'HC-SR04', color: '#1f5fa8', w: 90, h: 50, pins: ['VCC', 'TRIG', 'ECHO', 'GND'],
      deco: () => C(22, 24, 15, '#c0c4cc', { stroke: '#888' }) + C(22, 24, 9, '#333') + C(68, 24, 15, '#c0c4cc', { stroke: '#888' }) + C(68, 24, 9, '#333') }),
    module({ type: 'pir', name: 'PIR motion sensor', desc: 'OUT goes HIGH when a person or animal moves nearby.', label: 'PIR', color: '#1f6f4a', w: 70, h: 60, pins: ['VCC', 'OUT', 'GND'], deco: () => C(35, 28, 20, '#f4f4f4', { stroke: '#ccc' }) }),
    { type: 'ldr', name: 'Photoresistor (light sensor)', desc: 'Its resistance drops in bright light. Use it with a 10k resistor as a voltage divider into an analog pin.', pinStyle: 'lead', box: [-6, -16, 16, 12],
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 0, 0, LEAD) + L(10, 10, 10, 0, LEAD) + C(5, -5, 9, '#e8d8b0', { stroke: '#a88' }) + P('M0 -10 L3 -7 L0 -4 L3 -1 L0 2 M10 -10 L7 -7 L10 -4 L7 -1 L10 2', 'none', { stroke: '#b5472b', sw: 1 }) },
    { type: 'tmp36', name: 'Temperature sensor (TMP36)', desc: 'Gives a voltage that rises with temperature: °C = (volts − 0.5) × 100.', pinStyle: 'lead', box: [-5, -10, 25, 12],
      pins: [['+Vs', 0, 10, 'power'], ['Vout', 10, 10, 'to analog pin'], ['GND', 20, 10]],
      body: () => range(0, 2, (i) => L(i * 10, 2, i * 10, 10, LEAD)).join('') + P('M-4 3 L24 3 L24 -3 A14 10 0 0 0 -4 -3 Z', '#1a1a1a') + T(10, 1, 'TMP', { size: 5, fill: '#bbb', weight: 400 }) },
    module({ type: 'dht11', name: 'Temperature & humidity (DHT11)', desc: 'Measures air temperature and humidity on one DATA pin.', label: 'DHT11', color: '#1f5fa8', pins: ['VCC', 'DATA', 'GND'],
      deco: () => R(16, 14, 28, 30, '#5aa9e6', { rx: 2 }) + range(0, 3, (i) => L(20, 20 + i * 6, 40, 20 + i * 6, '#2a6da3', 2)).join('') }),
    module({ type: 'irrecv', name: 'IR receiver', desc: 'Picks up signals from a TV remote.', label: 'IR RX', color: '#1a1a1a', pins: ['OUT', 'GND', 'VCC'], deco: () => C(30, 30, 9, '#333', { stroke: '#666' }) }),
    module({ type: 'linesensor', name: 'Line sensor (IR)', desc: 'OUT changes when it sees a black line under it. Robots use these to follow lines.', label: 'LINE', color: '#1f5fa8', pins: ['VCC', 'GND', 'OUT'], deco: () => C(22, 30, 5, '#222') + C(38, 30, 5, '#4a4aff') }),
    module({ type: 'soil', name: 'Soil moisture sensor', desc: 'Push the fork into soil; AO gives a higher reading when it is wet.', label: 'SOIL', color: '#b3261e', pins: ['VCC', 'GND', 'AO'], deco: () => R(14, 18, 8, 34, '#c9a227', { rx: 2 }) + R(38, 18, 8, 34, '#c9a227', { rx: 2 }) }),
    module({ type: 'sound', name: 'Sound sensor', desc: 'A microphone: AO gives the loudness, DO goes HIGH above a level set by the screw.', label: 'SOUND', color: '#b3261e', pins: ['AO', 'GND', 'VCC', 'DO'], deco: () => C(30, 30, 10, '#222', { stroke: '#888' }) + R(44, 18, 10, 10, '#1f5fa8') }),
    module({ type: 'gas', name: 'Gas / smoke sensor (MQ-2)', desc: 'Detects smoke and gas. Warms up for a minute before readings are good.', label: 'MQ-2', color: '#1f5fa8', pins: ['VCC', 'GND', 'DO', 'AO'], deco: () => C(30, 30, 14, '#c0c4cc', { stroke: '#888' }) + C(30, 30, 9, '#b0a080') }),
    module({ type: 'mpu6050', name: 'Accelerometer & gyro (MPU6050)', desc: 'Senses tilt, movement and rotation. Talks I2C on SCL and SDA.', label: 'MPU6050', color: '#1f5fa8', pins: ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'], deco: (w) => chip(w / 2 - 10, 18, 20, 20) }),
    module({ type: 'hall', name: 'Hall effect sensor', desc: 'Detects a magnet nearby.', label: 'HALL', color: '#1f5fa8', pins: ['VCC', 'GND', 'OUT'], deco: () => R(24, 22, 12, 12, '#1a1a1a', { rx: 1 }) }),
    module({ type: 'water', name: 'Water level sensor', desc: 'The more of the strips are under water, the higher the S reading.', label: 'WATER', color: '#b3261e', w: 60, h: 80, pins: ['S', '+', '-'], deco: () => range(0, 4, (i) => R(10 + i * 9, 16, 4, 44, '#c9a227', { rx: 1 })).join('') }),
    { type: 'flex', name: 'Flex sensor', desc: 'Its resistance goes up as you bend it.', pinStyle: 'lead', box: [-6, -96, 16, 12],
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 0, 2, LEAD) + L(10, 10, 10, 2, LEAD) + R(-5, -94, 20, 98, '#2a2a2a', { rx: 3 }) + R(-1, -90, 12, 80, '#4a4a4a', { rx: 2 }) },
    { type: 'fsr', name: 'Force sensor (FSR)', desc: 'Its resistance drops the harder you press it.', pinStyle: 'lead', box: [-12, -46, 22, 12],
      pins: [['1', 0, 10], ['2', 10, 10]], body: () => L(0, 10, 0, 0, LEAD) + L(10, 10, 10, 0, LEAD) + R(1, -18, 8, 20, '#c9a227', { rx: 1 }) + C(5, -30, 16, '#333', { stroke: '#888' }) },
  ]);

  cat('Lights, sound & displays', '💡', [
    { type: 'buzzer', name: 'Piezo buzzer', desc: 'Beeps. Use tone() on a pin to play notes. The + leg is longer.', pinStyle: 'lead', box: [-12, -26, 22, 22],
      pins: [['+', 0, 20], ['-', 10, 20]], body: () => L(0, 20, 0, 6, LEAD) + L(10, 20, 10, 6, LEAD) + C(5, -6, 16, '#1a1a1a') + C(5, -6, 3, '#555') + T(-2, -12, '+', { size: 7 }) },
    module({ type: 'speaker', name: 'Speaker', desc: 'Plays sound louder than a buzzer. Drive it through a transistor or amplifier.', label: '', color: '#2a2a2a', w: 60, h: 60, pins: ['+', '-'],
      deco: () => C(30, 30, 24, '#555', { stroke: '#222' }) + C(30, 30, 14, '#333') + C(30, 30, 5, '#777') }),
    module({ type: 'lcd16x2', name: 'LCD 16×2', desc: 'Shows two lines of 16 letters. This is the 16-pin version: use the LiquidCrystal library.', label: '', color: '#1f6f4a', w: 200, h: 80,
      pins: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'],
      deco: (w) => R(10, 10, w - 20, 38, '#8fbf3f', { rx: 3 }) + T(16, 26, 'Hello, world!', { size: 10, fill: '#203010', anchor: 'start', weight: 400 }) + T(16, 41, 'Code Creater', { size: 10, fill: '#203010', anchor: 'start', weight: 400 }) }),
    module({ type: 'lcdi2c', name: 'LCD 16×2 (I2C)', desc: 'The same screen with an I2C backpack: only 4 wires (SDA, SCL, VCC, GND).', label: '', color: '#1f5fa8', w: 200, h: 80, pins: ['GND', 'VCC', 'SDA', 'SCL'],
      deco: (w) => R(10, 10, w - 20, 38, '#6fb8ff', { rx: 3 }) + T(16, 26, 'Hello, world!', { size: 10, fill: '#0b2a55', anchor: 'start', weight: 400 }) + T(16, 41, 'I2C display', { size: 10, fill: '#0b2a55', anchor: 'start', weight: 400 }) }),
    module({ type: 'oled', name: 'OLED screen 0.96"', desc: 'A tiny sharp screen for text and drawings. I2C: SDA and SCL.', label: '', color: '#1f5fa8', w: 80, h: 70, pins: ['GND', 'VCC', 'SCL', 'SDA'],
      deco: () => R(8, 8, 64, 38, '#000', { rx: 2 }) + T(40, 25, 'OLED', { size: 9, fill: '#6cf' }) + T(40, 38, '128×64', { size: 6, fill: '#6cf', weight: 400 }) }),
    { type: 'seg7', name: '7-segment display', desc: 'Shows one digit. Segments a–g and the dot DP each have a pin; COM is common.', pinStyle: 'lead', box: [-6, -2, 46, 62],
      pins: [...row(['G', 'F', 'COM', 'A', 'B'], 0, 0), ...row(['E', 'D', 'COM', 'C', 'DP'], 0, 60)],
      body: () => {
        const on = '#ff3b30', seg = (x, y, w, h) => R(x, y, w, h, on, { rx: 1.5 });
        return R(-6, 4, 52, 52, '#1a1a1a', { rx: 2 }) + seg(12, 10, 16, 3) + seg(27, 12, 3, 16) + seg(27, 31, 3, 16) + seg(12, 46, 16, 3) + seg(10, 31, 3, 16) + seg(10, 12, 3, 16) + seg(12, 28, 16, 3) + C(35, 48, 2, on);
      } },
    module({ type: 'neopixel', name: 'NeoPixel strip (8 LEDs)', desc: 'Eight colour LEDs you control with one data pin (DIN). Each LED can be any colour.', label: '', color: '#1a1a1a', w: 160, h: 30, pins: ['5V', 'DIN', 'GND'],
      deco: () => ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#5ac8fa', '#0a84ff', '#5856d6', '#ff2d55'].map((c, i) => R(6 + i * 19, 6, 13, 13, '#eee', { rx: 2 }) + C(12.5 + i * 19, 12.5, 4, c)).join('') }),
    dip({ type: 'ledbar', name: 'LED bar graph', desc: 'Ten LEDs in a row, for level meters. Anodes on one side, cathodes on the other.', label: 'LED BAR',
      names: [...range(1, 10, (i) => `A${i}`), ...range(1, 10, (i) => `K${11 - i}`)] }),
  ]);
  // Draw the LED bar's lights on top of the chip body.
  { const d = DEFS.ledbar; const base = d.body; d.body = () => base() + range(0, 9, (i) => R(i * 10 - 3, 9, 6, 12, '#ff3b30', { rx: 1 })).join(''); }

  cat('Motors & drivers', '⚙️', [
    { type: 'dcmotor', name: 'DC motor', desc: 'Spins when powered. Swap the wires to spin the other way. Needs a driver or transistor: a board pin is too weak.', pinStyle: 'lead', box: [-24, -50, 40, 2],
      pins: [['1', 0, 0], ['2', 10, 0]], body: () => L(0, 0, 0, -14, '#e53935', 2) + L(10, 0, 10, -14, '#333', 2) + R(-22, -46, 54, 32, '#b0b4ba', { rx: 10, stroke: '#888' }) + R(32, -34, 10, 8, '#888', { rx: 1 }) + T(5, -27, 'M', { size: 12, fill: '#333' }) },
    { type: 'gearmotor', name: 'Gear motor + wheel', desc: 'A slow, strong motor with a wheel, like the ones that drive robot cars.', pinStyle: 'lead', box: [-24, -64, 60, 2],
      pins: [['1', 0, 0], ['2', 10, 0]], body: () => L(0, 0, 0, -14, '#e53935', 2) + L(10, 0, 10, -14, '#333', 2) + R(-22, -40, 40, 26, '#ffd60a', { rx: 3, stroke: '#a88f00' }) + C(32, -36, 24, '#222') + C(32, -36, 14, '#ffd60a') + C(32, -36, 4, '#222') },
    { type: 'servo', name: 'Servo motor', desc: 'Turns to an exact angle (0–180°). Brown = GND, red = 5V, orange = signal (a PWM pin).', pinStyle: 'lead', box: [-6, -28, 76, 42],
      pins: [['GND', 0, 40, 'brown wire'], ['V+', 10, 40, 'red wire'], ['SIG', 20, 40, 'orange wire']],
      body: () => L(0, 40, 0, 18, '#6d4c41', 2) + L(10, 40, 10, 18, '#e53935', 2) + L(20, 40, 20, 18, '#fb8c00', 2) + R(-6, -10, 62, 28, '#1f5fa8', { rx: 3 }) + R(-6, -2, 74, 6, '#1f5fa8', { rx: 2 }) + C(40, 4, 9, '#fff') + T(14, 8, 'SERVO', { size: 6 }) + '<g data-sim="horn"><rect x="37" y="-22" width="6" height="28" rx="3" fill="#fff" stroke="#bbb" stroke-width=".6"/></g>' + C(40, 4, 3.5, '#ddd', { stroke: '#999', sw: 0.6 }) },
    module({ type: 'stepper', name: 'Stepper motor (28BYJ-48)', desc: 'Moves in tiny exact steps. Plug it into a ULN2003 driver board.', label: '', color: '#2a2a2a', w: 80, h: 70, pins: ['A', 'B', 'C', 'D', '+'],
      deco: () => C(40, 32, 26, '#b0b4ba', { stroke: '#888' }) + C(40, 22, 5, '#ffd60a') + T(40, 48, 'STEP', { size: 7, fill: '#333' }) }),
    module({ type: 'uln2003', name: 'Stepper driver (ULN2003)', desc: 'Lets a board drive a stepper motor. IN1–IN4 from pins, motor plugs into the top.', label: 'ULN2003', color: '#1f6f4a', w: 90, h: 70, pins: ['IN1', 'IN2', 'IN3', 'IN4', 'GND', 'VCC'], top: ['A', 'B', 'C', 'D', '+'],
      deco: () => chip(14, 22, 30, 16) + range(0, 3, (i) => C(58 + i * 7, 30, 2.5, '#ff3b30')).join('') }),
    module({ type: 'l298n', name: 'Motor driver (L298N)', desc: 'Drives two DC motors forwards and backwards. IN1/IN2 steer motor A, IN3/IN4 steer motor B; ENA/ENB set speed.', label: 'L298N', color: '#b3261e', w: 110, h: 90,
      pins: ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'], top: ['OUT1', 'OUT2', '12V', 'GND', '5V', 'OUT3', 'OUT4'],
      deco: () => R(30, 18, 50, 26, '#1a1a1a', { rx: 2 }) + range(0, 5, (i) => L(34 + i * 8, 20, 34 + i * 8, 42, '#333', 3)).join('') }),
    module({ type: 'relay', name: 'Relay module', desc: 'A board pin flips a switch that can turn on big things. IN controls it; COM connects to NO (normally open) when on.', label: 'RELAY', color: '#1f5fa8', w: 80, h: 70,
      pins: ['IN', 'VCC', 'GND'], top: ['NO', 'COM', 'NC'], deco: () => R(10, 18, 34, 30, '#1e88e5', { rx: 2 }) + C(62, 32, 3, '#ff3b30') }),
    { type: 'vibration', name: 'Vibration motor', desc: 'A tiny motor that buzzes, like in a phone.', pinStyle: 'lead', box: [-12, -34, 22, 2],
      pins: [['+', 0, 0], ['-', 10, 0]], body: () => L(0, 0, 0, -10, '#e53935', 2) + L(10, 0, 10, -10, '#333', 2) + C(5, -22, 12, '#c0c4cc', { stroke: '#888' }) },
  ]);

  cat('Chips', '🔲', [
    dip({ type: 'ne555', name: '555 timer', desc: 'Makes blinking and beeping without a microcontroller.', label: '555', names: ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THR', 'DIS', 'VCC'] }),
    dip({ type: 'hc595', name: 'Shift register (74HC595)', desc: 'Turns 3 board pins into 8 outputs. Great for lots of LEDs.', label: '74HC595', names: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'GND', 'Q7S', 'MR', 'SHCP', 'STCP', 'OE', 'DS', 'Q0', 'VCC'] }),
    dip({ type: 'l293d', name: 'Motor driver chip (L293D)', desc: 'Drives two small DC motors in both directions.', label: 'L293D', names: ['EN1', 'IN1', 'OUT1', 'GND', 'GND', 'OUT2', 'IN2', 'VS', 'EN2', 'IN3', 'OUT3', 'GND', 'GND', 'OUT4', 'IN4', 'VSS'] }),
    dip({ type: 'atmega328', name: 'ATmega328P chip', desc: 'The brain of an Arduino Uno, on its own.', label: 'ATmega328P',
      names: ['RESET', 'D0', 'D1', 'D2', 'D3', 'D4', 'VCC', 'GND', 'XTAL1', 'XTAL2', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'AVCC', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'] }),
    dip({ type: 'opto', name: 'Optocoupler (PC817)', desc: 'Passes a signal using light, keeping two circuits safely apart.', label: 'PC817', names: ['A', 'K', 'E', 'C'] }),
  ]);

  cat('Communication & storage', '📶', [
    module({ type: 'hc05', name: 'Bluetooth module (HC-05)', desc: 'Talk to your phone over Bluetooth. TXD → board RX, RXD ← board TX.', label: 'HC-05', color: '#1f5fa8', w: 80, h: 70, pins: ['STATE', 'RXD', 'TXD', 'GND', 'VCC', 'EN'], deco: () => R(16, 18, 48, 24, '#2a8f4a', { rx: 2 }) }),
    module({ type: 'rfid', name: 'RFID reader (RC522)', desc: 'Reads cards and key tags. Uses SPI; runs on 3.3V.', label: 'RC522', color: '#1f5fa8', w: 110, h: 90, pins: ['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3.3V'],
      deco: () => `<rect x="12" y="16" width="86" height="40" rx="8" fill="none" stroke="#c9a227" stroke-width="3"/>` }),
    module({ type: 'rtc', name: 'Real-time clock (DS3231)', desc: 'Keeps the date and time, even when unplugged (it has a coin cell). I2C.', label: 'DS3231', color: '#1f5fa8', w: 80, h: 60, pins: ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'], deco: () => C(54, 30, 13, '#c9ccd2', { stroke: '#888' }) + chip(14, 22, 20, 14) }),
    module({ type: 'sdcard', name: 'microSD card module', desc: 'Saves data to a memory card. Uses SPI.', label: 'microSD', color: '#1f5fa8', pins: ['GND', 'VCC', 'MISO', 'MOSI', 'SCK', 'CS'], deco: (w) => R(w / 2 - 14, 18, 28, 22, '#c0c4cc', { rx: 2 }) }),
    module({ type: 'esp01', name: 'Wi-Fi module (ESP-01)', desc: 'Adds Wi-Fi to an Arduino. 3.3V only!', label: 'ESP-01', color: '#1a1a1a', w: 90, h: 50, pins: ['GND', 'GPIO2', 'GPIO0', 'RX', 'TX', 'EN', 'RST', '3V3'], deco: () => chip(14, 16, 20, 16) + P('M50 14 h30 v6 h-24 v6 h24 v6', 'none', { stroke: '#c9a227', sw: 2 }) }),
    module({ type: 'irled', name: 'IR transmitter', desc: 'An invisible infrared light that can send remote-control codes.', label: 'IR TX', color: '#1a1a1a', pins: ['SIG', 'VCC', 'GND'], deco: () => C(30, 30, 8, '#7b61ff', { stroke: '#aaa' }) }),
  ]);

  const WIRE_COLORS = { red: '#e53935', black: '#333333', blue: '#1e88e5', green: '#2e9d4a', yellow: '#f2c200', orange: '#f57c00', white: '#e8e8e8', purple: '#8e44ad', brown: '#795548', gray: '#8a8f98' };

  // ---------- a part's look (cached per type + props) ----------
  const markupCache = new Map();
  function partMarkup(def, props, withHits) {
    const key = `${def.type}|${JSON.stringify(props)}|${withHits ? 1 : 0}`;
    if (markupCache.has(key)) return markupCache.get(key);
    let s = def.body(props);
    for (const [nm, x, y] of def.pins) {
      if (def.pinStyle === 'header') s += R(x - 3.5, y - 3.5, 7, 7, '#111', { rx: 0.8 }) + C(x, y, 1.6, '#c9a227');
      else if (def.pinStyle === 'hole') s += R(x - 2, y - 2, 4, 4, '#3b3b3b', { rx: 0.8 });
      else s += C(x, y, 2.2, '#c9a227', { stroke: '#7a5f10', sw: 0.6 });
      if (withHits) s += `<circle class="cpin" data-pin="${esc(nm)}" cx="${x}" cy="${y}" r="${def.pinStyle === 'hole' ? 4.2 : 4.6}"/>`;
    }
    markupCache.set(key, s);
    return s;
  }
  const defaultProps = (def) => Object.fromEntries(Object.entries(def.props || {}).map(([k, v]) => [k, v.def]));
  function thumb(def) {
    const [x0, y0, x1, y1] = def.box;
    return `<svg viewBox="${x0 - 4} ${y0 - 4} ${x1 - x0 + 8} ${y1 - y0 + 8}" aria-hidden="true">${partMarkup(def, defaultProps(def), false)}</svg>`;
  }

  // ---------- geometry ----------
  const rotPt = (x, y, rot) => (rot === 90 ? [-y, x] : rot === 180 ? [-x, -y] : rot === 270 ? [y, -x] : [x, y]);
  function pinWorld(part, name) {
    const p = DEFS[part.type]?.pinMap[name];
    if (!p) return null;
    const [rx, ry] = rotPt(p[1], p[2], part.rot || 0);
    return [part.x + rx, part.y + ry];
  }
  function partBox(part) {
    const [x0, y0, x1, y1] = DEFS[part.type].box;
    const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => rotPt(x, y, part.rot || 0));
    const xs = pts.map((p) => p[0] + part.x), ys = pts.map((p) => p[1] + part.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  // Which pins are electrically joined: wires, breadboard strips, parts' internal links,
  // and pins that sit on the same spot (a leg pushed into a breadboard hole).
  function computeNets(state) {
    const parent = new Map();
    const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); let c = k; while (parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
    const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
    const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    const spots = new Map();
    for (const part of state.parts) {
      const def = DEFS[part.type];
      if (!def) continue;
      for (const [nm] of def.pins) {
        const k = `${part.id}.${nm}`;
        add(k);
        const [x, y] = pinWorld(part, nm);
        const s = `${Math.round(x)},${Math.round(y)}`;
        if (spots.has(s)) union(k, spots.get(s)); else spots.set(s, k);
      }
      for (const g of def.internal || []) for (let i = 1; i < g.length; i++) union(`${part.id}.${g[0]}`, `${part.id}.${g[i]}`);
    }
    for (const w of state.wires) if (parent.has(w.a) && parent.has(w.b)) union(w.a, w.b);
    const groups = new Map();
    for (const k of parent.keys()) { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); }
    const netOf = new Map();
    for (const g of groups.values()) for (const k of g) netOf.set(k, g);
    return netOf;
  }
  const isBoardPin = (state, key) => DEFS[state.parts.find((p) => p.id === key.split('.')[0])?.type]?.isBoard;

  // ---------- the editor ----------
  function create({ root, onChange, onRun, onStop, onSimEnd }) {
    root.innerHTML = `
      <div class="panel-head">
        <span>Circuit <small class="muted circ-count"></small></span>
        <div class="panel-actions">
          <label class="circ-wirecolor">Wire <select class="btn small" data-c="color" aria-label="Wire colour">${Object.keys(WIRE_COLORS).map((c) => `<option value="${c}">${c}</option>`).join('')}</select></label>
          <button class="btn small primary" data-c="sim" type="button" title="Run the circuit (and the board's code)">▶ Start simulation</button>
          <button class="btn small" data-c="rotate" type="button" title="Rotate the selected part (R)">⟳ Rotate</button>
          <button class="btn small" data-c="delete" type="button" title="Delete the selected part or wire (Delete)">🗑 Delete</button>
          <button class="btn small" data-c="undo" type="button" title="Undo (Ctrl+Z)">↶ Undo</button>
          <button class="btn small" data-c="fit" type="button" title="Zoom to fit">⤢ Fit</button>
          <button class="btn small danger-text" data-c="clear" type="button">Clear</button>
        </div>
      </div>
      <div class="circ-body">
        <div class="circ-palette">
          <input class="circ-search" type="search" placeholder="Search parts…" aria-label="Search parts" />
          <div class="circ-cats"></div>
        </div>
        <div class="circ-stage">
          <svg class="circ-svg" tabindex="0" aria-label="Circuit board">
            <defs><filter id="circGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter><pattern id="circGrid" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.8" class="circ-dot"/></pattern></defs>
            <rect class="circ-bg" width="100%" height="100%" fill="url(#circGrid)"/>
            <g class="circ-world"><g class="circ-parts"></g><g class="circ-sim"></g><g class="circ-wires"></g><g class="circ-hl"></g><g class="circ-temp"></g></g>
          </svg>
          <div class="circ-warn" hidden></div>
          <div class="circ-tip" hidden></div>
          <div class="circ-info"></div>
        </div>
      </div>`;
    const q = (s) => root.querySelector(s);
    const svg = q('.circ-svg'), world = q('.circ-world'), gParts = q('.circ-parts'), gWires = q('.circ-wires'), gHl = q('.circ-hl'), gTemp = q('.circ-temp');
    const pattern = q('#circGrid'), tip = q('.circ-tip'), info = q('.circ-info'), stage = q('.circ-stage');
    const gSim = q('.circ-sim'), warnBox = q('.circ-warn'), simBtn = q('[data-c="sim"]');

    let state = { parts: [], wires: [] };
    let sel = null; // {kind:'part'|'wire', id}
    let simPart = null; // while running: the part whose controls are shown (it is not "selected")
    let view = { tx: 40, ty: 40, s: 1 };
    let wiring = null; // {from: key}
    let gesture = null;
    let nets = new Map();
    let history = [];
    let fitted = false;
    let wireColor = 'red';
    let sim = null; // the running simulation (circuitsim.js)
    let simFrame = 0;
    let pressed = null; // part held down while simulating
    let lastWarn = '';

    // ----- palette -----
    function renderPalette(filter = '') {
      const f = filter.trim().toLowerCase();
      const host = q('.circ-cats');
      host.textContent = '';
      for (const c of CATEGORIES) {
        const defs = c.defs.filter((d) => !f || `${d.name} ${d.desc} ${c.name} ${d.type}`.toLowerCase().includes(f));
        if (!defs.length) continue;
        const det = document.createElement('details');
        det.open = true;
        det.innerHTML = `<summary>${c.icon} ${esc(c.name)} <small>${defs.length}</small></summary>`;
        const grid = document.createElement('div');
        grid.className = 'circ-grid';
        for (const d of defs) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'circ-item';
          b.draggable = true;
          b.title = `${d.name}: ${d.desc}`;
          b.innerHTML = `${thumb(d)}<span>${esc(d.name)}</span>`;
          b.addEventListener('click', () => addPart(d.type));
          b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-cc-part', d.type); e.dataTransfer.effectAllowed = 'copy'; });
          grid.append(b);
        }
        det.append(grid);
        host.append(det);
      }
      if (!host.children.length) host.innerHTML = '<p class="muted circ-none">No parts match.</p>';
    }
    q('.circ-search').addEventListener('input', (e) => renderPalette(e.target.value));
    renderPalette();

    stage.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-cc-part')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    stage.addEventListener('drop', (e) => {
      const type = e.dataTransfer.getData('text/x-cc-part');
      if (!DEFS[type]) return;
      e.preventDefault();
      addPart(type, toWorld(e.clientX, e.clientY));
    });

    // ----- view -----
    function applyView() {
      const t = `translate(${view.tx} ${view.ty}) scale(${view.s})`;
      world.setAttribute('transform', t);
      pattern.setAttribute('patternTransform', t);
    }
    function toWorld(cx, cy) {
      const r = svg.getBoundingClientRect();
      return [(cx - r.left - view.tx) / view.s, (cy - r.top - view.ty) / view.s];
    }
    function fit() {
      const r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      if (!state.parts.length) { view = { tx: r.width / 2, ty: r.height / 2, s: 1.4 }; applyView(); return true; }
      const boxes = state.parts.map(partBox);
      const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1]));
      const x1 = Math.max(...boxes.map((b) => b[2])), y1 = Math.max(...boxes.map((b) => b[3]));
      const s = Math.max(0.25, Math.min(3, Math.min((r.width - 40) / (x1 - x0 || 1), (r.height - 40) / (y1 - y0 || 1))));
      view = { s, tx: r.width / 2 - ((x0 + x1) / 2) * s, ty: r.height / 2 - ((y0 + y1) / 2) * s };
      applyView();
      return true;
    }
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const s = Math.max(0.25, Math.min(4, view.s * Math.exp(-e.deltaY * 0.0015)));
      view.tx = mx - ((mx - view.tx) * s) / view.s;
      view.ty = my - ((my - view.ty) * s) / view.s;
      view.s = s;
      applyView();
    }, { passive: false });

    // ----- rendering -----
    function render() {
      nets = computeNets(state);
      const ordered = [...state.parts].sort((a, b) => (DEFS[b.type]?.isBoard ? 1 : 0) - (DEFS[a.type]?.isBoard ? 1 : 0));
      gParts.innerHTML = ordered.map((p) => {
        const def = DEFS[p.type];
        if (!def) return '';
        const [x0, y0, x1, y1] = def.box;
        const selected = sel?.kind === 'part' && sel.id === p.id;
        return `<g class="cpart${selected ? ' sel' : ''}" data-part="${esc(p.id)}" transform="translate(${p.x} ${p.y}) rotate(${p.rot || 0})">`
          + (selected ? `<rect class="csel" x="${x0 - 4}" y="${y0 - 4}" width="${x1 - x0 + 8}" height="${y1 - y0 + 8}" rx="6"/>` : '')
          + partMarkup(def, { ...defaultProps(def), ...p.props }, true) + '</g>';
      }).join('');
      renderWires();
      renderInfo();
      q('.circ-count').textContent = state.parts.length ? `${state.parts.length} part${state.parts.length > 1 ? 's' : ''} · ${state.wires.length} wire${state.wires.length === 1 ? '' : 's'}` : '';
    }
    function renderWires() {
      const byId = Object.fromEntries(state.parts.map((p) => [p.id, p]));
      gWires.innerHTML = state.wires.map((w) => {
        const a = byId[w.a.split('.')[0]], b = byId[w.b.split('.')[0]];
        const pa = a && pinWorld(a, w.a.slice(w.a.indexOf('.') + 1)), pb = b && pinWorld(b, w.b.slice(w.b.indexOf('.') + 1));
        if (!pa || !pb) return '';
        const col = WIRE_COLORS[w.color] || w.color || WIRE_COLORS.red;
        const selected = sel?.kind === 'wire' && sel.id === w.id;
        const d = `M${pa[0]} ${pa[1]} L${pb[0]} ${pb[1]}`;
        return `<g class="cwire${selected ? ' sel' : ''}" data-wire="${esc(w.id)}"><path class="cwire-hit" d="${d}"/>`
          + (selected ? `<path d="${d}" stroke="#6c8cff" stroke-width="6" stroke-linecap="round" fill="none" opacity=".6"/>` : '')
          + `<path d="${d}" stroke="${col}" stroke-width="2.6" stroke-linecap="round" fill="none"/>`
          + C(pa[0], pa[1], 2.4, col, { stroke: 'rgba(0,0,0,.4)', sw: 0.6 }) + C(pb[0], pb[1], 2.4, col, { stroke: 'rgba(0,0,0,.4)', sw: 0.6 }) + '</g>';
      }).join('');
    }
    function partLabel(key) {
      const [id, ...rest] = key.split('.');
      const pin = rest.join('.');
      const part = state.parts.find((p) => p.id === id);
      return `${DEFS[part?.type]?.name || id} ${pin}`;
    }
    function renderSimInfo() {
      const p = simPart && state.parts.find((x) => x.id === simPart);
      const c = p && sim.controls(p.id);
      if (!p || !c || (!c.controls.length && !c.interact && !c.actions)) {
        info.innerHTML = '<b>▶ Simulation running</b><span>Click buttons and switches to use them. Click a sensor or knob to change what it senses. Hover a pin to see its voltage. Changing the circuit or the code stops the simulation.</span>';
        return;
      }
      const def = DEFS[p.type];
      const checks = c.controls.filter((k) => k.type === 'check').map((k) => `<label><input type="checkbox" data-chk="${k.k}"${c.inp[k.k] ? ' checked' : ''}> ${esc(k.label)}</label>`).join('');
      const acts = (c.actions || []).map((a, i) => (a.input ? `<span class="circ-act"><input type="text" data-ai="${i}" placeholder="${esc(a.input)}"> <button class="btn small" type="button" data-act="${i}">${esc(a.label)}</button></span>` : `<button class="btn small" type="button" data-act="${i}">${esc(a.label)}</button>`)).join('');
      const sliders = c.controls.filter((k) => k.type !== 'check').map((k) => `<label>${esc(k.label)} <input type="range" min="${k.min}" max="${k.max}" step="${k.step || 1}" value="${c.inp[k.k]}" data-k="${k.k}"> <output>${c.inp[k.k]}${esc(k.unit || '')}</output></label>`).join('');
      const how = c.interact ? (c.interact.hold ? 'Press and hold it with the mouse.' : `Click it to switch (${esc(c.interact.label)}).`) : '';
      info.innerHTML = `<b>${esc(def.name)} <small class="muted">${esc(p.id)}</small></b>${how ? `<span>${how}</span>` : ''}${sliders || checks ? `<div class="circ-props circ-sliders">${sliders}${checks}</div>` : ''}${acts ? `<div class="circ-props">${acts}</div>` : ''}${!how && !sliders && !checks && !acts ? '<span class="muted">Nothing to change on this part while it runs.</span>' : ''}`;
      info.querySelectorAll('[data-chk]').forEach((el) => el.addEventListener('change', () => sim?.setInput(p.id, el.dataset.chk, el.checked)));
      info.querySelectorAll('[data-act]').forEach((el) => el.addEventListener('click', () => {
        const i = Number(el.dataset.act), box = info.querySelector(`[data-ai="${i}"]`);
        sim?.runAction(p.id, i, box ? box.value : '');
        if (box) box.value = '';
      }));
      info.querySelectorAll('input[type=range]').forEach((r) => r.addEventListener('input', () => {
        const k = c.controls.find((x) => x.k === r.dataset.k);
        sim?.setInput(p.id, r.dataset.k, Number(r.value));
        r.nextElementSibling.textContent = `${r.value}${k?.unit || ''}`;
      }));
    }
    function renderInfo() {
      if (sim && !wiring) { renderSimInfo(); return; }
      if (wiring) { info.innerHTML = `<b>Connecting from ${esc(partLabel(wiring.from))}</b><span>Click another pin to finish the wire. Esc cancels.</span>`; return; }
      if (sel?.kind === 'part') {
        const p = state.parts.find((x) => x.id === sel.id);
        const def = p && DEFS[p.type];
        if (def) {
          const props = { ...defaultProps(def), ...p.props };
          const propHtml = Object.entries(def.props || {}).map(([k, v]) => `<label>${esc(v.label)} <select class="btn small" data-prop="${k}">${v.options.map((o) => `<option${o === props[k] ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`).join('');
          const pinList = def.isBoard ? '' : `<span class="circ-pins">Pins: ${def.pins.map((x) => esc(x[0])).join(', ')}</span>`;
          info.innerHTML = `<b>${esc(def.name)} <small class="muted">${esc(p.id)}</small></b><span>${esc(def.desc)}</span>${propHtml ? `<div class="circ-props">${propHtml}</div>` : ''}${pinList}`;
          info.querySelectorAll('[data-prop]').forEach((s) => s.addEventListener('change', () => commit(() => { p.props = { ...p.props, [s.dataset.prop]: s.value }; })));
          return;
        }
      }
      if (sel?.kind === 'wire') {
        const w = state.wires.find((x) => x.id === sel.id);
        if (w) {
          info.innerHTML = `<b>Wire</b><span>${esc(partLabel(w.a))} → ${esc(partLabel(w.b))}</span><div class="circ-props"><label>Colour <select class="btn small" data-wcolor>${Object.keys(WIRE_COLORS).map((c) => `<option${c === w.color ? ' selected' : ''}>${c}</option>`).join('')}</select></label></div>`;
          info.querySelector('[data-wcolor]').addEventListener('change', (e) => commit(() => { w.color = e.target.value; }));
          return;
        }
      }
      info.innerHTML = state.parts.length
        ? '<span>Drag parts to move them (they snap into breadboard holes). Click a pin, then another pin, to add a wire. Hover a pin to see what it\'s connected to. Scroll to zoom, drag the background to pan.</span>'
        : '<b>Build a circuit</b><span>Click a part on the left (or drag it here) to add it. Try a breadboard, an Arduino Uno, an LED and a resistor.</span>';
    }

    // ----- changes -----
    function snapshotJson() { return JSON.stringify(state); }
    function commit(fn) {
      if (sim) stopSim('■ Simulation stopped: the circuit changed.');
      history.push(snapshotJson());
      if (history.length > 80) history.shift();
      fn();
      render();
      onChange?.();
    }
    function undo() {
      const prev = history.pop();
      if (!prev) { CC.toast?.('Nothing to undo'); return; }
      if (sim) stopSim('■ Simulation stopped: the circuit changed.');
      state = JSON.parse(prev);
      sel = null; wiring = null; gTemp.textContent = '';
      render();
      onChange?.();
    }
    function nextId(type) {
      const base = type.replace(/[^a-z0-9]/gi, '').toLowerCase();
      let n = 1;
      while (state.parts.some((p) => p.id === `${base}${n}`)) n++;
      return `${base}${n}`;
    }
    const snap = (v) => Math.round(v / 10) * 10;
    function addPart(type, at) {
      const def = DEFS[type];
      if (!def) return null;
      let x, y;
      const [x0, y0, x1, y1] = def.box;
      if (at) { x = snap(at[0] - (x0 + x1) / 2); y = snap(at[1] - (y0 + y1) / 2); }
      else {
        const r = svg.getBoundingClientRect();
        const [cx, cy] = toWorld(r.left + r.width / 2, r.top + r.height / 2);
        x = snap(cx - (x0 + x1) / 2); y = snap(cy - (y0 + y1) / 2);
        while (state.parts.some((p) => p.x === x && p.y === y)) { x += 20; y += 20; }
      }
      const part = { id: nextId(type), type, x, y, rot: 0, props: defaultProps(def) };
      commit(() => { state.parts.push(part); sel = { kind: 'part', id: part.id }; });
      svg.focus({ preventScroll: true });
      return part;
    }
    function removeSelected() {
      if (!sel) return;
      const s = sel;
      commit(() => {
        if (s.kind === 'part') {
          state.parts = state.parts.filter((p) => p.id !== s.id);
          state.wires = state.wires.filter((w) => !w.a.startsWith(`${s.id}.`) && !w.b.startsWith(`${s.id}.`));
        } else state.wires = state.wires.filter((w) => w.id !== s.id);
        sel = null;
      });
    }
    function rotateSelected() {
      const p = sel?.kind === 'part' && state.parts.find((x) => x.id === sel.id);
      if (p) commit(() => { p.rot = ((p.rot || 0) + 90) % 360; });
    }
    // Every pin takes one wire only. To branch off, use another pin or a breadboard strip.
    const wireOn = (pin) => state.wires.find((w) => w.a === pin || w.b === pin);
    const pinLabel = (key) => { const [id, ...r] = key.split('.'); const p = state.parts.find((x) => x.id === id); return p ? `${DEFS[p.type].name} ${r.join('.')}` : key; };
    function addWire(a, b, color = wireColor) {
      if (a === b || state.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return null;
      const taken = [a, b].find(wireOn);
      if (taken) {
        const msg = `${pinLabel(taken)} already has a wire. A pin takes only one wire: use another pin, or a breadboard row.`;
        if (CC.toast) CC.toast(msg); else renderInfo();
        return null;
      }
      let n = 1;
      while (state.wires.some((w) => w.id === `w${n}`)) n++;
      const wire = { id: `w${n}`, a, b, color };
      commit(() => { state.wires.push(wire); sel = { kind: 'wire', id: wire.id }; });
      return wire;
    }

    // ----- pointer interaction -----
    const pinKeyOf = (el) => { const pin = el?.closest?.('[data-pin]'); const part = pin?.closest('[data-part]'); return pin && part ? `${part.dataset.part}.${pin.dataset.pin}` : null; };
    // The pin under the pointer, even when a wire end or another part is drawn over it.
    const pinAt = (cx, cy) => { for (const el of document.elementsFromPoint(cx, cy)) { if (!svg.contains(el)) break; const k = pinKeyOf(el); if (k) return k; } return null; };
    function drawTemp(to) {
      const [id, ...rest] = wiring.from.split('.');
      const part = state.parts.find((p) => p.id === id);
      const a = part && pinWorld(part, rest.join('.'));
      if (!a) return;
      gTemp.innerHTML = `<path d="M${a[0]} ${a[1]} L${to[0]} ${to[1]}" stroke="${WIRE_COLORS[wireColor]}" stroke-width="2.6" stroke-dasharray="5 4" stroke-linecap="round" fill="none"/>`;
    }
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      svg.focus({ preventScroll: true });
      const key = pinAt(e.clientX, e.clientY);
      const pt = toWorld(e.clientX, e.clientY);
      if (key) {
        e.preventDefault();
        if (wiring) { const from = wiring.from; wiring = null; gTemp.textContent = ''; addWire(from, key); return; }
        wiring = { from: key };
        gesture = { kind: 'wire', moved: false, sx: e.clientX, sy: e.clientY };
        sel = null; render(); drawTemp(pt);
        return;
      }
      const wireEl = e.target.closest('[data-wire]');
      if (wireEl && !wiring) { if (!sim) { sel = { kind: 'wire', id: wireEl.dataset.wire }; render(); } return; }
      const partEl = e.target.closest('[data-part]');
      if (sim && partEl && !wiring) {
        const p = state.parts.find((x) => x.id === partEl.dataset.part);
        const [lx, ly] = rotPt(pt[0] - p.x, pt[1] - p.y, (360 - (p.rot || 0)) % 360);
        simPart = p.id;
        if (sim.press(p.id, lx, ly)) { e.preventDefault(); pressed = p.id; render(); return; }
      }
      if (partEl && !wiring) {
        const p = state.parts.find((x) => x.id === partEl.dataset.part);
        if (!sim) sel = { kind: 'part', id: p.id };
        gesture = { kind: 'drag', part: p, ox: p.x, oy: p.y, start: pt, moved: false, before: snapshotJson() };
        render();
        return;
      }
      if (wiring) { wiring = null; gTemp.textContent = ''; renderInfo(); }
      if (sel) { sel = null; render(); }
      gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty };
    });
    window.addEventListener('pointermove', (e) => {
      if (wiring) drawTemp(toWorld(e.clientX, e.clientY));
      if (!gesture) return;
      if (gesture.kind === 'pan') {
        view.tx = gesture.tx + e.clientX - gesture.sx;
        view.ty = gesture.ty + e.clientY - gesture.sy;
        applyView();
      } else if (gesture.kind === 'drag') {
        const [x, y] = toWorld(e.clientX, e.clientY);
        const nx = snap(gesture.ox + x - gesture.start[0]), ny = snap(gesture.oy + y - gesture.start[1]);
        if (nx !== gesture.part.x || ny !== gesture.part.y) {
          if (sim) stopSim('■ Simulation stopped: the circuit changed.');
          gesture.moved = true;
          gesture.part.x = nx; gesture.part.y = ny;
          gParts.querySelector(`[data-part="${CSS.escape(gesture.part.id)}"]`)?.setAttribute('transform', `translate(${nx} ${ny}) rotate(${gesture.part.rot || 0})`);
          renderWires();
        }
      } else if (gesture.kind === 'wire' && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 4) gesture.moved = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (pressed) { sim?.release(pressed); pressed = null; }
      const g = gesture;
      gesture = null;
      if (!g) return;
      if (g.kind === 'drag' && g.moved) {
        history.push(g.before);
        if (history.length > 80) history.shift();
        render();
        onChange?.();
      } else if (g.kind === 'wire' && g.moved && wiring) {
        // Dragged from one pin and let go on another: finish the wire. Let go elsewhere: cancel.
        const key = pinAt(e.clientX, e.clientY);
        const from = wiring.from;
        wiring = null; gTemp.textContent = '';
        if (key && key !== from) addWire(from, key); else renderInfo();
      }
    });

    // Hover a pin: show its name and everything it is connected to.
    svg.addEventListener('pointerover', (e) => {
      const key = pinKeyOf(e.target);
      if (!key) return;
      const net = (nets.get(key) || [key]).filter((k) => k !== key);
      const linked = net.filter((k) => !isBoardPin(state, k));
      const [id, ...rest] = key.split('.');
      const part = state.parts.find((p) => p.id === id);
      const pdef = DEFS[part?.type]?.pinMap[rest.join('.')];
      tip.innerHTML = `<b>${esc(partLabel(key))}</b>${pdef?.[3] ? ` <span class="muted">(${esc(pdef[3])})</span>` : ''}<br>${linked.length ? `Connected to: ${linked.slice(0, 8).map((k) => esc(partLabel(k))).join(', ')}${linked.length > 8 ? '…' : ''}` : '<span class="muted">Not connected to another part</span>'}${sim ? `<br>⚡ <b>${sim.voltage(key).toFixed(2)} V</b>` : ''}`;
      tip.hidden = false;
      const r = stage.getBoundingClientRect();
      tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - 240)}px`;
      tip.style.top = `${e.clientY - r.top + 14}px`;
      gHl.innerHTML = [key, ...net].map((k) => {
        const [pid, ...pr] = k.split('.');
        const pp = state.parts.find((p) => p.id === pid);
        const at = pp && pinWorld(pp, pr.join('.'));
        return at ? C(at[0], at[1], 4, 'none', { stroke: '#3ecf8e', sw: 1.6 }) : '';
      }).join('');
    });
    svg.addEventListener('pointerout', (e) => { if (pinKeyOf(e.target)) { tip.hidden = true; gHl.textContent = ''; } });

    svg.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
      else if (e.key === 'r' || e.key === 'R') rotateSelected();
      else if (e.key === 'Escape') { wiring = null; gTemp.textContent = ''; sel = null; render(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    });

    simBtn.addEventListener('click', () => (sim ? onStop?.() : onRun?.()));
    root.querySelector('[data-c="rotate"]').addEventListener('click', rotateSelected);
    root.querySelector('[data-c="delete"]').addEventListener('click', removeSelected);
    root.querySelector('[data-c="undo"]').addEventListener('click', undo);
    root.querySelector('[data-c="fit"]').addEventListener('click', fit);
    root.querySelector('[data-c="color"]').addEventListener('change', (e) => {
      wireColor = e.target.value;
      const w = sel?.kind === 'wire' && state.wires.find((x) => x.id === sel.id);
      if (w) commit(() => { w.color = wireColor; });
    });
    root.querySelector('[data-c="clear"]').addEventListener('click', async () => {
      if (!state.parts.length) return;
      if (!(await CC.dialog.confirm('Clear the circuit?', 'This removes every part and wire. You can undo it.', { okText: 'Clear', danger: true }))) return;
      commit(() => { state.parts = []; state.wires = []; sel = null; });
    });

    // ----- public API -----
    function clean(data) {
      const parts = (Array.isArray(data?.parts) ? data.parts : []).filter((p) => p && DEFS[p.type] && typeof p.id === 'string')
        .map((p) => ({ id: p.id, type: p.type, x: snap(+p.x || 0), y: snap(+p.y || 0), rot: [0, 90, 180, 270].includes(+p.rot) ? +p.rot : 0, props: { ...defaultProps(DEFS[p.type]), ...(p.props || {}) } }));
      const ids = new Set(parts.map((p) => p.id));
      const okKey = (k) => typeof k === 'string' && ids.has(k.split('.')[0]) && DEFS[parts.find((p) => p.id === k.split('.')[0]).type].pinMap[k.slice(k.indexOf('.') + 1)];
      const wires = (Array.isArray(data?.wires) ? data.wires : []).filter((w) => w && okKey(w.a) && okKey(w.b))
        .map((w, i) => ({ id: typeof w.id === 'string' ? w.id : `w${i + 1}`, a: w.a, b: w.b, color: WIRE_COLORS[w.color] ? w.color : 'red' }));
      return { parts, wires };
    }
    // ----- simulation -----
    function simLoop() {
      if (!sim) return;
      sim.frame();
      gSim.innerHTML = sim.overlay();
      for (const [id, dom] of sim.dom()) {
        for (const [name, tr] of Object.entries(dom)) gParts.querySelector(`[data-part="${CSS.escape(id)}"] [data-sim="${name}"]`)?.setAttribute('transform', tr || '');
      }
      const w = [...new Set(sim.warnings)].slice(0, 4);
      const key = w.join('|');
      if (key !== lastWarn) { lastWarn = key; warnBox.hidden = !w.length; warnBox.innerHTML = w.map((m) => `<div>⚠️ ${esc(m)}</div>`).join(''); }
      simFrame = requestAnimationFrame(simLoop);
    }
    function startSim(code, { onSerial, onError, boardId, lang } = {}) {
      stopSim(null);
      sim = CC.circuitSim.start({ state: JSON.parse(snapshotJson()), code: code || '', boardId, lang, onSerial: onSerial || (() => {}), onError: onError || (() => {}) });
      wiring = null; gTemp.textContent = ''; sel = null; simPart = null; // nothing is selected while it runs
      stage.classList.add('simulating');
      simBtn.textContent = '■ Stop simulation';
      simBtn.classList.replace('primary', 'danger');
      lastWarn = '';
      render();
      simLoop();
      return sim.target;
    }
    function stopSim(reason) {
      if (!sim) return;
      sim.stop();
      sim = null;
      pressed = null;
      cancelAnimationFrame(simFrame);
      gSim.textContent = '';
      warnBox.hidden = true;
      stage.classList.remove('simulating');
      simBtn.textContent = '▶ Start simulation';
      simBtn.classList.replace('danger', 'primary');
      render();
      onSimEnd?.(reason);
    }

    function set(data) {
      if (sim) stopSim(null);
      state = clean(data);
      sel = null; wiring = null; history = []; gTemp.textContent = '';
      render();
      fitted = fit();
    }
    function get() { return JSON.parse(snapshotJson()); }

    // What the AI sees: parts, wires, and which part pins end up joined.
    function summary() {
      const n = computeNets(state);
      const seen = new Set();
      const connections = [];
      for (const [k, g] of n) {
        if (seen.has(g)) continue;
        seen.add(g);
        const real = g.filter((x) => !isBoardPin(state, x));
        if (real.length > 1) connections.push(real.sort());
        void k;
      }
      return {
        parts: state.parts.map((p) => ({ id: p.id, type: p.type, name: DEFS[p.type].name, x: p.x, y: p.y, rotation: p.rot, ...(Object.keys(p.props || {}).length ? { props: p.props } : {}) })),
        wires: state.wires.map((w) => ({ from: w.a, to: w.b, color: w.color })),
        connected_groups: connections,
      };
    }
    // Replace the circuit with one described by the AI. Wires name pins as "partId.pin".
    function build(spec) {
      const problems = [];
      const parts = [];
      for (const [i, p] of (spec?.parts || []).entries()) {
        if (!DEFS[p.type]) { problems.push(`part ${i}: unknown type "${p.type}"`); continue; }
        const id = String(p.id || nextId(p.type)).replace(/[^\w-]/g, '');
        if (parts.some((x) => x.id === id)) { problems.push(`duplicate part id "${id}"`); continue; }
        const props = {};
        for (const [k, v] of Object.entries(p.props || {})) {
          const opt = DEFS[p.type].props?.[k];
          if (opt && opt.options.includes(String(v))) props[k] = String(v); else problems.push(`${id}: "${k}" must be one of ${opt ? opt.options.join(', ') : '(no options)'}`);
        }
        parts.push({ id, type: p.type, x: +p.x || 0, y: +p.y || 0, rot: +p.rotation || 0, props });
      }
      const wires = [];
      for (const [i, w] of (spec?.wires || []).entries()) {
        const bad = [w.from, w.to].filter((k) => { const part = parts.find((p) => p.id === String(k).split('.')[0]); return !part || !DEFS[part.type].pinMap[String(k).slice(String(k).indexOf('.') + 1)]; });
        if (bad.length) { problems.push(`wire ${i}: unknown pin ${bad.map((b) => `"${b}"`).join(' and ')}`); continue; }
        const dup = [w.from, w.to].find((k) => wires.some((x) => x.a === k || x.b === k));
        if (dup) { problems.push(`wire ${i}: pin "${dup}" already has a wire (one wire per pin; use another pin of the same kind, e.g. a second GND pin, or a breadboard rail/row)`); continue; }
        wires.push({ id: `w${i + 1}`, a: w.from, b: w.to, color: w.color });
      }
      if (problems.length) throw new Error(`Circuit not changed. Fix these and try again: ${problems.slice(0, 12).join('; ')}`);
      commit(() => { state = clean({ parts, wires }); sel = null; });
      fit();
      return { ok: true, ...summary() };
    }
    function refresh() {
      if (!fitted) fitted = fit();
    }
    window.addEventListener('resize', () => { if (!fitted) fitted = fit(); });

    applyView();
    render();
    return {
      get, set, summary, build, refresh, fit, addPart, addWire, startSim, stopSim,
      simRunning: () => !!sim, simAction: (id, i, v) => sim?.runAction(id, i, v), simInput: (id, k, v) => sim?.setInput(id, k, v), simReport: () => sim?.report() || null, serialSend: (t) => sim?.serialSend(t),
      boards: () => state.parts.filter((p) => CC.circuitSim.isProgrammable(p.type)).map((p) => p.id),
    };
  }

  // Short catalogue text for the AI: type, name and pin names of every part.
  function catalogText() {
    return CATEGORIES.map((c) => `${c.name}:\n${c.defs.map((d) => {
      const props = d.props ? ` props: ${Object.entries(d.props).map(([k, v]) => `${k}=${v.options.join('|')}`).join('; ')}` : '';
      const pins = d.isBoard ? 'holes a1–j' + (d.pins.length > 300 ? '30, rails T+1–T+30, T-1–T-30, B+1–B+30, B-1–B-30' : '17 (no rails)') : d.pins.map((p) => p[0]).join(',');
      return `- ${d.type}: ${d.name}. pins: ${pins}${props}`;
    }).join('\n')}`).join('\n');
  }

  CC.circuit = { create, DEFS, CATEGORIES, catalogText, WIRE_COLORS, computeNets, draw: { T, R, C, L, P, pinLabels, LEAD, EDGE, esc, range, row, LED_COLORS, bands, ohms } };
})();
