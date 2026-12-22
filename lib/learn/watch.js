/**
 * What happened while the sketch ran, for the guided projects' "try it" steps: a log of frames
 * (what each output showed, what each control was set to) and Serial lines, and behaviour checks
 * over it ("the LED changed 3 times", "the LED was on while the button was held").
 *
 * The page feeds it from the Run state; the tests feed it from the same pipeline. Pure: no React.
 *
 * Checks return { ok, hint, progress? }. They only ever read what the emulated board and the
 * estimate showed — "your sketch did this on screen", never a claim about real hardware.
 */

const MAX_FRAMES = 4000;
const MAX_SERIAL = 20000;

/** One output's state, small and comparable. */
export function summarize(r) {
  if (!r) return undefined;
  switch (r.type) {
    case "led":
      return Math.round((r.brightness || 0) * 20) / 20;
    case "rgb-led":
      return ["red", "green", "blue"].map((k) => Math.round((r.channels?.[k]?.brightness || 0) * 10) / 10).join(",");
    case "servo":
    case "servo-mg996r":
      return typeof r.angle === "number" ? r.angle : null;
    case "buzzer":
      return r.sounding ? r.tone || 1 : 0;
    case "seven-segment":
      return ["a", "b", "c", "d", "e", "f", "g"].filter((s) => (r.segments?.[s]?.brightness || 0) > 0).join("");
    case "relay":
      return r.on ? 1 : 0;
    case "dc-motor":
      return Math.round((r.speed || 0) * 10) / 10;
    default:
      return r.screen ? screenSig(r.screen) : undefined;
  }
}

/** A screen's content as a string: LCD text, a hash of OLED pixels, digit segments, matrix rows. */
function screenSig(s) {
  if (s.kind === "lcd") return (s.on === false ? "" : (s.rows || []).map((row) => String.fromCharCode(...row.map((c) => (c >= 32 && c < 127 ? c : 32)))).join("\n"));
  if (s.kind === "oled") {
    const px = s.px || [];
    let lit = 0;
    let h = 0;
    for (let i = 0; i < px.length; i += 1) {
      if (px[i]) lit += 1;
      h = (h * 31 + (px[i] ? i + 1 : 0)) % 1000000007;
    }
    return s.on === false ? "off" : `${lit}:${h}`;
  }
  if (s.kind === "digits") return (s.segs || []).join(",");
  if (s.kind === "matrix") return (s.rows || []).join(",");
  if (s.kind === "stepper") return s.angle;
  return undefined;
}

export class RunLog {
  constructor() {
    this.reset();
  }

  reset() {
    this.frames = [];
    this.lines = [];
    this.partial = "";
    this.serialChars = 0;
    this.lastSig = "";
    this.now = 0;
  }

  /**
   * Call it whenever the reading changes, and a few times a second anyway (so "quiet for 1.5 s"
   * can be seen while nothing changes).
   * @param {number} t ms
   * @param {{ parts?: Record<string, any> } | null} dc the Run panel's reading (estimate + running chip)
   * @param {Record<string, any>} controls what the student set on the bench (sim.parts)
   */
  frame(t, dc, controls = {}) {
    this.now = Math.max(this.now, t);
    const o = {};
    for (const [id, r] of Object.entries(dc?.parts || {})) {
      const v = summarize(r);
      if (v !== undefined) o[id] = v;
    }
    const c = {};
    for (const [id, v] of Object.entries(controls || {})) c[id] = v;
    const sig = JSON.stringify([o, c]);
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.frames.push({ t, o, c });
    if (this.frames.length > MAX_FRAMES) this.frames.splice(0, MAX_FRAMES / 4);
  }

  /** Serial text as it arrives (split into lines, each with the time it ended). */
  serial(t, text) {
    if (!text || this.serialChars > MAX_SERIAL * 10) return;
    this.serialChars += text.length;
    const all = this.partial + text;
    const parts = all.split(/\r?\n/);
    this.partial = parts.pop() || "";
    for (const line of parts) this.lines.push({ t, text: line });
    if (this.lines.length > 2000) this.lines.splice(0, 500);
  }

