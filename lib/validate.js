/**
 * Checks for a circuit. Runs in the editor (live warnings) and on the server (what the AI sees, and
 * later what gates an upload).
 *  - Electrical rules reason about the netlist — never about drawing positions — and only about
 *    what the data actually says.
 *  - Physical-fit rules use the parts' real outlines (a hole hidden under a plugged-in board can't
 *    take a wire or a leg on a real breadboard).
 * Passing these checks does not mean a circuit is physically safe; the UI says so wherever results
 * are shown.
 *
 * Issue: { id, severity: "error" | "warning" | "info", code, title, detail, fix?, components[], pins[] }
 */

import { boardForComponentType, getBoardProfile } from "./boards.js";
import { getComponentDef, pinSourceVoltage } from "./components.js";
import { coveringBoards, pinWorld } from "./geometry.js";
import { buildNetlist } from "./netlist.js";
import { partName } from "./names.js";
import { parsePinRef } from "./schema.js";

export const VALIDATION_DISCLAIMER =
  "These checks catch common wiring mistakes. Passing them doesn't prove a circuit is safe — check voltages and polarity before you power real hardware.";

/** Parts whose GND pins are the circuit's 0 V reference (boards and supplies). */
const REFERENCE_CATEGORIES = new Set(["microcontrollers", "power"]);
const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

const fmtV = (v) => `${Number(v.toFixed(2))} V`;
const roundUpResistor = (r) => {
  const series = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  let decade = 1;
  while (decade * 100 < r) decade *= 10;
  for (const d of [decade, decade * 10]) for (const s of series) if ((s * d) / 10 >= r) return (s * d) / 10;
  return Math.ceil(r);
};

/**
 * Electrical picture of the circuit: per-net sources, grounds and board pins.
 */
export function analyzeCircuit(circuit) {
  const nl = buildNetlist(circuit);
  const nets = new Map();
  const net = (root) => {
    if (!nets.has(root)) nets.set(root, { sources: [], refGrounds: [], gpios: [], pins: [] });
    return nets.get(root);
  };
  const regulators = [];
  for (const root of nl.roots()) {
    for (const ref of nl.partPins(root)) {
      const p = nl.pinOf(ref);
      const n = net(root);
      n.pins.push(ref);
      const role = p.pin.role;
      if (role === "power-out") {
        const v = pinSourceVoltage(p.def, p.pin, p.comp.properties);
        if (v !== null) n.sources.push({ ref, inst: p.comp.id, voltage: v, maxCurrentmA: p.pin.maxCurrentmA || null, board: p.def.category === "microcontrollers" });
        else if (p.pin.regulated) regulators.push({ root, p });
      } else if (role === "ground" && REFERENCE_CATEGORIES.has(p.def.category)) {
        n.refGrounds.push(ref);
      } else if (role === "gpio") {
        const board = boardForComponentType(p.def.type);
        n.gpios.push({ ref, inst: p.comp.id, pinId: p.pin.id, board, meta: board?.pins?.[p.pin.id] || null });
      }
    }
  }
  const voltageOf = (root) => {
    const n = nets.get(root);
    if (!n) return null;
    if (n.refGrounds.length) return 0;
    if (!n.sources.length) return null;
    return Math.max(...n.sources.map((s) => s.voltage));
  };
  // A regulator's output is live only when its input has enough voltage.
  for (const { root, p } of regulators) {
    const vin = voltageOf(nl.netOf(`${p.comp.id}.${p.pin.needsInput}`));
    if (vin !== null && vin >= (p.def.power?.min ?? 0)) {
      net(root).sources.push({ ref: `${p.comp.id}.${p.pin.id}`, inst: p.comp.id, voltage: p.pin.regulated, maxCurrentmA: p.pin.maxCurrentmA || null, board: false });
    }
  }
  const info = (root) => nets.get(root) || { sources: [], refGrounds: [], gpios: [], pins: [] };
  const isGround = (root) => info(root).refGrounds.length > 0;
  /** Voltage something on this net can push: a supply, or a board pin's HIGH level. */
  const driveOf = (root) => {
    const n = info(root);
    if (n.refGrounds.length) return null;
    const levels = [...n.sources.map((s) => s.voltage), ...n.gpios.map((g) => g.board?.logicVoltage).filter(Boolean)];
    return levels.length ? Math.max(...levels) : null;
  };
  return { nl, nets, info, voltageOf: (root) => voltageOf(root), isGround, driveOf };
}

/**
 * @param {any} circuit
 * @param {{ board?: string }} [options]  project's target board id
 */
