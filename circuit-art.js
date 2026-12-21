/* Realistic looks for the circuit parts: shaded plastic, metal, glass and printed circuit boards.
 * circuit.js defines every part with simple shapes; this file replaces how they are drawn
 * (never where their pins are) and adds the shared gradients they use.
 */
(() => {
  'use strict';
  const CC = window.CC;
  const { DEFS } = CC.circuit;
  const { T, R, C, L, P, pinLabels, LEAD, esc, range, LED_COLORS, bands } = CC.circuit.draw;

  // ---------- colour helpers ----------
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const toHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const shade = (hex, f) => toHex(rgb(hex).map((v) => (f >= 0 ? v + (255 - v) * f : v * (1 + f))));

  // ---------- shared gradients (drawn once in a hidden SVG so every part can use them) ----------
  const svgNS = 'http://www.w3.org/2000/svg';
  const defsSvg = document.createElementNS(svgNS, 'svg');
  defsSvg.setAttribute('width', '0'); defsSvg.setAttribute('height', '0');
  defsSvg.setAttribute('aria-hidden', 'true');
  defsSvg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  const defs = document.createElementNS(svgNS, 'defs');
  defsSvg.append(defs);
  const lin = (id, stops, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const rad = (id, stops, cx = 0.38, cy = 0.3, r = 0.8) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</radialGradient>`;
  let html = [
    lin('gMetal', [[0, '#f6f7f9'], [0.45, '#aab0b9'], [0.7, '#e4e7eb'], [1, '#868c96']], 1, 1),
    lin('gMetalH', [[0, '#7d838d'], [0.3, '#f2f4f6'], [0.62, '#b7bcc4'], [1, '#6a707a']], 1, 0),
    lin('gMetalV', [[0, '#f3f5f7'], [0.5, '#b0b6be'], [1, '#757b85']]),
    lin('gBlk', [[0, '#55555c'], [0.5, '#222226'], [1, '#0f0f11']]),
    lin('gChip', [[0, '#42424a'], [0.4, '#1c1c20'], [1, '#09090b']], 1, 1),
    lin('gGold', [[0, '#fbe6a2'], [0.5, '#c79b2e'], [1, '#f3d783']], 1, 1),
    lin('gBeige', [[0, '#f6e4bd'], [0.55, '#d5ad6a'], [1, '#b2853f']]),
    lin('gWhite', [[0, '#ffffff'], [1, '#d3d8df']]),
    lin('gBb', [[0, '#fbfaf5'], [1, '#e2e0d5']]),
    lin('gSilkGlass', [[0, 'rgba(255,255,255,.65)'], [1, 'rgba(255,255,255,0)']]),
    rad('gCeramic', [[0, '#ffd986'], [0.6, '#e8a02a'], [1, '#a9690f']]),
    rad('gKnob', [[0, '#f4f5f7'], [0.6, '#b9bec6'], [1, '#757b85']], 0.4, 0.35, 0.8),
    rad('gDome', [[0, '#fff'], [0.4, '#d5dae0'], [1, '#6b717b']], 0.4, 0.35, 0.75),
    lin('gCan', [[0, '#17376f'], [0.25, '#3a6fcc'], [0.55, '#244a97'], [1, '#102a58']], 1, 0),
    lin('gCanTop', [[0, '#e9ecf0'], [1, '#9aa1ab']]),
    lin('gLens', [[0, '#6c7078'], [0.5, '#c9ccd2'], [1, '#6c7078']], 1, 1),
    lin('gBat9', [[0, '#34406a'], [0.5, '#1c2542'], [1, '#10172e']], 1, 0),
    lin('gBatAA', [[0, '#7fb2ff'], [0.35, '#3d7fe0'], [1, '#1e4aa0']]),
    lin('gCoin', [[0, '#eef0f3'], [0.5, '#b7bcc4'], [1, '#e6e8ec']], 1, 1),
    lin('gYellow', [[0, '#ffe36a'], [1, '#d9a800']]),
    lin('gLcdGreen', [[0, '#9ccb4f'], [1, '#7aa83a']]),
    lin('gLcdBlue', [[0, '#7cc3ff'], [1, '#4e9ae6']]),
  ].join('');
  for (const [name, hex] of Object.entries(LED_COLORS)) html += rad(`gl-${name}`, [[0, shade(hex, 0.7)], [0.45, hex], [1, shade(hex, -0.5)]], 0.4, 0.3, 0.85);
  defs.innerHTML = html;
  document.body.append(defsSvg);
  const dyn = new Set();
  // A printed circuit board colour: lighter at the top, darker at the bottom.
  function pcb(hex) {
    const id = `pg${hex.slice(1)}`;
    if (!dyn.has(id)) { dyn.add(id); defs.insertAdjacentHTML('beforeend', lin(id, [[0, shade(hex, 0.16)], [1, shade(hex, -0.22)]])); }
    return `url(#${id})`;
  }

  // ---------- small drawing helpers ----------
  const lead = (x1, y1, x2, y2, w = 1.8) => L(x1, y1, x2, y2, '#6d727b', w + 0.9) + L(x1, y1, x2, y2, '#dfe2e7', w) + L(x1 - 0.3, y1, x2 - 0.3, y2, '#fff', 0.5);
  const rim = (inner) => inner;
  const hole = (x, y, r = 2.6) => C(x, y, r + 1, 'url(#gGold)') + C(x, y, r, '#0c0c0e');
  const silk = (x, y, s, o = {}) => T(x, y, s, { size: o.size || 6, fill: o.fill || 'rgba(255,255,255,.88)', weight: o.weight || 500, anchor: o.anchor || 'middle' });
  const specular = (x, y, w, h, rx = 2) => R(x, y, w, h, 'url(#gSilkGlass)', { rx });
  const legsRow = (x0, x1, y, step, len, dir) => { let s = ''; for (let x = x0; x <= x1; x += step) s += R(x - 1.1, dir < 0 ? y - len : y, 2.2, len, 'url(#gMetalH)', { rx: 0.5 }); return s; };

  // Black plastic strips behind rows of header pins.
  function strips(pins) {
    const rows = new Map();
    for (const [, x, y] of pins) { if (!rows.has(y)) rows.set(y, []); rows.get(y).push(x); }
    let s = '';
    for (const [y, xs] of rows) {
      xs.sort((a, b) => a - b);
      let a = xs[0], prev = xs[0];
      const flush = (end) => { s += R(a - 5.5, y - 5.5, end - a + 11, 11, 'url(#gBlk)', { rx: 1.2 }) + R(a - 5.5, y - 5.5, end - a + 11, 3, 'rgba(255,255,255,.12)', { rx: 1 }); };
      for (let i = 1; i < xs.length; i++) { if (xs[i] - prev > 10) { flush(prev); a = xs[i]; } prev = xs[i]; }
      flush(prev);
    }
    return s;
  }
  const smdLed = (x, y, col) => R(x - 3, y - 2, 6, 4, shade(col, -0.2), { rx: 0.8 }) + R(x - 2, y - 1.2, 4, 2.4, col, { rx: 0.5 });
  const smd = (x, y, w = 5, h = 3) => R(x, y, w, h, '#2b2b2b', { rx: 0.5 }) + R(x, y, 1.1, h, '#c8ccd2', { rx: 0 }) + R(x + w - 1.1, y, 1.1, h, '#c8ccd2', { rx: 0 });
  const dipChip = (x, y, w, h, label, legs = 14) => {
    const gap = (h - 2) / legs;
    let s = '';
    for (let i = 0; i < legs; i++) s += R(x - 3, y + 1.4 + i * gap, 3.4, 1.8, 'url(#gMetalH)', { rx: 0.4 }) + R(x + w - 0.4, y + 1.4 + i * gap, 3.4, 1.8, 'url(#gMetalH)', { rx: 0.4 });
    return s + R(x, y, w, h, 'url(#gChip)', { rx: 1.5 }) + `<path d="M${x + w / 2 - 3} ${y} a3 3 0 0 0 6 0" fill="#000" opacity=".6"/>` + C(x + 4, y + h - 4, 1.2, '#222') + R(x, y, w, 2, 'rgba(255,255,255,.1)', { rx: 1 }) + (label ? T(x + w / 2, y + h / 2 + 2.5, label, { size: 5.5, fill: '#c3c6cc', weight: 400 }) : '');
  };
  const crystal = (x, y) => R(x, y, 16, 7, 'url(#gMetalV)', { rx: 3.5, stroke: '#7d838c', sw: 0.5 }) + specular(x + 2, y + 1, 12, 2.5, 1.2);
  const button = (x, y) => R(x, y, 14, 14, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.5 }) + C(x + 7, y + 7, 4.6, '#c0392b') + C(x + 6, y + 6, 1.6, 'rgba(255,255,255,.55)');
  const usbB = (x, y) => R(x, y, 44, 42, 'url(#gMetal)', { rx: 2, stroke: '#6a707a', sw: 0.8 }) + R(x + 6, y + 6, 32, 30, '#18181b', { rx: 1.5 }) + R(x + 10, y + 12, 24, 18, '#2b2b30', { rx: 1 }) + R(x + 2, y + 2, 40, 5, 'rgba(255,255,255,.4)', { rx: 2 });
  const microUsb = (x, y, vertical = true) => (vertical ? R(x, y, 14, 22, 'url(#gMetal)', { rx: 2, stroke: '#6a707a', sw: 0.7 }) + R(x + 2.5, y + 5, 9, 12, '#18181b', { rx: 1 }) : R(x, y, 22, 14, 'url(#gMetal)', { rx: 2, stroke: '#6a707a', sw: 0.7 }) + R(x + 5, y + 2.5, 12, 9, '#18181b', { rx: 1 }));
  const dcJack = (x, y) => R(x, y, 40, 42, 'url(#gBlk)', { rx: 3, stroke: '#000', sw: 0.8 }) + C(x + 14, y + 21, 9, '#0a0a0b') + C(x + 14, y + 21, 3, '#8a8f98') + R(x + 2, y + 2, 36, 5, 'rgba(255,255,255,.12)', { rx: 2 });
  const mount = (x, y) => C(x, y, 4.4, 'url(#gGold)') + C(x, y, 2.7, '#101012');
  const ardLogoRing = (x, y) => `<g fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2.4"><circle cx="${x - 6}" cy="${y}" r="6"/><circle cx="${x + 6}" cy="${y}" r="6"/></g>${T(x - 9, y + 1.2, '−', { size: 6, fill: '#fff' })}${T(x + 6, y + 1.2, '+', { size: 6, fill: '#fff' })}`;

  const set = (type, body) => { if (DEFS[type]) DEFS[type].body = body; };
  const board = (type, color, deco, labels = true) => {
    const d = DEFS[type];
    if (!d) return;
    const [w, h] = [d.pins.reduce((m, p) => Math.max(m, p[1]), 0), d.pins.reduce((m, p) => Math.max(m, p[2]), 0)];
    void w; void h;
    d.body = () => {
      const bw = d.box[2] - (d.usbRightPad || 0), bh = d.box[3];
      return R(0, 0, bw, bh, pcb(color), { rx: 8, stroke: 'rgba(0,0,0,.5)', sw: 1 }) + R(3, 3, bw - 6, bh - 6, 'none', { rx: 6, stroke: 'rgba(255,255,255,.18)', sw: 0.8 })
        + strips(d.pins) + deco(bw, bh) + (labels ? pinLabels(d.pins, bh) : '');
    };
  };

  // ---------- microcontrollers ----------
  board('uno', '#0e8fa3', () =>
    mount(14, 14) + mount(14, 192) + mount(250, 14) + mount(250, 192)
    + usbB(-14, 28) + dcJack(-8, 148)
    + R(100, 40, 66, 34, 'none', { rx: 2, stroke: 'rgba(255,255,255,.35)', sw: 0.8 })
    + ardLogoRing(150, 60) + silk(135, 98, 'UNO', { size: 20, weight: 800, fill: '#fff' }) + silk(200, 86, 'ARDUINO', { size: 8, weight: 700 })
    + silk(215, 40, 'DIGITAL (PWM~)', { size: 5 }) + silk(125, 166, 'POWER', { size: 5 }) + silk(205, 166, 'ANALOG IN', { size: 5 })
    + dipChip(130, 116, 100, 26, 'ATMEGA328P-PU', 14) + crystal(88, 118) + button(60, 22)
    + smdLed(240, 50, '#ffb020') + silk(251, 52, 'L', { size: 5, anchor: 'start' }) + smdLed(240, 62, '#2ecc71') + silk(251, 64, 'ON', { size: 4.5, anchor: 'start' })
    + smd(240, 76) + smd(240, 84) + smd(100, 150, 8, 4) + smd(112, 150, 8, 4) + C(70, 160, 5, 'url(#gCanTop)') + R(45, 104, 28, 10, 'url(#gBlk)', { rx: 1 })
    + R(195, 160, 24, 8, 'url(#gBlk)', { rx: 1 }) + [0, 1, 2, 3, 4, 5].map((i) => C(198 + i * 4, 164, 1, '#c9a227')).join(''));
  board('nano', '#1b66b3', () =>
    mount(8, 8) + mount(172, 72) + microUsb(-12, 24, false).replace(/width="22"/, 'width="26"') + dipChip(78, 28, 26, 24, 'ATmega328', 8)
    + crystal(112, 36) + button(142, 33) + silk(150, 22, 'NANO', { size: 8, weight: 800 }) + smdLed(150, 58, '#ffb020') + smdLed(158, 58, '#2ecc71') + smd(120, 52) + smd(130, 52));
  board('mega', '#0e8fa3', () =>
    mount(14, 14) + mount(14, 192) + mount(380, 14) + mount(380, 192) + usbB(-14, 28) + dcJack(-8, 148)
    + ardLogoRing(150, 60) + silk(110, 130, 'MEGA 2560', { size: 15, weight: 800, fill: '#fff' })
    + R(180, 90, 70, 70, 'url(#gChip)', { rx: 2 }) + legsRow(186, 244, 90, 6, 4, -1) + legsRow(186, 244, 160, 6, 4, 1) + silk(215, 128, 'ATmega2560', { size: 7, fill: '#c3c6cc' })
    + crystal(150, 118) + button(60, 22) + smdLed(250, 50, '#ffb020') + smd(250, 70) + smd(262, 70));
  board('esp32', '#1d1d22', () =>
    mount(8, 8) + mount(8, 102) + R(26, 28, 100, 54, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.8 }) + R(30, 32, 92, 46, 'rgba(0,0,0,.14)', { rx: 1 }) + silk(76, 58, 'ESP-WROOM-32', { size: 8, fill: '#333', weight: 700 }) + silk(76, 68, 'FCC ID', { size: 4.5, fill: '#555' })
    + R(130, 30, 40, 50, 'none', { rx: 2 }) + P('M132 34 h30 v6 h-30 v6 h30 v6 h-30 v6 h30 v6 h-30', 'none', { stroke: '#c79b2e', sw: 2.2 })
    + microUsb(186, 38, false).replace('<rect x="186"', '<rect x="186"') + R(160, 38, 12, 12, 'url(#gMetal)', { rx: 1 }) + button(172, 70).replace('#c0392b', '#2a2a2e') + smdLed(150, 90, '#e74c3c') + smd(140, 70) + smd(140, 76));
  board('pico', '#157a3e', () =>
    mount(8, 8) + mount(202, 8) + mount(8, 82) + mount(202, 82) + microUsb(-8, 34, false) + R(2, 38, 8, 8, 'rgba(0,0,0,0)', { rx: 0 })
    + R(78, 30, 34, 34, 'url(#gChip)', { rx: 2 }) + silk(95, 44, 'RP2040', { size: 6, fill: '#c3c6cc' }) + C(84, 59, 1.2, '#444')
    + R(50, 40, 22, 14, 'url(#gMetal)', { rx: 1 }) + silk(61, 49, 'BOOTSEL', { size: 3.4, fill: '#333' }) + smdLed(130, 34, '#2ecc71') + silk(165, 50, 'Raspberry Pi Pico', { size: 7, weight: 700 }) + smd(122, 55) + smd(132, 55) + R(140, 28, 30, 16, 'url(#gMetal)', { rx: 1 }));
  board('microbit', '#1a1a1e', () =>
    R(70, 28, 70, 70, '#0a0a0c', { rx: 3 }) + range(0, 4, (r) => range(0, 4, (c) => R(76 + c * 12.5, 34 + r * 12.5, 9, 9, '#3a1010', { rx: 1.5 }) + R(78 + c * 12.5, 36 + r * 12.5, 5, 5, '#c0392b', { rx: 1 })).join('')).join('')
    + C(30, 62, 11, 'url(#gMetal)', { stroke: '#666' }) + C(30, 62, 7, '#222') + silk(30, 65, 'A', { size: 8, fill: '#fff' }) + C(170, 62, 11, 'url(#gMetal)', { stroke: '#666' }) + C(170, 62, 7, '#222') + silk(170, 65, 'B', { size: 8, fill: '#fff' })
    + R(88, 104, 24, 20, 'url(#gChip)', { rx: 2 }) + [['0', 20], ['1', 60], ['2', 100], ['3V', 140], ['GND', 180]].map(([t, x]) => R(x - 12, 128, 24, 32, 'url(#gGold)', { rx: 4 }) + C(x, 142, 5, '#222') + silk(x, 124, t, { size: 7 })).join('')
    + silk(100, 18, 'micro:bit', { size: 10, weight: 700 }), false);
  board('rpi', '#1f7a4d', () =>
    mount(10, 10) + mount(68, 220) + mount(10, 220) + mount(68, 10) + R(58, 8, 410, 8, 'none')
    + R(100, 70, 70, 70, 'url(#gMetal)', { rx: 3, stroke: '#7d838c', sw: 0.8 }) + silk(135, 100, 'BCM2711', { size: 7, fill: '#333', weight: 700 }) + silk(135, 110, 'Broadcom', { size: 5, fill: '#555' })
    + R(190, 90, 40, 40, 'url(#gChip)', { rx: 2 }) + silk(210, 112, 'RAM', { size: 7, fill: '#c3c6cc' }) + R(30, 90, 22, 14, 'url(#gMetal)', { rx: 1 }) + R(30, 150, 20, 40, 'url(#gMetal)', { rx: 1 })
    + R(286, 18, 58, 52, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.8 }) + R(290, 22, 50, 44, '#18181b', { rx: 1 }) + R(286, 82, 58, 52, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.8 }) + R(290, 86, 50, 44, '#18181b', { rx: 1 })
    + R(284, 146, 62, 60, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.8 }) + R(288, 150, 54, 52, '#18181b', { rx: 1 }) + R(140, 205, 26, 14, 'url(#gMetal)', { rx: 1 }) + R(176, 205, 14, 14, 'url(#gMetal)', { rx: 1 })
    + silk(120, 190, 'Raspberry Pi 4 Model B', { size: 8, weight: 700 }) + smdLed(250, 40, '#e74c3c') + smdLed(250, 50, '#2ecc71') + silk(150, 28, 'GPIO', { size: 6 }), false);
  for (const t of ['uno', 'mega']) if (DEFS[t]) DEFS[t].usbRightPad = 0;
  if (DEFS.esp32) DEFS.esp32.usbRightPad = 14; // its USB sticks out to the right, outside the board

  // ---------- breadboards ----------
  for (const t of ['breadboard', 'breadboard_mini']) {
    const d = DEFS[t];
    const orig = d.body;
    d.body = () => {
      let s = orig();
      s = s.replace(/fill="#f1f0ea"/, 'fill="url(#gBb)"').replace(/stroke="#c8c6bd"/, 'stroke="#bdb9aa"').replace(/fill="#dcdad2"/, 'fill="#d3d0c4"');
      const [x0, y0, x1, y1] = d.box;
      return s + R(x0 + 1, y0 + 1, x1 - x0 - 2, 3, 'rgba(255,255,255,.7)', { rx: 1.5 }) + R(x0, y1 - 4, x1 - x0, 4, 'rgba(0,0,0,.08)', { rx: 2 });
    };
  }

  // ---------- through-hole parts ----------
  const bodyShine = (x, y, w, h, rx = 2) => R(x, y, w, h * 0.4, 'url(#gSilkGlass)', { rx });
  set('resistor', (p) => {
    const b = bands(p.value);
    return lead(0, 0, 9, 0) + lead(31, 0, 40, 0)
      + R(6.5, -3.6, 5, 7.2, 'url(#gBeige)', { rx: 2.5 }) + R(28.5, -3.6, 5, 7.2, 'url(#gBeige)', { rx: 2.5 }) + R(9, -3.2, 22, 6.4, 'url(#gBeige)', { rx: 2 })
      + b.map((c, i) => R(12 + i * 4.5 + (i === 3 ? 2.4 : 0), -3.2, 2.1, 6.4, c, { rx: 0.3 })).join('') + R(9, -3, 22, 2.2, 'rgba(255,255,255,.4)', { rx: 1 }) + R(9, 1.6, 22, 1.6, 'rgba(0,0,0,.14)', { rx: 1 });
  });
  set('led', (p) => {
    const c = LED_COLORS[p.color] || '#ff3b30';
    return lead(0, 7, 0, 20) + P('M10 7 L10 12 L12 14.5 L12 17 L10 19 L10 20', 'none', { stroke: '#6d727b', sw: 2.7 }) + P('M10 7 L10 12 L12 14.5 L12 17 L10 19 L10 20', 'none', { stroke: '#dfe2e7', sw: 1.8 })
      + R(-7, 3, 24, 4.2, shade(c, -0.4), { rx: 1.4 }) + R(-7, 3, 24, 1.4, 'rgba(255,255,255,.3)', { rx: 0.7 })
      + R(-1.4, -1, 2.8, 5, 'url(#gMetalH)', { rx: 0.6 }) + P('M6.5 3.5 L6.5 -2.4 L13.5 -2.4 L13.5 3.5 Z', 'url(#gMetalH)', { stroke: '#8c929b', sw: 0.5 })
      + `<path d="M-5 4 L-5 -5 A10 10 0 0 1 15 -5 L15 4 Z" fill="url(#gl-${p.color in LED_COLORS ? p.color : 'red'})" opacity=".92"/>`
      + `<path d="M-5 4 L-5 -5 A10 10 0 0 1 15 -5 L15 4" fill="none" stroke="rgba(255,255,255,.28)" stroke-width=".7"/>`
      + `<ellipse cx="0.5" cy="-6.5" rx="2.2" ry="4" fill="#fff" opacity=".55" transform="rotate(-12 0.5 -6.5)"/><circle cx="10.5" cy="-8.5" r="1" fill="#fff" opacity=".7"/>`;
  });
  set('rgbled', () => range(0, 3, (i) => lead(i * 10, 7, i * 10, 20, i === 1 ? 2.2 : 1.8)).join('')
    + R(-6, 3, 42, 4.2, '#9aa0a8', { rx: 1.4 }) + `<path d="M-4 4 L-4 -6 A19 12 0 0 1 34 -6 L34 4 Z" fill="url(#gWhite)" opacity=".94"/>`
    + R(-1.5, -1, 3, 5, 'url(#gMetalH)') + R(8.5, -1, 3, 5, 'url(#gMetalH)') + R(18.5, -1, 3, 5, 'url(#gMetalH)') + R(28.5, -1, 3, 5, 'url(#gMetalH)')
    + C(8, -3, 2.4, '#ff3b30') + C(15, -6, 2.4, '#34c759') + C(22, -3, 2.4, '#0a84ff') + `<ellipse cx="6" cy="-9" rx="4" ry="2.4" fill="#fff" opacity=".6"/>`);
  set('capacitor', () => lead(0, 10, 2.6, 0.5) + lead(10, 10, 7.4, 0.5) + `<ellipse cx="5" cy="-3" rx="8.5" ry="7.4" fill="url(#gCeramic)" stroke="#8a560d" stroke-width=".5"/><ellipse cx="2.5" cy="-5.5" rx="3" ry="2" fill="#fff" opacity=".35"/>` + T(5, -1.5, '104', { size: 4.6, fill: '#4a2c05', weight: 600 }));
  set('ecap', (p) => lead(0, 6, 0, 20) + lead(10, 6, 10, 20) + R(-6, -19, 22, 26, 'url(#gCan)', { rx: 3 }) + R(-6, -19, 22, 4, 'url(#gCanTop)', { rx: 2 }) + R(9, -15, 6, 21, '#d5dbe6', { rx: 1 })
    + range(0, 3, (i) => T(12, -10 + i * 5, '−', { size: 5, fill: '#1c2a4a', weight: 800 })).join('') + T(1.5, -2, String(p.value).replace('µF', ''), { size: 5, fill: '#e8eefb', weight: 700 }) + T(1.5, 4, 'µF', { size: 4.2, fill: '#e8eefb', weight: 500 }) + R(-5, -17, 3, 22, 'rgba(255,255,255,.22)', { rx: 1.5 }));
  set('diode', () => lead(0, 0, 11, 0, 1.6) + lead(29, 0, 40, 0, 1.6) + R(11, -4.2, 18, 8.4, 'url(#gBlk)', { rx: 2.4 }) + R(24.5, -4.2, 3, 8.4, '#d7dbe1', { rx: 0 }) + R(11, -4, 18, 2.6, 'rgba(255,255,255,.18)', { rx: 1.2 }) + T(17, 1.4, '1N4007', { size: 3.8, fill: '#9aa0a8', weight: 400 }));
  const to92 = (label) => range(0, 2, (i) => lead(i * 10, 2, i * 10, 10, 1.5)).join('') + `<path d="M-5 3.5 L25 3.5 L25 -2 A15 12 0 0 0 -5 -2 Z" fill="url(#gBlk)" stroke="#000" stroke-width=".5"/><path d="M-4.5 3 L24.5 3 L24.5 -2 A14.5 11.5 0 0 0 -4.5 -2 Z" fill="none" stroke="rgba(255,255,255,.14)" stroke-width=".6"/>` + T(10, 0.8, label, { size: 4.6, fill: '#aeb3bb', weight: 400 });
  set('npn', () => to92('2N2222'));
  set('tmp36', () => to92('TMP36'));
  const to220 = (label) => range(0, 2, (i) => lead(i * 10, 4, i * 10, 20, 2.2)).join('') + R(-7, -31, 34, 15, 'url(#gMetal)', { rx: 1.5, stroke: '#767c86', sw: 0.6 }) + C(10, -25, 3.4, '#1a1a1a', { stroke: '#555', sw: 0.6 }) + R(-7, -17, 34, 22, 'url(#gBlk)', { rx: 1.5 }) + R(-7, -17, 34, 3, 'rgba(255,255,255,.15)', { rx: 1 }) + T(10, -5, label, { size: 5, fill: '#b3b8c0', weight: 500 });
  set('mosfet', () => to220('IRF540'));
  set('regulator', () => to220('L7805'));
  set('crystal', () => lead(0, 10, 0, 2) + lead(10, 10, 10, 2) + R(-6, -10, 22, 13, 'url(#gMetalV)', { rx: 6.5, stroke: '#7d838c', sw: 0.6 }) + specular(-3, -9, 16, 3.5, 1.5) + T(5, -1.5, '16.000', { size: 3.8, fill: '#333', weight: 600 }));
  set('fuse', () => lead(0, 0, 9, 0) + lead(31, 0, 40, 0) + R(9, -5, 22, 10, 'rgba(225,235,245,.7)', { rx: 2.5, stroke: '#9aa3ae', sw: 0.7 }) + R(7, -5.2, 5, 10.4, 'url(#gMetalH)', { rx: 1.5 }) + R(28, -5.2, 5, 10.4, 'url(#gMetalH)', { rx: 1.5 }) + L(12, 0, 28, 0, '#b8b8b8', 0.7) + R(11, -4.5, 18, 2, 'rgba(255,255,255,.55)', { rx: 1 }));
  set('pot', () => range(0, 2, (i) => lead(i * 10, 4, i * 10, 20)).join('') + R(-12, -18, 44, 24, 'url(#gCan)', { rx: 3 }) + R(-12, -18, 44, 4, 'rgba(255,255,255,.3)', { rx: 2 })
    + C(10, -6, 11, 'rgba(0,0,0,.35)') + C(10, -6, 10, 'url(#gKnob)', { stroke: '#7d838c', sw: 0.6 }) + `<g data-sim="knob">${R(8.8, -15.4, 2.4, 9.4, '#2d3139', { rx: 1 })}${C(10, -6, 1.6, '#555')}</g>` + T(-6, 3, '10k', { size: 4.6, fill: '#e8eefb', weight: 700 }));
  set('button', () => lead(0, 0, 0, 3.5, 2) + lead(20, 0, 20, 3.5, 2) + lead(0, 26.5, 0, 30, 2) + lead(20, 26.5, 20, 30, 2)
    + R(-3.5, 3, 27, 24, 'url(#gMetal)', { rx: 2.5, stroke: '#7d838c', sw: 0.7 }) + R(-1, 5.5, 22, 19, '#2b2b2f', { rx: 2 }) + C(10, 15, 8, '#0e0e10') + C(10, 15, 7.2, 'url(#gKnob)').replace('url(#gKnob)', 'url(#gDome)') + C(10, 15, 6.8, '#17171a') + C(8, 13, 2.2, 'rgba(255,255,255,.25)') + [[-0.5, 6], [20.5, 6], [-0.5, 24], [20.5, 24]].map(([x, y]) => C(x + 0.5, y, 0.9, '#555')).join(''));
  set('slideswitch', () => range(0, 2, (i) => lead(i * 10, 2, i * 10, 10)).join('') + R(-7, -7, 34, 11, 'url(#gMetal)', { rx: 1.5, stroke: '#7d838c', sw: 0.6 }) + R(-4, -4.5, 28, 6, '#1a1a1c', { rx: 1 }) + `<g data-sim="knob">${R(-1, -12, 9, 10, 'url(#gBlk)', { rx: 1.5 })}${range(0, 2, (i) => L(0.5 + i * 2.6, -10.5, 0.5 + i * 2.6, -3.5, 'rgba(255,255,255,.25)', 0.5)).join('')}</g>`);
  set('toggle', () => range(0, 2, (i) => lead(i * 10, 2, i * 10, 10)).join('') + R(-7, -9, 34, 13, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.6 }) + C(10, -3, 7, 'url(#gDome)') + C(10, -3, 4, '#444') + `<g data-sim="knob">${L(10, -4, 5, -26, '#6d727b', 5.4)}${L(10, -4, 5, -26, 'url(#gMetalV)'.replace('url(#gMetalV)', '#d5d9df'), 3.6)}${C(5, -26, 3.4, '#e0e3e8')}</g>`);
  set('buzzer', () => lead(0, 20, 0, 6) + lead(10, 20, 10, 6) + C(5, -6, 17, '#050506') + C(5, -6, 16, 'url(#gBlk)') + C(5, -6, 11, 'none', { stroke: 'rgba(255,255,255,.1)', sw: 1 }) + C(5, -6, 2.4, '#050506') + C(5, -6, 1.6, '#3a3a3e') + T(-4, -14, '+', { size: 7, fill: '#aaa' }) + `<ellipse cx="-1" cy="-14" rx="6" ry="3" fill="#fff" opacity=".1" transform="rotate(-30 -1 -14)"/>` + T(5, 6, '12mm', { size: 3.8, fill: '#777', weight: 400 }));
  set('ldr', () => lead(0, 10, 0, 1) + lead(10, 10, 10, 1) + C(5, -5, 10, '#2a2a2a') + C(5, -5, 9, 'url(#gBeige)', { stroke: '#8a6a2a', sw: 0.4 }) + P('M-1 -9 Q5 -9 5 -7 T11 -5 Q5 -5 5 -3 T-1 -1 M-1 -5 L11 -5', 'none', { stroke: '#7a3b22', sw: 0.9 }) + P('M-1 -11 Q5 -11 5 -9 T11 -7', 'none', { stroke: '#7a3b22', sw: 0.9 }) + C(5, -5, 9, 'none', { stroke: 'rgba(255,255,255,.5)', sw: 0.6 }));
  set('flex', () => lead(0, 10, 0, 2) + lead(10, 10, 10, 2) + R(-5, -94, 20, 98, '#16161a', { rx: 3 }) + R(-2, -90, 14, 82, 'url(#gYellow)', { rx: 2 }) + range(0, 8, (i) => L(-1, -86 + i * 9, 11, -86 + i * 9, '#7a5c00', 0.6)).join('') + R(-5, -6, 20, 8, 'url(#gGold)', { rx: 1 }));
  set('fsr', () => lead(0, 10, 0, 0) + lead(10, 10, 10, 0) + R(1, -18, 8, 20, '#e8e1c8', { rx: 1 }) + C(5, -30, 16, '#18181b') + C(5, -30, 14, 'url(#gBeige)', { stroke: '#6a5a2a', sw: 0.6 }) + C(5, -30, 9, 'none', { stroke: '#6a5a2a', sw: 0.8 }) + C(5, -30, 4, 'none', { stroke: '#6a5a2a', sw: 0.8 }));
  set('tilt', () => lead(0, 10, 0, 0) + lead(10, 10, 10, 0) + R(-5, -22, 20, 24, 'url(#gMetalH)', { rx: 8, stroke: '#7d838c', sw: 0.6 }) + C(5, -8, 2.4, '#555') + specular(-2, -19, 6, 12, 3));
  set('seg7', () => {
    const seg = (x, y, w, h) => R(x, y, w, h, '#3a1515', { rx: 1.5 });
    return range(0, 4, (i) => lead(i * 10, 0, i * 10, 6, 1.8) + lead(i * 10, 54, i * 10, 60, 1.8)).join('') + R(-6, 4, 52, 52, 'url(#gBlk)', { rx: 2 }) + R(-4, 6, 48, 48, '#1b1b1e', { rx: 1 })
      + seg(12, 10, 16, 3) + seg(27, 12, 3, 16) + seg(27, 31, 3, 16) + seg(12, 46, 16, 3) + seg(10, 31, 3, 16) + seg(10, 12, 3, 16) + seg(12, 28, 16, 3) + C(35, 48, 2, '#3a1515') + R(-6, 4, 52, 4, 'rgba(255,255,255,.1)', { rx: 2 });
  });
  set('ledbar', DEFS.ledbar.body && (() => {
    const half = 10, len = (half - 1) * 10;
    return range(0, half - 1, (i) => R(i * 10 - 1.1, 0, 2.2, 6, 'url(#gMetalH)') + R(i * 10 - 1.1, 24, 2.2, 6, 'url(#gMetalH)')).join('')
      + R(-6, 5, len + 12, 20, 'url(#gBlk)', { rx: 2 }) + R(-4, 7, len + 8, 16, '#0d0d0f', { rx: 1.5 }) + range(0, 9, (i) => R(i * 10 - 3, 9, 6, 12, '#3a1515', { rx: 1 })).join('') + T(len / 2, 4, '', { size: 1 }) + C(-6, 15, 2, '#444');
  }));
  for (const t of ['ne555', 'hc595', 'l293d', 'atmega328', 'opto']) {
    const d = DEFS[t];
    if (!d) continue;
    const half = d.pins.length / 2, len = (half - 1) * 10;
    d.body = () => range(0, half - 1, (i) => R(i * 10 - 1.4, 0, 2.8, 7, 'url(#gMetalH)', { rx: 0.5 }) + R(i * 10 - 1.4, 23, 2.8, 7, 'url(#gMetalH)', { rx: 0.5 })).join('')
      + R(-6, 5, len + 12, 20, 'url(#gChip)', { rx: 2 }) + `<path d="M-6 12 a3 3 0 0 1 0 6" fill="#000" opacity=".7"/>` + C(-2, 21, 1.3, '#222') + R(-6, 5, len + 12, 2.6, 'rgba(255,255,255,.14)', { rx: 1 })
      + T(len / 2, 17, DEFS[t].label || DEFS[t].name.split(' ')[0], { size: Math.min(7, 54 / Math.max(4, (DEFS[t].label || '').length || 4)), fill: '#c9ccd2', weight: 500 });
  }

  // ---------- power ----------
  set('battery9v', () => R(-5, 6, 50, 64, 'url(#gBat9)', { rx: 4 }) + R(-5, 40, 50, 30, 'url(#gYellow)', { rx: 0 }) + R(-5, 62, 50, 8, '#a97c00', { rx: 3 }) + R(-5, 6, 50, 5, 'rgba(255,255,255,.18)', { rx: 2 })
    + R(5, 0, 10, 8, 'url(#gMetal)', { rx: 2 }) + C(30, 3.5, 5.6, 'url(#gMetal)') + C(30, 3.5, 2, '#777') + T(20, 28, '9V', { size: 15, weight: 800 }) + T(20, 55, 'ALKALINE', { size: 5.5, fill: '#4a3500', weight: 700 }) + T(10, 20, '+', { size: 8 }) + T(30, 20, '−', { size: 8 }));
  const aaPack = (n) => R(0, -(n === 2 ? 50 : 80), 70, n === 2 ? 40 : 70, 'url(#gBlk)', { rx: 4 }) + range(0, n - 1, (i) => R(5, (n === 2 ? -45 : -75) + i * (n === 2 ? 16 : 16), 60, 13, 'url(#gBatAA)', { rx: 6.5 }) + R(7, (n === 2 ? -43 : -73) + i * 16, 56, 3, 'rgba(255,255,255,.4)', { rx: 1.5 }) + R(61, (n === 2 ? -41 : -71) + i * 16, 6, 9, 'url(#gGold)', { rx: 2 }) + T(35, (n === 2 ? -35 : -65) + i * 16, 'AA 1.5V', { size: 5, fill: '#fff', weight: 700 })).join('') + P('M0 0 C0 -6 4 -6 4 -10', 'none', { stroke: '#e53935', sw: 2.2 }) + P('M10 0 C10 -6 8 -6 8 -10', 'none', { stroke: '#222', sw: 2.2 });
  set('aa2', () => aaPack(2));
  set('aa4', () => aaPack(4));
  set('coincell', () => lead(0, 0, 0, -4) + lead(10, 0, 10, -4) + C(5, -14, 15, '#8d939c') + C(5, -14, 14, 'url(#gCoin)', { stroke: '#7d838c', sw: 0.6 }) + C(5, -14, 9, 'none', { stroke: 'rgba(0,0,0,.12)', sw: 0.8 }) + T(5, -17, 'CR2032', { size: 5, fill: '#444', weight: 700 }) + T(5, -10, '3V', { size: 5, fill: '#444', weight: 600 }) + specular(-3, -26, 16, 5, 2));
  set('lipo', () => R(-10, -60, 70, 44, 'url(#gMetalV)', { rx: 4, stroke: '#6a707a', sw: 0.7 }) + R(-10, -60, 70, 8, '#c0392b', { rx: 3 }) + T(25, -36, 'LiPo 3.7V', { size: 7, fill: '#222', weight: 700 }) + T(25, -27, '1000mAh', { size: 5, fill: '#444', weight: 500 }) + L(0, 0, 0, -16, '#e53935', 2.2) + L(10, 0, 10, -16, '#222', 2.2));
  set('barrel', () => lead(0, 0, 0, -6) + lead(10, 0, 10, -6) + R(-6, -36, 22, 30, 'url(#gBlk)', { rx: 3 }) + C(5, -26, 7, '#0a0a0b') + C(5, -26, 2.6, 'url(#gMetal)') + R(-6, -36, 22, 4, 'rgba(255,255,255,.14)', { rx: 2 }));

  // ---------- motors ----------
  set('dcmotor', () => L(0, 0, 0, -14, '#c0392b', 2.4) + L(10, 0, 10, -14, '#222', 2.4) + R(32, -31, 16, 3, 'url(#gMetalV)', { rx: 1.5 }) + R(32, -31, 16, 3, 'none')
    + R(-22, -46, 56, 32, 'url(#gMetalV)', { rx: 10, stroke: '#6a707a', sw: 0.8 }) + R(28, -42, 10, 24, '#5a5f68', { rx: 3 }) + R(-22, -46, 56, 6, 'rgba(255,255,255,.45)', { rx: 4 }) + range(0, 2, (i) => L(-14 + i * 6, -45, -14 + i * 6, -15, 'rgba(0,0,0,.12)', 0.8)).join('') + R(-18, -24, 8, 10, 'url(#gGold)', { rx: 1 }) + T(5, -26, 'M', { size: 13, fill: '#444', weight: 800 }) + T(12, -17, 'DC 3-6V', { size: 4.5, fill: '#444', weight: 500 }));
  set('gearmotor', () => L(0, 0, 0, -14, '#c0392b', 2.4) + L(10, 0, 10, -14, '#222', 2.4) + R(-22, -40, 40, 26, 'url(#gYellow)', { rx: 4, stroke: '#a98700', sw: 0.8 }) + R(-22, -40, 40, 5, 'rgba(255,255,255,.4)', { rx: 3 }) + R(-18, -36, 18, 18, 'url(#gMetalV)', { rx: 8 }) + C(32, -36, 25, '#0c0c0e') + range(0, 17, (i) => `<rect x="31" y="-62" width="2" height="5" fill="#2b2b2e" transform="rotate(${i * 20} 32 -36)"/>`).join('') + C(32, -36, 21, '#17171a') + C(32, -36, 14, 'url(#gYellow)', { stroke: '#a98700', sw: 0.6 }) + C(32, -36, 4.5, '#2b2b2e'));
  set('servo', () => L(0, 40, 0, 18, '#6d4c41', 2.4) + L(10, 40, 10, 18, '#e53935', 2.4) + L(20, 40, 20, 18, '#fb8c00', 2.4)
    + R(-6, -10, 62, 28, 'url(#gCan)', { rx: 3, stroke: '#0e2a5c', sw: 0.8 }) + R(-6, -2, 74, 6, 'url(#gCan)', { rx: 2, stroke: '#0e2a5c', sw: 0.6 }) + R(-6, -10, 62, 4, 'rgba(255,255,255,.28)', { rx: 2 }) + C(-1, 1, 2, '#07142e') + C(63, 1, 2, '#07142e')
    + C(40, 4, 11, '#e9ecef', { stroke: '#aab0b9', sw: 0.8 }) + C(40, 4, 8, 'url(#gDome)') + T(14, 8, 'SG90', { size: 6, fill: '#cfe0ff', weight: 700 })
    + `<g data-sim="horn">${R(36.5, -22, 7, 28, '#f5f6f8', { rx: 3.5, stroke: '#b8bdc5', sw: 0.6 })}${range(0, 3, (i) => C(40, -18 + i * 5, 0.9, '#9aa0a8')).join('')}</g>` + C(40, 4, 3.4, '#cfd3d9', { stroke: '#8c929b', sw: 0.6 }));
  set('vibration', () => L(0, 0, 0, -10, '#c0392b', 2.2) + L(10, 0, 10, -10, '#222', 2.2) + C(5, -22, 12, 'url(#gMetal)', { stroke: '#7d838c', sw: 0.7 }) + C(5, -22, 8, 'none', { stroke: 'rgba(0,0,0,.15)', sw: 0.8 }) + R(2.5, -26, 5, 8, '#777', { rx: 1 }) + specular(-4, -32, 18, 6, 3));

  // ---------- generic upgrade for boards, modules and anything else drawn with flat colours ----------
  const flatToGrad = (svg) => svg
    .replace(/fill="#c0c4cc"/g, 'fill="url(#gMetal)"').replace(/fill="#151518"/g, 'fill="url(#gChip)"').replace(/fill="#c9a227"/g, 'fill="url(#gGold)"')
    .replace(/fill="#f4f4f4"/g, 'fill="url(#gWhite)"').replace(/fill="#1a1a1a"/g, 'fill="url(#gBlk)"').replace(/fill="#8fbf3f"/g, 'fill="url(#gLcdGreen)"').replace(/fill="#6fb8ff"/g, 'fill="url(#gLcdBlue)"');
  for (const d of Object.values(DEFS)) {
    if (!d.w || d.pinStyle !== 'lead' || d.isBoard) continue; // modules made by module()
    const orig = d.body;
    d.body = (props) => {
      let s = orig(props);
      const m = s.match(/^<rect x="0" y="0" width="([\d.]+)" height="([\d.]+)" rx="5" fill="(#[0-9a-f]{6})"/i);
      if (m) {
        const w = +m[1], h = +m[2];
        s = s.replace(m[0], `<rect x="0" y="0" width="${w}" height="${h}" rx="5" fill="${pcb(m[3])}"`)
          + R(2, 2, w - 4, h - 4, 'none', { rx: 4, stroke: 'rgba(255,255,255,.16)', sw: 0.7 }) + R(2, 1.5, w - 4, 3, 'rgba(255,255,255,.14)', { rx: 1.5 })
          + mount(5, 5).replace(/4\.4/, '3.2').replace(/2\.7/, '1.9') + mount(w - 5, 5).replace(/4\.4/, '3.2').replace(/2\.7/, '1.9');
      }
      return flatToGrad(s);
    };
  }
  // The microcontroller-free "lead" parts (sensors etc.) keep their gold leads; boards use flat helpers already.
  for (const t of ['solar']) {
    const d = DEFS[t];
    if (d) d.body = (props) => R(0, 0, d.w, d.h, '#0f2347', { rx: 4, stroke: '#07142b', sw: 1 }) + range(0, 3, (c) => range(0, 2, (r) => R(6 + c * 23, 8 + r * 15, 21, 13, '#2d5fb4', { rx: 1.5 }) + R(6 + c * 23, 8 + r * 15, 21, 3, 'rgba(255,255,255,.28)', { rx: 1 }) + L(6 + c * 23, 14.5 + r * 15, 27 + c * 23, 14.5 + r * 15, 'rgba(255,255,255,.18)', 0.5)).join('')).join('') + R(0, 0, d.w, d.h, 'url(#gSilkGlass)', { rx: 4 }).replace('url(#gSilkGlass)', 'rgba(255,255,255,.05)') + T(d.w / 2, d.h - 3, 'SOLAR 6V', { size: 6, fill: '#9db7e0' }) + range(0, 1, (i) => L(10 + i * 10, d.h, 10 + i * 10, d.h + 10, LEAD, 1.6)).join('');
  }
  // Sensors with a visible metal can or lens
  const rehang = (type, extra) => { const d = DEFS[type]; if (!d) return; const o = d.body; d.body = (p) => o(p) + extra(d); };
  rehang('ultrasonic', () => [22, 68].map((x) => C(x, 24, 16, '#7d838c') + C(x, 24, 15, 'url(#gMetal)') + C(x, 24, 11, '#1b1b1e') + C(x, 24, 8, '#2b2b30') + C(x, 24, 3, '#0e0e10') + `<ellipse cx="${x - 4}" cy="${19}" rx="3" ry="2" fill="#fff" opacity=".3"/>`).join('') + R(40, 44, 10, 4, 'url(#gMetal)', { rx: 1 }));
  rehang('pir', () => C(35, 28, 21, '#d8dce2') + C(35, 28, 20, 'url(#gDome)') + range(0, 5, (i) => `<path d="M${35 + 17 * Math.cos(i * 1.047)} ${28 + 17 * Math.sin(i * 1.047)} L35 28" stroke="rgba(0,0,0,.1)" stroke-width=".7"/>`).join('') + C(35, 28, 7, 'rgba(255,255,255,.55)'));
  rehang('dht11', () => R(14, 12, 32, 36, '#2f8fe0', { rx: 2, stroke: '#14548f', sw: 0.6 }) + range(0, 5, (i) => R(18, 17 + i * 5, 24, 2.4, '#14548f', { rx: 1 })).join('') + R(14, 12, 32, 5, 'rgba(255,255,255,.25)', { rx: 2 }));
  rehang('hc05', () => R(14, 16, 52, 28, 'url(#gMetal)', { rx: 2, stroke: '#7d838c', sw: 0.6 }) + R(18, 20, 44, 20, 'rgba(0,0,0,.13)', { rx: 1 }) + T(40, 33, 'HC-05', { size: 7, fill: '#333', weight: 700 }) + R(60, 6, 14, 6, 'url(#gGold)', { rx: 1 }));
  rehang('rfid', () => R(60, 54, 36, 28, 'url(#gChip)', { rx: 2 }) + T(78, 70, 'MFRC522', { size: 5.5, fill: '#c3c6cc' }) + R(86, 8, 20, 18, 'url(#gMetal)', { rx: 1 }));
  rehang('lcd16x2', () => '');
})();