  /** Values an output took, in order (repeats collapsed). */
  series(id) {
    const out = [];
    for (const f of this.frames) {
      if (!(id in f.o)) continue;
      if (!out.length || out[out.length - 1].v !== f.o[id]) out.push({ t: f.t, v: f.o[id], c: f.c });
    }
    return out;
  }

  /** Control value in force at time t. */
  controlAt(id, t, fallback) {
    let v = fallback;
    for (const f of this.frames) {
      if (f.t > t) break;
      if (id in f.c) v = f.c[id];
    }
    return v;
  }
}

/* ───────────── behaviour checks: (log, f) => { ok, hint, progress } ───────────── */

const ok = () => ({ ok: true });
const notYet = (hint, progress = null) => ({ ok: false, hint, progress });
const lit = (v) => typeof v === "number" && v > 0;
const ctl = (c, fallback) => (c === undefined ? fallback : c);

/** An LED turned on and off at least n times in total. */
export function ledBlinks(key, n = 4) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const s = log.series(id).map((x) => lit(x.v));
    let changes = 0;
    for (let i = 1; i < s.length; i += 1) if (s[i] !== s[i - 1]) changes += 1;
    if (changes >= n) return ok();
    if (!s.some(Boolean)) return notYet(`${q.name(id)} hasn't lit yet. Is the sketch writing HIGH to ${f[key].pin}?`);
    return notYet(`Watching ${q.name(id)} switch on and off…`, `${Math.min(changes, n)} of ${n} changes`);
  };
}

/** Each LED lit at some point, one at a time. */
export function ledsTakeTurns(keys) {
  return (log, f, q) => {
    const ids = keys.map((k) => f[k]?.id);
    if (ids.some((x) => !x)) return notYet("Finish the wiring and code first.");
    const seenAlone = new Set();
    for (const fr of log.frames) {
      const on = ids.filter((id) => lit(fr.o[id]));
      if (on.length === 1) seenAlone.add(on[0]);
    }
    if (seenAlone.size === ids.length) return ok();
    const missing = ids.filter((id) => !seenAlone.has(id)).map((id) => q.name(id));
    return notYet(`Waiting to see each light on by itself. Not yet: ${missing.join(", ")}.`, `${seenAlone.size} of ${ids.length} lights`);
  };
}

/**
 * An LED follows a push-button: on while held and off when released, or toggling on each press.
 */
export function ledFollowsButton(ledKey, buttonKey) {
  return (log, f, q) => {
    const led = f[ledKey]?.id;
    const btn = f[buttonKey]?.id;
    if (!led || !btn) return notYet("Finish the wiring and code first.");
    let onPressed = false;
    let offReleased = false;
    let presses = 0;
    let wasPressed = false;
    let toggles = 0;
    let lastLed = null;
    let lastPressT = -Infinity;
    for (const fr of log.frames) {
      const pressed = Boolean(fr.c[btn]);
      if (pressed && !wasPressed) {
        presses += 1;
        lastPressT = fr.t;
      }
      wasPressed = pressed;
      const on = lit(fr.o[led]);
      if (pressed && on) onPressed = true;
      if (!pressed && !on && presses > 0) offReleased = true;
      if (lastLed !== null && on !== lastLed && fr.t - lastPressT < 400) toggles += 1;
      lastLed = on;
    }
    if ((onPressed && offReleased) || toggles >= 2) return ok();
    if (!presses) return notYet(`Hold ${q.name(btn)} down: press and hold it on the bench (or select it and use the Press button).`);
    return notYet(`${q.name(btn)} was pressed, but ${q.name(led)} didn't follow yet. Press it a couple more times.`, `${presses} press${presses === 1 ? "" : "es"}`);
  };
}

/** An LED took at least n different brightness levels (fading). */
export function ledFades(key, n = 5) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const levels = new Set(log.series(id).map((x) => x.v).filter(lit));
    if (levels.size >= n) return ok();
    return notYet(levels.size ? `Watching ${q.name(id)} change brightness…` : `${q.name(id)} hasn't lit yet. Is analogWrite() using ${f[key].pin}?`, `${levels.size} of ${n} levels`);
  };
}

