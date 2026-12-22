/**
 * DC estimate for a Lab circuit: steady voltages and currents with every switch, knob and board pin
 * held where the user put it.
 *
 * What it is: nodal analysis of the wiring (the netlist), with each part replaced by a simple model —
 * resistors, a Shockley junction for LEDs / diodes, Ebers–Moll for the NPN transistor, a source with
 * internal resistance for supplies and board pins, a fixed load for modules. Non-linear parts are
 * solved with damped Newton iterations; parts whose behaviour depends on the result (relay coil,
 * regulator, a module's output that follows its supply) are settled by repeating the solve.
 *
 * What it isn't: a run of the sketch, a transient simulation, or a measurement. PWM, timing,
 * capacitor charging, inductive kicks and the chips inside modules are not modelled. The UI must
 * label every number it shows from here as an estimate.
 *
 * Result: {
 *   ok, error?,
 *   voltage(ref) → volts relative to that circuit's reference ground, or null if the pin isn't
 *                  part of any powered path,
 *   between(refA, refB) → { volts } | { volts: null, reason },
 *   parts: { [id]: reading }, pins: { [boardPinRef]: reading }, issues: Issue[] (validate.js shape)
 * }
 */

import { boardForComponentType } from "./boards.js";
import { getComponentDef, pinSourceVoltage } from "./components.js";
import { buildNetlist } from "./netlist.js";
import { partName } from "./names.js";
import { DC_MODELS } from "./dcModels.js";
import { partControlDefault } from "./parts/controls.js";
import { sensorDefaults } from "./sensorControls.js";

export const DC_DISCLAIMER =
  "Estimated from simple part models — not a measurement. Real parts vary, and timing, PWM and the code itself aren't simulated.";

const VT = 0.025852; // thermal voltage at 27 °C
const GMIN = 1e-12;
const CLOSED_G = 20; // a closed contact: 0.05 Ω
const MAX_NODES = 300;
const MAX_NEWTON = 200;
const MAX_SETTLE = 30;
const FLOATING_OHMS = 20e6;

/* ───────────── part constants ───────────── */

const LED_RS = 12;
const LED_N = 2;
const ledIs = (vf) => 0.01 / Math.exp((vf - 0.01 * LED_RS) / (LED_N * VT)); // Vf at 10 mA
export const LED_LIMITS = { visiblemA: 0.05, ratedmA: 20, burnmA: 30 };

const DIODE = { Is: 1e-8, n: 1.8, rs: 0.05 }; // 1N4007-ish: ≈0.65 V at 10 mA
const NPN = { Is: 1e-14, bf: 150, br: 2 }; // PN2222A-ish
const BATTERY_R = { 3: 0.3, 3.7: 0.1, 6: 0.6, 9: 1.7 };
const LDR_DARK = 1e6;
const LDR_BRIGHT = 300;

/** Per-family pin electrics (datasheet typicals). */
export const PIN_ELECTRICS = {
  avr: { rOut: 25, pullup: 35000, pulldown: null, vil: 0.3, vih: 0.6, adcMax: 1023, adcRef: 5 },
  esp32: { rOut: 40, pullup: 45000, pulldown: 45000, vil: 0.25, vih: 0.75, adcMax: 4095, adcRef: 3.3 }
};

/** Pin modes the user can pick in Simulate. */
export const PIN_MODES = ["input", "pullup", "pulldown", "high", "low"];

