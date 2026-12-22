/**
 * Step checks for the guided projects. Each builder returns `(q, f) => result`, where `q` is a
 * query (lib/learn/query.js) and `f` the facts found by earlier checks (which LED, on which pin).
 *
 *   result = { ok: true } or { ok: false, hint, parts?, pins?, concept? }
 *
 * Hints name the exact part, leg and hole ("LED 1 is backwards: its long leg (anode) is in e10, on
 * the GND side"), so a student can fix the bench without guessing. `parts` / `pins` are what
 * "Show me" highlights; `concept` opens a concept card (lib/learn/concepts.js).
 */

import { COMPONENT_CATEGORIES, getComponentDef } from "../components.js";

export const pass = (extra = {}) => ({ ok: true, ...extra });
export const fail = (hint, { parts = [], pins = [], concept = null } = {}) => ({ ok: false, hint, parts, pins, concept });

/** The library group a part is listed under ("Output devices"). */
function libraryGroup(type) {
  const cat = getComponentDef(type)?.category;
  return COMPONENT_CATEGORIES.find((c) => c.id === cat)?.label || null;
}
/** "the parts library (Output devices)" */
const lib = (type) => `the parts library${libraryGroup(type) ? ` (${libraryGroup(type)})` : ""}`;

/** The first failing check, or a pass (facts from every check stay in `f`). */
export const all = (...checks) => (q, f) => {
  for (const c of checks) {
    const r = c(q, f);
    if (!r.ok) return r;
  }
  return pass();
};

/** A part that isn't taken by an earlier check (so two LEDs are told apart). */
function unclaimed(q, f, type, where = () => true) {
  f._claimed = f._claimed || new Set();
  return q.parts(type).filter((c) => !f._claimed.has(c.id) && where(c));
}
function claim(f, id) {
  f._claimed = f._claimed || new Set();
  f._claimed.add(id);
}

/**
 * Parts on the bench: [{ type, n?, what, where?(comp) }]. "what" is how the step names them
 * ("a red LED", "a 220 Ω resistor").
 */
export function hasParts(list) {
  return (q) => {
    for (const item of list) {
      const have = q.parts(item.type).filter((c) => !item.where || item.where(c)).length;
      const need = item.n || 1;
      if (have < need) {
        const group = libraryGroup(item.type);
        const from = `from the parts library${group ? ` (${group})` : ""}`;
        const push = `push ${need - have > 1 ? "them" : "it"} into the breadboard`;
        // "Add 3 × 220 Ω resistors" (a count before a value reads better with ×), "Add an LED".
        const count = need > 1 ? (/^\d/.test(item.what) ? `${need} × ` : `${need} `) : "";
        if (!have) return fail(`Add ${count}${item.what} ${from}, and ${push}.`);
        return fail(`This step needs ${need} ${item.what.replace(/^(an?|the) /, "")}, and ${have} ${have === 1 ? "is" : "are"} on the bench. Add ${need - have} more ${from}, and ${push}.`);
      }
    }
    return pass();
  };
}

/* ───────────── LEDs ───────────── */