/** An output changes as the student moves a control: n different output values over n control values. */
export function followsControl(outKey, inKey, { n = 3, verb = "Turn", what = "" } = {}) {
  return (log, f, q) => {
    const out = f[outKey]?.id;
    const inp = f[inKey]?.id;
    if (!out || !inp) return notYet("Finish the wiring and code first.");
    const pairs = new Map();
    for (const fr of log.frames) {
      if (!(out in fr.o)) continue;
      const c = fr.c[inp];
      if (c === undefined) continue;
      const k = typeof c === "number" ? Math.round(c * 10) / 10 : JSON.stringify(c);
      pairs.set(k, fr.o[out]);
    }
    const outs = new Set([...pairs.values()].map((v) => String(v)));
    if (pairs.size >= n && outs.size >= n) return ok();
    if (pairs.size < 2) return notYet(`${verb} ${q.name(inp)} on the bench${what} and watch ${q.name(out)}.`);
    return notYet(`${q.name(out)} should change as ${q.name(inp)} moves. Try a few more positions.`, `${Math.min(outs.size, n)} of ${n} different results`);
  };
}

/** An LED is on in the dark and off in bright light (LDR control 0–1). */
export function nightLight(ledKey, ldrKey) {
  return (log, f, q) => {
    const led = f[ledKey]?.id;
    const ldr = f[ldrKey]?.id;
    if (!led || !ldr) return notYet("Finish the wiring and code first.");
    let darkOn = false;
    let brightOff = false;
    let darkOff = false;
    for (const fr of log.frames) {
      const light = ctl(fr.c[ldr], 0.5);
      const on = lit(fr.o[led]);
      if (light <= 0.25 && on) darkOn = true;
      if (light <= 0.25 && !on) darkOff = true;
      if (light >= 0.75 && !on) brightOff = true;
    }
    if (darkOn && brightOff) return ok();
    if (darkOff && !darkOn) return notYet(`It's dark but ${q.name(led)} is still off. Check the threshold in your if (…) against the value the Serial Monitor shows.`);
    return notYet(`Select ${q.name(ldr)} and slide the light level down (dark) and then up (bright).`, `${darkOn ? "on in the dark ✓" : "dark: not yet"} · ${brightOff ? "off in bright light ✓" : "bright: not yet"}`);
  };
}

/** A buzzer played at least n different notes. */
export function buzzerPlays(key, n = 3) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const tones = new Set(log.series(id).map((x) => x.v).filter((v) => v > 1));
    if (tones.size >= n) return ok();
    return notYet(tones.size ? `Listening to ${q.name(id)}…` : `${q.name(id)} hasn't played a note yet. Is tone() using ${f[key].pin}?`, `${tones.size} of ${n} notes`);
  };
}

/** A servo's horn moved across at least `span` degrees. */
export function servoSweeps(key, span = 90) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const a = log.series(id).map((x) => x.v).filter((v) => typeof v === "number");
    const range = a.length ? Math.max(...a) - Math.min(...a) : 0;
    if (range >= span) return ok();
    return notYet(a.length ? `Watching ${q.name(id)} move…` : `${q.name(id)} isn't getting servo pulses yet. Is myServo.attach() using its signal pin?`, `${range}° of ${span}°`);
  };
}

/** Serial printed at least n lines matching `re`. */
export function serialPrints(re, { n = 1, hint = "Open the Serial Monitor tab and watch for the output." } = {}) {
  return (log) => {
    const k = log.lines.filter((l) => re.test(l.text)).length;
    return k >= n ? ok() : notYet(hint, n > 1 ? `${k} of ${n}` : null);
  };
}

const numberIn = (text) => {
  const m = /(-?\d+(?:\.\d+)?)/.exec(text.replace(/\b[A-Za-z]\d\b/g, ""));
  return m ? Number(m[1]) : null;
};

/**
 * Printed values match a control: at least `n` lines whose number is within `tol` of the control's
 * value at that moment, for `distinct` different control values (so it follows the sensor).
 */
