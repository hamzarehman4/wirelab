/**
 * "Build it for real": what a student needs to rebuild the bench with real parts — a shopping
 * list, where each part sits on the breadboard, every jumper, the libraries the sketch includes,
 * and power / safety notes. Pure: no React, no DOM.
 */
import { getComponentDef } from "./components.js";
import { formatOhms, partName } from "./names.js";
import { parsePinRef } from "./schema.js";
import { validateCircuit } from "./validate.js";
import { designator } from "./schematic.js";

const RAILS = { tp: "top + rail", tn: "top − rail", bp: "bottom + rail", bn: "bottom − rail" };
/** Libraries that come with the Arduino IDE (nothing to install). */
const BUILT_IN = new Set(["Arduino.h", "Wire.h", "SPI.h", "EEPROM.h", "SoftwareSerial.h", "Servo.h", "avr/pgmspace.h", "math.h", "stdlib.h", "string.h"]);
const HIGH_CURRENT = new Set(["servo", "servo-mg996r", "dc-motor", "vibration-motor", "stepper-28byj48", "l298n", "relay", "led-strip"]);
const BATTERIES = new Set(["battery", "battery-9v", "battery-aa4", "battery-18650"]);
const THREE_V3 = new Set(["bmp280"]);

const titleCase = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());

/** "breadboard e12", "top − rail", "Arduino Uno D13", "LED1 anode (+)". */
export function describeRef(circuit, netlist, ref) {
  const p = netlist.pinOf(ref);
  if (!p) return ref;
  if (p.pin.role === "hole") {
    const m = /^([tb][pn])(\d+)$/.exec(p.pin.id);
    return m ? RAILS[m[1]] : `breadboard ${p.pin.id}`;
  }
  if (p.def.category === "microcontrollers") return `${p.def.name} ${p.pin.role === "ground" ? "GND" : p.pin.id}`;
  return `${designator(p.comp.id)} ${p.pin.label || p.pin.id}`;
}

/**
 * @param {{ circuit: any; netlist: any; board?: any; files?: Array<{ name: string; content: string }> }} input
 */
export function buildSheet({ circuit, netlist, board = null, files = [] }) {
  /* shopping list */
  const groups = new Map();
  for (const c of circuit.components) {
    const def = getComponentDef(c.type);
    if (!def) continue;
    let key = c.type;
    let label = def.name;
    if (c.type === "resistor") {
      const ohms = Number(c.properties?.resistance) || 0;
      key += `:${ohms}`;
      label = `${formatOhms(ohms)} resistor`;
    } else if (c.type === "led") {
      const color = c.properties?.color || "red";
      key += `:${color}`;
      label = `${titleCase(color)} LED (5 mm)`;
    }
    const g = groups.get(key) || { key, label, n: 0, ids: [], order: def.category === "microcontrollers" ? 0 : def.breadboard ? 1 : 2 };
    g.n += 1;
    g.ids.push(c.id);
    groups.set(key, g);
  }
  const wires = circuit.connections.filter((k) => k.kind === "wire");
  const shopping = [...groups.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  if (wires.length) shopping.push({ key: "jumpers", label: "Jumper wires", n: wires.length, ids: [], order: 3 });

  /* where each part goes */
  const holeOf = new Map();
  for (const k of circuit.connections) {
    if (k.kind !== "mount") continue;
    for (const [a, b] of [
      [k.from, k.to],
      [k.to, k.from]
    ]) {
      if (netlist.pinOf(b)?.pin.role === "hole") holeOf.set(a, parsePinRef(b).pin);
    }
  }
  const placement = [];
  for (const c of circuit.components) {
    const def = getComponentDef(c.type);
    if (!def || def.breadboard || def.category === "microcontrollers") continue;
    const pins = def.pins.filter((p) => p.role !== "hole").map((p) => ({ pin: p.label || p.id, at: holeOf.get(`${c.id}.${p.id}`) || null }));
    const onBoard = pins.some((p) => p.at);
    placement.push({ id: c.id, title: designator(c.id), name: partName(circuit, c.id), onBreadboard: onBoard, pins: onBoard ? pins.filter((p) => p.at) : [] });
  }

  /* jumpers */
  const wireRows = wires.map((k) => ({ id: k.id, from: describeRef(circuit, netlist, k.from), to: describeRef(circuit, netlist, k.to), color: circuit.layout?.wires?.[k.id]?.color || "" }));

  /* libraries the sketch includes */
  const libraries = [];
  for (const f of files || []) {
    for (const m of String(f.content || "").matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm)) {
      const h = m[1].trim();
      if (BUILT_IN.has(h) || (files || []).some((x) => x.name === h) || libraries.includes(h)) continue;
      libraries.push(h);
    }
  }

  /* power and safety */
  const types = new Set(circuit.components.map((c) => c.type));
  const notes = ["Unplug the USB cable (and any battery) while you change the wiring. Plug in only after checking every row of the wiring table."];
  if (types.has("led")) notes.push("LEDs only work one way round: the long leg (anode, +) goes towards the pin, the short leg (cathode, −, flat edge) towards GND.");
  if ([...types].some((t) => HIGH_CURRENT.has(t))) notes.push("Servos, motors, pumps and relays can draw more current than the board's 5V pin should give. Power them from a separate 5 V supply and join that supply's GND to the board's GND.");
  if ([...types].some((t) => THREE_V3.has(t))) notes.push("The BMP280 module runs on 3.3 V: its VCC goes to the board's 3V3 pin, not 5V.");
  if ([...types].some((t) => BATTERIES.has(t))) notes.push("Check the battery's + and − before connecting it, and disconnect it when you're done.");
  notes.push("Never wire 5V (or a + rail) straight to GND: that's a short circuit and can damage the board or the USB port.");
  const { issues } = validateCircuit(circuit, { board: board?.id });
  const toFix = issues.filter((i) => i.severity === "error" || i.severity === "warning").map((i) => i.title);

  return { shopping, placement, wires: wireRows, libraries, notes, toFix };
}