function resistorHint(q, id, ohms, ledName) {
  if (ohms < 150) return fail(`${q.name(id)} is only ${ohms} Ω, so too much current flows through ${ledName}. Use 220 Ω (red-red-brown) or more.`, { parts: [id], concept: "led-resistor" });
  if (ohms > 2200) return fail(`${q.name(id)} is ${ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`}, so ${ledName} will be very dim. Use 220 Ω – 1 kΩ.`, { parts: [id], concept: "led-resistor" });
  return null;
}

/**
 * An LED from a GPIO, through a resistor, to GND. Facts: f[key] = { id, pin, resistor }.
 * @param {{ key?: string; color?: string; pwm?: boolean; label?: string }} opts
 */
export function ledCircuit({ key = "led", color = null, pwm = false, label = null } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, "led", (c) => !color || c.properties?.color === color);
    const what = label || (color ? `a ${color} LED` : "an LED");
    if (!cands.length) return fail(`Add ${what} from ${lib("led")}.`);
    let best = null;
    for (const c of cands) {
      const r = checkLed(q, c.id, { pwm });
      if (r.ok) {
        f[key] = { id: c.id, pin: r.pin, resistor: r.resistor };
        claim(f, c.id);
        return pass();
      }
      if (!best || r.score > best.score) best = r;
    }
    return best;
  };
}

function checkLed(q, id, { pwm }) {
  const a = `${id}.anode`;
  const k = `${id}.cathode`;
  const nm = q.name(id);
  const pinA = q.reach(a);
  const pinK = q.reach(k);
  const gndA = q.reachGround(a);
  const gndK = q.reachGround(k);
  if ((pinK && (gndA || q.supply(a))) || (q.supply(k) && gndA)) {
    return { ...fail(`${nm} is backwards: its long leg (${q.where(a)}) must face the pin and its short leg (${q.where(k)}) must face GND. Swap the legs.`, { parts: [id], pins: [a, k], concept: "led" }), score: 2 };
  }
  if (!q.connected(a) && !q.connected(k)) {
    return { ...fail(`${nm} isn't connected yet. Push its legs into two different columns of the breadboard, then wire each column.`, { parts: [id], concept: "breadboard" }), score: 0 };
  }
  if (!pinA) {
    if (q.supply(a)) return { ...fail(`${nm}'s long leg (${q.where(a)}) goes to ${q.supply(a)}, so it's always on. Connect it through the resistor to a digital pin instead, so the sketch can switch it.`, { parts: [id], pins: [a] }), score: 1 };
    const rs = q.resistorsOn(a)[0];
    if (rs) return { ...fail(`${nm}'s long leg (${q.where(a)}) reaches ${q.name(rs.id)}, but the resistor's other end isn't wired to a board pin yet. Run a jumper from that column to a digital pin.`, { parts: [id, rs.id], pins: [rs.other] }), score: 1 };
    return { ...fail(`${nm}'s long leg (${q.where(a)}) doesn't reach a board pin. Connect it through a 220 Ω resistor to a digital pin.`, { parts: [id], pins: [a], concept: "led-resistor" }), score: 1 };
  }
  if (!gndK) {
    return { ...fail(`${nm}'s short leg (${q.where(k)}) isn't connected to GND. Wire its column to the − rail (blue line) and the − rail to a GND pin on the board.`, { parts: [id], pins: [k], concept: "breadboard" }), score: 2 };
  }
  if (!pinA.via && !gndK.via) {
    return { ...fail(`There's no resistor between ${pinA.pin} and ${nm}, so too much current would flow. Put a 220 Ω resistor in series with it.`, { parts: [id], pins: [a], concept: "led-resistor" }), score: 2 };
  }
  const resistor = pinA.via || gndK.via;
  const bad = resistorHint(q, resistor, pinA.via ? pinA.ohms : gndK.ohms, nm);
  if (bad) return { ...bad, score: 3 };
  if (pwm && !q.pwm(pinA.pin)) {
    return { ...fail(`${nm} is on ${pinA.pin}, which can't fade. analogWrite() needs a PWM pin, marked ~ on the board: D3, D5, D6, D9, D10 or D11.`, { parts: [id], pins: [`${q.inst}.${pinA.pin}`], concept: "pwm" }), score: 3 };
  }
  return { ok: true, pin: pinA.pin, resistor };
}

/* ───────────── inputs ───────────── */

/**
 * A push-button between a GPIO and GND (INPUT_PULLUP), or between 5 V and a GPIO with a pull-down
 * resistor. Facts: f[key] = { id, pin, mode: "pullup" | "pulldown" }.
 */
export function buttonCircuit({ key = "button" } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, "push-button");
    if (!cands.length) return fail(`Add a push-button from ${lib("push-button")} and push it across the middle gap of the breadboard.`);
    let best = null;
    for (const c of cands) {
      const r = checkButton(q, c.id);
      if (r.ok) {
        f[key] = { id: c.id, pin: r.pin, mode: r.mode };
        claim(f, c.id);
        return pass();
      }
      if (!best || r.score > best.score) best = r;
    }
    return best;
  };
}