/** Default control value for a part (the Simulation panel shows these). */
export function defaultControl(type) {
  switch (type) {
    case "push-button":
      return false;
    case "slide-switch":
      return "1";
    case "potentiometer":
      return 0.5;
    case "ldr":
      return 0.5;
    case "pir":
    case "ir-sensor":
      return false;
    case "lm35":
      return 25;
    case "slide-pot":
      return 0.5;
    default:
      return partControlDefault(type) ?? (DC_MODELS[type] ? sensorDefaults(type) : undefined);
  }
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* ───────────── numerics ───────────── */

/** exp() that turns linear past `xmax`, so a junction can't overflow while Newton is far off. */
function expLim(x, xmax) {
  if (x <= xmax) {
    const e = Math.exp(x);
    return [e, e];
  }
  const e = Math.exp(xmax);
  return [e * (1 + x - xmax), e];
}

/** Solve A x = b in place (Gaussian elimination, partial pivoting). Returns null if singular. */
function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c += 1) {
    let p = c;
    let best = Math.abs(A[c][c]);
    for (let r = c + 1; r < n; r += 1) {
      const v = Math.abs(A[r][c]);
      if (v > best) {
        best = v;
        p = r;
      }
    }
    if (best < 1e-300) return null;
    if (p !== c) {
      [A[c], A[p]] = [A[p], A[c]];
      [b[c], b[p]] = [b[p], b[c]];
    }
    const row = A[c];
    const d = row[c];
    for (let r = c + 1; r < n; r += 1) {
      const f = A[r][c] / d;
      if (f === 0) continue;
      const rr = A[r];
      for (let k = c; k < n; k += 1) rr[k] -= f * row[k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = b[r];
    const row = A[r];
    for (let k = r + 1; k < n; k += 1) s -= row[k] * x[k];
    x[r] = s / row[r];
  }
  return x;
}

/*
 * Elements work on node indices (−1 = the island's reference). Each adds the current it draws out
 * of every node to F and the derivatives to G, so Newton solves G·dx = −F.
 */
const nv = (v, i) => (i >= 0 ? v[i] : 0);

function stampG(G, F, v, a, b, g) {
  const i = g * (nv(v, a) - nv(v, b));
  if (a >= 0) {
    F[a] += i;
    G[a][a] += g;
    if (b >= 0) G[a][b] -= g;
  }
  if (b >= 0) {
    F[b] -= i;
    G[b][b] += g;
    if (a >= 0) G[b][a] -= g;
  }
}

function stampI(F, a, b, i) {
  if (a >= 0) F[a] += i;
  if (b >= 0) F[b] -= i;
}

const ELEMENTS = {
  /** Conductance g between a and b. */
  g: {
    stamp(e, G, F, v) {
      stampG(G, F, v, e.n[0], e.n[1], e.g);
    },
    current: (e, V) => e.g * (V[0] - V[1])
  },
  /** Voltage source V (a = +) with internal conductance g, as its Norton equivalent. */
  src: {
    stamp(e, G, F, v, scale) {
      stampG(G, F, v, e.n[0], e.n[1], e.g);
      stampI(F, e.n[0], e.n[1], -e.g * e.v * scale);
    },
    /** Current out of the + terminal into the circuit. */
    current: (e, V) => e.g * (e.v - (V[0] - V[1]))
  },
  /** Fixed current i drawn from a into b. */
  isrc: {
    stamp(e, G, F, v, scale) {
      stampI(F, e.n[0], e.n[1], e.i * scale);
    },
    current: (e) => e.i
  },
  /** Junction a → k: i = Is (exp(v / nVt) − 1). */
  diode: {
    stamp(e, G, F, v) {
      const [a, k] = e.n;
      const nvt = e.N * VT;
      const [ex, d] = expLim((nv(v, a) - nv(v, k)) / nvt, e.xmax);
      const i = e.Is * (ex - 1);
      const g = (e.Is * d) / nvt + GMIN;
      if (a >= 0) {
        F[a] += i;
        G[a][a] += g;
        if (k >= 0) G[a][k] -= g;
      }
      if (k >= 0) {
        F[k] -= i;
        G[k][k] += g;
        if (a >= 0) G[k][a] -= g;
      }
    },
    current(e, V) {
      const [ex] = expLim((V[0] - V[1]) / (e.N * VT), e.xmax);
      return e.Is * (ex - 1);
    }
  },
  /** NPN, Ebers–Moll transport model. Nodes [c, b, e]. */
  npn: {
    stamp(e, G, F, v) {
      const [c, b, em] = e.n;
      const t = npnCurrents(e, nv(v, c), nv(v, b), nv(v, em));
      const rows = [
        [c, t.ic, t.dIc],
        [b, t.ib, t.dIb],
        [em, -(t.ic + t.ib), [-(t.dIc[0] + t.dIb[0]), -(t.dIc[1] + t.dIb[1]), -(t.dIc[2] + t.dIb[2])]]
      ];
      const cols = [c, b, em];
      for (const [r, i, d] of rows) {
        if (r < 0) continue;
        F[r] += i;
        for (let j = 0; j < 3; j += 1) if (cols[j] >= 0) G[r][cols[j]] += d[j];
      }
    }
  },
  /** PNP: an NPN with every voltage and current reversed. Nodes [c, b, e]. */
  pnp: {
    stamp(e, G, F, v) {
      const [c, b, em] = e.n;
      const t = pnpCurrents(e, nv(v, c), nv(v, b), nv(v, em));
      const rows = [
        [c, t.ic, t.dIc],
        [b, t.ib, t.dIb],
        [em, -(t.ic + t.ib), [-(t.dIc[0] + t.dIb[0]), -(t.dIc[1] + t.dIb[1]), -(t.dIc[2] + t.dIb[2])]]
      ];
      const cols = [c, b, em];
      for (const [r, i, d] of rows) {
        if (r < 0) continue;
        F[r] += i;
        for (let j = 0; j < 3; j += 1) if (cols[j] >= 0) G[r][cols[j]] += d[j];
      }
    }
  },
  /** Current sink a → b that saturates: i = I·tanh(v / vs) (an optocoupler's output transistor). */
  csat: {
    stamp(e, G, F, v) {
      const [a, b] = e.n;
      const x = (nv(v, a) - nv(v, b)) / e.vs;
      const t = Math.tanh(x);
      const i = e.I * t;
      const g = (e.I / e.vs) * (1 - t * t) + GMIN;
      if (a >= 0) {
        F[a] += i;
        G[a][a] += g;
        if (b >= 0) G[a][b] -= g;
      }
      if (b >= 0) {
        F[b] -= i;
        G[b][b] += g;
        if (a >= 0) G[b][a] -= g;
      }
    },
    current: (e, V) => e.I * Math.tanh((V[0] - V[1]) / e.vs)
  }
};

/** PNP terminal currents (into c and b): the NPN equations with all voltages negated. */
function pnpCurrents(e, vc, vb, ve) {
  const t = npnCurrents(e, -vc, -vb, -ve);
  return { ic: -t.ic, ib: -t.ib, dIc: t.dIc, dIb: t.dIb };
}

/** Terminal currents (into c and b) and their derivatives with respect to [vc, vb, ve]. */
function npnCurrents(e, vc, vb, ve) {
  const [xf, df] = expLim((vb - ve) / VT, e.xmax);
  const [xr, dr] = expLim((vb - vc) / VT, e.xmax);
  const If = e.Is * (xf - 1);
  const Ir = e.Is * (xr - 1);
  const gF = (e.Is * df) / VT + GMIN;
  const gR = (e.Is * dr) / VT + GMIN;
  const ic = If - Ir * (1 + 1 / e.br);
  const ib = If / e.bf + Ir / e.br;
  // d/dVbe and d/dVbc; Vbe = vb − ve, Vbc = vb − vc.
  const aC = gF;
  const bC = -gR * (1 + 1 / e.br);
  const aB = gF / e.bf;
  const bB = gR / e.br;
  return {
    ic,
    ib,
    dIc: [-bC, aC + bC, -aC],
    dIb: [-bB, aB + bB, -aB]
  };
}

/* ───────────── circuit → elements ───────────── */

function boardInfo(def) {
  const profile = boardForComponentType(def.type);
  if (!profile) return null;
  const el = PIN_ELECTRICS[profile.family] || PIN_ELECTRICS.avr;
  const gnd = def.pins.find((p) => p.role === "ground");
  return { profile, el, gnd: gnd?.id || null };
}

/** The mode a pin can actually have: input-only pins can't drive or pull; AVR has no pull-down. */
export function effectiveMode(board, pinId, raw) {
  const mode = PIN_MODES.includes(raw) ? raw : "input";
  if (board.profile.pins[pinId]?.inputOnly && mode !== "input") return "input";
  if (mode === "pulldown" && !board.el.pulldown) return "input";
  return mode;
}

const firstPin = (def, role) => def.pins.find((p) => p.role === role)?.id || null;

/** A module's supply current in amps (what it draws while working normally). */
function moduleLoadA(comp, def) {
  if (typeof def.loadA === "number") return def.loadA;
  if (def.type === "led-strip") return (Number(comp.properties?.ledCount) || 8) * 0.02;
  if (def.type === "servo") return 0.15;
  if (def.type === "relay") return 0.005;
  return (def.power?.currentmA || 10) / 1000;
}

/* ───────────── Wave 1 model contexts (lib/dcModels.js) ───────────── */

const MODEL_K = { DIODE, NPN, CLOSED_G, LED_RS, LED_N, ledIs };

function buildCtx(ctx, state, m, add, n, inner, ctl) {
  const { comp, def } = m;
  const id = comp.id;
  const c = {
    id,
    comp,
    def,
    m,
    ctl,
    st: state.part.get(id),
    K: MODEL_K,
    n,
    inner,
    add: (type, nodes, props, tag) => add(type, nodes, props, tag || { part: id }),
    /** Supply load between the module's power pins; returns null when it has none. */
    module(loadA) {
      const vcc = firstPin(def, "power-in");
      const gnd = firstPin(def, "ground");
      if (!vcc || !gnd) return null;
      m.vcc = vcc;
      m.gnd = gnd;
      const amps = typeof loadA === "number" ? loadA : moduleLoadA(comp, def);
      add("g", [n(vcc), n(gnd)], { g: amps / (def.power?.typical || 5) }, { part: id });
      const supply = state.supply.get(id) || 0;
      m.supply = supply;
      m.powered = def.power ? supply >= def.power.min * 0.9 : supply > 1;
      for (const pin of def.pins) {
        if ((pin.role === "i2c-sda" || pin.role === "i2c-scl") && pin.level === "vcc") add("g", [n(pin.id), n(vcc)], { g: 1 / 10000 }, { part: id });
      }
      return { vcc, gnd, supply, powered: m.powered };
    },
    /** A pull-up from `pin` to the module's supply pin (call module() first). */
    pullUp(pin, ohms) {
      if (m.vcc) add("g", [n(pin), n(m.vcc)], { g: 1 / ohms }, { part: id });
    }
  };
  return c;
}

function deriveCtx(ctx, sol, m, prev) {
  const has = (k) => k && sol.volts.has(k);
  const n = (pin) => ctx.netlist.netOf(`${m.comp.id}.${pin}`);
  const Vz = (k) => (has(k) ? sol.volts.get(k) : 0);
  return {
    m,
    def: m.def,
    comp: m.comp,
    prev,
    d(a, b) {
      const ka = n(a);
      const kb = n(b);
      if (ka && ka === kb) return 0;
      if (!has(ka) || !has(kb) || sol.islandOf.get(ka) !== sol.islandOf.get(kb)) return null;
      return sol.volts.get(ka) - sol.volts.get(kb);
    },
    elCurrent: (e) => (e ? elCurrent(e, Vz) : 0)
  };
}

function readCtx(ctx, built, sol, V, m, r, push, name) {
  const { netlist, circuit } = ctx;
  const id = m.comp.id;
  const n = (pin) => netlist.netOf(`${id}.${pin}`);
  const Vz = (k) => V(k) ?? 0;
  const d = (a, b) => {
    const ka = n(a);
    const kb = n(b);
    if (ka && ka === kb) return 0;
    const va = V(ka);
    const vb = V(kb);
    if (va === null || vb === null || sol.islandOf.get(ka) !== sol.islandOf.get(kb)) return null;
    return va - vb;
  };
  const c = {
    id,
    comp: m.comp,
    def: m.def,
    m,
    r,
    st: built.state?.part.get(id),
    ctl: ctx.inputs.parts[id] ?? defaultControl(m.def.type),
    d,
    elCurrent: (e) => (e ? elCurrent(e, Vz) : 0),
    push: (severity, code, title, detail, comps = [id], pins = []) => push(severity, code, title, detail, comps, pins),
    name: () => name(m),
    fmtA: fmtmA,
    fmtV,
    ledBrightness,
    ledChecks: (i, volts, channel) => ledChecks(m, i, volts, push, name, channel),
    moduleReading() {
      if (!m.vcc) return;
      const supply = d(m.vcc, m.gnd);
      Object.assign(r, { supply, powered: Boolean(m.powered) });
      moduleSupplyCheck(m, supply, push, name);
    },
    /** Anything else wired to this pin? */
    connected: (pin) => {
      const k = n(pin);
      return Boolean(k) && netlist.partPins(k).some((x) => !x.startsWith(`${id}.`));
    },
    /** Smallest resistor joining `pin`'s net to `toPin`'s net (ohms), or null. */
    pullUpOhms(pin, toPin) {
      const a = n(pin);
      const b = n(toPin);
      if (!a || !b || a === b) return null;
      let best = null;
      for (const comp of circuit.components) {
        if (comp.type !== "resistor") continue;
        const k1 = netlist.netOf(`${comp.id}.1`);
        const k2 = netlist.netOf(`${comp.id}.2`);
        if ((k1 === a && k2 === b) || (k1 === b && k2 === a)) {
          const ohms = Number(comp.properties?.resistance) || 220;
          if (best === null || ohms < best) best = ohms;
        }
      }
      return best;
    },
    /** Is this pin's net fed straight from a microcontroller board's power pin? */
    fedByBoard(pin) {
      const k = n(pin);
      if (!k) return false;
      return netlist.partPins(k).some((x) => {
        const p = netlist.pinOf(x);
        return p && p.def.category === "microcontrollers" && p.pin.role === "power-out";
      });
    },
    /** A PNP's solved currents. */
    transistor(e) {
      const vc = Vz(e.keys[0]);
      const vb = Vz(e.keys[1]);
      const ve = Vz(e.keys[2]);
      const t = pnpCurrents(e, vc, vb, ve);
      return { ic: -t.ic, ib: -t.ib, vc, vb, ve };
    }
  };
  return c;
}

/**
 * Elements for every part, given the settled state of the parts that depend on the result.
 * @returns {{ els: any[], meta: Map<string, any> }}
 */
function buildElements(ctx, state) {
  const { circuit, netlist, inputs } = ctx;
  const els = [];
  const meta = new Map(); // part id → what readings need (element handles, node keys)
  const add = (type, nodes, props, tag) => {
    const e = { type, keys: nodes, ...props, tag };
    els.push(e);
    return e;
  };

  for (const comp of circuit.components) {
    const def = getComponentDef(comp.type);
    if (!def || def.breadboard) continue;
    const id = comp.id;
    const n = (pin) => netlist.netOf(`${id}.${pin}`);
    const inner = (name) => `${id}#${name}`;
    const ctl = inputs.parts[id] ?? defaultControl(def.type);
    const m = { def, comp };
    meta.set(id, m);

    const board = boardInfo(def);
    if (board) {
      const gnd = board.gnd ? n(board.gnd) : null;
      m.board = board;
      m.pins = {};
      for (const pin of def.pins) {
        if (pin.role === "power-out" && gnd) {
          const r = pin.voltage === 3.3 && board.profile.family === "avr" ? 1 : 0.3;
          m.pins[pin.id] = add("src", [n(pin.id), gnd], { v: pin.voltage, g: 1 / r }, { part: id, pin: pin.id, kind: "rail" });
        } else if (pin.role === "gpio" && gnd && !board.profile.pins[pin.id]?.alias) {
          const ref = `${id}.${pin.id}`;
          const mode = effectiveMode(board, pin.id, inputs.pins[ref]);
          const V = board.profile.logicVoltage;
          let e = null;
          if (mode === "high") e = add("src", [n(pin.id), gnd], { v: V, g: 1 / board.el.rOut }, { part: id, pin: pin.id, kind: "drive" });
          else if (mode === "low") e = add("src", [n(pin.id), gnd], { v: 0, g: 1 / board.el.rOut }, { part: id, pin: pin.id, kind: "drive" });
          else if (mode === "pullup") e = add("src", [n(pin.id), gnd], { v: V, g: 1 / board.el.pullup }, { part: id, pin: pin.id, kind: "pull" });
          else if (mode === "pulldown" && board.el.pulldown) e = add("src", [n(pin.id), gnd], { v: 0, g: 1 / board.el.pulldown }, { part: id, pin: pin.id, kind: "pull" });
          m.pins[pin.id] = e;
        }
      }
      continue;
    }

    switch (def.type) {
      case "led": {
        const vf = def.electrical.forwardVoltage[comp.properties?.color] || 2.0;
        const Is = ledIs(vf);
        m.junction = add("diode", [n("anode"), inner("j")], { Is, N: LED_N, xmax: Math.log(1 / Is) }, { part: id });
        m.rs = add("g", [inner("j"), n("cathode")], { g: 1 / LED_RS }, { part: id });
        break;
      }
      case "rgb-led": {
        m.channels = {};
        for (const ch of ["red", "green", "blue"]) {
          const Is = ledIs(def.electrical.forwardVoltage[ch]);
          add("diode", [n(ch), inner(ch)], { Is, N: LED_N, xmax: Math.log(1 / Is) }, { part: id });
          m.channels[ch] = add("g", [inner(ch), n("cathode")], { g: 1 / LED_RS }, { part: id });
        }
        break;
      }
      case "resistor": {
        const r = Math.max(0.01, Number(comp.properties?.resistance) || 220);
        m.r = r;
        m.el = add("g", [n("1"), n("2")], { g: 1 / r }, { part: id });
        break;
      }
      case "potentiometer": {
        const r = Math.max(1, Number(comp.properties?.resistance) || 10000);
        const pos = clamp(Number(ctl), 0, 1);
        m.low = add("g", [n("1"), n("wiper")], { g: 1 / Math.max(0.5, r * pos) }, { part: id });
        m.high = add("g", [n("wiper"), n("3")], { g: 1 / Math.max(0.5, r * (1 - pos)) }, { part: id });
        m.position = pos;
        break;
      }
      case "ldr": {
        const light = clamp(Number(ctl), 0, 1);
        const r = 10 ** (Math.log10(LDR_DARK) * (1 - light) + Math.log10(LDR_BRIGHT) * light);
        m.r = r;
        m.light = light;
        m.el = add("g", [n("1"), n("2")], { g: 1 / r }, { part: id });
        break;
      }
      case "diode": {
        m.junction = add("diode", [n("anode"), inner("j")], { Is: DIODE.Is, N: DIODE.n, xmax: Math.log(1 / DIODE.Is) }, { part: id });
        m.rs = add("g", [inner("j"), n("cathode")], { g: 1 / DIODE.rs }, { part: id });
        break;
      }
      case "npn-transistor": {
        m.q = add("npn", [n("c"), n("b"), n("e")], { ...NPN, xmax: Math.log(1 / NPN.Is) }, { part: id });
        break;
      }
      case "push-button": {
        m.pressed = Boolean(ctl);
        if (m.pressed) add("g", [n("1a"), n("2a")], { g: CLOSED_G }, { part: id });
        break;
      }
      case "slide-switch": {
        m.position = ctl === "2" ? "2" : "1";
        add("g", [n("common"), n(m.position)], { g: CLOSED_G }, { part: id });
        break;
      }
      case "buzzer": {
        m.kind = comp.properties?.kind === "passive" ? "passive" : "active";
        if (m.kind === "active") {
          add("diode", [n("plus"), inner("j")], { Is: DIODE.Is, N: DIODE.n, xmax: Math.log(1 / DIODE.Is) }, { part: id });
          m.el = add("g", [inner("j"), n("minus")], { g: 1 / 172 }, { part: id });
        } else {
          m.el = add("g", [n("plus"), n("minus")], { g: 1 / 100 }, { part: id });
        }
        break;
      }
      case "dc-motor": {
        m.el = add("g", [n("1"), n("2")], { g: 1 / 20 }, { part: id });
        break;
      }
      case "capacitor":
      case "capacitor-electrolytic":
        // Open at DC. Read for over-voltage and polarity checks only.
        break;
      case "usb-power":
        m.src = add("src", [n("5V"), n("GND")], { v: 5, g: 1 / 0.1 }, { part: id, pin: "5V", kind: "supply" });
        break;
      case "battery": {
        const v = pinSourceVoltage(def, def.pinById.get("plus"), comp.properties) ?? 6;
        m.src = add("src", [n("plus"), n("minus")], { v, g: 1 / (BATTERY_R[v] ?? 0.5) }, { part: id, pin: "plus", kind: "supply" });
        break;
      }
      case "breadboard-psu": {
        const va = pinSourceVoltage(def, def.pinById.get("A_PLUS"), comp.properties) ?? 5;
        const vb = pinSourceVoltage(def, def.pinById.get("B_PLUS"), comp.properties) ?? 3.3;
        m.srcA = add("src", [n("A_PLUS"), n("A_MINUS")], { v: va, g: 1 / 0.2 }, { part: id, pin: "A_PLUS", kind: "supply" });
        m.srcB = add("src", [n("B_PLUS"), n("B_MINUS")], { v: vb, g: 1 / 0.2 }, { part: id, pin: "B_PLUS", kind: "supply" });
        add("g", [n("A_MINUS"), n("B_MINUS")], { g: CLOSED_G }, { part: id }); // shared ground on the board
        break;
      }
      case "regulator-3v3": {
        const s = state.reg.get(id) || { vin: 0, iout: 0 };
        add("g", [n("VIN"), n("GND")], { g: 1 / 1000 }, { part: id }); // ≈5 mA quiescent at 5 V
        if (s.vin > 1.5) {
          m.src = add("src", [n("VOUT"), n("GND")], { v: clamp(s.vin - 1.1, 0, 3.3), g: 1 / 0.2 }, { part: id, pin: "VOUT", kind: "supply" });
          if (s.iout > 0) add("isrc", [n("VIN"), n("GND")], { i: s.iout }, { part: id });
        }
        m.state = s;
        break;
      }
      case "relay": {
        const trig = comp.properties?.trigger === "high" ? "high" : "low";
        m.trigger = trig;
        m.on = state.relay.get(id) || false;
        add("g", [n("VCC"), n("GND")], { g: 1 / (5 / moduleLoadA(comp, def)) }, { part: id });
        if (trig === "low") {
          // Opto-coupler LED + 1 kΩ from VCC to IN: pulling IN low lights it.
          add("diode", [n("VCC"), inner("opto")], { Is: 1e-15, N: 1.8, xmax: Math.log(1e15) }, { part: id });
          m.inEl = add("g", [inner("opto"), n("IN")], { g: 1 / 1000 }, { part: id });
        } else {
          // Driver transistor's base: IN → 1 kΩ → B–E junction → GND.
          add("g", [n("IN"), inner("b")], { g: 1 / 1000 }, { part: id });
          m.inEl = add("diode", [inner("b"), n("GND")], { Is: NPN.Is, N: 1, xmax: Math.log(1 / NPN.Is) }, { part: id });
        }
        if (m.on) add("g", [n("VCC"), n("GND")], { g: 1 / 70 }, { part: id }); // coil ≈ 70 mA at 5 V
        add("g", [n("COM"), n(m.on ? "NO" : "NC")], { g: CLOSED_G }, { part: id });
        break;
      }
      default: {
        const model = DC_MODELS[def.type];
        if (model) {
          model.build(buildCtx(ctx, state, m, add, n, inner, ctl));
          break;
        }
        // Modules: a supply load, plus whatever their outputs do.
        const vcc = firstPin(def, "power-in");
        const gnd = firstPin(def, "ground");
        if (!vcc || !gnd) break;
        m.vcc = vcc;
        m.gnd = gnd;
        add("g", [n(vcc), n(gnd)], { g: moduleLoadA(comp, def) / (def.power?.typical || 5) }, { part: id });
        const supply = state.supply.get(id) || 0;
        const powered = def.power ? supply >= def.power.min * 0.9 : supply > 1;
        for (const pin of def.pins) {
          if ((pin.role === "i2c-sda" || pin.role === "i2c-scl") && pin.level === "vcc") {
            add("g", [n(pin.id), n(vcc)], { g: 1 / 10000 }, { part: id }); // on-board pull-up
          }
        }
        if (def.type === "dht22") add("g", [n("DATA"), n(vcc)], { g: 1 / 10000 }, { part: id }); // idle HIGH via pull-up
        if (def.type === "hc-sr04" && powered) add("src", [n("ECHO"), n(gnd)], { v: 0, g: 1 / 100 }, { part: id }); // idle LOW
        if (def.type === "pir" && powered) add("src", [n("OUT"), n(gnd)], { v: ctl ? 3.3 : 0, g: 1 / 1000 }, { part: id });
        if (def.type === "ir-sensor") {
          add("g", [n("OUT"), n(vcc)], { g: 1 / 10000 }, { part: id }); // comparator output pull-up
          if (powered && ctl) add("g", [n("OUT"), n(gnd)], { g: 1 / 50 }, { part: id }); // obstacle → LOW
        }
        if (def.type === "lm35" && powered) add("src", [n("VOUT"), n(gnd)], { v: clamp(Number(ctl), -55, 150) / 100, g: 1 / 100 }, { part: id });
        m.powered = powered;
        break;
      }
    }
  }
  return { els: els.filter((e) => e.keys.every(Boolean)), meta, state };
}

/* ───────────── solving ───────────── */

/** Group nodes into islands (parts of the circuit with no element between them). */
function islandsOf(els) {
  const parent = new Map();
  const find = (a) => {
    while (parent.get(a) !== a) {
      parent.set(a, parent.get(parent.get(a)));
      a = parent.get(a);
    }
    return a;
  };
  for (const e of els) {
    for (const k of e.keys) if (!parent.has(k)) parent.set(k, k);
    for (let i = 1; i < e.keys.length; i += 1) {
      const a = find(e.keys[0]);
      const b = find(e.keys[i]);
      if (a !== b) parent.set(a, b);
    }
  }
  const groups = new Map();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(k);
  }
  return [...groups.values()];
}