export function serialMatchesControl(key, { value, tol, unit, n = 2, distinct = 2, what = "the reading", move = "Move its slider" }) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const good = new Set();
    let lastBad = null;
    for (const l of log.lines) {
      const x = numberIn(l.text);
      if (x === null) continue;
      const want = value(log.controlAt(id, l.t, undefined));
      if (want === null || want === undefined) continue;
      if (Math.abs(x - want) <= tol) good.add(Math.round(want * 10) / 10);
      else lastBad = { x, want };
    }
    if (good.size >= distinct) return ok();
    if (lastBad && !good.size) return notYet(`Your sketch prints ${lastBad.x} but ${q.name(id)} is at ${lastBad.want}${unit}. Check how ${what} is worked out.`);
    if (!log.lines.length) return notYet("Nothing in the Serial Monitor yet. Does setup() call Serial.begin(9600)?");
    return notYet(`${move} on ${q.name(id)} to a new value and check the printout follows.`, `${good.size} of ${distinct} values matched`);
  };
}

const DIGITS = { abcdef: 0, bc: 1, abdeg: 2, abcdg: 3, bcfg: 4, acdfg: 5, acdefg: 6, abc: 7, abcdefg: 8, abcdfg: 9 };
/** Digit shown by lit segments ("abcdefg" order), or null. Accepts 6 / 7 / 9 with or without the extra segment. */
export function digitOf(segs) {
  if (segs in DIGITS) return DIGITS[segs];
  if (segs === "cdefg" || segs === "acdefg") return 6;
  if (segs === "abcfg" || segs === "abcdfg") return 9;
  if (segs === "abcf") return 7;
  return null;
}

/** A 7-segment display showed at least n different digits (and nothing that isn't a digit). */
export function showsDigits(key, n = 5, { only = null } = {}) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const shown = new Set();
    let odd = null;
    for (const x of log.series(id)) {
      if (!x.v) continue;
      const d = digitOf(x.v);
      if (d === null) odd = x.v;
      else if (!only || only.includes(d)) shown.add(d);
    }
    if (shown.size >= n) return ok();
    if (odd && !shown.size) return notYet(`${q.name(id)} lit segments ${odd.split("").join(", ")} — that isn't a digit. Check which pin drives which segment (a is the top bar, then clockwise; g is the middle).`);
    return notYet(`Watching ${q.name(id)}…`, `${shown.size} of ${n} digits`);
  };
}

/** After presses of a button, the display shows dice values (1–6), at least `n` different ones. */
export function diceRolls(segKey, buttonKey, n = 3) {
  return (log, f, q) => {
    const seg = f[segKey]?.id;
    const btn = f[buttonKey]?.id;
    if (!seg || !btn) return notYet("Finish the wiring and code first.");
    let presses = 0;
    let was = false;
    const values = new Set();
    let bad = null;
    for (const fr of log.frames) {
      const p = Boolean(fr.c[btn]);
      if (p && !was) presses += 1;
      was = p;
      if (!presses || !fr.o[seg]) continue;
      const d = digitOf(fr.o[seg]);
      if (d >= 1 && d <= 6) values.add(d);
      else bad = d;
    }
    if (values.size >= n) return ok();
    if (bad !== null && bad !== undefined) return notYet(`The dice showed ${bad}. Use random(1, 7) — the upper number is never picked.`);
    if (!presses) return notYet(`Press ${q.name(btn)} to roll.`);
    return notYet("Roll a few more times.", `${values.size} of ${n} different numbers`);
  };
}

/** The buzzer sounds when something is close and stays quiet when it is far (HC-SR04 control). */
export function parkingBeeps(buzzerKey, sonarKey) {
  return (log, f, q) => {
    const bz = f[buzzerKey]?.id;
    const so = f[sonarKey]?.id;
    if (!bz || !so) return notYet("Finish the wiring and code first.");
    let nearSound = false;
    let farStart = null;
    let farQuiet = false;
    for (const fr of log.frames) {
      const d = ctl(fr.c[so]?.distanceCm, 50);
      const sounding = (fr.o[bz] || 0) > 0;
      if (d <= 20 && sounding) nearSound = true;
      if (d >= 100) {
        if (sounding) farStart = null;
        else if (farStart === null) farStart = fr.t;
      } else farStart = null;
      if (farStart !== null && fr.t - farStart >= 1500) farQuiet = true;
    }
    // A quiet stretch that is still going counts once it has lasted long enough.
    if (!farQuiet && farStart !== null && log.now - farStart >= 1500) farQuiet = true;
    if (nearSound && farQuiet) return ok();
    return notYet(`Select ${q.name(so)} and set the distance close (under 20 cm), then far (over 100 cm).`, `${nearSound ? "beeps when close ✓" : "close: not yet"} · ${farQuiet ? "quiet when far ✓" : "far: not yet"}`);
  };
}