function checkButton(q, id) {
  const nm = q.name(id);
  const sides = [
    [`${id}.1a`, "1"],
    [`${id}.2a`, "2"]
  ];
  const pinSide = sides.find(([ref]) => q.signalPin(ref));
  if (!pinSide) {
    if (!sides.some(([ref]) => q.connected(ref))) return { ...fail(`${nm} isn't connected yet. Push it across the middle gap, then wire one side to a digital pin and the other side to GND.`, { parts: [id], concept: "button" }), score: 0 };
    return { ...fail(`Neither side of ${nm} is wired to a board pin. Run a jumper from one side's column to a digital pin such as D2.`, { parts: [id], concept: "button" }), score: 1 };
  }
  const [pref, pside] = pinSide;
  const pin = q.signalPin(pref);
  const [oref] = sides.find(([, s]) => s !== pside);
  if (q.isGround(pref)) return { ...fail(`Both ${pin} and GND go to side ${pside} of ${nm}. Legs ${pside}a and ${pside}b are joined inside the button, so pressing it changes nothing. Move the GND wire to the other side.`, { parts: [id], pins: [pref], concept: "button" }), score: 2 };
  if (q.isGround(oref)) return { ok: true, pin, mode: "pullup" };
  if (q.supply(oref)) {
    const down = q.resistorsOn(pref).find((r) => q.isGround(r.other));
    if (down) return { ok: true, pin, mode: "pulldown" };
    return { ...fail(`${nm} connects ${pin} to ${q.supply(oref)} when pressed, but nothing pulls ${pin} LOW when it's released, so it floats. Add a 10 kΩ resistor from ${pin} to GND — or wire the other side to GND instead of 5 V and use INPUT_PULLUP.`, { parts: [id], pins: [pref], concept: "pull-up" }), score: 2 };
  }
  return { ...fail(`The other side of ${nm} (${q.where(oref)}) isn't connected. Wire it to GND, so pressing the button pulls ${pin} LOW.`, { parts: [id], pins: [oref], concept: "pull-up" }), score: 2 };
}

/** A potentiometer: ends to 5 V and GND, wiper to an analog pin. Facts: f[key] = { id, pin }. */
export function potCircuit({ key = "pot", type = "potentiometer" } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, type);
    if (!cands.length) return fail(`Add a potentiometer from ${lib(type)} and push its three legs into the breadboard.`);
    const id = cands[0].id;
    const nm = q.name(id);
    const w = `${id}.wiper`;
    const ends = [`${id}.1`, `${id}.3`];
    const pin = q.signalPin(w);
    if (!pin) return fail(`${nm}'s middle leg (the wiper, ${q.where(w)}) should go to an analog pin such as A0.`, { parts: [id], pins: [w], concept: "analog-in" });
    if (!q.analog(pin)) return fail(`${nm}'s wiper goes to ${pin}, which can only read HIGH or LOW. Move it to an analog pin (A0–A5).`, { parts: [id], pins: [w], concept: "analog-in" });
    const g = ends.filter((r) => q.isGround(r));
    const s = ends.filter((r) => q.supply(r));
    if (g.length !== 1 || s.length !== 1) {
      const missing = ends.find((r) => !q.isGround(r) && !q.supply(r));
      return fail(`${nm}'s outer legs go one to 5 V and one to GND${missing ? ` — ${q.where(missing)} isn't connected to either` : ""}.`, { parts: [id], pins: missing ? [missing] : ends, concept: "analog-in" });
    }
    f[key] = { id, pin };
    claim(f, id);
    return pass();
  };
}

/**
 * An LDR in a divider with a fixed resistor, the middle to an analog pin.
 * Facts: f[key] = { id, pin, resistor, top: "ldr" | "resistor" } ("top" is the one on 5 V).
 */