function newton(island, els, guess) {
  const N = island.nodes.length;
  const scaleSteps = [1, 0.25, 0.5, 0.75, 1];
  let v = Float64Array.from(island.nodes, (k) => guess.get(k) || 0);
  const run = (scale, start) => {
    const x = Float64Array.from(start);
    for (let it = 0; it < MAX_NEWTON; it += 1) {
      const G = Array.from({ length: N }, () => new Float64Array(N));
      const F = new Float64Array(N);
      for (const e of els) ELEMENTS[e.type].stamp(e, G, F, x, scale);
      for (let i = 0; i < N; i += 1) {
        G[i][i] += GMIN;
        F[i] += GMIN * x[i];
      }
      for (let i = 0; i < N; i += 1) F[i] = -F[i];
      const dx = solveLinear(G, F);
      if (!dx) return null;
      let big = 0;
      for (let i = 0; i < N; i += 1) big = Math.max(big, Math.abs(dx[i]));
      const k = big > 0.5 ? 0.5 / big : 1;
      for (let i = 0; i < N; i += 1) x[i] += dx[i] * k;
      if (!Number.isFinite(big)) return null;
      if (big < 1e-8) return x;
    }
    return null;
  };
  let out = run(1, v);
  if (out) return out;
  // Source stepping: bring the supplies up gradually, starting each step from the last answer.
  v = new Float64Array(N);
  for (const s of scaleSteps.slice(1)) {
    const next = run(s, v);
    if (!next) return null;
    v = next;
  }
  return v;
}

