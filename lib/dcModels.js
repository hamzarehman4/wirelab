/**
 * DC estimate models for the Wave 1 parts (lib/parts/wave1.js). Same rules as lib/dc.js:
 * simple, honest models of the steady state; nothing here runs code or pretends to be a measurement.
 *
 * Each model:
 *   build(c)  — add elements for the part (c.add / c.n / c.inner, c.ctl = the student's control
 *               value, c.st = this part's settled state from the last pass, c.module() = supply load)
 *   derive(c) — optional: state that depends on the solved voltages (a FET's gate, a regulator's
 *               input, which inputs a driver sees HIGH). The solve repeats until it stops changing.
 *   read(c)   — the part's reading (c.r) and any problems (c.push). `c.r.text` / `c.r.simple` are the
 *               Run panel's lines for it (numbers / plain words).
 */
import { partControlValue, keypadPins } from "./parts/controls.js";
import { sensorValues } from "./sensorControls.js";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const pct = (x) => `${Math.round(x * 100)}%`;
const HIGH_AT = 2.0; // TTL / CMOS-at-5 V input threshold used for module logic inputs

/** A comparator board (LM393): AO as a source, DO open-collector with a 10 kΩ pull-up to VCC. */
function comparatorBoard({ aoPin, frac, doActive, doActiveHigh = false }) {
  return {
    build(c) {
      const p = c.module();
      if (!p) return;
      c.pullUp("DO", 10000);
      if (!p.powered) return;
      c.add("src", [c.n(aoPin), c.n(p.gnd)], { v: p.supply * frac(c), g: 1 / 1000 });
      const active = doActive(c);
      c.m.doActive = active;
      if (doActiveHigh ? !active : active) c.add("g", [c.n("DO"), c.n(p.gnd)], { g: 1 / 50 });
    },
    read(c) {
      c.moduleReading();
      const v = sensorValues(c.def.type, c.ctl);
      const key = Object.keys(v)[0];
      const ao = c.d(aoPin, c.m.gnd);
      if (c.r.powered && ao !== null) {
        const on = c.m.doActive;
        c.r.text = `${aoPin} ${c.fmtV(ao)} · DO ${doActiveHigh ? (on ? "HIGH" : "LOW") : on ? "LOW" : "HIGH"} · set to ${v[key]}%`;
        c.r.simple = c.r.text;
      }
    }
  };
}

/** A logic-level module output that follows its supply (push-pull). */
function pushPull(c, pin, high, p, r = 100) {
  c.add("src", [c.n(pin), c.n(p.gnd)], { v: high ? p.supply : 0, g: 1 / r });
}

function ledChannel(c, pin, to, vf, inner, seriesOhms = 0) {
  const Is = c.K.ledIs(vf);
  let from = c.n(pin);
  if (seriesOhms) {
    c.add("g", [from, c.inner(`${inner}r`)], { g: 1 / seriesOhms });
    from = c.inner(`${inner}r`);
  }
  c.add("diode", [from, c.inner(inner)], { Is, N: c.K.LED_N, xmax: Math.log(1 / Is) });
  return c.add("g", [c.inner(inner), to], { g: 1 / c.K.LED_RS });
}

/** On-resistance of the IRLZ44N against gate voltage (datasheet curves, interpolated in log Ω). */
const FET_CURVE = [
  [0.8, 1e7],
  [1.5, 2e4],
  [2.0, 40],
  [2.5, 1],
  [3.0, 0.12],
  [3.3, 0.07],
  [4.0, 0.035],
  [5.0, 0.025],
  [10, 0.022]
];
export function fetOhms(vgs) {
  if (vgs <= FET_CURVE[0][0]) return FET_CURVE[0][1];
  for (let i = 1; i < FET_CURVE.length; i += 1) {
    const [v1, r1] = FET_CURVE[i];
    const [v0, r0] = FET_CURVE[i - 1];
    if (vgs <= v1) return 10 ** (Math.log10(r0) + ((vgs - v0) / (v1 - v0)) * (Math.log10(r1) - Math.log10(r0)));
  }
  return FET_CURVE[FET_CURVE.length - 1][1];
}

const BRIDGES = { A: { en: "ENA", jumper: "enaJumper", ins: ["IN1", "IN2"], outs: ["OUT1", "OUT2"] }, B: { en: "ENB", jumper: "enbJumper", ins: ["IN3", "IN4"], outs: ["OUT3", "OUT4"] } };

function supplyReading(c, plus, minus, src) {
  Object.assign(c.r, { current: src ? c.elCurrent(src) : 0, volts: c.d(plus, minus) });
  c.r.text = `${c.fmtV(c.r.volts ?? 0)} · supplying ${c.fmtA(c.r.current)}`;
  c.r.simple = "supplying power";
}