export function ldrDivider({ key = "ldr" } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, "ldr");
    if (!cands.length) return fail(`Add a light sensor (LDR) from ${lib("ldr")}.`);
    const id = cands[0].id;
    const nm = q.name(id);
    for (const [mid, end] of [
      [`${id}.1`, `${id}.2`],
      [`${id}.2`, `${id}.1`]
    ]) {
      const pin = q.signalPin(mid);
      if (!pin) continue;
      if (!q.analog(pin)) return fail(`${nm} goes to ${pin}, which can only read HIGH or LOW. Use an analog pin (A0–A5).`, { parts: [id], pins: [mid], concept: "analog-in" });
      const toSupply = Boolean(q.supply(end));
      const toGround = q.isGround(end);
      if (!toSupply && !toGround) return fail(`${nm}'s other leg (${q.where(end)}) should go to 5 V.`, { parts: [id], pins: [end], concept: "divider" });
      const fixed = q.resistorsOn(mid).find((r) => (toSupply ? q.isGround(r.other) : q.supply(r.other)));
      if (!fixed) return fail(`An LDR alone can't give ${pin} a voltage to read. Add a 10 kΩ resistor from ${pin}'s column to ${toSupply ? "GND" : "5 V"}: the two make a voltage divider.`, { parts: [id], pins: [mid], concept: "divider" });
      f[key] = { id, pin, resistor: fixed.id, top: toSupply ? "ldr" : "resistor" };
      claim(f, id);
      return pass();
    }
    return fail(`One leg of ${nm} should go to an analog pin such as A0 (and to a 10 kΩ resistor to GND), the other to 5 V.`, { parts: [id], concept: "divider" });
  };
}

/* ───────────── modules: pin by pin ───────────── */

const NEED = {
  "5V": "5 V (the board's 5V pin or a 5 V supply)",
  "3V3": "3.3 V",
  power: "5 V (or 3.3 V)",
  GND: "GND",
  analog: "an analog pin (A0–A5)",
  digital: "a digital pin",
  pwm: "a PWM pin (~): D3, D5, D6, D9, D10 or D11",
  SDA: "A4 (SDA)",
  SCL: "A5 (SCL)"
};

/**
 * A module wired pin by pin. `pins` maps the module's pin id to what it needs:
 * "5V" | "3V3" | "power" | "GND" | "analog" | "digital" | "pwm" | "SDA" | "SCL" (or `{ need, optional: true }`).
 * Facts: f[key] = { id, pins: { TRIG: "D9", … } }.
 */