/** Thevenin resistance between two nodes of a solved island (for "is this input floating?"). */
function resistanceBetween(island, els, x, a, b) {
  const N = island.nodes.length;
  const G = Array.from({ length: N }, () => new Float64Array(N));
  const F = new Float64Array(N);
  for (const e of els) ELEMENTS[e.type].stamp(e, G, F, x, 1);
  for (let i = 0; i < N; i += 1) G[i][i] += GMIN;
  const rhs = new Float64Array(N);
  if (a >= 0) rhs[a] += 1;
  if (b >= 0) rhs[b] -= 1;
  const y = solveLinear(G, rhs);
  if (!y) return Infinity;
  return Math.abs(nv(y, a) - nv(y, b));
}

function solveOnce(els, refRank, guess) {
  const islands = islandsOf(els);
  const volts = new Map(); // node key → volts relative to its island's reference
  const islandOf = new Map(); // node key → island
  const solved = [];
  let failed = null;
  for (const keys of islands) {
    // Reference: a board's GND first, then any supply's ground, then any ground pin.
    let ref = keys[0];
    let best = refRank(ref);
    for (const k of keys) {
      const r = refRank(k);
      if (r < best) {
        best = r;
        ref = k;
      }
    }
    const nodes = keys.filter((k) => k !== ref);
    if (nodes.length > MAX_NODES) {
      failed = "too-big";
      continue;
    }
    const index = new Map(nodes.map((k, i) => [k, i]));
    const island = { ref, nodes, index, keys };
    const ix = (k) => (k === ref ? -1 : index.get(k));
    const members = new Set(keys);
    const local = els.filter((e) => members.has(e.keys[0])).map((e) => ({ ...e, n: e.keys.map(ix) }));
    const x = nodes.length ? newton(island, local, guess) : new Float64Array(0);
    if (!x) {
      failed = failed || "no-convergence";
      continue;
    }
    volts.set(ref, 0);
    nodes.forEach((k, i) => volts.set(k, x[i]));
    for (const k of keys) islandOf.set(k, island);
    island.x = x;
    island.els = local;
    solved.push(island);
  }
  return { volts, islandOf, solved, failed };
}

