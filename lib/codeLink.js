/**
 * Code ↔ circuit link: which board pins the sketch uses, and whether that matches the wiring.
 *
 * The sketch is read, not run: comments and strings are blanked, simple pin names are resolved
 * (#define, const/int/byte/uint8_t … = literal, A0, LED_BUILTIN), and calls that take a pin are
 * collected. A pin given by anything more dynamic (a loop variable, an array) is left alone — the
 * checks only speak about pins they could resolve.
 *
 * Fixes are text edits ({ file, start, end, text }) that the editor shows in a diff before applying.
 */

import { getComponentDef } from "./components.js";
import { partNames } from "./names.js";
import { parsePinRef } from "./schema.js";

/* ───────────── reading the sketch ───────────── */

/** Same length as the source, with comments and string/char literals replaced by spaces. */
export function blankCommentsAndStrings(src) {
  const out = src.split("");
  let i = 0;
  const n = src.length;
  const blank = (a, b) => {
    for (let k = a; k < b; k += 1) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? n : e;
      blank(i, end);
      i = end;
    } else if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? n : e + 2;
      blank(i, end);
      i = end;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < n && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      blank(i + 1, Math.min(k, n));
      i = k + 1;
    } else i += 1;
  }
  return out.join("");
}

const PIN_FUNCS = ["pinMode", "digitalWrite", "digitalRead", "analogWrite", "analogRead", "tone", "noTone", "pulseIn", "ledcAttachPin", "ledcAttach", "digitalPinToInterrupt"];
const INT_TYPES = "(?:unsigned\\s+)?(?:int|byte|uint8_t|uint16_t|uint32_t|int8_t|int16_t|short|long|pin_size_t|gpio_num_t|size_t)";
const MODES = { OUTPUT: "output", INPUT: "input", INPUT_PULLUP: "pullup", INPUT_PULLDOWN: "pulldown" };

/** Split "a, f(b, c), d" at top-level commas, keeping each argument's offset. */
function splitArgs(text, base) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= text.length; i += 1) {
    const c = text[i];
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    if ((c === "," && depth === 0) || i === text.length) {
      const raw = text.slice(start, i);
      const lead = raw.length - raw.trimStart().length;
      const t = raw.trim();
      out.push({ text: t, start: base + start + lead, end: base + start + lead + t.length });
      start = i + 1;
    }
  }
  return out;
}

/** Arguments of the call whose "(" is at `open`. */
function callArgs(clean, open) {
  let depth = 0;
  for (let i = open; i < clean.length; i += 1) {
    if (clean[i] === "(") depth += 1;
    else if (clean[i] === ")") {
      depth -= 1;
      if (depth === 0) return splitArgs(clean.slice(open + 1, i), open + 1);
    }
  }
  return null;
}

/** Brace depth at every position of (comment-free) source. */
function braceDepths(clean) {
  const out = new Int32Array(clean.length + 1);
  let d = 0;
  for (let i = 0; i < clean.length; i += 1) {
    out[i] = d;
    if (clean[i] === "{") d += 1;
    else if (clean[i] === "}") d = Math.max(0, d - 1);
  }
  out[clean.length] = d;
  return out;
}

const lineAt = (src, pos) => {
  let line = 1;
  for (let i = 0; i < pos && i < src.length; i += 1) if (src[i] === "\n") line += 1;
  return line;
};

/**
 * @param {Array<{ name: string; content: string }>} files
 * @returns {{
 *   names: Map<string, { value: string; file: string; start: number; end: number }>,
 *   calls: Array<{ fn: string; file: string; line: number; arg: { text: string; start: number; end: number }; args: any[] }>,
 *   serial: boolean, wire: boolean, wifi: boolean, includes: string[]
 * }}
 */