export function moduleCircuit({ key, type, pins, what = null, concept = null }) {
  return (q, f) => {
    const cands = unclaimed(q, f, type);
    if (!cands.length) return fail(`Add ${what || "the module"} from ${lib(type)}.`);
    const id = cands[0].id;
    const nm = q.name(id);
    const found = {};
    const used = new Set();
    for (const [pid, spec] of Object.entries(pins)) {
      const need = typeof spec === "string" ? spec : spec.need;
      const optional = typeof spec === "object" && spec.optional;
      const ref = `${id}.${pid}`;
      const label = q.pinLabel(ref);
      const conn = q.connected(ref);
      if (!conn) {
        if (optional) continue;
        return fail(`${nm}'s ${label} pin isn't connected. It goes to ${NEED[need]}.`, { parts: [id], pins: [ref], concept });
      }
      if (need === "GND") {
        if (!q.isGround(ref)) return fail(`${nm}'s ${label} pin should go to GND${q.supply(ref) ? ` — it's on ${q.supply(ref)}, which shorts the supply` : ""}.`, { parts: [id], pins: [ref], concept });
        if (!q.boardGround(ref)) return fail(`${nm}'s ${label} is on its supply's GND, but not on the board's GND. Join the two grounds, so the board's signals and the module share the same 0 V.`, { parts: [id], pins: [ref], concept: "power" });
        continue;
      }
      if (need === "5V" || need === "3V3" || need === "power") {
        const v = q.supplyVolts(ref);
        const is5 = v !== null && v >= 4.5 && v <= 5.5;
        const is3 = v !== null && v >= 3 && v <= 3.6;
        const okSupply = need === "power" ? is5 || is3 : need === "5V" ? is5 : is3;
        if (!okSupply) {
          if (q.isGround(ref)) return fail(`${nm}'s ${label} pin is on GND. It needs ${NEED[need]} — power it from the board's ${need === "3V3" ? "3.3V" : "5V"} pin.`, { parts: [id], pins: [ref], concept });
          if (need === "3V3" && is5) return fail(`${nm}'s ${label} pin is on 5 V, but this board runs on 3.3 V and can be damaged. Move it to the board's 3.3V pin.`, { parts: [id], pins: [ref], concept: "logic-levels" });
          return fail(`${nm}'s ${label} pin should go to ${NEED[need]}${v !== null ? ` (it gets ${v} V)` : ""}.`, { parts: [id], pins: [ref], concept });
        }
        continue;
      }
      const pin = q.signalPin(ref);
      if (!pin) return fail(`${nm}'s ${label} pin should go to ${NEED[need]}.`, { parts: [id], pins: [ref], concept });
      if (need === "analog" && !q.analog(pin)) return fail(`${nm}'s ${label} pin is on ${pin}. analogRead() needs ${NEED.analog}.`, { parts: [id], pins: [ref], concept: concept || "analog-in" });
      if (need === "pwm" && !q.pwm(pin)) return fail(`${nm}'s ${label} pin is on ${pin}. It needs ${NEED.pwm}.`, { parts: [id], pins: [ref], concept: concept || "pwm" });
      if ((need === "SDA" || need === "SCL") && pin !== (need === "SDA" ? "A4" : "A5")) return fail(`${nm}'s ${label} pin is on ${pin}. On the Uno and Nano, I²C ${need} is ${NEED[need]}.`, { parts: [id], pins: [ref], concept: "i2c" });
      if (need === "digital" && used.has(pin)) return fail(`Two of ${nm}'s pins share ${pin}. Give each its own pin.`, { parts: [id], pins: [ref] });
      used.add(pin);
      found[pid] = pin;
    }
    f[key] = { id, pins: found };
    claim(f, id);
    return pass();
  };
}

/** A buzzer from a GPIO to GND. Facts: f[key] = { id, pin }. */
export function buzzerCircuit({ key = "buzzer", passive = false } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, "buzzer");
    if (!cands.length) return fail(`Add a buzzer from ${lib("buzzer")}.`);
    const c = cands[0];
    const nm = q.name(c.id);
    const plus = `${c.id}.plus`;
    const minus = `${c.id}.minus`;
    const r = q.reach(plus);
    if (!r) {
      if (q.reach(minus) && q.isGround(plus)) return fail(`${nm} is backwards: its + leg (${q.where(plus)}) goes to the pin, − to GND.`, { parts: [c.id], pins: [plus, minus] });
      return fail(`${nm}'s + leg (${q.where(plus)}) should go to a digital pin such as D8.`, { parts: [c.id], pins: [plus] });
    }
    if (!q.isGround(minus)) return fail(`${nm}'s − leg (${q.where(minus)}) should go to GND.`, { parts: [c.id], pins: [minus] });
    if (passive && c.properties?.kind !== "passive") return fail(`${nm} is set to Active: an active buzzer only beeps at its own pitch. Select it and choose Type → Passive to play notes.`, { parts: [c.id], concept: "tone" });
    f[key] = { id: c.id, pin: r.pin };
    claim(f, c.id);
    return pass();
  };
}