/* ───────────── public ───────────── */

/**
 * @param {any} circuit
 * @param {{ netlist?: any, inputs?: { pins?: Record<string, string>, parts?: Record<string, any> } }} [opts]
 */
const KEYPAD_TYPES = new Set(["keypad-4x4"]);

export function solveDC(circuit, opts = {}) {
  const netlist = opts.netlist || buildNetlist(circuit);
  const inputs = { pins: opts.inputs?.pins || {}, parts: opts.inputs?.parts || {} };
  const ctx = { circuit, netlist, inputs };

  // Reference ranking for nets: board GND < supply ground < any ground.
  const rank = new Map();
  for (const root of netlist.roots()) {
    for (const ref of netlist.partPins(root)) {
      const p = netlist.pinOf(ref);
      if (p?.pin.role !== "ground") continue;
      const r = p.def.category === "microcontrollers" ? 0 : p.def.category === "power" ? 1 : 2;
      rank.set(root, Math.min(rank.get(root) ?? 9, r));
    }
  }
  const refRank = (k) => rank.get(k) ?? 9;

  // Settle the parts that depend on the answer (relay coil, regulator, module supplies, Wave 1 models).
  let state = { relay: new Map(), reg: new Map(), supply: new Map(), part: new Map() };
  let built;
  let sol;
  let guess = new Map();
  let settled = false;
  for (let pass = 0; pass < MAX_SETTLE; pass += 1) {
    built = buildElements(ctx, state);
    sol = solveOnce(built.els, refRank, guess);
    guess = sol.volts;
    const next = deriveState(ctx, built, sol, state);
    if (sameState(state, next)) {
      settled = true;
      break;
    }
    state = next;
  }

  const V = (key) => (key && sol.volts.has(key) ? sol.volts.get(key) : null);
  const voltage = (ref) => V(netlist.netOf(ref));
  const between = (a, b) => {
    const ka = netlist.netOf(a);
    const kb = netlist.netOf(b);
    if (ka && ka === kb) return { volts: 0 };
    const ia = sol.islandOf.get(ka);
    const ib = sol.islandOf.get(kb);
    if (!ia || !ib) return { volts: null, reason: "not-powered" };
    if (ia !== ib) return { volts: null, reason: "separate-circuits" };
    return { volts: V(ka) - V(kb) };
  };

  const result = { ok: !sol.failed && settled, error: sol.failed || (settled ? null : "unsettled"), voltage, between, parts: {}, pins: {}, issues: [] };
  readParts(ctx, built, sol, V, result);
  result.issues.sort((a, b) => ({ error: 0, warning: 1, info: 2 })[a.severity] - ({ error: 0, warning: 1, info: 2 })[b.severity]);
  return result;
}