/** A screen's content changed when a sensor control changed (and shows something). */
export function screenFollows(screenKey, sensorKey, { what = "the screen" } = {}) {
  return (log, f, q) => {
    const sc = f[screenKey]?.id;
    const se = f[sensorKey]?.id;
    if (!sc || !se) return notYet("Finish the wiring and code first.");
    const byControl = new Map();
    for (const fr of log.frames) {
      const v = fr.o[sc];
      if (v === undefined || v === "" || v === "off" || /^0:/.test(String(v))) continue;
      byControl.set(JSON.stringify(fr.c[se] ?? null), v);
    }
    const shown = new Set(byControl.values());
    if (byControl.size >= 2 && shown.size >= 2) return ok();
    if (!byControl.size) return notYet(`${q.name(sc)} is still blank. Check its wiring and that the sketch calls display() / prints to it.`);
    return notYet(`Change a value on ${q.name(se)} and check ${what} updates.`);
  };
}

/** The servo opens (≥ 80°) and is shut (≤ 10°) at some point after keys were pressed. */
export function lockOpens(servoKey, keypadKey) {
  return (log, f, q) => {
    const sv = f[servoKey]?.id;
    const kp = f[keypadKey]?.id;
    if (!sv || !kp) return notYet("Finish the wiring and code first.");
    let keys = 0;
    let last = "";
    let open = false;
    let shut = false;
    for (const fr of log.frames) {
      const k = fr.c[kp] || "";
      if (k && k !== last) keys += 1;
      last = k;
      const a = fr.o[sv];
      if (typeof a !== "number") continue;
      if (a <= 10) shut = true;
      if (a >= 80 && keys >= 4) open = true;
    }
    if (open && shut) return ok();
    if (!keys) return notYet(`Type the code on ${q.name(kp)}: select it and press 1, 2, 3, 4, then #.`);
    return notYet(`Keep typing: the lock opens on 1 2 3 4 #.`, `${keys} key${keys === 1 ? "" : "s"} pressed`);
  };
}

/** An LCD shows a clock (H:MM:SS) and the seconds move. */
export function lcdClock(key) {
  return (log, f, q) => {
    const id = f[key]?.id;
    if (!id) return notYet("Finish the wiring and code first.");
    const times = new Set();
    for (const x of log.series(id)) {
      const m = /(\d{1,2}):(\d{2}):(\d{2})/.exec(String(x.v));
      if (m) times.add(m[0]);
    }
    if (times.size >= 2) return ok();
    return notYet(times.size ? "Waiting for the seconds to tick…" : `${q.name(id)} doesn't show a time (like 14:05:09) yet.`);
  };
}

/** The relay runs the pump while the soil is dry and stops it when wet. */
export function pumpWaters(relayKey, soilKey, pumpKey) {
  return (log, f, q) => {
    const relay = f[relayKey]?.id;
    const soil = f[soilKey]?.id;
    const motor = f[pumpKey]?.motor;
    if (!relay || !soil || !motor) return notYet("Finish the wiring and code first.");
    let dryOn = false;
    let wetOff = false;
    for (const fr of log.frames) {
      const m = ctl(fr.c[soil]?.moisture, 30);
      const spinning = Math.abs(fr.o[motor] || 0) > 0;
      if (m <= 20 && spinning) dryOn = true;
      if (m >= 60 && !spinning) wetOff = true;
    }
    if (dryOn && wetOff) return ok();
    return notYet(`Select ${q.name(soil)} and set the moisture low (dry, under 20 %), then high (wet, over 60 %).`, `${dryOn ? "waters when dry ✓" : "dry: not yet"} · ${wetOff ? "stops when wet ✓" : "wet: not yet"}`);
  };
}