export function validateCircuit(circuit, options = {}) {
  const A = analyzeCircuit(circuit);
  const { nl, info, isGround, driveOf, voltageOf } = A;
  const issues = [];
  const seen = new Set();
  const push = (severity, code, title, detail, { fix = null, components = [], pins = [] } = {}) => {
    const id = `${code}:${[...components, ...pins].sort().join(",")}`;
    if (seen.has(id)) return;
    seen.add(id);
    issues.push({ id, severity, code, title, detail, fix, components: [...new Set(components)], pins });
  };
  const netOf = (inst, pinId) => nl.netOf(`${inst}.${pinId}`);
  const instOf = (ref) => parsePinRef(ref)?.inst;
  const nameOf = (inst) => {
    if (!nl.parts.get(inst)) return inst;
    return partName(circuit, inst);
  };
  const pinsOnNet = (root) => info(root).pins.map((ref) => nl.pinOf(ref)).filter(Boolean);
  /** Supply voltage a module runs from (its power-in pin's net). */
  const moduleSupply = (inst) => {
    const part = nl.parts.get(inst);
    const vcc = part?.def.pins.find((p) => p.role === "power-in");
    return vcc ? voltageOf(netOf(inst, vcc.id)) : null;
  };
  /** Resistor leads on a net whose other lead lands on a net matching `want`. */
  const resistorBridges = (root, want) => {
    const out = [];
    for (const p of pinsOnNet(root)) {
      if (p.def.type !== "resistor") continue;
      const other = p.pin.id === "1" ? "2" : "1";
      const otherRoot = netOf(p.comp.id, other);
      if (otherRoot === root) continue;
      if (want === "ground" ? isGround(otherRoot) : driveOf(otherRoot) !== null) {
        out.push({ inst: p.comp.id, ohms: Number(p.comp.properties.resistance) || 0, otherRoot, drive: driveOf(otherRoot), viaGpio: info(otherRoot).gpios.length > 0 && !info(otherRoot).sources.length });
      }
    }
    return out;
  };

  /* ── Supplies: shorts, joined supplies, reversed module power ── */
  for (const root of nl.roots()) {
    const n = info(root);
    if (n.refGrounds.length && n.sources.length) {
      push("error", "short-circuit", "Short circuit", `${n.sources.map((s) => s.ref).join(", ")} is wired straight to GND (${n.refGrounds[0]}). Powering this will short the supply.`, {
        fix: "Remove the wire or breadboard link that joins the supply to GND.",
        components: [...n.sources.map((s) => s.inst), ...n.refGrounds.map(instOf)],
        pins: [...n.sources.map((s) => s.ref), ...n.refGrounds]
      });
    }
    const volts = [...new Set(n.sources.map((s) => s.voltage))];
    if (volts.length > 1) {
      push("error", "supply-conflict", "Two different voltages joined", `${n.sources.map((s) => `${s.ref} (${fmtV(s.voltage)})`).join(" and ")} are on the same node. The higher supply will push current into the lower one.`, {
        fix: "Keep each supply on its own rail; only their GNDs should be joined.",
        components: n.sources.map((s) => s.inst),
        pins: n.sources.map((s) => s.ref)
      });
    } else if (n.sources.length > 1 && new Set(n.sources.map((s) => s.inst)).size > 1) {
      push("warning", "supplies-joined", "Two power sources tied together", `${n.sources.map((s) => s.ref).join(" and ")} both feed this node. Even at the same voltage, two supplies can fight each other.`, {
        fix: "Power the circuit from one source, and join only the grounds.",
        components: n.sources.map((s) => s.inst),
        pins: n.sources.map((s) => s.ref)
      });
    }
  }

  /* ── Every part: power pins, current, and whether it's connected at all ── */
  const boards = [];
  for (const [inst, { comp, def }] of nl.parts) {
    if (def.breadboard) continue;
    if (def.category === "microcontrollers") boards.push({ inst, def });
    const connected = def.pins.some((pin) => {
      const root = netOf(inst, pin.id);
      return info(root).pins.some((ref) => instOf(ref) !== inst);
    });
    if (!connected) {
      if (def.category === "microcontrollers") continue;
      push("info", "unconnected", `${nameOf(inst)} isn't connected yet`, "None of its pins reach another part.", { components: [inst] });
      continue;
    }
    // Two-legged parts (LED, resistor, capacitor, diode, buzzer…) do nothing with one leg left open.
    if (def.pins.length === 2) {
      for (const pin of def.pins) {
        if (info(netOf(inst, pin.id)).pins.some((ref) => instOf(ref) !== inst)) continue;
        push("warning", "open-leg", `${nameOf(inst)}: ${pin.label.split(" (")[0]} isn't connected`, "No current can flow through a part with one leg left open.", {
          fix: "Put that leg in a breadboard column with another part, or run a wire to it.",
          components: [inst],
          pins: [`${inst}.${pin.id}`]
        });
      }
    }

    for (const pin of def.pins) {
      const root = netOf(inst, pin.id);
      const n = info(root);
      const others = n.pins.filter((ref) => instOf(ref) !== inst);
      if (pin.role === "power-in" && def.category !== "microcontrollers") {
        const range = pin.range || def.power;
        const v = voltageOf(root);
        if (isGround(root)) {
          push("error", "power-reversed", `${nameOf(inst)}: ${pin.label} is on GND`, "Its supply pin is wired to ground, so it gets no power — and its GND may be on the supply.", {
            fix: "Swap the VCC and GND wires.",
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        } else if (v === null) {
          push("warning", "unpowered", `${nameOf(inst)} has no power`, `${pin.label} isn't connected to a supply (3.3 V, 5 V or a battery).`, {
            fix: range ? `Connect ${pin.label} to a ${fmtV(range.typical || range.min)} supply.` : "Connect it to a supply.",
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        } else if (range && v > range.max + 0.05) {
          push("error", "over-voltage", `${nameOf(inst)} gets too much voltage`, `It's on ${fmtV(v)} but is rated up to ${fmtV(range.max)}. It can be damaged.`, {
            fix: `Power it from ${fmtV(range.typical || range.min)} instead.`,
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        } else if (range && v < range.min - 0.05) {
          push("warning", "under-voltage", `${nameOf(inst)} may not work on ${fmtV(v)}`, `It needs at least ${fmtV(range.min)}.`, {
            fix: `Power it from ${fmtV(range.typical || range.min)}.`,
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        }
        // Current drawn from a board's supply pin.
        const drawmA = def.power?.perLedmA ? def.power.perLedmA * (Number(comp.properties.ledCount) || 1) : def.power?.currentmA || 0;
        const boardSource = n.sources.find((s) => s.board && s.maxCurrentmA);
        if (boardSource && drawmA > boardSource.maxCurrentmA) {
          push("warning", "supply-current", `${nameOf(inst)} can draw more than ${boardSource.ref} gives`, `It can pull up to about ${Math.round(drawmA)} mA; that pin supplies about ${boardSource.maxCurrentmA} mA. The board may reset or brown out.`, {
            fix: "Use a separate 5 V supply for it and join its GND to the board's GND.",
            components: [inst, boardSource.inst],
            pins: [`${inst}.${pin.id}`, boardSource.ref]
          });
        }
      }
      if (pin.role === "ground" && !REFERENCE_CATEGORIES.has(def.category)) {
        if (n.sources.length) {
          push("error", "ground-on-supply", `${nameOf(inst)}: GND is on a supply`, `${pin.label} is wired to ${n.sources[0].ref}.`, {
            fix: "Connect GND to the board's or supply's GND.",
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        } else if (!isGround(root)) {
          push("warning", "ground-missing", `${nameOf(inst)}: GND not connected`, "Its GND pin doesn't reach the board's or supply's ground, so it has no return path.", {
            fix: "Wire GND to a GND pin (or the − rail that's connected to GND).",
            components: [inst],
            pins: [`${inst}.${pin.id}`]
          });
        }
      }
      if (pin.role === "control" && others.length && def.category === "microcontrollers") {
        push("info", "control-pin", `${pin.label} on ${nameOf(inst)} isn't a GPIO`, "This is a reset or reference pin. Pulling EN/RESET low restarts the board.", {
          components: [inst],
          pins: [`${inst}.${pin.id}`]
        });
      }
    }
  }

  /* ── Board pins ── */
  for (const root of nl.roots()) {
    const n = info(root);
    if (!n.gpios.length) continue;
    const parts = pinsOnNet(root).filter((p) => p.pin.role !== "gpio");
    for (const g of n.gpios) {
      if (!g.board || !g.meta) continue;
      // Only pins that actually reach another part matter.
      if (!n.pins.some((ref) => instOf(ref) !== g.inst)) continue;
      const B = g.board;
      const pinName = `pin ${g.pinId} (${g.inst})`;
      // Another board pin on this node (the Uno's SDA/A4 and SCL/A5 are the same pin, not a clash).
      const other = n.gpios.find(
        (o) => o.ref !== g.ref && !(o.inst === g.inst && (o.meta?.alias === g.pinId || g.meta.alias === o.pinId))
      );
      if (other) {
        push("warning", "gpio-joined", "Two board pins joined", `${g.ref} and ${other.ref} are on the same node. If both are outputs and disagree, it's a short.`, {
          fix: "Give each signal its own pin.",
          components: [g.inst, other.inst],
          pins: [g.ref, other.ref]
        });
      }
      if (n.refGrounds.length) {
        push("warning", "gpio-to-ground", `${pinName} is wired straight to GND`, "Set as OUTPUT HIGH, this pin would short to ground.", {
          fix: "Put the part (LED, button, resistor) between the pin and GND instead of a direct wire.",
          components: [g.inst],
          pins: [g.ref, n.refGrounds[0]]
        });
      }
      if (n.sources.length) {
        const s = n.sources[0];
        push(s.voltage > B.absoluteMaxInput + 0.05 ? "error" : "warning", "gpio-to-supply", `${pinName} is wired straight to ${s.ref}`, s.voltage > B.absoluteMaxInput + 0.05 ? `${fmtV(s.voltage)} on a ${fmtV(B.logicVoltage)} pin can damage the board.` : "Set as OUTPUT LOW, this pin would short the supply.", {
          fix: "Connect through the part (or a resistor) instead of directly.",
          components: [g.inst, s.inst],
          pins: [g.ref, s.ref]
        });
      }
      if (g.meta.serial) {
        push("info", "serial-pin", `${pinName} is the USB serial line`, g.meta.notes || "Uploads and the Serial Monitor use this pin.", { components: [g.inst], pins: [g.ref] });
      }
      if (g.meta.strapping) {
        const pulledHigh = resistorBridges(root, "drive").some((r) => !r.viaGpio);
        if (g.meta.strapping === "low" && pulledHigh) {
          push("warning", "strapping-pin", `${pinName} is pulled HIGH`, g.meta.notes || "This pin decides how the chip boots.", {
            fix: "Move this connection to a pin that isn't used at boot (e.g. GPIO 25, 26, 27, 32 or 33).",
            components: [g.inst],
            pins: [g.ref]
          });
        } else {
          push("info", "strapping-pin", `${pinName} is a boot pin`, g.meta.notes || "Avoid strong pull-ups or pull-downs on it.", { components: [g.inst], pins: [g.ref] });
        }
      }

      for (const p of parts) {
        const ref = p.ref;
        // A module's output going into this pin.
        if (p.pin.role === "signal-out" || p.pin.role === "i2c-sda" || p.pin.role === "i2c-scl") {
          const level = p.pin.level === "vcc" ? moduleSupply(p.comp.id) : typeof p.pin.level === "number" ? p.pin.level : null;
          if (level !== null && level > B.absoluteMaxInput + 0.05) {
            const i2c = p.pin.role !== "signal-out";
            push(i2c ? "warning" : "error", "input-over-voltage", `${fmtV(level)} signal into ${pinName}`, i2c ? `${nameOf(p.comp.id)} pulls its I²C lines up to ${fmtV(level)}; the ${B.name} pins are ${fmtV(B.logicVoltage)} only.` : `${nameOf(p.comp.id)} runs on ${fmtV(level)}, so ${p.pin.label} outputs ${fmtV(level)}. The ${B.name} pin is rated up to ${fmtV(B.absoluteMaxInput)}.`, {
              fix: i2c ? "Power the module from 3.3 V if it supports it, or add an I²C level shifter." : `Add a voltage divider (1 kΩ from ${p.pin.label}, 2 kΩ to GND) or a level shifter.`,
              components: [g.inst, p.comp.id],
              pins: [g.ref, ref]
            });
          }
        }
        // Analog signals need an ADC pin.
        const analog = p.pin.role === "analog-out" || p.pin.analogSource || p.def.type === "ldr";
        if (analog) {
          if (!g.meta.caps.includes("adc")) {
            push("warning", "not-analog", `${pinName} can't read analog`, `${nameOf(p.comp.id)} gives a varying voltage; read it on an analog pin.`, {
              fix: B.family === "esp32" ? "Use GPIO 32–39 (ADC1)." : "Use A0–A5.",
              components: [g.inst, p.comp.id],
              pins: [g.ref, ref]
            });
          } else if (g.meta.caps.includes("adc2")) {
            push("info", "adc2-wifi", `${pinName} is an ADC2 pin`, "ADC2 can't read while Wi‑Fi is on.", { fix: "Use GPIO 32–39 if your sketch uses Wi‑Fi.", components: [g.inst], pins: [g.ref] });
          }
          if (p.def.type === "ldr" && !resistorBridges(root, "ground").length && !resistorBridges(root, "drive").length) {
            push("warning", "ldr-divider", `${nameOf(p.comp.id)} needs a second resistor`, "On its own an LDR doesn't change the voltage on the pin, so the reading won't move.", {
              fix: "Add a 10 kΩ resistor from this pin to GND, and the LDR's other leg to 3.3 V/5 V.",
              components: [p.comp.id],
              pins: [ref]
            });
          }
        }
        if (g.meta.inputOnly && p.pin.role === "signal-in") {
          push("warning", "input-only", `${pinName} is input only`, `It can't drive ${nameOf(p.comp.id)} (${p.pin.label}).`, {
            fix: "Use an output-capable pin such as GPIO 25, 26, 27, 32 or 33.",
            components: [g.inst, p.comp.id],
            pins: [g.ref, ref]
          });
        }
        if (p.pin.role === "load-terminal") {
          push("error", "motor-on-gpio", `${nameOf(p.comp.id)} is driven straight from ${pinName}`, `A motor needs hundreds of mA; a pin gives about ${B.pinCurrentmA.recommended} mA and can be damaged.`, {
            fix: "Switch the motor with a transistor or a motor driver, and add a diode across the motor.",
            components: [g.inst, p.comp.id],
            pins: [g.ref, ref]
          });
        }
        if (p.def.type === "npn-transistor" && p.pin.id === "b") {
          push("warning", "base-resistor", `${nameOf(p.comp.id)}: no base resistor`, `${pinName} drives the transistor's base directly, which pulls too much current from the pin.`, {
            fix: "Put a 1 kΩ resistor between the pin and the base.",
            components: [g.inst, p.comp.id],
            pins: [g.ref, ref]
          });
        }
        if (p.pin.role === "i2c-sda" || p.pin.role === "i2c-scl") {
          const want = p.pin.role === "i2c-sda" ? B.i2c.sda : B.i2c.scl;
          const otherLine = p.pin.role === "i2c-sda" ? B.i2c.scl : B.i2c.sda;
          const matches = g.pinId === want || g.meta.alias === want;
          if (!matches) {
            const swapped = g.pinId === otherLine || g.meta.alias === otherLine;
            push(swapped || !B.i2c.remappable ? "warning" : "info", "i2c-pins", swapped ? `${nameOf(p.comp.id)}: SDA and SCL look swapped` : `${nameOf(p.comp.id)}: ${p.pin.label} isn't on the default I²C pin`, swapped ? `${p.pin.label} goes to ${g.pinId}, which is the ${B.name}'s ${p.pin.role === "i2c-sda" ? "SCL" : "SDA"} pin.` : B.i2c.remappable ? `The ${B.name}'s default ${p.pin.label} is ${want}.` : `On the ${B.name}, I²C is only on ${B.i2c.sda} (SDA) and ${B.i2c.scl} (SCL).`, {
              fix: swapped ? "Swap the SDA and SCL wires." : B.i2c.remappable ? `Wire it to ${want}, or start I²C with Wire.begin(SDA, SCL) using your pins.` : `Move it to ${want}.`,
              components: [g.inst, p.comp.id],
              pins: [g.ref, ref]
            });
          }
        }
        if (p.def.type === "relay" && p.pin.id === "IN" && B.logicVoltage < 4 && (moduleSupply(p.comp.id) || 0) >= 4.5) {
          push("info", "relay-3v3", `${nameOf(p.comp.id)} may not switch from a 3.3 V pin`, "Many 5 V relay modules need more than 3.3 V on IN.", {
            fix: "Use a 3.3 V-compatible relay module, or drive IN through a transistor.",
            components: [p.comp.id],
            pins: [ref]
          });
        }
        if (p.def.type === "led-strip" && p.pin.id === "DIN" && B.logicVoltage < 4 && (moduleSupply(p.comp.id) || 0) >= 4.5) {
          push("info", "strip-3v3", `${nameOf(p.comp.id)}: 3.3 V data into a 5 V strip`, "WS2812B often works this way but can flicker.", {
            fix: "Add a 74AHCT125 level shifter, or power the first LED a little lower.",
            components: [p.comp.id],
            pins: [ref]
          });
        }
        // Push buttons: what's on the other side, and is the pin held when released?
        if (p.def.type === "push-button") {
          const side = p.pin.side;
          const otherPin = p.def.pins.find((x) => x.side !== side);
          const otherRoot = netOf(p.comp.id, otherPin.id);
          const otherV = driveOf(otherRoot);
          if (isGround(otherRoot)) {
            push("info", "button-pullup", `${nameOf(p.comp.id)} switches ${pinName} to GND`, "Use pinMode(pin, INPUT_PULLUP): the pin reads LOW while pressed.", { components: [p.comp.id, g.inst], pins: [g.ref] });
          } else if (otherV !== null) {
            if (otherV > B.absoluteMaxInput + 0.05) {
              push("error", "input-over-voltage", `Pressing ${nameOf(p.comp.id)} puts ${fmtV(otherV)} on ${pinName}`, `The pin is rated up to ${fmtV(B.absoluteMaxInput)}.`, {
                fix: `Switch to ${fmtV(B.logicVoltage)} or to GND instead.`,
                components: [p.comp.id, g.inst],
                pins: [g.ref]
              });
            }
            if (!resistorBridges(root, "ground").length) {
              push("warning", "floating-input", `${pinName} floats when ${nameOf(p.comp.id)} is released`, "With nothing holding it LOW, the reading jumps around randomly.", {
                fix: "Add a 10 kΩ pull-down from the pin to GND — or wire the button to GND and use INPUT_PULLUP.",
                components: [p.comp.id, g.inst],
                pins: [g.ref]
              });
            }
          } else {
            push("warning", "button-open", `${nameOf(p.comp.id)}'s other side isn't connected`, "Pressing it won't change anything.", {
              fix: "Connect the other side to GND (and use INPUT_PULLUP).",
              components: [p.comp.id],
              pins: [`${p.comp.id}.${otherPin.id}`]
            });
          }
        }
      }
      // Input-only pin driving an LED or transistor through a resistor.
      if (g.meta.inputOnly) {
        for (const p of parts) {
          if (p.def.type !== "resistor") continue;
          const otherRoot = netOf(p.comp.id, p.pin.id === "1" ? "2" : "1");
          const driven = pinsOnNet(otherRoot).find((q) => (q.def.type === "led" || q.def.type === "rgb-led") && q.pin.polarity === "+" || q.def.type === "npn-transistor" && q.pin.id === "b");
          if (driven) {
            push("warning", "input-only", `${pinName} is input only`, `It can't drive ${nameOf(driven.comp.id)}.`, {
              fix: "Use an output-capable pin such as GPIO 25, 26, 27, 32 or 33.",
              components: [g.inst, driven.comp.id],
              pins: [g.ref]
            });
          }
        }
      }
    }
  }

  /* ── LEDs: resistor, direction, current ── */
  for (const [inst, { comp, def }] of nl.parts) {
    if (def.type !== "led" && def.type !== "rgb-led") continue;
    const cathode = netOf(inst, "cathode");
    const anodes = def.type === "led" ? [{ id: "anode", color: comp.properties.color || "red" }] : def.pins.filter((p) => p.channel).map((p) => ({ id: p.id, color: p.channel }));
    for (const an of anodes) {
      const A = netOf(inst, an.id);
      const vf = def.electrical.forwardVoltage[an.color] ?? 2;
      const label = def.type === "led" ? nameOf(inst) : `${nameOf(inst)} (${an.color})`;
      const pins = [`${inst}.${an.id}`, `${inst}.cathode`];
      if (A === cathode) {
        push("warning", "led-shorted", `${label} is shorted`, "Both legs are on the same node, so it can't light.", { fix: "Put the legs in different columns.", components: [inst], pins });
        continue;
      }
      const aDrive = driveOf(A);
      // What pushes current into the cathode side — directly, or through a series resistor.
      const kDrive = driveOf(cathode) ?? resistorBridges(cathode, "drive")[0]?.drive ?? null;
      if (isGround(A) && kDrive !== null && !isGround(cathode)) {
        push("warning", "led-reversed", `${label} looks reversed`, "Its anode (+, long leg) is on GND and its cathode on the positive side, so no current flows.", { fix: "Turn the LED around.", components: [inst], pins });
        continue;
      }
      let path = null;
      if (isGround(cathode) && aDrive !== null) {
        const n = info(A);
        const viaGpio = !n.sources.length;
        push(viaGpio ? "warning" : "error", "led-no-resistor", `${label} has no current-limiting resistor`, viaGpio ? `It's driven straight from ${n.gpios[0]?.ref}. Without a resistor the LED and the pin are overloaded.` : `It sits straight across ${fmtV(aDrive)} and GND and will burn out.`, {
          fix: `Add a resistor of about ${roundUpResistor(Math.max(10, ((aDrive - vf) / 0.01)))} Ω in series.`,
          components: [inst],
          pins
        });
        continue;
      }
      if (isGround(cathode)) {
        const r = resistorBridges(A, "drive")[0];
        if (r) path = { ...r, v: r.drive };
      } else if (aDrive !== null) {
        const r = resistorBridges(cathode, "ground")[0];
        if (r) path = { ...r, v: aDrive };
      }
      if (path && path.ohms > 0) {
        if (path.v <= vf) {
          push("info", "led-dark", `${label} won't light on ${fmtV(path.v)}`, `A ${an.color} LED needs about ${fmtV(vf)}.`, { components: [inst, path.inst], pins });
          continue;
        }
        const mA = ((path.v - vf) / path.ohms) * 1000;
        if (mA > def.electrical.maxCurrentmA + 0.5) {
          push("warning", "led-current", `${label}: about ${Math.round(mA)} mA is too much`, `With ${path.ohms} Ω on ${fmtV(path.v)}, the LED gets about ${mA.toFixed(0)} mA (max ${def.electrical.maxCurrentmA} mA).`, {
            fix: `Use at least ${roundUpResistor((path.v - vf) / 0.015)} Ω.`,
            components: [inst, path.inst],
            pins
          });
        } else if (mA < 0.5) {
          push("info", "led-dim", `${label} will be very dim`, `${path.ohms} Ω lets only about ${mA.toFixed(2)} mA through.`, {
            fix: `About ${roundUpResistor((path.v - vf) / 0.01)} Ω gives a normal brightness.`,
            components: [inst, path.inst],
            pins
          });
        }
      }
    }
  }

  /* ── Electrolytic capacitors ── */
  for (const [inst, { comp, def }] of nl.parts) {
    if (def.type !== "capacitor-electrolytic") continue;
    const plus = netOf(inst, "plus");
    const minus = netOf(inst, "minus");
    if (isGround(plus) && driveOf(minus) !== null) {
      push("warning", "cap-reversed", `${nameOf(inst)} is in backwards`, "Its + leg is on GND. Electrolytic capacitors can bulge or burst when reversed.", { fix: "Turn it around: + to the positive side.", components: [inst], pins: [`${inst}.plus`] });
    }
    const v = driveOf(plus);
    if (v !== null && Number(comp.properties.ratedVoltage) < v) {
      push("warning", "cap-voltage", `${nameOf(inst)} is rated below ${fmtV(v)}`, `It's rated for ${comp.properties.ratedVoltage} V.`, { fix: "Use a capacitor rated at least 1.5× the voltage.", components: [inst] });
    }
  }

  /* ── Motors: flyback diode; relays: the switched side ── */
  for (const [inst, { def }] of nl.parts) {
    if (def.type === "dc-motor") {
      const a = netOf(inst, "1");
      const b = netOf(inst, "2");
      const hasDiode = [...nl.parts.values()].some(({ comp: d, def: dd }) => dd.type === "diode" && new Set([netOf(d.id, "anode"), netOf(d.id, "cathode")]).size === 2 && [a, b].includes(netOf(d.id, "anode")) && [a, b].includes(netOf(d.id, "cathode")));
      const powered = info(a).pins.length > 1 || info(b).pins.length > 1;
      if (powered && !hasDiode) {
        push("info", "motor-diode", `${nameOf(inst)}: add a flyback diode`, "Switching a motor off makes a voltage spike that can damage transistors and reset the board.", {
          fix: "Put a 1N4007 across the motor, band towards +.",
          components: [inst]
        });
      }
    }
    if (def.type === "relay") {
      const loadConnected = ["COM", "NO", "NC"].some((id) => info(netOf(inst, id)).pins.some((ref) => instOf(ref) !== inst));
      if (loadConnected) {
        push("info", "relay-load", `${nameOf(inst)}: switched side`, "COM/NO/NC carry a separate circuit. Keep mains (230 V) wiring to qualified adults, never on a breadboard.", { components: [inst] });
      }
    }
  }

  /* ── Physical fit: holes hidden under a plugged-in board ── */
  const covering = coveringBoards(circuit);
  if (covering.length) {
    const comps = new Map(circuit.components.map((c) => [c.id, c]));
    const holeAt = (ref) => {
      const r = parsePinRef(ref);
      const comp = r && comps.get(r.inst);
      const def = getComponentDef(comp?.type);
      const pin = def?.breadboard ? def.pinById.get(r.pin) : null;
      const place = pin ? circuit.layout.components[r.inst] : null;
      return place ? { id: r.pin, ...pinWorld(def, pin, place) } : null;
    };
    const under = (w, skipInst) => covering.find((b) => b.inst !== skipInst && w.x > b.x0 && w.x < b.x1 && w.y > b.y0 && w.y < b.y1);
    /** board → part → { pins, holes } for legs; board → [hole refs] for jumper-wire ends */
    const legs = new Map();
    const wireEnds = new Map();
    for (const k of circuit.connections) {
      if (k.kind === "mount") {
        const w = holeAt(k.to);
        const owner = instOf(k.from);
        const b = w && under(w, owner);
        if (!b) continue;
        if (!legs.has(b.inst)) legs.set(b.inst, new Map());
        const byPart = legs.get(b.inst);
        if (!byPart.has(owner)) byPart.set(owner, { pins: [], holes: [] });
        byPart.get(owner).pins.push(k.from);
        byPart.get(owner).holes.push(w.id);
        continue;
      }
      // A solid-core wire can lie flat under the board if it goes in before the board does.
      if ((circuit.layout.wires?.[k.id]?.style || "jumper") === "flat") continue;
      for (const ref of [k.from, k.to]) {
        const w = holeAt(ref);
        const b = w && under(w, null);
        if (!b) continue;
        if (!wireEnds.has(b.inst)) wireEnds.set(b.inst, []);
        wireEnds.get(b.inst).push(ref);
      }
    }
    for (const [boardInst, byPart] of legs) {
      for (const [inst, { pins, holes }] of byPart) {
        const many = holes.length > 1;
        push("warning", "hole-under-board", `${nameOf(inst)} is plugged in under ${nameOf(boardInst)}`, `${many ? "Holes" : "Hole"} ${holes.join(", ")} ${many ? "are" : "is"} covered by the board's PCB. On a real breadboard you can't reach ${many ? "them" : "it"} once the board is in.`, {
          fix: "Move the part to holes outside the board's outline — or, for an ESP32, use two breadboards side by side so both rows of holes stay free.",
          components: [inst, boardInst],
          pins
        });
      }
    }
    for (const [boardInst, refs] of wireEnds) {
      const holes = [...new Set(refs)];
      const many = holes.length > 1;
      push("warning", "hole-under-board", `${many ? `${holes.length} wires go` : "A wire goes"} into ${many ? "holes" : "a hole"} under ${nameOf(boardInst)}`, `${holes.map((r) => parsePinRef(r).pin).join(", ")} ${many ? "are" : "is"} covered by the board. A jumper wire's plug can't fit under it.`, {
        fix: "Move the wire to a free hole. A flat solid-core wire laid before the board goes in is fine — set the wire's type to Solid core.",
        components: [boardInst],
        pins: holes
      });
    }
  }

  /* ── Board choice ── */
  const target = options.board ? getBoardProfile(options.board) : null;
  if (!boards.length) {
    if (nl.parts.size > 0 && [...nl.parts.values()].some(({ def }) => !def.breadboard)) {
      push("info", "no-board", "No microcontroller on the canvas", target ? `Add the ${target.name} from Microcontrollers to wire your parts to it.` : "Add a board from Microcontrollers.", {});
    }
  } else {
    if (target && !boards.some((b) => b.def.type === target.componentType)) {
      push("warning", "board-mismatch", "Canvas board doesn't match the project board", `The project's code targets the ${target.name}, but the canvas has ${boards.map((b) => b.def.name).join(", ")}.`, {
        fix: "Change the board in the toolbar, or swap the board on the canvas.",
        components: boards.map((b) => b.inst)
      });
    }
    if (boards.length > 1) {
      push("info", "several-boards", "More than one microcontroller", "Code is written for one board per project.", { components: boards.map((b) => b.inst) });
    }
  }

  issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.title.localeCompare(b.title));
  return {
    issues,
    counts: {
      error: issues.filter((i) => i.severity === "error").length,
      warning: issues.filter((i) => i.severity === "warning").length,
      info: issues.filter((i) => i.severity === "info").length
    }
  };
}

/** Pin role/capability summary used by the properties panel and the AI. */
export function pinSummary(def, pin) {
  const board = boardForComponentType(def.type);
  const meta = board?.pins?.[pin.id];
  return {
    label: pin.label,
    role: pin.role,
    caps: meta?.caps || [],
    notes: meta?.notes || null,
    gpio: meta?.gpio ?? null,
    inputOnly: Boolean(meta?.inputOnly)
  };
}

export { getComponentDef };