/** Current through an element (for g/src/isrc/diode), from the solved voltages. */
function elCurrent(e, V) {
  const vs = e.keys.map((k) => V(k) ?? 0);
  return ELEMENTS[e.type].current(e, vs);
}

function deriveState(ctx, built, sol, prev) {
  const V = (k) => (k && sol.volts.has(k) ? sol.volts.get(k) : 0);
  const n = (id, pin) => ctx.netlist.netOf(`${id}.${pin}`);
  const next = { relay: new Map(), reg: new Map(), supply: new Map(), part: new Map(), tol: new Map() };
  for (const [id, m] of built.meta) {
    const model = DC_MODELS[m.def.type];
    if (model) {
      if (model.derive) {
        next.part.set(id, model.derive(deriveCtx(ctx, sol, m, prev.part.get(id))));
        next.tol.set(id, model.tol ?? 1e-3);
      }
      if (m.vcc) next.supply.set(id, V(n(id, m.vcc)) - V(n(id, m.gnd)));
      continue;
    }
    if (m.def.type === "relay") {
      const coil = V(n(id, "VCC")) - V(n(id, "GND"));
      const iIn = m.inEl ? Math.abs(elCurrent(m.inEl, V)) : 0;
      // Hysteresis so a borderline drive doesn't flip-flop between passes.
      const was = prev.relay.get(id) || false;
      const need = was ? 0.0006 : 0.001;
      next.relay.set(id, coil >= 3.5 && iIn >= need);
    } else if (m.def.type === "regulator-3v3") {
      const vin = V(n(id, "VIN")) - V(n(id, "GND"));
      const iout = m.src ? Math.max(0, elCurrent(m.src, V)) : 0;
      const old = prev.reg.get(id) || { vin: 0, iout: 0 };
      next.reg.set(id, { vin: old.vin + (vin - old.vin) * 0.7, iout: old.iout + (iout - old.iout) * 0.7 });
    } else if (m.vcc) {
      next.supply.set(id, V(n(id, m.vcc)) - V(n(id, m.gnd)));
    }
  }
  return next;
}

function sameState(a, b) {
  for (const [k, v] of b.relay) if ((a.relay.get(k) || false) !== v) return false;
  for (const [k, v] of b.reg) {
    const o = a.reg.get(k);
    if (!o || Math.abs(o.vin - v.vin) > 1e-4 || Math.abs(o.iout - v.iout) > 1e-6) return false;
  }
  for (const [k, v] of b.supply) {
    const o = a.supply.get(k);
    if (o === undefined) return false;
    // Only matters across the "powered" threshold; small drift doesn't change any element.
    if (Math.abs(o - v) > 0.05) return false;
  }
  for (const [k, v] of b.part) {
    const o = a.part.get(k);
    if (!o) return false;
    const tol = b.tol.get(k) ?? 1e-3;
    for (const [f, x] of Object.entries(v)) {
      if (typeof x === "number") {
        if (typeof o[f] !== "number" || Math.abs(o[f] - x) > tol) return false;
      } else if (JSON.stringify(o[f]) !== JSON.stringify(x)) return false;
    }
  }
  return true;
}

/* ───────────── readings & problems ───────────── */

const fmtmA = (a) => {
  const ma = Math.abs(a) * 1000;
  return `${ma >= 100 ? ma.toFixed(0) : ma >= 10 ? ma.toFixed(1) : ma.toFixed(2)} mA`;
};
const fmtV = (v) => `${v.toFixed(2)} V`;

function ledBrightness(i) {
  if (i < LED_LIMITS.visiblemA / 1000) return 0;
  return clamp(0.12 + 0.88 * Math.sqrt(i / (LED_LIMITS.ratedmA / 1000)), 0, 1);
}

