/**
 * Everything worth knowing about one pin, in plain words — for the hover card on the bench (3D and
 * 2D) and the properties panel. Built only from the registry, the board profile and the netlist, so
 * it never claims more than the data says.
 */

import { boardForComponentType, codePinName } from "./boards.js";
import { breadboardNodeName } from "./breadboard.js";
import { getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

const ROLE_TEXT = {
  gpio: "Input / output pin",
  "power-out": "Power output",
  ground: "Ground (0 V)",
  "power-in": "Power input",
  "signal-in": "Signal input",
  "signal-out": "Signal output",
  "analog-out": "Analog output",
  "i2c-sda": "I²C data (SDA)",
  "i2c-scl": "I²C clock (SCL)",
  passive: "Lead",
  load: "Switched contact",
  "load-terminal": "Terminal",
  control: "Control pin",
  nc: "Not connected inside",
  hole: "Breadboard hole"
};

/** Capability chips, in the order people look for them. */
const CAPS = [
  ["pwm", "PWM"],
  ["adc1", "ADC1"],
  ["adc2", "ADC2"],
  ["adc", "Analog in"],
  ["dac", "DAC"],
  ["touch", "Touch"],
  ["i2c", "I²C"],
  ["spi", "SPI"],
  ["uart", "UART"],
  ["interrupt", "Interrupt"]
];

const trimLabel = (label) => String(label || "").split(" (")[0];

/** "R1 · Lead 2" for a pin ref (label when the part has one). */
export function pinShortName(circuit, ref) {
  const r = parsePinRef(ref);
  const comp = circuit.components.find((c) => c.id === r?.inst);
  const pin = getComponentDef(comp?.type)?.pinById.get(r?.pin);
  if (!comp || !pin) return ref;
  return pin.role === "hole" ? `${comp.label || comp.id} · ${pin.id}` : `${comp.label || comp.id} · ${trimLabel(pin.label)}`;
}

/**
 * @param {any} circuit
 * @param {any} netlist   from buildNetlist (optional — without it, no connection list)
 * @param {string} ref    "esp32.D13", "bb1.c12"
 * @returns {null | {
 *   ref: string; part: string; partName: string; title: string; kind: string;
 *   codeName: string | null; caps: string[]; notes: Array<{ text: string; warn: boolean }>; limits: string | null;
 *   connections: string[]; moreConnections: number
 * }}
 */
export function describePin(circuit, netlist, ref) {
  const r = parsePinRef(ref);
  const comp = r && circuit.components.find((c) => c.id === r.inst);
  const def = getComponentDef(comp?.type);
  const pin = def?.pinById.get(r?.pin);
  if (!pin) return null;
  const part = comp.label || comp.id;
  const out = {
    ref,
    part,
    partName: def.name,
    title: pin.role === "hole" ? `${part} · hole ${pin.id}` : `${part} · ${pin.label}`,
    kind: pin.role === "hole" ? `Breadboard hole — ${breadboardNodeName(pin.id)}` : ROLE_TEXT[pin.role] || pin.role,
    codeName: null,
    caps: [],
    notes: [],
    limits: null,
    connections: [],
    moreConnections: 0
  };

  const board = boardForComponentType(def.type);
  if (board && pin.role === "gpio") {
    const meta = board.pins?.[pin.id];
    if (meta) {
      out.codeName = codePinName(board, pin.id);
      const has = new Set(meta.caps);
      // "Analog in" is redundant next to ADC1/ADC2.
      if (has.has("adc1") || has.has("adc2")) has.delete("adc");
      out.caps = CAPS.filter(([k]) => has.has(k)).map(([, label]) => label);
      if (meta.inputOnly) out.notes.push({ text: meta.analogOnly ? "Analog input only — it can't be a digital pin or drive anything." : "Input only — it can't drive an LED, buzzer or other output.", warn: true });
      if (meta.strapping) out.notes.push({ text: `Boot pin. ${meta.notes || ""}`.trim(), warn: true });
      else if (meta.notes) out.notes.push({ text: meta.notes, warn: Boolean(meta.serial) || /boot/i.test(meta.notes) });
      if (meta.alias) out.notes.push({ text: `Same pin as ${meta.alias} on the board.`, warn: false });
    }
    out.limits = `${board.logicVoltage} V logic · max ${board.absoluteMaxInput} V in · about ${board.pinCurrentmA.recommended} mA out`;
  } else if (pin.role === "power-out") {
    const v = typeof pin.voltage === "number" ? `${pin.voltage} V` : pin.regulated ? `${pin.regulated} V (regulated)` : pin.voltageProperty ? `${comp.properties?.[pin.voltageProperty] ?? "?"} V` : null;
    out.limits = [v, pin.maxCurrentmA ? `up to about ${pin.maxCurrentmA} mA` : null].filter(Boolean).join(" · ") || null;
  } else if (pin.role === "power-in") {
    const range = pin.range || def.power;
    if (range) out.limits = `Needs ${range.min}–${range.max} V${def.power?.currentmA ? ` · draws up to about ${def.power.currentmA} mA` : ""}`;
  } else if (pin.role === "signal-out" || pin.role === "i2c-sda" || pin.role === "i2c-scl") {
    if (pin.level === "vcc") out.notes.push({ text: "Its HIGH level follows the module's supply voltage.", warn: false });
    else if (typeof pin.level === "number") out.notes.push({ text: `Its HIGH level is ${pin.level} V.`, warn: false });
  }
  if (pin.polarity === "+") out.notes.push({ text: "Positive side.", warn: false });
  else if (pin.polarity === "-") out.notes.push({ text: "Negative side.", warn: false });

  if (netlist) {
    const root = netlist.netOf(ref);
    const others = root ? netlist.partPins(root).filter((x) => parsePinRef(x)?.inst !== r.inst) : [];
    // Joined pins with the same name (a board's two GND pins) are listed once.
    const names = [...new Set(others.map((x) => pinShortName(circuit, x)))];
    out.connections = names.slice(0, 5);
    out.moreConnections = Math.max(0, names.length - 5);
  }
  return out;
}
