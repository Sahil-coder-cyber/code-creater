/* Arduino blocks: the block toolbox used when the "Circuit & parts" tab is open.
 * Categories: Output, Input, Notation, Control, Math, Variables. The blocks turn into Arduino C++
 * (setup() and loop()), which the circuit simulator runs on the board in the circuit.
 * Blocks under "on start" go in setup(); "forever" blocks and any loose blocks go in loop().
 * Exposes CC.arduinoBlocks = { toolbox, generate, STARTER }.
 */
(() => {
  'use strict';
  const CC = window.CC;
  const O = javascript.Order;

  const COL = { output: '#2f80d9', input: '#9b51e0', note: '#8a8f98', control: '#e8a417', math: '#3aa757' };
  CC.robot.BLOCK_STYLES.ard_hat = { colourPrimary: COL.control, colourSecondary: '#f5cd6b', colourTertiary: '#a87400', hat: 'cap' };

  const DPINS = [...Array.from({ length: 14 }, (_, i) => [String(i), String(i)]), ...Array.from({ length: 6 }, (_, i) => [`A${i}`, `A${i}`])];
  const PWM = ['3', '5', '6', '9', '10', '11'].map((p) => [`~${p}`, p]);
  const APINS = Array.from({ length: 6 }, (_, i) => [`A${i}`, `A${i}`]);
  const COLOURS = [['red', '#ff0000'], ['green', '#00ff00'], ['blue', '#0000ff'], ['yellow', '#ffff00'], ['orange', '#ff8000'], ['purple', '#8000ff'], ['pink', '#ff40a0'], ['cyan', '#00ffff'], ['white', '#ffffff'], ['off', '#000000']];
  const HL = [['HIGH', 'HIGH'], ['LOW', 'LOW']];
  const pinField = (name = 'PIN', options = DPINS) => ({ type: 'field_dropdown', name, options });
  const val = (name, check) => ({ type: 'input_value', name, ...(check ? { check } : {}) });

  Blockly.common.defineBlocksWithJsonArray([
    // Control
    { type: 'ard_on_start', message0: '▶ on start', nextStatement: null, style: 'ard_hat', tooltip: 'These blocks run once, when the board starts (Arduino setup()).' },
    { type: 'ard_forever', message0: '🔁 forever %1 %2', args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }], colour: COL.control, tooltip: 'These blocks repeat again and again while the board is on (Arduino loop()). Blocks that aren\'t inside "on start" also repeat forever.' },
    { type: 'ard_wait', message0: 'wait %1 %2', args0: [val('TIME', 'Number'), { type: 'field_dropdown', name: 'UNIT', options: [['seconds', 's'], ['milliseconds', 'ms']] }], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.control, tooltip: 'Pause before the next block.' },
    { type: 'ard_wait_until', message0: 'wait until %1', args0: [val('COND', 'Boolean')], previousStatement: null, nextStatement: null, colour: COL.control, tooltip: 'Pause until this is true.' },
    // Output
    { type: 'ard_builtin_led', message0: 'set built-in LED to %1', args0: [{ type: 'field_dropdown', name: 'STATE', options: HL }], previousStatement: null, nextStatement: null, colour: COL.output, tooltip: 'The little "L" light on the board (pin 13).' },
    { type: 'ard_digital_write', message0: 'set pin %1 to %2', args0: [pinField(), { type: 'field_dropdown', name: 'STATE', options: HL }], previousStatement: null, nextStatement: null, colour: COL.output, tooltip: 'Turn a pin on (HIGH, 5V) or off (LOW, 0V).' },
    { type: 'ard_analog_write', message0: 'set pin %1 to %2', args0: [pinField('PIN', PWM), val('VALUE', 'Number')], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'PWM: 0 is off, 255 is fully on, in between is dimmer or slower. Only pins marked ~ can do this.' },
    { type: 'ard_servo', message0: 'rotate servo on pin %1 to %2 degrees', args0: [pinField('PIN', DPINS.slice(0, 14)), val('ANGLE', 'Number')], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'Turn a servo motor to an angle from 0 to 180.' },
    { type: 'ard_tone', message0: 'play speaker on pin %1 with tone %2 Hz for %3 seconds', args0: [pinField('PIN', DPINS.slice(0, 14)), val('FREQ', 'Number'), val('SECS', 'Number')], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'Play a note on a buzzer or speaker. 262 is middle C.' },
    { type: 'ard_no_tone', message0: 'turn off speaker on pin %1', args0: [pinField('PIN', DPINS.slice(0, 14))], previousStatement: null, nextStatement: null, colour: COL.output },
    { type: 'ard_rgb', message0: 'set RGB LED on pins %1 %2 %3 to colour %4', args0: [pinField('R', PWM), pinField('G', PWM), pinField('B', PWM), { type: 'field_dropdown', name: 'COLOUR', options: COLOURS }], previousStatement: null, nextStatement: null, colour: COL.output, tooltip: 'Red, green and blue pins of an RGB LED (each through a resistor).' },
    { type: 'ard_serial_print', message0: 'print to serial monitor %1 %2', args0: [val('TEXT'), { type: 'field_dropdown', name: 'NL', options: [['with newline', 'ln'], ['without newline', '']] }], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'Show text or a number in the Output panel.' },
    { type: 'ard_lcd_print', message0: 'print to LCD %1 at row %2 column %3', args0: [val('TEXT'), { type: 'field_dropdown', name: 'ROW', options: [['1', '0'], ['2', '1']] }, { type: 'field_number', name: 'COL', value: 0, min: 0, max: 15, precision: 1 }], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'Write on a 16×2 LCD (the I2C one: SDA → A4, SCL → A5).' },
    { type: 'ard_lcd_clear', message0: 'clear LCD', previousStatement: null, nextStatement: null, colour: COL.output },
    { type: 'ard_neopixel', message0: 'set NeoPixel %1 on pin %2 to colour %3', args0: [val('INDEX', 'Number'), pinField('PIN', DPINS.slice(0, 14)), { type: 'field_dropdown', name: 'COLOUR', options: COLOURS }], previousStatement: null, nextStatement: null, inputsInline: true, colour: COL.output, tooltip: 'Light one LED of a NeoPixel strip (numbered from 0).' },
    // Input
    { type: 'ard_digital_read', message0: 'read digital pin %1', args0: [pinField()], output: 'Number', colour: COL.input, tooltip: 'HIGH (1) or LOW (0).' },
    { type: 'ard_button', message0: 'button on pin %1 is pressed', args0: [pinField()], output: 'Boolean', colour: COL.input, tooltip: 'For a button joining the pin to GND (uses the built-in pull-up resistor).' },
    { type: 'ard_analog_read', message0: 'read analog pin %1', args0: [pinField('PIN', APINS)], output: 'Number', colour: COL.input, tooltip: 'A number from 0 (0V) to 1023 (5V). Use it for knobs and light sensors.' },
    { type: 'ard_ultrasonic', message0: 'read ultrasonic distance on trigger pin %1 echo pin %2 in %3', args0: [pinField('TRIG', DPINS.slice(0, 14)), pinField('ECHO', DPINS.slice(0, 14)), { type: 'field_dropdown', name: 'UNIT', options: [['cm', 'cm'], ['inches', 'in']] }], output: 'Number', colour: COL.input },
    { type: 'ard_temp', message0: 'read temperature °C (TMP36) on pin %1', args0: [pinField('PIN', APINS)], output: 'Number', colour: COL.input },
    { type: 'ard_millis', message0: 'time since start in %1', args0: [{ type: 'field_dropdown', name: 'UNIT', options: [['milliseconds', 'ms'], ['seconds', 's']] }], output: 'Number', colour: COL.input },
    { type: 'ard_serial_available', message0: 'number of characters in serial', output: 'Number', colour: COL.input, tooltip: 'Type in the box under Output to send characters.' },
    { type: 'ard_serial_read', message0: 'read from serial', output: 'String', colour: COL.input, tooltip: 'One character typed into the serial box.' },
    // Notation
    { type: 'ard_comment', message0: 'comment %1', args0: [{ type: 'field_input', name: 'TEXT', text: 'Describe your code here' }], previousStatement: null, nextStatement: null, colour: COL.note },
    // Math
    { type: 'ard_high_low', message0: '%1', args0: [{ type: 'field_dropdown', name: 'STATE', options: HL }], output: 'Number', colour: COL.math },
    { type: 'ard_map', message0: 'map %1 from %2 – %3 to %4 – %5', args0: [val('VALUE', 'Number'), val('FL', 'Number'), val('FH', 'Number'), val('TL', 'Number'), val('TH', 'Number')], output: 'Number', inputsInline: true, colour: COL.math, tooltip: 'Change a number from one range to another, like 0–1023 into 0–255.' },
  ]);

  // ---------- toolbox ----------
  const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const txt = (t) => ({ shadow: { type: 'text', fields: { TEXT: t } } });
  const b = (type, inputs, extra) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}), ...(extra || {}) });
  const toolbox = {
    kind: 'categoryToolbox',
    contents: [
      { kind: 'category', name: 'Output', colour: COL.output, contents: [
        b('ard_builtin_led'), b('ard_digital_write'), b('ard_analog_write', { VALUE: num(128) }),
        b('ard_servo', { ANGLE: num(90) }), b('ard_tone', { FREQ: num(262), SECS: num(0.5) }), b('ard_no_tone'),
        b('ard_rgb'), b('ard_serial_print', { TEXT: txt('Hello!') }),
        b('ard_lcd_print', { TEXT: txt('Hello!') }), b('ard_lcd_clear'), b('ard_neopixel', { INDEX: num(0) }),
      ] },
      { kind: 'category', name: 'Input', colour: COL.input, contents: [
        b('ard_digital_read'), b('ard_button'), b('ard_analog_read'), b('ard_ultrasonic'), b('ard_temp'),
        b('ard_millis'), b('ard_serial_available'), b('ard_serial_read'),
      ] },
      { kind: 'category', name: 'Notation', colour: COL.note, contents: [b('ard_comment')] },
      { kind: 'category', name: 'Control', colour: COL.control, contents: [
        b('ard_on_start'), b('ard_forever'), b('ard_wait', { TIME: num(1) }), b('ard_wait_until'),
        b('controls_repeat_ext', { TIMES: num(10) }), b('controls_whileUntil'),
        b('controls_if'), b('controls_if', null, { extraState: { hasElse: true } }),
        b('controls_for', { FROM: num(1), TO: num(10), BY: num(1) }), b('controls_flow_statements'),
      ] },
      { kind: 'category', name: 'Math', colour: COL.math, contents: [
        b('ard_high_low'), b('logic_compare'), b('logic_operation'), b('logic_negate'), b('logic_boolean'),
        b('math_number'), b('math_arithmetic', { A: num(1), B: num(1) }), b('math_modulo', { DIVIDEND: num(10), DIVISOR: num(3) }),
        b('ard_map', { VALUE: num(512), FL: num(0), FH: num(1023), TL: num(0), TH: num(255) }),
        b('math_constrain', { VALUE: num(50), LOW: num(0), HIGH: num(100) }), b('math_random_int', { FROM: num(1), TO: num(10) }),
        b('math_single', { NUM: num(9) }), b('math_round', { NUM: num(3.1) }), b('text'), b('text_join'),
      ] },
      { kind: 'category', name: 'Variables', categorystyle: 'variable_category', custom: 'VARIABLE' },
    ],
  };

  // Blink the built-in LED: on, wait, off, wait — forever.
  const STARTER = {
    blocks: { languageVersion: 0, blocks: [
      { type: 'ard_on_start', x: 30, y: 30, next: { block: { type: 'ard_comment', fields: { TEXT: 'Blink the built-in LED' } } } },
      { type: 'ard_forever', x: 30, y: 190, inputs: { DO: { block: {
        type: 'ard_builtin_led', fields: { STATE: 'HIGH' },
        next: { block: { type: 'ard_wait', fields: { UNIT: 's' }, inputs: { TIME: num(1) },
          next: { block: { type: 'ard_builtin_led', fields: { STATE: 'LOW' },
            next: { block: { type: 'ard_wait', fields: { UNIT: 's' }, inputs: { TIME: num(1) } } } } } } },
      } } } },
    ] },
  };

  // ---------- blocks → Arduino C++ ----------
  // Built on Blockly's JavaScript generator (C and JavaScript share if/while/maths syntax);
  // the blocks that differ are replaced below.
  const gen = new javascript.JavascriptGenerator('Arduino');
  Object.assign(gen.forBlock, javascript.javascriptGenerator.forBlock);
  const F = gen.forBlock;
  const v = (block, name, order = O.NONE, def = '0') => gen.valueToCode(block, name, order) || def;
  let setups, decls, funcs, includes;
  const output = (p) => { setups.set(`pin${p}`, `pinMode(${p}, OUTPUT);`); };
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

  F.ard_on_start = () => '';
  F.ard_forever = (block) => gen.statementToCode(block, 'DO').replace(/^ {2}/gm, '');
  F.ard_wait = (block) => {
    const t = v(block, 'TIME', O.MULTIPLICATION, '1');
    return block.getFieldValue('UNIT') === 's' ? `delay(${/^[\d.]+$/.test(t) ? Math.round(parseFloat(t) * 1000) : `${t} * 1000`}); // Wait for ${t} second(s)\n` : `delay(${t});\n`;
  };
  F.ard_wait_until = (block) => `while (!(${v(block, 'COND', O.NONE, 'false')})) {\n  delay(10);\n}\n`;
  F.ard_builtin_led = (block) => { output('LED_BUILTIN'); return `digitalWrite(LED_BUILTIN, ${block.getFieldValue('STATE')});\n`; };
  F.ard_digital_write = (block) => { const p = block.getFieldValue('PIN'); output(p); return `digitalWrite(${p}, ${block.getFieldValue('STATE')});\n`; };
  F.ard_analog_write = (block) => { const p = block.getFieldValue('PIN'); output(p); return `analogWrite(${p}, ${v(block, 'VALUE')});\n`; };
  F.ard_servo = (block) => {
    const p = block.getFieldValue('PIN');
    includes.add('#include <Servo.h>');
    decls.set(`servo${p}`, `Servo servo_${p};`);
    setups.set(`servo${p}`, `servo_${p}.attach(${p});`);
    return `servo_${p}.write(${v(block, 'ANGLE', O.NONE, '90')});\n`;
  };
  F.ard_tone = (block) => {
    const p = block.getFieldValue('PIN');
    const s = v(block, 'SECS', O.MULTIPLICATION, '1');
    const ms = /^[\d.]+$/.test(s) ? String(Math.round(parseFloat(s) * 1000)) : `${s} * 1000`;
    return `tone(${p}, ${v(block, 'FREQ', O.NONE, '440')}, ${ms}); // play tone for ${s} second(s)\n`;
  };
  F.ard_no_tone = (block) => `noTone(${block.getFieldValue('PIN')});\n`;
  F.ard_rgb = (block) => {
    const [r, g, bl] = hex(block.getFieldValue('COLOUR'));
    const pins = ['R', 'G', 'B'].map((k) => block.getFieldValue(k));
    pins.forEach(output);
    return `analogWrite(${pins[0]}, ${r});\nanalogWrite(${pins[1]}, ${g});\nanalogWrite(${pins[2]}, ${bl});\n`;
  };
  F.ard_serial_print = (block) => { setups.set('serial', 'Serial.begin(9600);'); return `Serial.print${block.getFieldValue('NL')}(${v(block, 'TEXT', O.NONE, '""')});\n`; };
  const lcd = () => {
    includes.add('#include <LiquidCrystal_I2C.h>');
    decls.set('lcd', 'LiquidCrystal_I2C lcd(0x27, 16, 2);');
    setups.set('lcd', 'lcd.init();\n  lcd.backlight();');
  };
  F.ard_lcd_print = (block) => { lcd(); return `lcd.setCursor(${block.getFieldValue('COL')}, ${block.getFieldValue('ROW')});\nlcd.print(${v(block, 'TEXT', O.NONE, '""')});\n`; };
  F.ard_lcd_clear = () => { lcd(); return 'lcd.clear();\n'; };
  F.ard_neopixel = (block) => {
    const p = block.getFieldValue('PIN');
    includes.add('#include <Adafruit_NeoPixel.h>');
    decls.set(`strip${p}`, `Adafruit_NeoPixel strip_${p}(8, ${p}, NEO_GRB + NEO_KHZ800);`);
    setups.set(`strip${p}`, `strip_${p}.begin();`);
    const [r, g, bl] = hex(block.getFieldValue('COLOUR'));
    return `strip_${p}.setPixelColor(${v(block, 'INDEX')}, strip_${p}.Color(${r}, ${g}, ${bl}));\nstrip_${p}.show();\n`;
  };
  F.ard_digital_read = (block) => { const p = block.getFieldValue('PIN'); if (!setups.has(`pin${p}`)) setups.set(`pin${p}`, `pinMode(${p}, INPUT);`); return [`digitalRead(${p})`, O.FUNCTION_CALL]; };
  F.ard_button = (block) => { const p = block.getFieldValue('PIN'); setups.set(`pin${p}`, `pinMode(${p}, INPUT_PULLUP);`); return [`digitalRead(${p}) == LOW`, O.EQUALITY]; };
  F.ard_analog_read = (block) => [`analogRead(${block.getFieldValue('PIN')})`, O.FUNCTION_CALL];
  F.ard_ultrasonic = (block) => {
    funcs.set('ultra', `long readUltrasonicDistance(int triggerPin, int echoPin) {
  pinMode(triggerPin, OUTPUT);
  digitalWrite(triggerPin, LOW);
  delayMicroseconds(2);
  digitalWrite(triggerPin, HIGH);  // send a 10 microsecond pulse
  delayMicroseconds(10);
  digitalWrite(triggerPin, LOW);
  pinMode(echoPin, INPUT);
  return pulseIn(echoPin, HIGH);   // how long the echo took, in microseconds
}`);
    const call = `readUltrasonicDistance(${block.getFieldValue('TRIG')}, ${block.getFieldValue('ECHO')})`;
    return [block.getFieldValue('UNIT') === 'cm' ? `0.01723 * ${call}` : `0.00675 * ${call}`, O.MULTIPLICATION];
  };
  F.ard_temp = (block) => [`(analogRead(${block.getFieldValue('PIN')}) * 5.0 / 1023 - 0.5) * 100`, O.MULTIPLICATION];
  F.ard_millis = (block) => (block.getFieldValue('UNIT') === 's' ? ['millis() / 1000.0', O.DIVISION] : ['millis()', O.FUNCTION_CALL]);
  F.ard_serial_available = () => { setups.set('serial', 'Serial.begin(9600);'); return ['Serial.available()', O.FUNCTION_CALL]; };
  F.ard_serial_read = () => { setups.set('serial', 'Serial.begin(9600);'); return ['Serial.read()', O.FUNCTION_CALL]; };
  F.ard_comment = (block) => `// ${block.getFieldValue('TEXT')}\n`;
  F.ard_high_low = (block) => [block.getFieldValue('STATE'), O.ATOMIC];
  F.ard_map = (block) => [`map(${['VALUE', 'FL', 'FH', 'TL', 'TH'].map((k) => v(block, k)).join(', ')})`, O.FUNCTION_CALL];

  // Standard blocks with C spelling.
  F.text = (block) => [JSON.stringify(block.getFieldValue('TEXT')), O.ATOMIC];
  F.text_join = (block) => {
    const parts = [];
    for (let i = 0; i < block.itemCount_; i++) parts.push(`String(${v(block, `ADD${i}`, O.NONE, '""')})`);
    return [parts.length ? parts.join(' + ') : '""', O.ADDITION];
  };
  F.controls_repeat_ext = (block) => {
    const times = v(block, 'TIMES', O.ASSIGNMENT, '0');
    const loopVar = gen.nameDB_.getDistinctName('count', Blockly.Names.NameType.VARIABLE);
    return `for (int ${loopVar} = 0; ${loopVar} < ${times}; ${loopVar}++) {\n${gen.statementToCode(block, 'DO')}}\n`;
  };
  F.controls_for = (block) => {
    const name = gen.getVariableName(block.getFieldValue('VAR'));
    const from = v(block, 'FROM', O.ASSIGNMENT), to = v(block, 'TO', O.ASSIGNMENT), by = v(block, 'BY', O.ASSIGNMENT, '1');
    const down = /^-?[\d.]+$/.test(from) && /^-?[\d.]+$/.test(to) && parseFloat(from) > parseFloat(to);
    const step = by.replace(/^-/, '');
    return `for (${name} = ${from}; ${name} ${down ? '>=' : '<='} ${to}; ${name} ${down ? '-=' : '+='} ${step}) {\n${gen.statementToCode(block, 'DO')}}\n`;
  };
  F.math_change = (block) => `${gen.getVariableName(block.getFieldValue('VAR'))} += ${v(block, 'DELTA', O.ADDITION)};\n`;
  F.math_arithmetic = (block) => {
    const op = block.getFieldValue('OP');
    const ops = { ADD: [' + ', O.ADDITION], MINUS: [' - ', O.SUBTRACTION], MULTIPLY: [' * ', O.MULTIPLICATION], DIVIDE: [' / ', O.DIVISION] };
    if (op === 'POWER') return [`pow(${v(block, 'A')}, ${v(block, 'B')})`, O.FUNCTION_CALL];
    const [s, ord] = ops[op];
    return [`${v(block, 'A', ord)}${s}${v(block, 'B', ord)}`, ord];
  };
  F.math_constrain = (block) => [`constrain(${v(block, 'VALUE')}, ${v(block, 'LOW')}, ${v(block, 'HIGH')})`, O.FUNCTION_CALL];
  F.math_random_int = (block) => [`random(${v(block, 'FROM')}, ${v(block, 'TO', O.ADDITION)} + 1)`, O.FUNCTION_CALL];
  F.math_single = (block) => {
    const op = block.getFieldValue('OP'), x = v(block, 'NUM', O.NONE);
    const fn = { ROOT: 'sqrt', ABS: 'abs', NEG: null, LN: 'log', LOG10: 'log10', EXP: 'exp', POW10: null }[op];
    if (op === 'NEG') return [`-(${x})`, O.UNARY_NEGATION];
    if (op === 'POW10') return [`pow(10, ${x})`, O.FUNCTION_CALL];
    return [`${fn}(${x})`, O.FUNCTION_CALL];
  };
  F.math_round = (block) => [`${{ ROUND: 'round', ROUNDUP: 'ceil', ROUNDDOWN: 'floor' }[block.getFieldValue('OP')]}(${v(block, 'NUM')})`, O.FUNCTION_CALL];
  F.math_modulo = (block) => [`${v(block, 'DIVIDEND', O.MODULUS)} % ${v(block, 'DIVISOR', O.MODULUS)}`, O.MODULUS];

  const indent = (code) => code.replace(/^(?=.)/gm, '  ');

  function generate(workspace) {
    setups = new Map(); decls = new Map(); funcs = new Map(); includes = new Set();
    gen.init(workspace);
    let setupCode = '', loopCode = '';
    for (const block of workspace.getTopBlocks(true)) {
      if (block.outputConnection) continue; // loose value blocks do nothing
      const code = gen.blockToCode(block);
      if (typeof code !== 'string') continue;
      if (block.type === 'ard_on_start') setupCode += code; else loopCode += code;
    }
    const vars = workspace.getAllVariables().map((x) => `int ${gen.getVariableName(x.getId())} = 0;`);
    const head = [...includes].join('\n');
    const body = [...vars, ...decls.values()].join('\n');
    const helpers = [...funcs.values()].join('\n\n');
    const setupLines = [...setups.values()].map((l) => `${l}\n`).join('');
    return [head, body, helpers,
      `void setup()\n{\n${indent(setupLines + setupCode)}}`,
      `void loop()\n{\n${indent(loopCode)}}`]
      .filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
  }

  CC.arduinoBlocks = { toolbox, generate, STARTER };
})();