/** A 1-digit 7-segment display: both commons to GND, a–g each through a resistor to its own pin. */
export function sevenSegCircuit({ key = "seg" } = {}) {
  return (q, f) => {
    const cands = unclaimed(q, f, "seven-segment");
    if (!cands.length) return fail(`Add a 7-segment display (1 digit) from ${lib("seven-segment")} and push it across the middle gap.`);
    const id = cands[0].id;
    const nm = q.name(id);
    if (!q.isGround(`${id}.COM1`) && !q.isGround(`${id}.COM2`)) return fail(`${nm}'s common pin (the middle pin of a row, ${q.where(`${id}.COM1`)}) should go to GND.`, { parts: [id], pins: [`${id}.COM1`, `${id}.COM2`] });
    const pins = {};
    const seen = new Map();
    for (const s of ["a", "b", "c", "d", "e", "f", "g"]) {
      const ref = `${id}.${s}`;
      const r = q.reach(ref);
      if (!r) return fail(`Segment ${s} (${q.hole(ref) || "its pin"}) of ${nm} doesn't reach a board pin. Connect it through a 220 Ω resistor to a digital pin.`, { parts: [id], pins: [ref], concept: "led-resistor" });
      if (!r.via) return fail(`Segment ${s} of ${nm} goes straight to ${r.pin}. Each segment is an LED: put a 220 Ω resistor in its path.`, { parts: [id], pins: [ref], concept: "led-resistor" });
      if (seen.has(r.pin)) return fail(`Segments ${seen.get(r.pin)} and ${s} of ${nm} share ${r.pin}. Each segment needs its own pin.`, { parts: [id], pins: [ref] });
      seen.set(r.pin, s);
      pins[s] = r.pin;
    }
    f[key] = { id, pins };
    claim(f, id);
    return pass();
  };
}

/**
 * A pump (DC motor) switched by a relay from a battery: motor → NO, COM → battery +, motor's other
 * terminal → battery −. Facts: f[key] = { motor, battery }.
 */
export function relayLoad({ key = "pump", relayKey = "relay" } = {}) {
  return (q, f) => {
    const relay = f[relayKey]?.id;
    if (!relay) return fail("Wire the relay module first.");
    const motor = q.parts("dc-motor")[0];
    if (!motor) return fail(`Add a DC motor (the pump) from ${lib("dc-motor")}.`);
    const bat = q.parts("battery")[0];
    if (!bat) return fail(`Add a battery from ${lib("battery")}: the pump runs from it, not from the board.`, { concept: "power" });
    const m = q.name(motor.id);
    const b = q.name(bat.id);
    const terms = [`${motor.id}.1`, `${motor.id}.2`];
    const onNo = terms.find((t) => q.same(t, `${relay}.NO`));
    if (!onNo) return fail(`One terminal of ${m} goes to the relay's NO contact (normally open), so it only runs when the relay clicks on.`, { parts: [motor.id, relay], pins: [`${relay}.NO`] });
    if (!q.same(`${relay}.COM`, `${bat.id}.plus`)) return fail(`The relay's COM contact goes to ${b} + : the relay then connects the battery to the pump.`, { parts: [relay, bat.id], pins: [`${relay}.COM`, `${bat.id}.plus`] });
    const other = terms.find((t) => t !== onNo);
    if (!q.same(other, `${bat.id}.minus`)) return fail(`${m}'s other terminal goes to ${b} −, to close the loop.`, { parts: [motor.id, bat.id], pins: [other, `${bat.id}.minus`] });
    f[key] = { motor: motor.id, battery: bat.id };
    return pass();
  };
}

/* ───────────── the sketch ───────────── */

const codeName = (q, pin) => q.token(pin);

/** Something the wiring found (f[key]) has to exist before a code check can run. */
function needFact(f, key) {
  return f[key] ? null : fail("Finish the wiring steps above first: this step checks the sketch against the pins you wired.");
}

/**
 * The sketch uses the pin f[key].pin (or f[key].pins[sub]) the way `how` says:
 * "output" (pinMode OUTPUT + digitalWrite), "pwm" (analogWrite), "pullup" (INPUT_PULLUP + digitalRead),
 * "input" (pinMode INPUT + digitalRead), "read" (digitalRead), "analog" (analogRead), "tone", "servo".
 */
