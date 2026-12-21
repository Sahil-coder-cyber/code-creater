/* Python for boards in the circuit simulator: Raspberry Pi (RPi.GPIO and gpiozero),
 * Raspberry Pi Pico and ESP32 (MicroPython's machine module).
 * Python runs in Pyodide on the page. time.sleep() is rewritten into await asyncio.sleep() so a
 * waiting program doesn't freeze the page (functions that wait become async automatically).
 * Exposes CC.circuitPy = { run, transform }.
 */
(() => {
  'use strict';
  const CC = window.CC;

  const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
  let loading = null;
  function loadPyodideOnce() {
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const go = () => window.loadPyodide().then(resolve, reject);
      if (window.loadPyodide) { go(); return; }
      const sc = document.createElement('script');
      sc.src = PYODIDE;
      sc.onload = go;
      sc.onerror = () => { loading = null; reject(new Error('Could not download Python (check your internet connection).')); };
      document.head.append(sc);
    });
    return loading;
  }

  // ---------- make waiting code async ----------
  const indentOf = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  function transform(src) {
    let lines = src.replace(/\r/g, '').split('\n');
    // Rewrite sleeps.
    lines = lines.map((l) => l
      .replace(/\b(?:time|utime)\.sleep_ms\s*\(/g, 'await ccsleepms(')
      .replace(/\b(?:time|utime)\.sleep_us\s*\(/g, 'await ccsleepus(')
      .replace(/\b(?:time|utime)\.sleep\s*\(/g, 'await ccsleep(')
      .replace(/(?<![.\w])sleep_ms\s*\(/g, 'await ccsleepms(')
      .replace(/(?<![.\w])sleep_us\s*\(/g, 'await ccsleepus(')
      .replace(/(?<![.\w])sleep\s*\(/g, 'await ccsleep(')
      .replace(/(?<![.\w])pause\s*\(\s*\)/g, 'await ccpause()')
      .replace(/(?<![.\w])(\w+)\.wait_for_(press|release|motion|no_motion)\s*\(/g, 'await $1.wait_for_$2('));
    // Loops give the page a chance to breathe.
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      out.push(lines[i]);
      const m = lines[i].match(/^(\s*)while\b.*:\s*(#.*)?$/);
      if (m) out.push(`${m[1]}    await ccyield()`);
    }
    lines = out;
    // Find functions, and make those that wait (directly or through other functions) async.
    const defs = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(\s*)def\s+(\w+)\s*\(/);
      if (!m) continue;
      const ind = indentOf(lines[i]);
      let end = i + 1;
      while (end < lines.length && (lines[end].trim() === '' || indentOf(lines[end]) > ind)) end++;
      defs.push({ line: i, name: m[2], start: i + 1, end });
    }
    const asyncNames = new Set();
    const isAsync = new Set();
    const bodyHasAwait = (d) => {
      for (let k = d.start; k < d.end; k++) {
        const t = lines[k].replace(/#.*$/, '');
        if (/\bawait\b/.test(t)) return true;
        for (const n of asyncNames) if (new RegExp(`(?<![\\w])${n}\\s*\\(`).test(t) && !/^\s*def\b/.test(t)) return true;
      }
      return false;
    };
    for (let changed = true; changed;) {
      changed = false;
      for (const d of defs) if (!isAsync.has(d) && bodyHasAwait(d)) { isAsync.add(d); asyncNames.add(d.name); changed = true; }
    }
    const names = [...asyncNames];
    for (let k = 0; k < lines.length; k++) {
      const m = lines[k].match(/^(\s*)def\s+(\w+)\s*\(/);
      if (m && asyncNames.has(m[2])) { lines[k] = lines[k].replace(/def\s+/, 'async def '); continue; }
      if (!names.length) continue;
      const rx = new RegExp(`(?<![\\w])(?<!await\\s)(?<!def\\s)(${names.join('|')})\\s*\\(`, 'g');
      lines[k] = lines[k].replace(rx, (mm, n, off, str) => {
        // Don't touch text inside comments or strings.
        const before = str.slice(0, off);
        if (before.includes('#') || (before.match(/["']/g) || []).length % 2) return mm;
        return `await ${n}(`;
      });
    }
    return lines.join('\n');
  }

  // ---------- the Python side of the hardware libraries ----------
  const SHIM = String.raw`
import sys, types, asyncio, inspect
import js
H = js.ccsim

class _Stop(BaseException):
    pass

async def ccsleep(s):
    if not H.running(): raise _Stop()
    await asyncio.sleep(max(0.0, float(s)))
    if not H.running(): raise _Stop()
async def ccsleepms(ms): await ccsleep(ms / 1000)
async def ccsleepus(us): await ccsleep(us / 1e6)
async def ccpause():
    while True: await ccsleep(1)
_ticks = 0
async def ccyield():
    global _ticks
    _ticks += 1
    if _ticks % 100 == 0: await ccsleep(0)
    elif not H.running(): raise _Stop()

def _fire(cb, *a):
    try:
        r = cb(*a)
        if inspect.isawaitable(r): asyncio.ensure_future(_guard(r))
    except _Stop: pass
    except Exception as e: H.error(type(e).__name__ + ': ' + str(e))
async def _guard(aw):
    try: await aw
    except _Stop: pass
    except Exception as e: H.error(type(e).__name__ + ': ' + str(e))

# Something that watches pins every few milliseconds (for events and callbacks).
_watch = []
async def _poller():
    while True:
        await asyncio.sleep(0.004)
        if not H.running(): return
        for w in list(_watch): w()
asyncio.ensure_future(_poller())

def _mod(name, **attrs):
    m = types.ModuleType(name)
    for k, v in attrs.items(): setattr(m, k, v)
    sys.modules[name] = m
    return m

# ---------- RPi.GPIO ----------
class _GPIO:
    BCM = 11; BOARD = 10; OUT = 0; IN = 1; HIGH = 1; LOW = 0
    PUD_UP = 22; PUD_DOWN = 21; PUD_OFF = 20
    RISING = 31; FALLING = 32; BOTH = 33
    def __init__(self): self._mode = None; self._events = {}
    def setmode(self, m): self._mode = m
    def getmode(self): return self._mode
    def setwarnings(self, f): pass
    def _p(self, ch): return H.pin(ch, self._mode == 10)
    def setup(self, chan, direction, pull_up_down=20, initial=None):
        for c in (chan if isinstance(chan, (list, tuple)) else [chan]):
            p = self._p(c)
            if direction == 0:
                H.mode(p, 1)
                if initial is not None: H.write(p, 1 if initial else 0)
            else:
                H.mode(p, 2 if pull_up_down == 22 else 3 if pull_up_down == 21 else 0)
    def output(self, chan, val):
        chans = chan if isinstance(chan, (list, tuple)) else [chan]
        vals = val if isinstance(val, (list, tuple)) else [val] * len(chans)
        for c, v in zip(chans, vals): H.write(self._p(c), 1 if v else 0)
    def input(self, chan): return 1 if H.read(self._p(chan)) else 0
    def cleanup(self, chan=None): pass
    def add_event_detect(self, chan, edge, callback=None, bouncetime=0):
        p = self._p(chan); st = {'last': H.read(p), 'hit': False}
        self._events[chan] = st
        def check():
            now = H.read(p)
            was = st['last']; st['last'] = now
            if (edge == 31 and now > was) or (edge == 32 and now < was) or (edge == 33 and now != was):
                st['hit'] = True
                if callback: _fire(callback, chan)
        _watch.append(check); st['fn'] = check
    def event_detected(self, chan):
        st = self._events.get(chan)
        if st and st['hit']: st['hit'] = False; return True
        return False
    def remove_event_detect(self, chan):
        st = self._events.pop(chan, None)
        if st and st['fn'] in _watch: _watch.remove(st['fn'])
    def add_event_callback(self, chan, callback): pass
    class PWM:
        def __init__(self, chan, freq):
            self.p = GPIO._p(chan); self.f = freq; self.d = 0; self.on = False
        def start(self, dc): self.d = dc; self.on = True; H.pwm(self.p, self.f, dc / 100)
        def ChangeDutyCycle(self, dc):
            self.d = dc
            if self.on: H.pwm(self.p, self.f, dc / 100)
        def ChangeFrequency(self, f):
            self.f = f
            if self.on: H.pwm(self.p, self.f, self.d / 100)
        def stop(self): self.on = False; H.pwm(self.p, self.f, 0)
GPIO = _GPIO()
_rpi = _mod('RPi'); _rpi.GPIO = GPIO; sys.modules['RPi.GPIO'] = GPIO

# ---------- gpiozero ----------
def _zp(pin): return H.pin(pin, False)
class _Dev:
    def close(self): pass
class LED(_Dev):
    def __init__(self, pin, active_high=True, initial_value=False):
        self.p = _zp(pin); H.mode(self.p, 1); self.v = 0; self._blink = None
        self.value = 1 if initial_value else 0
    @property
    def value(self): return self.v
    @value.setter
    def value(self, x): self.v = 1 if x else 0; H.write(self.p, self.v)
    @property
    def is_lit(self): return bool(self.v)
    def on(self): self._stopblink(); self.value = 1
    def off(self): self._stopblink(); self.value = 0
    def toggle(self): self._stopblink(); self.value = 0 if self.v else 1
    def _stopblink(self):
        if self._blink: self._blink.cancel(); self._blink = None
    def blink(self, on_time=1, off_time=1, n=None, background=True):
        self._stopblink()
        async def run():
            k = 0
            while H.running() and (n is None or k < n):
                self.value = 1; await asyncio.sleep(on_time); self.value = 0; await asyncio.sleep(off_time); k += 1
        self._blink = asyncio.ensure_future(_guard(run()))
Buzzer = LED
class Buzzer(LED):
    def beep(self, on_time=1, off_time=1, n=None, background=True): self.blink(on_time, off_time, n)
class PWMLED(LED):
    def __init__(self, pin, active_high=True, initial_value=0, frequency=100):
        self.p = _zp(pin); self.v = 0; self._blink = None; self.f = frequency; self.value = initial_value
    @LED.value.setter
    def value(self, x): self.v = max(0, min(1, float(x))); H.pwm(self.p, self.f, self.v)
    def pulse(self, fade_in_time=1, fade_out_time=1, n=None, background=True):
        self._stopblink()
        async def run():
            while H.running():
                for i in range(21): self.value = i / 20; await asyncio.sleep(fade_in_time / 20)
                for i in range(21): self.value = 1 - i / 20; await asyncio.sleep(fade_out_time / 20)
        self._blink = asyncio.ensure_future(_guard(run()))
class Button(_Dev):
    def __init__(self, pin, pull_up=True, bounce_time=None):
        self.p = _zp(pin); self.up = pull_up; H.mode(self.p, 2 if pull_up else 3)
        self.when_pressed = None; self.when_released = None; self._last = self.is_pressed
        def check():
            now = self.is_pressed
            if now and not self._last and self.when_pressed: _fire(self.when_pressed)
            if not now and self._last and self.when_released: _fire(self.when_released)
            self._last = now
        _watch.append(check)
    @property
    def is_pressed(self): return (H.read(self.p) == 0) if self.up else (H.read(self.p) == 1)
    @property
    def value(self): return 1 if self.is_pressed else 0
    async def wait_for_press(self, timeout=None):
        while not self.is_pressed: await ccsleep(0.01)
    async def wait_for_release(self, timeout=None):
        while self.is_pressed: await ccsleep(0.01)
class MotionSensor(_Dev):
    def __init__(self, pin, **kw):
        self.p = _zp(pin); H.mode(self.p, 0)
        self.when_motion = None; self.when_no_motion = None; self._last = self.motion_detected
        def check():
            now = self.motion_detected
            if now and not self._last and self.when_motion: _fire(self.when_motion)
            if not now and self._last and self.when_no_motion: _fire(self.when_no_motion)
            self._last = now
        _watch.append(check)
    @property
    def motion_detected(self): return H.read(self.p) == 1
    @property
    def value(self): return 1 if self.motion_detected else 0
    async def wait_for_motion(self, timeout=None):
        while not self.motion_detected: await ccsleep(0.01)
    async def wait_for_no_motion(self, timeout=None):
        while self.motion_detected: await ccsleep(0.01)
class DistanceSensor(_Dev):
    def __init__(self, echo, trigger, max_distance=1, **kw): self.max = max_distance
    @property
    def distance(self): return min(self.max, H.distance())
    @property
    def value(self): return self.distance / self.max
class Servo(_Dev):
    def __init__(self, pin, initial_value=0, **kw): self.p = _zp(pin); self.value = initial_value
    @property
    def value(self): return self._v
    @value.setter
    def value(self, x): self._v = max(-1, min(1, float(x))); H.servoAngle(self.p, (self._v + 1) * 90)
    def min(self): self.value = -1
    def mid(self): self.value = 0
    def max(self): self.value = 1
_mod('gpiozero', LED=LED, PWMLED=PWMLED, Button=Button, Buzzer=Buzzer, MotionSensor=MotionSensor, DistanceSensor=DistanceSensor, Servo=Servo)
_mod('signal', pause=lambda: None)

# ---------- MicroPython: machine, neopixel ----------
class Pin:
    IN = 0; OUT = 1; PULL_UP = 2; PULL_DOWN = 3; IRQ_RISING = 8; IRQ_FALLING = 4
    def __init__(self, id, mode=-1, pull=-1, value=None):
        self.id = id; self.p = H.pin(id, False)
        if mode == 1: H.mode(self.p, 1)
        elif mode == 0: H.mode(self.p, 2 if pull == 2 else 3 if pull == 3 else 0)
        if value is not None: self.value(value)
    def init(self, mode=-1, pull=-1, value=None): Pin.__init__(self, self.id, mode, pull, value)
    def value(self, v=None):
        if v is None: return 1 if H.read(self.p) else 0
        H.write(self.p, 1 if v else 0)
    def __call__(self, v=None): return self.value(v)
    def on(self): self.value(1)
    def off(self): self.value(0)
    def toggle(self): self.value(0 if self.value() else 1)
    def irq(self, handler=None, trigger=12, **kw):
        H.irq(self.p, 3 if trigger == 8 else 2 if trigger == 4 else 1, lambda: _fire(handler, self))
class ADC:
    def __init__(self, pin): self.p = H.pin(pin.id if isinstance(pin, Pin) else pin, False)
    def read_u16(self): return int(H.adc(self.p) * 65535)
    def read(self): return int(H.adc(self.p) * 4095)
    def read_uv(self): return int(H.adc(self.p) * H.vl * 1e6)
class PWM:
    def __init__(self, pin, freq=1000, duty_u16=0, duty=0):
        self.p = H.pin(pin.id if isinstance(pin, Pin) else pin, False); self._f = freq; self._d = duty_u16 / 65535 if duty_u16 else duty / 1023
        H.pwm(self.p, self._f, self._d)
    def freq(self, f=None):
        if f is None: return self._f
        self._f = f; H.pwm(self.p, self._f, self._d)
    def duty_u16(self, d=None):
        if d is None: return int(self._d * 65535)
        self._d = d / 65535; H.pwm(self.p, self._f, self._d)
    def duty(self, d=None):
        if d is None: return int(self._d * 1023)
        self._d = d / 1023; H.pwm(self.p, self._f, self._d)
    def deinit(self): H.pwm(self.p, self._f, 0)
_mod('machine', Pin=Pin, ADC=ADC, PWM=PWM, freq=lambda f=None: 133000000, unique_id=lambda: b'cc-sim', reset=lambda: None)
class NeoPixel:
    def __init__(self, pin, n, bpp=3, timing=1):
        self.n = n; self.px = [(0, 0, 0)] * n; self.h = H.neopixel(pin.p, n)
    def __len__(self): return self.n
    def __setitem__(self, i, c): self.px[i] = tuple(c)
    def __getitem__(self, i): return self.px[i]
    def fill(self, c): self.px = [tuple(c)] * self.n
    def write(self):
        for i, (r, g, b) in enumerate(self.px): self.h.setPixelColor(i, r, g, b)
        self.h.show()
_mod('neopixel', NeoPixel=NeoPixel)
import time as _time
_time.ticks_ms = lambda: int(H.ms()); _time.ticks_us = lambda: int(H.us()); _time.ticks_diff = lambda a, b: a - b; _time.ticks_add = lambda a, b: a + b
sys.modules['utime'] = _time
`;

  async function run({ code, bridge, onSerial, onError, isRunning }) {
    let py;
    try {
      onSerial('(loading Python — the first time takes a few seconds)', true, 'info');
      py = await loadPyodideOnce();
    } catch (e) { onError(e.message); return; }
    if (!isRunning()) return;
    window.ccsim = bridge;
    py.setStdout({ batched: (t) => onSerial(t, true) });
    py.setStderr({ batched: (t) => onSerial(t, true) });
    const globals = py.globals.get('dict')();
    try {
      await py.runPythonAsync(SHIM, { globals });
      const names = ['ccsleep', 'ccsleepms', 'ccsleepus', 'ccpause', 'ccyield'];
      let src;
      try { src = transform(code); } catch (e) { onError(`Could not prepare your Python: ${e.message}`); return; }
      const user = py.globals.get('dict')();
      for (const n of names) user.set(n, globals.get(n));
      await py.runPythonAsync(src, { globals: user });
      if (isRunning()) onSerial('(your Python program finished)', true, 'info');
    } catch (e) {
      if (!isRunning()) return;
      const msg = String(e.message || e);
      if (msg.includes('_Stop')) return;
      const lines = msg.trim().split('\n');
      const from = lines.findIndex((l) => l.includes('File "<exec>"'));
      onError((from >= 0 ? lines.slice(from) : lines.slice(-3)).join('\n'));
    }
  }

  CC.circuitPy = { run, transform };
})();