function readParts(ctx, built, sol, V, result) {
  const { netlist } = ctx;
  const n = (id, pin) => netlist.netOf(`${id}.${pin}`);
  const Vp = (id, pin) => V(n(id, pin));
  const d = (id, a, b) => {
    const va = Vp(id, a);
    const vb = Vp(id, b);
    return va === null || vb === null ? null : va - vb;
  };
  const Vz = (k) => V(k) ?? 0;
  const push = (severity, code, title, detail, components = [], pins = []) => {
    result.issues.push({ id: `sim:${code}:${components.join(",")}:${pins.join(",")}`, severity, code, title, detail, fix: null, components, pins });
  };
  const name = (m) => partName(ctx.circuit, m.comp.id);

  // Supplies and board rails: current drawn against their rating.
  for (const e of built.els) {
    if (!e.tag?.kind || e.tag.kind === "pull") continue;
    const m = built.meta.get(e.tag.part);
    const pin = m.def.pinById.get(e.tag.pin);
    const i = elCurrent(e, Vz);
    if (e.tag.kind === "drive") continue; // GPIO pins are read below
    const ref = `${e.tag.part}.${e.tag.pin}`;
    result.pins[ref] = { kind: "supply", volts: V(e.keys[0]) !== null ? Vz(e.keys[0]) - Vz(e.keys[1]) : null, current: i };
    const max = (pin?.maxCurrentmA || (m.def.type === "breadboard-psu" ? 700 : null)) / 1000;
    if (i > 3) {
      push("error", "sim-short", `${name(m)}: short circuit`, `About ${i.toFixed(1)} A would flow out of ${pin?.label || e.tag.pin}. Something joins its + and − almost directly.`, [m.comp.id], [ref]);
    } else if (max && i > max) {
      push(i > max * 1.5 ? "error" : "warning", "sim-supply-over", `${name(m)} ${pin?.label || e.tag.pin}: about ${fmtmA(i)}`, `That's more than the ${fmtmA(max)} it can supply. Power the heavy parts from a separate supply.`, [m.comp.id], [ref]);
    }
  }

  for (const [id, m] of built.meta) {
    const def = m.def;
    const r = { type: def.type };
    result.parts[id] = r;

    if (m.board) {
      const { profile, el } = m.board;
      const logic = profile.logicVoltage;
      const gndKey = m.board.gnd ? n(id, m.board.gnd) : null;
      for (const pin of def.pins) {
        if (pin.role !== "gpio" || profile.pins[pin.id]?.alias) continue;
        const ref = `${id}.${pin.id}`;
        const key = n(id, pin.id);
        const mode = effectiveMode(m.board, pin.id, ctx.inputs.pins[ref]);
        const explicit = Object.prototype.hasOwnProperty.call(ctx.inputs.pins, ref);
        const drive = m.pins[pin.id];
        const sameIsland = sol.islandOf.get(key) && sol.islandOf.get(key) === sol.islandOf.get(gndKey);
        const volts = sameIsland ? Vz(key) - Vz(gndKey) : null;
        const pr = { kind: "gpio", mode, volts, current: drive ? elCurrent(drive, Vz) : 0, logic: null, analog: null, floating: false };
        // Is anything else on this pin's net?
        const others = netlist.partPins(key).filter((x) => !x.startsWith(`${id}.`));
        if (mode === "input" || mode === "pullup" || mode === "pulldown") {
          let floating = !sameIsland;
          if (sameIsland) {
            const isl = sol.islandOf.get(key);
            const a = key === isl.ref ? -1 : isl.index.get(key);
            const b = gndKey === isl.ref ? -1 : isl.index.get(gndKey);
            floating = resistanceBetween(isl, isl.els, isl.x, a, b) > FLOATING_OHMS;
          }
          pr.floating = floating;
          if (floating) pr.logic = "floating";
          else if (volts >= el.vih * logic) pr.logic = "HIGH";
          else if (volts <= el.vil * logic) pr.logic = "LOW";
          else pr.logic = "undefined";
          if (!floating && profile.pins[pin.id]?.caps.includes("adc")) pr.analog = Math.round(clamp(volts / el.adcRef, 0, 1) * el.adcMax);
          // A keypad's row / column lines float between scans on purpose (the library drives one
          // column at a time and leaves the rest as inputs): not a wiring mistake.
          const scanOnly = others.length && others.every((x) => KEYPAD_TYPES.has(ctx.circuit.components.find((c) => c.id === x.split(".")[0])?.type));
          if (floating && others.length && explicit && !scanOnly) push("warning", "sim-floating", `${name(m)} ${pin.id} is floating`, "Nothing holds this input HIGH or LOW, so a real board reads random values. Use INPUT_PULLUP or add a 10 kΩ pull-up / pull-down resistor.", [id], [ref]);
          else if (pr.logic === "undefined" && others.length && explicit) push("warning", "sim-undefined", `${name(m)} ${pin.id} sits at ${fmtV(volts)}`, `Between LOW (< ${fmtV(el.vil * logic)}) and HIGH (> ${fmtV(el.vih * logic)}): digitalRead() may return either. It's fine for analogRead().`, [id], [ref]);
        } else {
          pr.logic = mode === "high" ? "HIGH" : "LOW";
          const ia = Math.abs(pr.current);
          const lim = profile.pinCurrentmA;
          if (ia * 1000 > lim.absolute) push("error", "sim-pin-current", `${name(m)} ${pin.id}: about ${fmtmA(ia)}`, `Above the pin's absolute limit of ${lim.absolute} mA — this can damage the board. Add a resistor, or switch the load with a transistor.`, [id], [ref]);
          else if (ia * 1000 > lim.recommended) push("warning", "sim-pin-current", `${name(m)} ${pin.id}: about ${fmtmA(ia)}`, `Above the recommended ${lim.recommended} mA per pin. Use a bigger resistor or a transistor.`, [id], [ref]);
        }
        if (volts !== null && volts > profile.absoluteMaxInput + 0.05) push("error", "sim-pin-overvoltage", `${name(m)} ${pin.id} sees ${fmtV(volts)}`, `This pin's absolute maximum is ${profile.absoluteMaxInput} V. Use a divider or a level shifter.`, [id], [ref]);
        else if (volts !== null && volts < -0.5) push("error", "sim-pin-negative", `${name(m)} ${pin.id} sees ${fmtV(volts)}`, "A negative voltage on a pin can damage the board. Check the supply polarity.", [id], [ref]);
        result.pins[ref] = pr;
      }
      continue;
    }

    switch (def.type) {
      case "led": {
        const i = elCurrent(m.rs, Vz);
        Object.assign(r, { current: i, brightness: ledBrightness(i), volts: d(id, "anode", "cathode") });
        ledChecks(m, i, r.volts, push, name, []);
        break;
      }
      case "rgb-led": {
        r.channels = {};
        for (const [ch, e] of Object.entries(m.channels)) {
          const i = elCurrent(e, Vz);
          r.channels[ch] = { current: i, brightness: ledBrightness(i) };
          ledChecks(m, i, d(id, ch, "cathode"), push, name, [ch]);
        }
        r.brightness = Math.max(...Object.values(r.channels).map((c) => c.brightness));
        break;
      }
      case "resistor":
      case "ldr": {
        const i = elCurrent(m.el, Vz);
        const p = i * i * m.r;
        Object.assign(r, { current: i, volts: d(id, "1", "2"), power: p, ohms: m.r });
        if (def.type === "ldr") r.light = m.light;
        if (def.type === "resistor" && p > 0.25) push(p > 0.5 ? "error" : "warning", "sim-resistor-power", `${name(m)} burns about ${p.toFixed(2)} W`, `A standard ¼ W resistor ${p > 0.5 ? "would overheat and fail" : "runs hot"} at that. Use a higher value or a bigger resistor.`, [id]);
        break;
      }
      case "potentiometer":
        Object.assign(r, { position: m.position, wiper: d(id, "wiper", "1"), current: elCurrent(m.low, Vz) });
        break;
      case "diode": {
        const i = elCurrent(m.rs, Vz);
        Object.assign(r, { current: i, volts: d(id, "anode", "cathode") });
        if (i > 1) push("error", "sim-diode-current", `${name(m)}: about ${i.toFixed(1)} A`, "Above the 1N4007's 1 A rating.", [id]);
        break;
      }
      case "npn-transistor": {
        const vc = Vz(m.q.keys[0]);
        const vb = Vz(m.q.keys[1]);
        const ve = Vz(m.q.keys[2]);
        const t = npnCurrents(m.q, vc, vb, ve);
        const vce = vc - ve;
        const state = t.ib < 1e-6 ? "off" : vce < 0.3 ? "saturated" : "active";
        Object.assign(r, { ic: t.ic, ib: t.ib, vce, state });
        if (t.ic > (def.electrical.maxCurrentmA || 600) / 1000) push("error", "sim-npn-current", `${name(m)}: collector about ${fmtmA(t.ic)}`, `Above the PN2222A's ${def.electrical.maxCurrentmA} mA rating.`, [id]);
        if (vce < -0.5 && t.ib > 1e-6) push("warning", "sim-npn-reversed", `${name(m)} looks reversed`, "Its collector is lower than its emitter. Check the E-B-C order (flat side facing you).", [id]);
        break;
      }
      case "push-button":
        r.pressed = m.pressed;
        break;
      case "slide-switch":
        r.position = m.position;
        break;
      case "buzzer": {
        const i = elCurrent(m.el, Vz);
        Object.assign(r, { current: i, kind: m.kind, sounding: m.kind === "active" && i > 0.005 });
        break;
      }
      case "dc-motor": {
        const v = d(id, "1", "2") ?? 0;
        const i = elCurrent(m.el, Vz);
        Object.assign(r, { current: i, volts: v, speed: Math.abs(v) < 1 ? 0 : clamp(v / 5, -1.2, 1.2) });
        break;
      }
      case "capacitor":
      case "capacitor-electrolytic": {
        const plus = def.type === "capacitor" ? "1" : "plus";
        const minus = def.type === "capacitor" ? "2" : "minus";
        const v = d(id, plus, minus);
        r.volts = v;
        const rated = Number(m.comp.properties?.ratedVoltage) || 0;
        if (v !== null && rated && Math.abs(v) > rated) push("error", "sim-cap-voltage", `${name(m)} sees ${fmtV(Math.abs(v))}`, `More than its ${rated} V rating. Use a capacitor rated above the supply.`, [id]);
        if (v !== null && def.type === "capacitor-electrolytic" && v < -0.5) push("error", "sim-cap-reversed", `${name(m)} is reversed`, "Its − leg is at the higher voltage. An electrolytic fitted backwards can bulge or burst.", [id]);
        break;
      }
      case "usb-power":
      case "battery":
        Object.assign(r, { current: elCurrent(m.src, Vz), volts: d(id, def.type === "battery" ? "plus" : "5V", def.type === "battery" ? "minus" : "GND") });
        break;
      case "breadboard-psu":
        Object.assign(r, { currentA: elCurrent(m.srcA, Vz), currentB: elCurrent(m.srcB, Vz) });
        break;
      case "regulator-3v3": {
        const vin = d(id, "VIN", "GND");
        const vout = d(id, "VOUT", "GND");
        Object.assign(r, { vin, vout, current: m.src ? elCurrent(m.src, Vz) : 0 });
        if (vin !== null && vin > 0.5 && vin < 4.4) push("warning", "sim-reg-dropout", `${name(m)} gets only ${fmtV(vin)}`, `It needs about 4.5 V in to give a steady 3.3 V; its output is about ${fmtV(vout ?? 0)}.`, [id]);
        break;
      }
      case "relay": {
        Object.assign(r, { on: m.on, trigger: m.trigger, coil: d(id, "VCC", "GND") });
        moduleSupplyCheck(m, r.coil, push, name);
        break;
      }
      default: {
        const model = DC_MODELS[def.type];
        if (model) {
          model.read(readCtx(ctx, built, sol, V, m, r, push, name));
          break;
        }
        if (!m.vcc) break;
        const supply = d(id, m.vcc, m.gnd);
        Object.assign(r, { supply, powered: m.powered });
        moduleSupplyCheck(m, supply, push, name);
        if (def.type === "led-strip") r.note = `Up to about ${fmtmA((Number(m.comp.properties?.ledCount) || 8) * 0.06)} at full white (estimate uses 20 mA per LED).`;
        break;
      }
    }
  }
}