export function codeUses(key, how, { sub = null, label = null } = {}) {
  return (q, f) => {
    const missing = needFact(f, key);
    if (missing) return missing;
    const pin = sub ? f[key].pins?.[sub] : f[key].pin;
    const nm = label || (f[key].id ? q.name(f[key].id) : key);
    if (!pin) return fail(`Finish wiring ${nm} first.`);
    const t = codeName(q, pin);
    const u = q.uses(pin);
    const other = (pred) => [...q.usage.values()].find((x) => x.pin && x.pin !== pin && pred(x))?.pin;
    switch (how) {
      case "output": {
        if (!u || u.mode !== "output") {
          const o = other((x) => x.mode === "output");
          return fail(o ? `Your sketch sets pin ${codeName(q, o)} as an OUTPUT, but ${nm} is on ${pin}. Use ${t}.` : `Set ${nm}'s pin as an output in setup(): pinMode(${t}, OUTPUT);`, { concept: "digital-out" });
        }
        if (!u.writes && !u.analogWrite) return fail(`Switch ${nm} with digitalWrite(${t}, HIGH); and digitalWrite(${t}, LOW); in loop().`, { concept: "digital-out" });
        return pass();
      }
      case "pwm":
        if (!u?.analogWrite) {
          const o = other((x) => x.analogWrite);
          return fail(o ? `Your sketch fades pin ${codeName(q, o)}, but ${nm} is on ${pin}. Use analogWrite(${t}, …).` : `Set ${nm}'s brightness with analogWrite(${t}, value); — value 0 is off, 255 is full.`, { concept: "pwm" });
        }
        return pass();
      case "pullup":
      case "input":
        if (!u || (how === "pullup" ? u.mode !== "pullup" : !["input", "pullup"].includes(u.mode))) {
          return fail(how === "pullup" ? `Set ${nm}'s pin as an input with the built-in pull-up: pinMode(${t}, INPUT_PULLUP); — it then reads HIGH, and LOW while pressed.` : `Set ${nm}'s pin as an input: pinMode(${t}, INPUT);`, { concept: "pull-up" });
        }
        if (!u.reads) return fail(`Read ${nm} with digitalRead(${t}) in loop().`, { concept: "digital-in" });
        return pass();
      case "read":
        if (!u?.reads) return fail(`Read ${nm} with digitalRead(${t}).`, { concept: "digital-in" });
        return pass();
      case "analog":
        if (!u?.analogRead) {
          const o = other((x) => x.analogRead);
          return fail(o ? `Your sketch reads ${codeName(q, o)}, but ${nm} is on ${pin}. Use analogRead(${t}).` : `Read ${nm} with analogRead(${t}); — it gives 0 (0 V) to 1023 (5 V).`, { concept: "analog-in" });
        }
        return pass();
      case "tone":
        if (!u?.tone) return fail(`Play a note on ${nm} with tone(${t}, frequency, duration); — for example tone(${t}, 440, 200);`, { concept: "tone" });
        return pass();
      case "servo":
        if (u?.other !== "servo") return fail(`Attach the servo to its pin: myServo.attach(${t}); in setup() (after #include <Servo.h> and Servo myServo;).`, { concept: "servo" });
        return pass();
      default:
        return pass();
    }
  };
}

/** The sketch calls something (`re` on code with comments and strings blanked). */
export function codeHas(re, hint, { concept = null } = {}) {
  return (q) => (re.test(q.code) ? pass() : fail(hint, { concept }));
}

/** An #include. */
export function codeIncludes(header, hint) {
  return (q) => (q.scan?.includes?.some((h) => h === header) ? pass() : fail(hint || `Add #include <${header}> at the top of the sketch.`));
}

/** Serial is started (and printed to). */
export function codeSerial() {
  return (q) => {
    if (!/\bSerial\s*\.\s*begin\s*\(/.test(q.code)) return fail("Start the Serial Monitor in setup(): Serial.begin(9600);", { concept: "serial" });
    if (!/\bSerial\s*\.\s*print(ln)?\s*\(/.test(q.code)) return fail("Print with Serial.println(value); so you can see it in the Serial Monitor.", { concept: "serial" });
    return pass();
  };
}

/** No sketch-vs-wiring errors from the code check (pins the code drives that the circuit can't take). */
export function codeMatchesWiring() {
  return (q) => {
    const err = q.codeIssues.find((i) => i.severity === "error");
    return err ? fail(`${err.title}. ${err.detail || ""}`.trim()) : pass();
  };
}