/** @type {Record<string, { build: Function, derive?: Function, read: Function, tol?: number }>} */
export const DC_MODELS = {
  /* ───────────── inputs ───────────── */
  "keypad-4x4": {
    build(c) {
      const key = partControlValue("keypad-4x4", c.ctl);
      const pins = keypadPins(key);
      c.m.key = key;
      if (pins) c.add("g", [c.n(pins.row), c.n(pins.col)], { g: c.K.CLOSED_G });
    },
    read(c) {
      c.r.key = c.m.key || null;
      c.r.text = c.m.key ? `key ${c.m.key} held` : "no key pressed";
      c.r.simple = c.r.text;
    }
  },
  "rotary-encoder": {
    build(c) {
      const v = partControlValue("rotary-encoder", c.ctl);
      c.m.value = v;
      const p = c.module();
      c.pullUp("CLK", 10000);
      c.pullUp("DT", 10000);
      if (v.pressed) c.add("g", [c.n("SW"), c.n(p?.gnd || "GND")], { g: c.K.CLOSED_G });
    },
    read(c) {
      c.moduleReading();
      Object.assign(c.r, { position: c.m.value.position, pressed: c.m.value.pressed });
      c.r.text = `${c.m.value.position} click${Math.abs(c.m.value.position) === 1 ? "" : "s"} from the start${c.m.value.pressed ? " · pressed" : ""}`;
      c.r.simple = c.r.text;
    }
  },
  joystick: {
    build(c) {
      const v = partControlValue("joystick", c.ctl);
      c.m.value = v;
      const p = c.module();
      if (!p) return;
      // Two 10 kΩ pots between VCC and GND; the wipers are VRx / VRy.
      for (const [pin, pos] of [["VRX", v.x], ["VRY", v.y]]) {
        c.add("g", [c.n(p.gnd), c.n(pin)], { g: 1 / Math.max(0.5, 10000 * pos) });
        c.add("g", [c.n(pin), c.n(p.vcc)], { g: 1 / Math.max(0.5, 10000 * (1 - pos)) });
      }
      if (v.pressed) c.add("g", [c.n("SW"), c.n(p.gnd)], { g: c.K.CLOSED_G });
    },
    read(c) {
      c.moduleReading();
      const x = c.d("VRX", c.m.gnd || "GND");
      const y = c.d("VRY", c.m.gnd || "GND");
      Object.assign(c.r, { x: c.m.value.x, y: c.m.value.y, pressed: c.m.value.pressed });
      if (c.r.powered && x !== null && y !== null) c.r.text = `VRx ${c.fmtV(x)} · VRy ${c.fmtV(y)}${c.m.value.pressed ? " · pressed" : ""}`;
      c.r.simple = c.r.powered ? `stick at ${pct(c.m.value.x)} across, ${pct(c.m.value.y)} up${c.m.value.pressed ? " · pressed" : ""}` : "not powered";
    }
  },
  "touch-ttp223": {
    build(c) {
      const p = c.module();
      c.m.on = partControlValue("touch-ttp223", c.ctl);
      if (p?.powered) pushPull(c, "OUT", c.m.on, p);
    },
    read(c) {
      c.moduleReading();
      if (c.r.powered) c.r.text = c.r.simple = c.m.on ? "touched · OUT HIGH" : "not touched · OUT LOW";
    }
  },
  "tilt-switch": {
    build(c) {
      c.m.tilted = partControlValue("tilt-switch", c.ctl);
      if (!c.m.tilted) c.add("g", [c.n("1"), c.n("2")], { g: c.K.CLOSED_G });
    },
    read(c) {
      c.r.closed = !c.m.tilted;
      c.r.text = c.r.simple = c.m.tilted ? "tilted · switch open" : "upright · switch closed";
    }
  },
  "reed-switch": {
    build(c) {
      c.m.magnet = partControlValue("reed-switch", c.ctl);
      if (c.m.magnet) c.add("g", [c.n("1"), c.n("2")], { g: c.K.CLOSED_G });
    },
    read(c) {
      c.r.closed = c.m.magnet;
      c.r.text = c.r.simple = c.m.magnet ? "magnet near · switch closed" : "no magnet · switch open";
    }
  },
  "slide-pot": {
    build(c) {
      const r = Math.max(1, Number(c.comp.properties?.resistance) || 10000);
      const pos = clamp(Number(c.ctl ?? 0.5), 0, 1);
      c.m.position = pos;
      c.m.low = c.add("g", [c.n("1"), c.n("wiper")], { g: 1 / Math.max(0.5, r * pos) });
      c.add("g", [c.n("wiper"), c.n("3")], { g: 1 / Math.max(0.5, r * (1 - pos)) });
    },
    read(c) {
      const w = c.d("wiper", "1");
      Object.assign(c.r, { position: c.m.position, wiper: w, current: c.elCurrent(c.m.low) });
      if (w !== null) c.r.text = `wiper ${c.fmtV(w)}`;
    }
  },
  "sound-sensor": comparatorBoard({ aoPin: "AO", frac: (c) => 0.5 + 0.45 * (sensorValues("sound-sensor", c.ctl).loudness / 100), doActive: (c) => sensorValues("sound-sensor", c.ctl).loudness > 50, doActiveHigh: true }),

  /* ───────────── environment ───────────── */
  "soil-moisture": comparatorBoard({ aoPin: "AO", frac: (c) => 0.95 - 0.6 * (sensorValues("soil-moisture", c.ctl).moisture / 100), doActive: (c) => sensorValues("soil-moisture", c.ctl).moisture > 50 }),
  "rain-sensor": comparatorBoard({ aoPin: "AO", frac: (c) => 0.98 - 0.65 * (sensorValues("rain-sensor", c.ctl).wetness / 100), doActive: (c) => sensorValues("rain-sensor", c.ctl).wetness > 40 }),
  "flame-sensor": comparatorBoard({ aoPin: "AO", frac: (c) => 0.97 - 0.9 * (sensorValues("flame-sensor", c.ctl).flame / 100), doActive: (c) => sensorValues("flame-sensor", c.ctl).flame > 30 }),
  "mq2-gas": comparatorBoard({ aoPin: "AO", frac: (c) => 0.08 + 0.8 * (sensorValues("mq2-gas", c.ctl).gas / 100), doActive: (c) => sensorValues("mq2-gas", c.ctl).gas > 40 }),
  "water-level": {
    build(c) {
      const p = c.module();
      if (!p?.powered) return;
      const depth = sensorValues("water-level", c.ctl).depth / 100;
      c.add("src", [c.n("S"), c.n(p.gnd)], { v: depth > 0 ? p.supply * (0.25 + 0.4 * depth) : 0, g: 1 / 1000 });
    },
    read(c) {
      c.moduleReading();
      const s = c.d("S", c.m.gnd || "GND");
      if (c.r.powered && s !== null) c.r.text = c.r.simple = `S ${c.fmtV(s)} · ${sensorValues("water-level", c.ctl).depth}% under water`;
    }
  },
  ds18b20: {
    build(c) {
      c.module();
    },
    read(c) {
      c.moduleReading();
      const pull = c.pullUpOhms("DQ", "VDD");
      c.r.pullUp = pull;
      if (c.r.powered) {
        c.r.text = `${sensorValues("ds18b20", c.ctl).tempC} °C set${pull ? "" : " · no pull-up on DQ"}`;
        c.r.simple = pull ? "ready" : "needs a 4.7 kΩ pull-up on DQ";
      }
      if (c.connected("DQ") && !pull)
        c.push("warning", "sim-onewire-pullup", `${c.name()}: DQ has no pull-up`, "1-Wire needs a resistor (4.7 kΩ) from DQ to VDD. Without it the sketch reads nothing (-127 °C).", [c.id]);
      else if (pull && (pull > 10000 || pull < 1000))
        c.push("warning", "sim-onewire-pullup", `${c.name()}: ${Math.round(pull / 100) / 10} kΩ pull-up on DQ`, "Use about 4.7 kΩ. Much bigger is too weak for the bus; much smaller overloads it.", [c.id]);
    }
  },
  bh1750: i2cModule(3.3),
  mpu6050: i2cModule(3.3),
  vl53l0x: i2cModule("vcc"),
  ds3231: i2cModule("vcc"),
  "ir-receiver": {
    build(c) {
      const p = c.module();
      // Idle HIGH through the receiver's own pull-up; bursts pull it LOW (only while a sketch runs).
      if (p?.powered) c.add("src", [c.n("OUT"), c.n(p.gnd)], { v: p.supply, g: 1 / 30000 });
    },
    read(c) {
      c.moduleReading();
      if (c.r.powered) c.r.text = c.r.simple = "listening · OUT HIGH until a remote sends";
    }
  },

  /* ───────────── displays ───────────── */
  "seven-segment": {
    build(c) {
      c.m.segs = {};
      for (const s of ["a", "b", "c", "d", "e", "f", "g", "dp"]) c.m.segs[s] = ledChannel(c, s, c.n("COM1"), 2.0, s);
    },
    read(c) {
      c.r.segments = {};
      const lit = [];
      for (const [s, e] of Object.entries(c.m.segs)) {
        const i = c.elCurrent(e);
        c.r.segments[s] = { current: i, brightness: c.ledBrightness(i) };
        if (c.r.segments[s].brightness > 0) lit.push(s);
        c.ledChecks(i, c.d(s, "COM1"), [s]);
      }
      c.r.brightness = Math.max(0, ...Object.values(c.r.segments).map((x) => x.brightness));
      c.r.text = lit.length ? `segments ${lit.join(" ")} lit` : "all segments off";
      c.r.simple = lit.length ? `showing segments ${lit.join(" ")}` : "off";
    }
  },
  tm1637: {
    build(c) {
      c.module();
      c.pullUp("CLK", 10000);
      c.pullUp("DIO", 10000);
    },
    read(c) {
      c.moduleReading();
    }
  },
  "max7219-matrix": {
    build(c) {
      c.module();
    },
    read(c) {
      c.moduleReading();
      c.r.note = "Up to a few hundred mA with every LED on at full brightness (the estimate uses 150 mA).";
    }
  },
  "lcd-parallel": {
    build(c) {
      c.module();
      c.add("g", [c.n("V0"), c.n("VSS")], { g: 1 / 20000 }); // contrast input load
      c.m.backlight = ledChannel(c, "A", c.n("K"), 3.2, "bl", 100); // 100 Ω on most boards
    },
    read(c) {
      c.moduleReading();
      const v0 = c.d("V0", "VSS");
      const bl = c.elCurrent(c.m.backlight);
      Object.assign(c.r, { contrast: v0, backlight: c.ledBrightness(bl), backlightCurrent: bl });
      if (c.r.powered) {
        c.r.text = `supply ${c.fmtV(c.r.supply)} · V0 ${v0 === null ? "not connected" : c.fmtV(v0)} · backlight ${bl > 1e-4 ? c.fmtA(bl) : "off"}`;
        c.r.simple = v0 === null || v0 > 1.6 ? "powered, but the contrast (V0) is too high to see text" : "powered";
      }
      if (c.r.powered && v0 !== null && v0 > 1.6) c.push("info", "sim-lcd-contrast", `${c.name()}: V0 is at ${c.fmtV(v0)}`, "With V0 that high the characters are too faint to see. Turn the contrast potentiometer towards GND (about 0.3–1 V usually looks right).", [c.id]);
    }
  },

  /* ───────────── motors ───────────── */
  "stepper-28byj48": {
    build(c) {
      const p = c.module(0.005);
      c.m.ins = {};
      for (const pin of ["IN1", "IN2", "IN3", "IN4"]) {
        // ULN2003 input: 2.7 kΩ into a Darlington's two base–emitter junctions.
        c.add("g", [c.n(pin), c.inner(`${pin}b`)], { g: 1 / 2700 });
        c.add("diode", [c.inner(`${pin}b`), c.inner(`${pin}e`)], { Is: c.K.NPN.Is, N: 1, xmax: Math.log(1 / c.K.NPN.Is) });
        c.m.ins[pin] = c.add("diode", [c.inner(`${pin}e`), c.n(p?.gnd || "GND")], { Is: c.K.NPN.Is, N: 1, xmax: Math.log(1 / c.K.NPN.Is) });
      }
      const on = c.st?.on || [];
      c.m.on = on;
      if (p) for (let k = 0; k < on.length; k += 1) if (on[k]) c.add("g", [c.n(p.vcc), c.n(p.gnd)], { g: 1 / 50 }); // one 50 Ω coil per driven input
    },
    derive(c) {
      return { on: ["IN1", "IN2", "IN3", "IN4"].map((pin) => c.elCurrent(c.m.ins[pin]) > 1e-4) };
    },
    read(c) {
      c.moduleReading();
      const on = ["IN1", "IN2", "IN3", "IN4"].filter((_, k) => c.m.on[k]);
      c.r.coils = c.m.on;
      if (c.r.powered) {
        c.r.text = `supply ${c.fmtV(c.r.supply)} · coils on: ${on.length ? on.join(" ") : "none"}`;
        c.r.simple = on.length ? `coils ${on.join(" ")} on` : "coils off";
      }
    }
  },
  l298n: {
    build(c) {
      const st = c.st || {};
      const vs = c.n("VS");
      const gnd = c.n("GND");
      c.add("g", [vs, gnd], { g: 0.036 / 12 }); // logic and bias ≈ 36 mA
      // Logic inputs: about 100 µA each.
      for (const pin of ["ENA", "ENB", "IN1", "IN2", "IN3", "IN4"]) c.m[`in_${pin}`] = c.add("g", [c.n(pin), gnd], { g: 1 / 50000 });
      // On-board 78M05 → +5V pin while the motor supply is high enough (5V jumper fitted).
      if ((st.vs || 0) >= 7) c.m.reg = c.add("src", [c.n("5V"), gnd], { v: 5, g: 1 }, { part: c.id, pin: "5V", kind: "supply" });
      c.m.bridges = {};
      for (const [name, b] of Object.entries(BRIDGES)) {
        const en = c.comp.properties?.[b.jumper] !== false ? true : Boolean(st[b.en]);
        const ins = b.ins.map((pin) => Boolean(st[pin]));
        const live = en && st.logic;
        c.m.bridges[name] = { en, ins, live };
        if (!live) continue;
        b.outs.forEach((out, k) => {
          const o = c.n(out);
          if (ins[k]) {
            // High side: Darlington-like drop (two junctions) plus ~0.6 Ω from VS.
            c.add("diode", [vs, c.inner(`${out}h1`)], { Is: 1e-12, N: 1.2, xmax: 40 });
            c.add("diode", [c.inner(`${out}h1`), c.inner(`${out}h2`)], { Is: 1e-12, N: 1.2, xmax: 40 });
            c.add("g", [c.inner(`${out}h2`), o], { g: 1 / 0.6 });
          } else {
            c.add("diode", [o, c.inner(`${out}l`)], { Is: 1e-11, N: 1.3, xmax: 40 });
            c.add("g", [c.inner(`${out}l`), gnd], { g: 1 / 0.4 });
          }
        });
      }
    },
    derive(c) {
      const vs = c.d("VS", "GND") ?? 0;
      const ext5 = c.d("5V", "GND") ?? 0;
      const lvl = (pin) => (c.d(pin, "GND") ?? 0) >= HIGH_AT;
      return { vs: Math.round(vs * 20) / 20, logic: vs >= 7 || ext5 >= 4.5, ENA: lvl("ENA"), ENB: lvl("ENB"), IN1: lvl("IN1"), IN2: lvl("IN2"), IN3: lvl("IN3"), IN4: lvl("IN4") };
    },
    tol: 0.05,
    read(c) {
      const vs = c.d("VS", "GND");
      c.r.supply = vs;
      c.r.powered = Boolean(c.st?.logic);
      c.r.motors = {};
      const words = [];
      for (const [name, b] of Object.entries(c.m.bridges)) {
        const [a, bb] = b.ins;
        const state = !b.live ? (b.en ? "off" : "disabled") : a === bb ? "brake" : a ? "forward" : "backward";
        const volts = c.d(BRIDGES[name].outs[0], BRIDGES[name].outs[1]);
        c.r.motors[name] = { state, volts };
        words.push(`${name} ${state}${(state === "forward" || state === "backward") && volts !== null ? ` ${c.fmtV(Math.abs(volts))}` : ""}`);
      }
      if (vs === null) {
        c.r.text = c.r.simple = "not powered";
        return;
      }
      c.r.text = `VS ${c.fmtV(vs)} · ${words.join(" · ")}${c.r.powered ? "" : " · no logic supply (VS under 7 V and nothing on +5V)"}`;
      c.r.simple = c.r.powered ? words.join(", ") : "not powered enough to run";
      if (vs > 35.05) c.push("error", "sim-module-overvoltage", `${c.name()} gets ${c.fmtV(vs)}`, "Its maximum is 35 V — it can be damaged.", [c.id]);
      if (!c.r.powered && vs > 0.3) c.push("warning", "sim-l298-logic", `${c.name()}: no 5 V for its logic`, "Below 7 V on +12V the board's own 5 V regulator can't run. Feed 5 V into its +5V pin (and remove the 5V jumper), or use a higher motor supply.", [c.id]);
      for (const [name, b] of Object.entries(c.m.bridges)) {
        const ib = c.r.motors[name];
        if (!b.live || ib.volts === null) continue;
        const i = Math.abs(ib.volts) / 20; // rough: a hobby motor ≈ 20 Ω
        if (i > 2) c.push("warning", "sim-l298-current", `${c.name()} motor ${name}: high current`, "More than 2 A per channel overheats the L298N.", [c.id]);
      }
    }
  },
  "vibration-motor": {
    build(c) {
      const p = c.module(0.002);
      c.add("g", [c.n("IN"), c.inner("b")], { g: 1 / 1000 });
      c.m.base = c.add("diode", [c.inner("b"), c.n(p?.gnd || "GND")], { Is: c.K.NPN.Is, N: 1, xmax: Math.log(1 / c.K.NPN.Is) });
      c.m.on = Boolean(c.st?.on);
      if (p && c.m.on) c.m.motor = c.add("g", [c.n(p.vcc), c.n(p.gnd)], { g: 0.08 / 5 });
    },
    derive(c) {
      return { on: c.elCurrent(c.m.base) > 2e-4 };
    },
    read(c) {
      c.moduleReading();
      c.r.vibrating = c.m.on && c.r.powered;
      c.r.speed = c.r.vibrating ? 1 : 0;
      if (c.r.supply !== null && c.r.supply !== undefined) c.r.text = c.r.simple = c.r.vibrating ? `vibrating${c.m.motor ? ` · ${c.fmtA(c.elCurrent(c.m.motor))}` : ""}` : c.r.powered ? "still" : "not powered";
    }
  },
  "servo-mg996r": {
    build(c) {
      c.module(0.3);
    },
    read(c) {
      c.moduleReading();
      c.r.note = "Peaks around 2.5 A when it stalls; the estimate uses 300 mA.";
      if (c.fedByBoard("VCC")) c.push("warning", "sim-servo-board-power", `${c.name()} is powered from the board`, "An MG996R can pull over 1 A when it moves — enough to reset an Arduino. Give it its own 5–6 V supply and join the grounds.", [c.id]);
    }
  },

  /* ───────────── sound and light ───────────── */
  "laser-module": {
    build(c) {
      // Laser diode (≈ 2.2 V) behind the board's resistor: about 30 mA from a 5 V pin.
      c.m.el = ledChannel(c, "S", c.n("GND"), 2.2, "ld", 80);
    },
    read(c) {
      const i = c.elCurrent(c.m.el);
      Object.assign(c.r, { current: i, on: i > 0.005, brightness: i > 0.005 ? 1 : 0 });
      c.r.text = c.r.on ? `on · ${c.fmtA(i)}` : "off";
      c.r.simple = c.r.on ? "on" : "off";
    }
  },
  "traffic-light": {
    build(c) {
      const r = Number(c.def.electrical?.seriesOhms) || 330;
      c.m.ch = { R: ledChannel(c, "R", c.n("GND"), 2.0, "r", r), Y: ledChannel(c, "Y", c.n("GND"), 2.1, "y", r), G: ledChannel(c, "G", c.n("GND"), 2.2, "g", r) };
    },
    read(c) {
      c.r.channels = {};
      const lit = [];
      for (const [k, e] of Object.entries(c.m.ch)) {
        const i = c.elCurrent(e);
        c.r.channels[k] = { current: i, brightness: c.ledBrightness(i) };
        if (c.r.channels[k].brightness > 0) lit.push({ R: "red", Y: "yellow", G: "green" }[k]);
      }
      c.r.brightness = Math.max(...Object.values(c.r.channels).map((x) => x.brightness));
      c.r.text = c.r.simple = lit.length ? `${lit.join(" + ")} on` : "all off";
    }
  },

  /* ───────────── basic parts ───────────── */
  "pnp-transistor": {
    build(c) {
      c.m.q = c.add("pnp", [c.n("c"), c.n("b"), c.n("e")], { Is: 1e-14, bf: 180, br: 4, xmax: Math.log(1e14) });
    },
    read(c) {
      const t = c.transistor(c.m.q);
      const vec = t.ve - t.vc;
      const state = t.ib < 1e-6 ? "off" : vec < 0.3 ? "saturated" : "active";
      Object.assign(c.r, { ic: t.ic, ib: t.ib, vec, state });
      c.r.text = state === "off" ? "off" : `${state} · Ic ${c.fmtA(t.ic)} · Ib ${c.fmtA(t.ib)}`;
      c.r.simple = state === "off" ? "off" : "on — letting current through";
      if (t.ic > (c.def.electrical.maxCurrentmA || 200) / 1000) c.push("error", "sim-pnp-current", `${c.name()}: collector about ${c.fmtA(t.ic)}`, `Above the 2N3906's ${c.def.electrical.maxCurrentmA} mA rating. Use a MOSFET or a bigger transistor.`, [c.id]);
      if (vec < -0.5 && t.ib > 1e-6) c.push("warning", "sim-pnp-reversed", `${c.name()} looks reversed`, "Its collector is higher than its emitter. A PNP's emitter goes to + (pins E-B-C, flat side facing you).", [c.id]);
    }
  },
  "mosfet-n": {
    build(c) {
      const vgs = c.st?.vgs ?? 0;
      c.m.vgs = vgs;
      c.m.r = fetOhms(vgs);
      c.m.ch = c.add("g", [c.n("D"), c.n("S")], { g: 1 / c.m.r });
      // Body diode, source → drain.
      c.add("diode", [c.n("S"), c.n("D")], { Is: 1e-9, N: 1.5, xmax: 40 });
    },
    derive(c) {
      const vgs = c.d("G", "S");
      const old = c.prev?.vgs ?? 0;
      return { vgs: old + ((vgs ?? 0) - old) * 0.7 };
    },
    tol: 1e-3,
    read(c) {
      const i = c.elCurrent(c.m.ch);
      const p = i * i * c.m.r;
      const vgs = c.d("G", "S");
      const state = c.m.r > 1e4 ? "off" : c.m.r > 0.5 ? "partly on" : "on";
      Object.assign(c.r, { vgs, id: i, rds: c.m.r, power: p, state });
      c.r.text = state === "off" ? `off${vgs !== null ? ` · Vgs ${c.fmtV(vgs)}` : ""}` : `${state} · ${c.fmtA(i)} · Vgs ${c.fmtV(vgs ?? 0)} · ${p >= 0.1 ? `${p.toFixed(2)} W` : `${Math.round(p * 1000)} mW`}`;
      c.r.simple = state === "off" ? "off" : state === "on" ? "on — letting current through" : "only partly on";
      if (vgs === null && c.connected("D")) c.push("warning", "sim-fet-gate", `${c.name()}: the gate isn't driven`, "A floating gate can switch the MOSFET on by itself. Wire G to a pin (100–220 Ω) and add 10 kΩ from G to S.", [c.id]);
      if (state === "partly on" && Math.abs(i) > 0.1) c.push("warning", "sim-fet-linear", `${c.name()} is only partly on`, `With only ${c.fmtV(vgs ?? 0)} on the gate it acts like a resistor and heats up. Drive the gate with 5 V, or use a logic-level MOSFET.`, [c.id]);
      if (p > 1) c.push(p > 2 ? "error" : "warning", "sim-fet-power", `${c.name()} burns about ${p.toFixed(1)} W`, "A TO-220 without a heatsink gets very hot above about 1 W.", [c.id]);
    }
  },
  "zener-diode": {
    build(c) {
      const vz = Number(c.comp.properties?.voltage) || 5.1;
      c.m.vz = vz;
      c.m.fwd = c.add("diode", [c.n("anode"), c.inner("f")], { Is: c.K.DIODE.Is, N: c.K.DIODE.n, xmax: Math.log(1 / c.K.DIODE.Is) });
      c.add("g", [c.inner("f"), c.n("cathode")], { g: 1 / c.K.DIODE.rs });
      // Breakdown: cathode → junction → (Vz − 0.6 V) → anode, about 5 Ω dynamic resistance.
      c.m.rev = c.add("diode", [c.n("cathode"), c.inner("z")], { Is: 1e-12, N: 1, xmax: Math.log(1e12) });
      c.add("src", [c.inner("z"), c.inner("z2")], { v: vz - 0.6, g: 1e3 });
      c.add("g", [c.inner("z2"), c.n("anode")], { g: 1 / 5 });
    },
    read(c) {
      const iz = c.elCurrent(c.m.rev);
      const iF = c.elCurrent(c.m.fwd);
      const v = c.d("cathode", "anode");
      const p = Math.abs(iz * (v ?? 0)) + Math.abs(iF * 0.7);
      Object.assign(c.r, { current: iz > iF ? -iz : iF, volts: v, power: p, regulating: iz > 1e-3 });
      c.r.text = iz > 1e-4 ? `holding ${c.fmtV(v ?? 0)} · ${c.fmtA(iz)} backwards · ${Math.round(p * 1000)} mW` : iF > 1e-4 ? `forward · ${c.fmtA(iF)}` : `not conducting${v !== null ? ` · ${c.fmtV(Math.abs(v))} across` : ""}`;
      c.r.simple = iz > 1e-3 ? `holding about ${c.m.vz} V` : "not conducting";
      if (p > (c.def.electrical?.maxPowerW || 1)) c.push("error", "sim-zener-power", `${c.name()} burns about ${p.toFixed(2)} W`, "Above its 1 W rating. Use a bigger series resistor.", [c.id]);
    }
  },
  "regulator-7805": {
    build(c) {
      const s = c.st || { vin: 0, iout: 0 };
      c.add("g", [c.n("VIN"), c.n("GND")], { g: 0.005 / 9 }); // ≈ 5 mA quiescent
      if (s.vin > 2.5) {
        c.m.src = c.add("src", [c.n("VOUT"), c.n("GND")], { v: clamp(s.vin - 2, 0, 5), g: 1 / 0.05 }, { part: c.id, pin: "VOUT", kind: "supply" });
        if (s.iout > 0) c.add("isrc", [c.n("VIN"), c.n("GND")], { i: s.iout });
      }
    },
    derive(c) {
      const vin = c.d("VIN", "GND") ?? 0;
      const iout = c.m.src ? Math.max(0, c.elCurrent(c.m.src)) : 0;
      const o = c.prev || { vin: 0, iout: 0 };
      return { vin: o.vin + (vin - o.vin) * 0.7, iout: o.iout + (iout - o.iout) * 0.7 };
    },
    tol: 1e-4,
    read(c) {
      const vin = c.d("VIN", "GND");
      const vout = c.d("VOUT", "GND");
      const i = c.m.src ? c.elCurrent(c.m.src) : 0;
      const heat = vin !== null && vout !== null ? Math.max(0, (vin - vout) * i) : 0;
      Object.assign(c.r, { vin, vout, current: i, heat });
      if (vin === null) return;
      c.r.text = `in ${c.fmtV(vin)} → out ${c.fmtV(vout ?? 0)} · ${c.fmtA(i)} · ${heat >= 0.1 ? `${heat.toFixed(2)} W of heat` : "cool"}`;
      c.r.simple = vin > 0.5 ? "supplying 5 V" : "no input";
      if (vin > 0.5 && vin < 6.95) c.push("warning", "sim-reg-dropout", `${c.name()} gets only ${c.fmtV(vin)}`, `A 7805 needs about 7 V in for a steady 5 V; its output is about ${c.fmtV(vout ?? 0)}. Use a low-dropout regulator or a higher supply.`, [c.id]);
      if (vin > 35.05) c.push("error", "sim-module-overvoltage", `${c.name()} gets ${c.fmtV(vin)}`, "Its maximum input is 35 V.", [c.id]);
      if (heat > 1) c.push(heat > 2.5 ? "error" : "warning", "sim-reg-heat", `${c.name()} turns ${heat.toFixed(1)} W into heat`, `(${c.fmtV(vin)} − 5 V) × ${c.fmtA(i)}. Without a heatsink a 7805 gets too hot above about 1 W${heat > 2.5 ? " and shuts itself down" : ""}. Add a heatsink, lower the input voltage, or use a buck converter.`, [c.id]);
    }
  },
  "shift-register-595": {
    build(c) {
      const p = c.module(0.0001);
      if (!p?.powered) return;
      const enabled = Boolean(c.st?.oe);
      const v = c.ctl && typeof c.ctl === "object" ? c.ctl : {};
      const q = Number(v.q) || 0;
      c.m.q = q;
      c.m.enabled = enabled;
      c.m.outs = {};
      // QA..QH = bits 0..7 (QA = first bit shifted in last with MSBFIRST).
      ["QA", "QB", "QC", "QD", "QE", "QF", "QG", "QH"].forEach((pin, k) => {
        if (enabled) c.m.outs[pin] = c.add("src", [c.n(pin), c.n(p.gnd)], { v: (q >> k) & 1 ? p.supply : 0, g: 1 / 50 });
      });
      c.add("src", [c.n("QH2"), c.n(p.gnd)], { v: v.qh2 ? p.supply : 0, g: 1 / 50 });
    },
    derive(c) {
      const sup = c.d("VCC", "GND") ?? 0;
      const oe = c.d("OE", "GND");
      return { oe: oe !== null && sup > 1 && oe < sup * 0.3 };
    },
    read(c) {
      c.moduleReading();
      if (!c.r.powered) return;
      const lit = [];
      let total = 0;
      for (const [pin, e] of Object.entries(c.m.outs || {})) {
        const i = c.elCurrent(e);
        total += Math.abs(i);
        if ((c.m.q >> ["QA", "QB", "QC", "QD", "QE", "QF", "QG", "QH"].indexOf(pin)) & 1) lit.push(pin);
        if (Math.abs(i) > 0.035) c.push("error", "sim-595-pin", `${c.name()} ${pin}: about ${c.fmtA(i)}`, "Above the 74HC595's 35 mA per-output limit. Use a bigger resistor (470 Ω–1 kΩ for an LED).", [c.id]);
        else if (Math.abs(i) > 0.02) c.push("warning", "sim-595-pin", `${c.name()} ${pin}: about ${c.fmtA(i)}`, "More than it's comfortable giving per output; LEDs on a 74HC595 usually use 470 Ω–1 kΩ.", [c.id]);
      }
      Object.assign(c.r, { q: c.m.q, enabled: c.m.enabled, total });
      if (total > 0.07) c.push("warning", "sim-595-total", `${c.name()} supplies about ${c.fmtA(total)} in total`, "Above the chip's 70 mA total. Use bigger resistors or a driver (ULN2003, TPIC6B595).", [c.id]);
      const oe = c.d("OE", "GND");
      if (oe === null) c.push("warning", "sim-595-oe", `${c.name()}: OE isn't connected`, "OE (pin 13) must be LOW for the outputs to work. Wire it to GND.", [c.id]);
      c.r.text = !c.m.enabled ? "outputs off (OE isn't LOW)" : `outputs ${c.m.q.toString(2).padStart(8, "0")} (QH…QA)${lit.length ? ` · ${c.fmtA(total)} total` : ""}`;
      c.r.simple = !c.m.enabled ? "outputs switched off" : lit.length ? `outputs on: ${lit.join(" ")}` : "all outputs LOW";
    }
  },
  "optocoupler-pc817": {
    build(c) {
      c.m.led = ledChannel(c, "A", c.n("K"), 1.2, "led");
      const iled = Math.max(0, c.st?.iled || 0);
      c.m.ic = c.add("csat", [c.n("C"), c.n("E")], { I: iled * (c.def.electrical?.ctr || 1), vs: 0.15 });
    },
    derive(c) {
      const i = Math.max(0, c.elCurrent(c.m.led));
      const o = c.prev?.iled || 0;
      return { iled: o + (i - o) * 0.7 };
    },
    tol: 1e-6,
    read(c) {
      const iled = c.elCurrent(c.m.led);
      const ic = c.elCurrent(c.m.ic);
      Object.assign(c.r, { ledCurrent: iled, ic, on: ic > 1e-4 });
      c.r.text = iled > 1e-4 ? `LED ${c.fmtA(iled)} · output ${c.fmtA(ic)}` : "LED off · output off";
      c.r.simple = c.r.on ? "on — the output side conducts" : "off";
      if (iled > 0.05) c.push("error", "sim-opto-led", `${c.name()} LED: about ${c.fmtA(iled)}`, "Above its 50 mA rating. Use a bigger resistor on the LED side (about 470 Ω on 5 V).", [c.id]);
    }
  },

  /* ───────────── power ───────────── */
  "battery-9v": battery("plus", "minus"),
  "battery-aa4": battery("plus", "minus"),
  "battery-18650": battery("plus", "minus"),
  "buck-lm2596": {
    build(c) {
      const s = c.st || { vin: 0, iout: 0 };
      const set = clamp(Number(c.comp.properties?.vout) || 5, 1.25, 30);
      c.m.set = set;
      c.add("g", [c.n("INP"), c.n("INM")], { g: 0.005 / 12 });
      if (s.vin >= 4.5) {
        c.m.src = c.add("src", [c.n("OUTP"), c.n("OUTM")], { v: clamp(Math.min(set, s.vin - 1.5), 0, 30), g: 1 / 0.05 }, { part: c.id, pin: "OUTP", kind: "supply" });
        if (s.iin > 0) c.add("isrc", [c.n("INP"), c.n("INM")], { i: s.iin });
      }
    },
    derive(c) {
      const vin = c.d("INP", "INM") ?? 0;
      const iout = c.m.src ? Math.max(0, c.elCurrent(c.m.src)) : 0;
      const vout = c.m.src ? Math.max(0, c.d("OUTP", "OUTM") ?? 0) : 0;
      const iin = vin > 1 ? (vout * iout) / (vin * (c.def.electrical?.efficiency || 0.85)) : 0;
      const o = c.prev || { vin: 0, iout: 0, iin: 0 };
      return { vin: o.vin + (vin - o.vin) * 0.7, iout: o.iout + (iout - o.iout) * 0.7, iin: o.iin + (iin - o.iin) * 0.7 };
    },
    tol: 1e-4,
    read(c) {
      const vin = c.d("INP", "INM");
      const vout = c.d("OUTP", "OUTM");
      const i = c.m.src ? c.elCurrent(c.m.src) : 0;
      Object.assign(c.r, { vin, vout, current: i, set: c.m.set });
      if (vin === null) return;
      c.r.text = `in ${c.fmtV(vin)} → out ${c.fmtV(vout ?? 0)} (set to ${c.m.set} V) · ${c.fmtA(i)}`;
      c.r.simple = vin >= 4.5 ? `supplying ${c.m.set} V` : "no input";
      if (vin >= 0.5 && vin < c.m.set + 1.45) c.push("warning", "sim-buck-dropout", `${c.name()} gets only ${c.fmtV(vin)}`, `It needs about 1.5 V more than its output (${c.m.set} V). Its output is about ${c.fmtV(vout ?? 0)}.`, [c.id]);
      if (vin > 40.05) c.push("error", "sim-module-overvoltage", `${c.name()} gets ${c.fmtV(vin)}`, "Its maximum input is 40 V.", [c.id]);
    }
  }
};

function i2cModule(pullTo) {
  return {
    build(c) {
      const p = c.module();
      if (!p || pullTo === "vcc") return; // "vcc" pull-ups are added with the module's supply
      if (!p.powered) return;
      // Pull-ups to the board's own regulated rail.
      for (const pin of c.def.pins) if (pin.role === "i2c-sda" || pin.role === "i2c-scl") c.add("src", [c.n(pin.id), c.n(p.gnd)], { v: pullTo, g: 1 / 10000 });
    },
    read(c) {
      c.moduleReading();
    }
  };
}

function battery(plus, minus) {
  return {
    build(c) {
      const pin = c.def.pinById.get(plus);
      c.m.src = c.add("src", [c.n(plus), c.n(minus)], { v: pin.voltage, g: 1 / (c.def.electrical?.internalOhms || 0.5) }, { part: c.id, pin: plus, kind: "supply" });
    },
    read(c) {
      supplyReading(c, plus, minus, c.m.src);
    }
  };
}