function ledChecks(m, i, volts, push, name, channel) {
  const id = m.comp.id;
  const label = channel.length ? `${name(m)} (${channel[0]})` : name(m);
  const ma = i * 1000;
  if (ma > LED_LIMITS.burnmA) push("error", "sim-led-burn", `${label}: about ${fmtmA(i)}`, `A real LED would burn out quickly (rated ${LED_LIMITS.ratedmA} mA). Add or increase the series resistor — 220 Ω is a safe start.`, [id]);
  else if (ma > LED_LIMITS.ratedmA) push("warning", "sim-led-over", `${label}: about ${fmtmA(i)}`, `Above its ${LED_LIMITS.ratedmA} mA rating. Use a bigger series resistor.`, [id]);
  if (volts !== null && volts < -5) push("warning", "sim-led-reverse", `${label} has ${fmtV(-volts)} across it backwards`, "LEDs survive only about 5 V in reverse.", [id]);
}

function moduleSupplyCheck(m, supply, push, name) {
  const p = m.def.power;
  if (!p || supply === null) return;
  const id = m.comp.id;
  if (supply > p.max + 0.05) push("error", "sim-module-overvoltage", `${name(m)} gets ${fmtV(supply)}`, `Its maximum is ${p.max} V — it can be damaged.`, [id]);
  else if (supply > 0.3 && supply < p.min - 0.05) push("warning", "sim-module-undervoltage", `${name(m)} gets only ${fmtV(supply)}`, `It needs at least ${p.min} V to work reliably.`, [id]);
}

/** "12.3 mA", "4.98 V" — shared by the panels. */
export const formatAmps = fmtmA;
export const formatVolts = fmtV;

/**
 * A small, stable value for drawing a part's light (so views only redraw when it changes):
 * LED → brightness 0..1 in 5 % steps; RGB LED → "r,g,b" in 10 % steps; anything else → null.
 */
export function glowOf(reading) {
  if (!reading) return null;
  if (reading.type === "led") {
    const q = Math.round((reading.brightness || 0) * 20) / 20;
    return q > 0 ? q : null;
  }
  if (reading.type === "rgb-led") {
    const ch = ["red", "green", "blue"].map((k) => Math.round((reading.channels?.[k]?.brightness || 0) * 10) / 10);
    return ch.some((x) => x > 0) ? ch.join(",") : null;
  }
  // Wave 1: lamps drawn by the part itself — "r,y,g" for the traffic light, eight segment levels for
  // a 7-segment digit (a b c d e f g dp), on / off for the laser.
  if (reading.type === "traffic-light") {
    const ch = ["R", "Y", "G"].map((k) => Math.round((reading.channels?.[k]?.brightness || 0) * 10) / 10);
    return ch.some((x) => x > 0) ? ch.join(",") : null;
  }
  if (reading.type === "seven-segment") {
    const ch = ["a", "b", "c", "d", "e", "f", "g", "dp"].map((k) => Math.round((reading.segments?.[k]?.brightness || 0) * 10) / 10);
    return ch.some((x) => x > 0) ? ch.join(",") : null;
  }
  if (reading.type === "laser-module") return reading.on ? 1 : null;
  return null;
}

/** A servo's horn angle (whole degrees) while a sketch runs, else null. */
export function poseOf(reading) {
  if ((reading?.type === "servo" || reading?.type === "servo-mg996r") && typeof reading.angle === "number") return reading.angle;
  // A stepper's shaft (whole degrees), from the half-steps the running sketch made.
  if (reading?.type === "stepper-28byj48" && reading.screen?.kind === "stepper") return reading.screen.angle;
  // A vibration motor buzzing / a DC motor on an L298N: no pose.
  return null;
}

/** Colour and strength for a glow value from glowOf (LED colour comes from the part). */
export function glowColor(glow, ledColor) {
  if (glow === null || glow === undefined) return null;
  if (typeof glow === "number") return { color: ledColor, level: glow };
  const [r, g, b] = String(glow).split(",").map(Number);
  const level = Math.max(r, g, b);
  const hex = (x) => Math.round(Math.min(1, x / level) * 255).toString(16).padStart(2, "0");
  return { color: `#${hex(r)}${hex(g)}${hex(b)}`, level };
}