export function scanSketch(files) {
  const names = new Map();
  const calls = [];
  const includes = [];
  let serial = false;
  let wire = false;
  let wifi = false;
  for (const f of files || []) {
    if (!/\.(ino|cpp|c|h)$/i.test(f.name)) continue;
    const src = f.content || "";
    const clean = blankCommentsAndStrings(src);
    // #include lines keep their <…> (not a string); "…" includes were blanked, read them from src.
    for (const m of src.matchAll(/^[ \t]*#\s*include\s*[<"]([^>"]+)[>"]/gm)) includes.push(m[1]);
    if (/\bSerial\s*\.\s*begin\s*\(/.test(clean)) serial = true;
    if (/\bWire\s*\.\s*begin\s*\(/.test(clean)) wire = true;
    if (/\bWiFi\s*\.\s*(begin|softAP)\s*\(/.test(clean)) wifi = true;

    for (const m of clean.matchAll(/^([ \t]*#\s*define[ \t]+)([A-Za-z_]\w*)([ \t]+)([^\n]+?)[ \t]*$/gm)) {
      const value = m[4].trim().replace(/^\((.*)\)$/, "$1");
      const vStart = m.index + m[1].length + m[2].length + m[3].length;
      names.set(m[2], { value, file: f.name, start: vStart, end: vStart + m[4].length });
    }
    const decl = new RegExp(`\\b(?:static\\s+)?(?:const\\s+|constexpr\\s+)?(?:static\\s+)?${INT_TYPES}\\s+(?:const\\s+)?([^;(){}]+);`, "g");
    const depth = braceDepths(clean);
    for (const m of clean.matchAll(decl)) {
      // Plain variables only at file level: a loop's `int i = 0` is not a pin name.
      if (!/\b(const|constexpr)\b/.test(m[0]) && depth[m.index] > 0) continue;
      const body = m[1];
      const bodyStart = m.index + m[0].indexOf(body);
      for (const part of splitArgs(body, bodyStart)) {
        const eq = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(part.text);
        if (!eq) continue;
        const value = eq[2].trim();
        const vStart = part.start + part.text.lastIndexOf(eq[2]);
        if (!names.has(eq[1])) names.set(eq[1], { value, file: f.name, start: vStart, end: vStart + value.length });
      }
    }

    const fnRe = new RegExp(`\\b(${PIN_FUNCS.join("|")})\\s*\\(`, "g");
    for (const m of clean.matchAll(fnRe)) {
      const open = m.index + m[0].length - 1;
      const args = callArgs(clean, open);
      if (!args?.length || !args[0].text) continue;
      calls.push({ fn: m[1], file: f.name, line: lineAt(src, m.index), arg: args[0], args });
    }
    // servo.attach(pin), and constructors that take a pin: DHT dht(pin, …), Adafruit_NeoPixel strip(n, pin, …)
    for (const m of clean.matchAll(/\.\s*attach\s*\(/g)) {
      const args = callArgs(clean, m.index + m[0].length - 1);
      if (args?.[0]?.text) calls.push({ fn: "servo", file: f.name, line: lineAt(src, m.index), arg: args[0], args });
    }
    for (const m of clean.matchAll(/\b(DHT|Adafruit_NeoPixel)\s+\w+\s*\(/g)) {
      const args = callArgs(clean, m.index + m[0].length - 1);
      const arg = m[1] === "DHT" ? args?.[0] : args?.[1];
      if (arg?.text) calls.push({ fn: m[1] === "DHT" ? "dht" : "neopixel", file: f.name, line: lineAt(src, m.index), arg, args });
    }
    // Library objects that take pins (Wave 1): which arguments are pins.
    for (const m of clean.matchAll(/\b(TM1637Display|LedControl|LiquidCrystal|Stepper|OneWire)\s+\w+\s*(?:=\s*\1\s*)?\(/g)) {
      const args = callArgs(clean, m.index + m[0].length - 1) || [];
      const idx = { TM1637Display: [0, 1], LedControl: [0, 1, 2], LiquidCrystal: args.map((_, i) => i), Stepper: args.slice(1).map((_, i) => i + 1), OneWire: [0] }[m[1]];
      for (const i of idx) if (args[i]?.text) calls.push({ fn: "library", file: f.name, line: lineAt(src, m.index), arg: args[i], args: [args[i]] });
    }
    for (const m of clean.matchAll(/\b(?:IrReceiver\s*\.\s*begin|shiftOut|shiftIn)\s*\(/g)) {
      const args = callArgs(clean, m.index + m[0].length - 1) || [];
      const n = /^shift/.test(m[0]) ? 2 : 1;
      for (const a of args.slice(0, n)) if (a?.text) calls.push({ fn: "library", file: f.name, line: lineAt(src, m.index), arg: a, args: [a] });
    }
    // Keypad(makeKeymap(keys), rowPins, colPins, …): the pins are in the two byte arrays.
    for (const m of clean.matchAll(/\bKeypad\s*\(\s*makeKeymap\s*\([^)]*\)\s*,\s*(\w+)\s*,\s*(\w+)/g)) {
      for (const arr of [m[1], m[2]]) {
        const d = new RegExp(`\\b${arr}\\s*\\[[^\\]]*\\]\\s*=\\s*\\{`).exec(clean);
        if (!d) continue;
        const open = d.index + d[0].length;
        const close = clean.indexOf("}", open);
        for (const a of splitArgs(clean.slice(open, close), open)) if (a.text) calls.push({ fn: "library", file: f.name, line: lineAt(src, a.start), arg: a, args: [a] });
      }
    }
  }
  return { names, calls, serial, wire, wifi, includes };
}

/* ───────────── pin names → board pins ───────────── */

const ESP32_ANALOG = { A0: 36, A3: 39, A4: 32, A5: 33, A6: 34, A7: 35, A10: 4, A11: 0, A12: 2, A13: 15, A14: 13, A15: 12, A16: 14, A17: 27, A18: 25, A19: 26 };

/**
 * Resolve a pin expression to a token ("13", "A0", "LED_BUILTIN") and the name that carried it.
 * @returns {{ token: string; via: string | null; def: any } | null}
 */
export function resolvePin(scan, text) {
  let t = text.trim();
  let via = null;
  let def = null;
  for (let depth = 0; depth < 6; depth += 1) {
    t = t.replace(/^\((.*)\)$/, "$1").trim();
    if (/^\d+$/.test(t) || /^A\d{1,2}$/.test(t) || t === "LED_BUILTIN") return { token: t, via, def };
    const gpio = /^(?:GPIO_NUM_|GPIO)(\d+)$/.exec(t);
    if (gpio) return { token: gpio[1], via, def };
    if (!/^[A-Za-z_]\w*$/.test(t) || !scan.names.has(t)) return null;
    if (!via) {
      via = t;
      def = scan.names.get(t);
    }
    t = scan.names.get(t).value;
  }
  return null;
}

/**
 * Board pin id for a code token. `analog` is true for analogRead (on AVR, analogRead(2) means A2).
 * @returns {string | null}
 */
export function boardPinFor(board, token, { analog = false } = {}) {
  if (!board) return null;
  const pins = board.pins;
  const byGpio = (g) => Object.keys(pins).find((id) => pins[id].gpio === g && !pins[id].alias) || null;
  if (board.family === "esp32") {
    if (token === "LED_BUILTIN") return byGpio(2);
    if (/^A\d+$/.test(token)) return ESP32_ANALOG[token] !== undefined ? byGpio(ESP32_ANALOG[token]) : null;
    return byGpio(Number(token));
  }
  if (token === "LED_BUILTIN") return "D13";
  if (/^A\d+$/.test(token)) return pins[token] ? token : null;
  const n = Number(token);
  if (analog && n < 8) return pins[`A${n}`] ? `A${n}` : null;
  if (n >= 14) return pins[`A${n - 14}`] ? `A${n - 14}` : null;
  return pins[`D${n}`] ? `D${n}` : null;
}

/** What code writes for a board pin (the inverse of boardPinFor). */
export function codeTokenFor(board, pinId) {
  const p = board?.pins?.[pinId];
  if (!p) return null;
  if (board.family === "esp32") return String(p.gpio);
  if (/^A\d$/.test(pinId)) return pinId;
  return String(p.gpio);
}

/**
 * Every pin the sketch uses, resolved to board pins.
 * @returns {Map<string, { pin: string; uses: Array<{ fn: string; file: string; line: number; arg: any; args: any[]; via: string | null; def: any; token: string }>; mode: string | null; writesHigh: boolean; writes: boolean; analogWrite: boolean; analogRead: boolean; tone: boolean; reads: boolean }>}
 */
export function pinUsage(scan, board) {
  const out = new Map();
  for (const call of scan.calls) {
    const r = resolvePin(scan, call.arg.text);
    if (!r) continue;
    const pin = boardPinFor(board, r.token, { analog: call.fn === "analogRead" });
    const key = pin || `?${r.token}`;
    if (!out.has(key)) out.set(key, { pin, token: r.token, uses: [], mode: null, writesHigh: false, writes: false, analogWrite: false, analogRead: false, tone: false, reads: false, other: false });
    const u = out.get(key);
    u.uses.push({ ...call, via: r.via, def: r.def, token: r.token });
    const second = call.args[1]?.text;
    if (call.fn === "pinMode" && MODES[second]) u.mode = u.mode && u.mode !== MODES[second] ? u.mode : MODES[second];
    if (call.fn === "digitalWrite") {
      u.writes = true;
      if (second === "HIGH" || second === "1" || second === "true") u.writesHigh = true;
    }
    if (call.fn === "analogWrite" || call.fn === "ledcAttachPin" || call.fn === "ledcAttach") u.analogWrite = true;
    if (call.fn === "analogRead") u.analogRead = true;
    if (call.fn === "tone" || call.fn === "noTone") u.tone = true;
    if (call.fn === "digitalRead" || call.fn === "pulseIn" || call.fn === "digitalPinToInterrupt") u.reads = true;
    if (call.fn === "servo" || call.fn === "dht" || call.fn === "neopixel" || call.fn === "library") u.other = u.other || call.fn;
  }
  return out;
}

/** Whether the sketch drives this pin as an output. */
const drives = (u) => u.mode === "output" || u.writes || u.analogWrite || u.tone || u.other === "servo" || u.other === "neopixel";

/**
 * Pin states for Simulate, taken from the sketch: OUTPUT → HIGH if the code ever writes HIGH,
 * else LOW; INPUT / INPUT_PULLUP / INPUT_PULLDOWN as written.
 * @returns {Record<string, string>} board pin ref → mode
 */
export function pinStatesFromCode(scan, board, boardInst) {
  const out = {};
  if (!board || !boardInst) return out;
  for (const u of pinUsage(scan, board).values()) {
    if (!u.pin) continue;
    const ref = `${boardInst}.${u.pin}`;
    if (u.mode && u.mode !== "output") out[ref] = u.mode;
    else if (drives(u)) out[ref] = u.writesHigh || u.analogWrite || u.tone ? "high" : "low";
  }
  return out;
}

/* ───────────── what the circuit puts on a pin ───────────── */

const OUTPUT_PARTS = new Set(["led", "rgb-led", "buzzer", "dc-motor"]);
const INPUT_PARTS = new Set(["push-button", "slide-switch", "potentiometer", "ldr"]);

/** Words people use in pin names for each part. */
const NAME_HINTS = {
  led: ["led"],
  "rgb-led": ["rgb", "red", "green", "blue"],
  buzzer: ["buzz", "bz", "beep", "tone", "speaker"],
  "push-button": ["button", "btn", "switch", "key"],
  "slide-switch": ["switch", "sw"],
  potentiometer: ["pot", "knob"],
  ldr: ["ldr", "light", "photo"],
  servo: ["servo"],
  relay: ["relay"],
  "dc-motor": ["motor"],
  "npn-transistor": ["motor", "transistor", "base", "fan"],
  "hc-sr04": ["trig", "echo", "sonar", "ultra", "dist"],
  dht22: ["dht", "temp", "hum"],
  pir: ["pir", "motion"],
  "ir-sensor": ["ir", "obstacle"],
  lm35: ["lm35", "temp"],
  "led-strip": ["strip", "pixel", "neo", "ws2812"]
};

/**
 * Parts on a board pin's net, looking one resistor further (GPIO → resistor → LED).
 * @returns {Array<{ inst: string; type: string; pin: string; role: string; via: string | null }>}
 */
export function attachedTo(circuit, netlist, ref) {
  const root = netlist.netOf(ref);
  if (!root) return [];
  const self = parsePinRef(ref).inst;
  const out = [];
  const seen = new Set([root]);
  const visit = (net, via) => {
    for (const r of netlist.partPins(net)) {
      const p = netlist.pinOf(r);
      if (!p || p.comp.id === self) continue;
      out.push({ inst: p.comp.id, type: p.def.type, pin: p.pin.id, role: p.pin.role, via });
      if (!via && p.def.type === "resistor") {
        const other = netlist.netOf(`${p.comp.id}.${p.pin.id === "1" ? "2" : "1"}`);
        // Stop at supply and ground nets: a pull-up / pull-down resistor doesn't "attach" everything on GND.
        const supplyNet = other && netlist.partPins(other).some((x) => ["ground", "power-out"].includes(netlist.pinOf(x)?.pin.role));
        if (other && !seen.has(other) && !supplyNet) {
          seen.add(other);
          visit(other, p.comp.id);
        }
      }
    }
  };
  visit(root, null);
  return out;
}

function classify(att) {
  let out = false;
  let inp = false;
  for (const a of att) {
    if (a.type === "resistor") continue;
    if (OUTPUT_PARTS.has(a.type) || a.role === "signal-in" || (a.type === "npn-transistor" && a.pin === "b")) out = true;
    if (INPUT_PARTS.has(a.type) || a.role === "signal-out" || a.role === "analog-out") inp = true;
  }
  return { out, inp };
}

/* ───────────── checks ───────────── */

const partName = (circuit, inst) => partNames(circuit).get(inst) || inst;

/**
 * @param {{ circuit: any; netlist: any; board: any; files: Array<{ name: string; content: string }> }} input
 *        `board` is the project's board profile.
 * @returns {{ boardInst: string | null; usage: Map<string, any>; issues: any[]; scan: any }}
 */
export function checkCodeLink({ circuit, netlist, board, files }) {
  const scan = scanSketch(files);
  const issues = [];
  const comp = board && circuit.components.find((c) => c.type === board.componentType);
  if (!board || !comp) return { boardInst: null, usage: new Map(), issues, scan };
  const inst = comp.id;
  const usage = pinUsage(scan, board);
  const def = getComponentDef(comp.type);

  const push = (severity, code, title, detail, { pins = [], fix = null, at = null, components = [inst] } = {}) => {
    issues.push({ id: `code:${code}:${pins.join(",")}:${at?.line || ""}`, severity, code, title, detail, fix, components, pins, at });
  };
  const atOf = (u) => ({ file: u.uses[0].file, line: u.uses[0].line });

  // Wiring per board pin.
  const wired = new Map();
  for (const pin of def.pins) {
    if (pin.role !== "gpio" || board.pins[pin.id]?.alias) continue;
    const att = attachedTo(circuit, netlist, `${inst}.${pin.id}`);
    if (att.length) wired.set(pin.id, { att, ...classify(att) });
  }
  const usedPins = new Set([...usage.values()].map((u) => u.pin).filter(Boolean));
  const i2cPins = new Set([board.i2c?.sda, board.i2c?.scl]);
  const serialPins = new Set(Object.keys(board.pins).filter((id) => board.pins[id].serial));

  /** A wired pin the code doesn't use that suits this use — only when exactly one fits. */
  const suggestFor = (u) => {
    const fits = [...wired.entries()].filter(([id, w]) => {
      if (usedPins.has(id) || serialPins.has(id)) return false;
      if (scan.wire && i2cPins.has(id)) return false;
      const meta = board.pins[id];
      if (drives(u) && (meta.inputOnly || !w.out)) return false;
      if (!drives(u) && (u.reads || u.analogRead || u.mode) && !w.inp) return false;
      if (u.analogWrite && !meta.caps.includes("pwm")) return false;
      if (u.analogRead && !meta.caps.includes("adc")) return false;
      return true;
    });
    if (fits.length === 1) return fits[0][0];
    // Several fit: take the one whose part the code's name points at (LED_PIN → the LED).
    const name = (u.uses.find((x) => x.via)?.via || "").toLowerCase();
    if (!name) return null;
    const named = fits.filter(([, w]) =>
      w.att.some((a) => {
        if (a.type === "resistor") return false;
        const c = circuit.components.find((x) => x.id === a.inst);
        const words = [...(NAME_HINTS[a.type] || []), a.inst.toLowerCase(), String(c?.label || "").toLowerCase()].filter(Boolean);
        return words.some((wd) => name.includes(wd));
      })
    );
    return named.length === 1 ? named[0][0] : null;
  };

  /** Edits that move every use of `u` to board pin `to`. */
  const moveEdits = (u, to) => {
    const token = codeTokenFor(board, to);
    const viaNames = new Set(u.uses.map((x) => x.via).filter(Boolean));
    const edits = [];
    for (const name of viaNames) {
      const d = scan.names.get(name);
      edits.push({ file: d.file, start: d.start, end: d.end, text: token });
    }
    for (const x of u.uses) if (!x.via) edits.push({ file: x.file, start: x.arg.start, end: x.arg.end, text: token });
    return edits;
  };

  for (const u of usage.values()) {
    if (!u.pin) {
      push("warning", "code-unknown-pin", `Pin ${u.token} isn't on the ${board.name}`, `The sketch uses pin ${u.token}, which this board doesn't have${board.family === "esp32" ? " (or can't use)" : ""}.`, { at: atOf(u) });
      continue;
    }
    const meta = board.pins[u.pin];
    const ref = `${inst}.${u.pin}`;
    const label = `${u.pin}${u.uses[0].via ? ` (${u.uses[0].via})` : ""}`;
    const w = wired.get(u.pin);

    if (meta.inputOnly && drives(u)) {
      push("error", "code-input-only", `${label} can't be an output`, meta.analogOnly ? `${u.pin} is analog input only — it can't drive anything or be a digital pin.` : `${u.pin} is input only on the ESP32: it can't drive an LED, buzzer, relay or servo.`, { pins: [ref], at: atOf(u) });
    }
    if (u.analogWrite && !meta.caps.includes("pwm")) {
      push("warning", "code-no-pwm", `analogWrite on ${label} won't dim`, `${u.pin} has no PWM. On this board use ${board.family === "avr" ? "3, 5, 6, 9, 10 or 11" : "a pin that can output"} — values below 128 turn it fully off, 128 and up fully on.`, { pins: [ref], at: atOf(u) });
    }
    if (u.analogRead && !meta.caps.includes("adc")) {
      push("error", "code-no-adc", `analogRead on ${label} won't work`, `${u.pin} isn't an analog input on the ${board.name}.`, { pins: [ref], at: atOf(u) });
    } else if (u.analogRead && scan.wifi && meta.caps.includes("adc2")) {
      push("warning", "code-adc2-wifi", `${label} can't read analog while Wi‑Fi is on`, "ADC2 pins stop working for analogRead once Wi‑Fi starts. Use GPIO 32–39 (ADC1).", { pins: [ref], at: atOf(u) });
    }
    if (scan.serial && serialPins.has(u.pin)) {
      push("warning", "code-serial-pin", `${label} is the USB serial line`, "The sketch also uses Serial, which needs this pin. Uploads and the Serial Monitor can fail; move it to another pin.", { pins: [ref], at: atOf(u) });
    }
    if (u.writes && !u.mode && !u.analogWrite) {
      push("info", "code-no-pinmode", `${label} is written without pinMode`, `Add pinMode(${u.uses[0].via || u.token}, OUTPUT) in setup() — without it the pin only switches its weak pull-up, so an LED glows faintly.`, { pins: [ref], at: atOf(u) });
    }

    // LED_BUILTIN is the board's own LED: it needs no wiring.
    if (!w && u.token === "LED_BUILTIN") continue;
    if (!w) {
      const to = suggestFor(u);
      push("warning", "code-unwired", `The sketch uses ${label}, but nothing is wired to it`, to ? `${to} is wired and the sketch doesn't use it — did you mean ${to}?` : "Wire the part to this pin, or change the pin in the code.", {
        pins: [ref],
        at: atOf(u),
        fix: to ? { label: `Use ${to} in the code`, pin: to, edits: moveEdits(u, to) } : null
      });
      continue;
    }

    // Mode vs what's on the pin.
    const outs = w.att.filter((a) => OUTPUT_PARTS.has(a.type) || a.role === "signal-in");
    const ins = w.att.filter((a) => INPUT_PARTS.has(a.type) || a.role === "signal-out" || a.role === "analog-out");
    if (w.out && !w.inp && !drives(u) && (u.mode === "input" || u.mode === "pullup" || u.mode === "pulldown")) {
      push("warning", "code-mode-output", `${label} drives ${partName(circuit, outs[0]?.inst || w.att[0].inst)}, but the sketch sets it as an input`, "Use pinMode(…, OUTPUT) to drive it.", { pins: [ref], at: atOf(u), components: [inst, ...(outs[0] ? [outs[0].inst] : [])] });
    }
    if (w.inp && !w.out && u.writes && (!u.mode || u.mode === "output")) {
      const src = ins[0];
      push("warning", "code-mode-input", `${label} writes to a pin ${partName(circuit, src?.inst || w.att[0].inst)} also drives`, `${src?.type === "push-button" ? "Pressing the button while the pin is HIGH shorts it to the other side." : "Two outputs on one line fight each other."} Read it with digitalRead() instead.`, { pins: [ref], at: atOf(u), components: [inst, ...(src ? [src.inst] : [])] });
    }
    // A button straight to GND, read with plain INPUT and no resistor on the pin.
    if (u.mode === "input") {
      const btn = w.att.find((a) => (a.type === "push-button" || a.type === "slide-switch") && !a.via);
      const hasResistor = w.att.some((a) => a.type === "resistor" && !a.via);
      if (btn && !hasResistor) {
        const pm = u.uses.find((x) => x.fn === "pinMode");
        push("warning", "code-needs-pullup", `${label} reads a ${btn.type === "push-button" ? "button" : "switch"} with plain INPUT`, "With nothing holding it, the pin floats while the button is up and reads random values. Use INPUT_PULLUP (pressed reads LOW).", {
          pins: [ref],
          at: atOf(u),
          components: [inst, btn.inst],
          fix: pm?.args[1] ? { label: "Use INPUT_PULLUP", edits: [{ file: pm.file, start: pm.args[1].start, end: pm.args[1].end, text: "INPUT_PULLUP" }] } : null
        });
      }
    }
  }

  // Wired parts the sketch never touches.
  const anyUse = [...usage.values()].some((u) => u.pin);
  for (const [pinId, w] of wired) {
    if (usedPins.has(pinId)) continue;
    if (scan.wire && i2cPins.has(pinId)) continue;
    if (!w.out && !w.inp) continue;
    const ref = `${inst}.${pinId}`;
    const first = w.att.find((a) => a.type !== "resistor") || w.att[0];
    push("info", "code-unused-pin", `${partName(circuit, first.inst)} is wired to ${pinId}, which the sketch doesn't use`, anyUse ? "Use this pin in the code, or check the wiring." : "The sketch doesn't use any pin yet. “From circuit” in the code panel can write a starting sketch.", { pins: [ref], components: [inst, first.inst] });
  }

  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  return { boardInst: inst, usage, issues, scan };
}

/** Apply text edits to a file's content (edits must not overlap). */
export function applyEdits(content, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = content;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}
