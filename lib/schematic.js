/**
 * Schematic layout: the circuit drawn as a diagram instead of a picture of the bench.
 *
 *   ┌───────┐
 *   │    D13├──[R1 220 Ω]──▷|──┴ GND        chains of two-lead parts from each board pin
 *   │     A0├──[LDR]──↑ 5V                   to ground, a supply, or a named net
 *   │       │  └─[R2 10 kΩ]──┴ GND
 *   └───────┘                 ┌─────┐
 *                        D9 ──┤TRIG │       modules: boxes, each connected pin labelled with
 *                       D10 ──┤ECHO │       its net ("D9", "5V", "GND", or "N3" for a net
 *                             └─────┘       that joins parts only)
 *
 * Net labels with the same name are the same wire. Pure: no React, no DOM. Read-only view.
 */
import { busesFor, getComponentDef } from "./components.js";
import { formatOhms, partName } from "./names.js";
import { parsePinRef } from "./schema.js";

export const SCH = { pad: 20, row: 40, partW: 104, boardW: 128, pinGap: 28, modPin: 20, modW: 132, modMaxW: 188, gap: 64 };

/** Baselines of a part's labels, from its wire: the value below, the name above whatever its symbol draws. */
export const VALUE_Y = 22;
export const titleY = (symbol) => (symbol === "ldr" ? -28 : symbol === "led" ? -24 : symbol === "button" || symbol === "buzzer" ? -20 : -16);
/** From the value of one row down to the name of the next: its descenders, some air, and the name's own height. */
const LABEL_GAP = 17;

/** Room a label needs (10.5 px text), on the generous side: fonts differ from one computer to the next. */
export const textWidth = (s) => [...String(s)].reduce((w, ch) => w + (/[A-Z0-9ΩW%]/.test(ch) ? 7.6 : /[ .,:;'|()ijlt]/.test(ch) ? 3.8 : 6.2), 0);
/** The label, shortened with "…" when it needs more than `room`. */
function fitText(s, room) {
  if (textWidth(s) <= room) return s;
  let out = s;
  while (out && textWidth(`${out}…`) > room) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

const BOARD = "microcontrollers";
const SYMBOL = {
  resistor: "resistor",
  led: "led",
  diode: "diode",
  "zener-diode": "diode",
  "push-button": "button",
  "tilt-switch": "button",
  "reed-switch": "button",
  ldr: "ldr",
  capacitor: "capacitor",
  "capacitor-electrolytic": "capacitor",
  buzzer: "buzzer"
};
const PIN_ORDER = (id) => {
  if (id === "5V" || id === "VIN") return [0, id === "VIN" ? 0 : 1];
  if (id === "3V3") return [0, 2];
  const d = /^D(\d+)$/.exec(id);
  if (d) return [1, Number(d[1])];
  const a = /^A(\d+)$/.exec(id);
  if (a) return [2, Number(a[1])];
  if (id === "GND") return [4, 0];
  return [3, 0];
};
const byPin = (a, b) => {
  const x = PIN_ORDER(a);
  const y = PIN_ORDER(b);
  return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b);
};
const isBreadboard = (def) => Boolean(def?.breadboard);

/** Reference designator for a part id: "r1" → "R1", "led2" → "LED2". */
export function designator(id) {
  return String(id || "").toUpperCase();
}

/**
 * @param {any} circuit
 * @param {any} netlist lib/netlist.js
 * @returns {{ width: number; height: number; board: any; rows: any[]; modules: any[]; loose: string[]; nets: Map<string, string> }}
 */
export function layoutSchematic(circuit, netlist) {
  const comps = circuit.components.filter((c) => getComponentDef(c.type));
  const boardComp = comps.find((c) => getComponentDef(c.type).category === BOARD) || null;
  const pinOf = (ref) => netlist.pinOf(ref);
  const netOf = (ref) => netlist.netOf(ref);
  /** Real part pins on a net, minus this part's. */
  const onNet = (net, exceptInst = null) => (net ? netlist.partPins(net).filter((r) => parsePinRef(r)?.inst !== exceptInst) : []);
  const wired = (ref) => onNet(netOf(ref), parsePinRef(ref)?.inst).length > 0;

  /* ── net names ── */
  const names = new Map();
  let n = 0;
  const netName = (net) => {
    if (!net) return "";
    if (names.has(net)) return names.get(net);
    const pins = netlist.partPins(net).map(pinOf).filter(Boolean);
    let name = null;
    if (pins.some((p) => p.pin.role === "ground" && [BOARD, "power"].includes(p.def.category))) name = "GND";
    if (!name) {
      const b = pins.find((p) => boardComp && p.comp.id === boardComp.id && p.pin.role === "gpio");
      if (b) name = b.pin.id === "SDA" ? "A4" : b.pin.id === "SCL" ? "A5" : b.pin.id;
    }
    if (!name) {
      const b = pins.find((p) => boardComp && p.comp.id === boardComp.id && p.pin.role === "power-out");
      if (b) name = b.pin.id;
    }
    if (!name) {
      const s = pins.find((p) => p.def.category === "power" && p.pin.role === "power-out");
      if (s) name = `${designator(s.comp.id)} +`;
    }
    if (!name) name = `N${++n}`;
    names.set(net, name);
    return name;
  };
  const isGroundNet = (net) => netName(net) === "GND";
  const isSupplyNet = (net) => {
    const nm = netName(net);
    return nm === "5V" || nm === "3V3" || nm === "VIN" || / \+$/.test(nm);
  };

  /* ── which parts are two-lead (drawn in chains) ── */
  const terminals = new Map(); // id → [refA, refB]
  for (const c of comps) {
    const def = getComponentDef(c.type);
    if (def.category === BOARD || def.category === "power" || isBreadboard(def)) continue;
    const pins = def.pins.filter((p) => p.role !== "hole").map((p) => p.id);
    const groups = pins.map((p) => [p]);
    for (const bus of busesFor(def, c.properties)) {
      const into = groups.find((g) => g.includes(bus[0]));
      for (const id of bus.slice(1)) {
        const from = groups.find((g) => g.includes(id));
        if (from && into && from !== into) {
          into.push(...from);
          groups.splice(groups.indexOf(from), 1);
        }
      }
    }
    if (groups.length !== 2) continue;
    // Prefer a wired leg of each group (a button's 1a / 1b are the same side).
    const leg = (g) => g.map((p) => `${c.id}.${p}`).find(wired) || `${c.id}.${g[0]}`;
    terminals.set(c.id, [leg(groups[0]), leg(groups[1])]);
  }
  const twoOn = (net, placed) => [...new Set(onNet(net).map((r) => parsePinRef(r).inst))].filter((id) => terminals.has(id) && !placed.has(id));
  const modulePinsOn = (net) => onNet(net).filter((r) => {
    const id = parsePinRef(r).inst;
    return !terminals.has(id) && id !== boardComp?.id;
  });

  /* ── chains ── */
  const placed = new Set();
  const chain = (startNet, firstId) => {
    const items = [];
    let net = startNet;
    let id = firstId;
    for (let guard = 0; guard < 12; guard++) {
      placed.add(id);
      const [a, b] = terminals.get(id);
      const enter = netOf(a) === net ? a : b;
      const exit = enter === a ? b : a;
      items.push({ kind: "part", id, enter, exit });
      const nx = netOf(exit);
      if (!nx || !wired(exit)) {
        items.push({ kind: "open" });
        break;
      }
      if (isGroundNet(nx)) {
        items.push({ kind: "gnd" });
        break;
      }
      if (isSupplyNet(nx)) {
        items.push({ kind: "rail", label: netName(nx) });
        break;
      }
      const more = twoOn(nx, placed);
      const isBoardNet = boardComp && onNet(nx).some((r) => parsePinRef(r).inst === boardComp.id);
      if (more.length === 1 && !modulePinsOn(nx).length && !isBoardNet) {
        net = nx;
        id = more[0];
        continue;
      }
      items.push({ kind: "net", label: netName(nx) });
      break;
    }
    return items;
  };

  /* ── the board's used pins, in header order ── */
  const boardPins = []; // { id: net name, rows: [] }
  if (boardComp) {
    const def = getComponentDef(boardComp.type);
    const seen = new Map();
    for (const p of def.pins) {
      const ref = `${boardComp.id}.${p.id}`;
      if (!wired(ref)) continue;
      const net = netOf(ref);
      const label = netName(net);
      if (!seen.has(label)) {
        const entry = { id: label, net, rows: [] };
        seen.set(label, entry);
        boardPins.push(entry);
      }
    }
    boardPins.sort((a, b) => byPin(a.id, b.id));
    // Signal pins first, then the supply pins (so a pin's own parts start on its row).
    const supply = (bp) => bp.id === "GND" || isSupplyNet(bp.net);
    for (const pass of [false, true]) {
      for (const bp of boardPins) {
        if (bp.id === "GND" || supply(bp) !== pass) continue;
        for (const id of twoOn(bp.net, placed)) bp.rows.push(chain(bp.net, id));
      }
    }
  }

  // Two-lead parts not reached from a board pin: start from a supply / named net.
  const rest = [];
  for (const id of terminals.keys()) {
    if (placed.has(id)) continue;
    const [a, b] = terminals.get(id);
    if (!wired(a) && !wired(b)) continue;
    const start = isSupplyNet(netOf(b)) && !isSupplyNet(netOf(a)) ? netOf(b) : isGroundNet(netOf(a)) ? netOf(b) : netOf(a);
    rest.push({ label: netName(start), items: chain(start, id) });
  }

  /* ── modules (anything else that's wired) ── */
  const modules = [];
  const loose = [];
  for (const c of comps) {
    const def = getComponentDef(c.type);
    if (def.category === BOARD || isBreadboard(def) || terminals.has(c.id)) {
      if (terminals.has(c.id) && !placed.has(c.id)) loose.push(c.id);
      continue;
    }
    const pins = def.pins.filter((p) => p.role !== "hole" && wired(`${c.id}.${p.id}`)).map((p) => ({ id: p.id, label: p.id, net: netName(netOf(`${c.id}.${p.id}`)) }));
    if (!pins.length) {
      loose.push(c.id);
      continue;
    }
    // One label per net (a keypad's or a display's commons can share).
    modules.push({ id: c.id, type: c.type, title: designator(c.id), name: partName(circuit, c.id), pins });
  }

  /* ── geometry ── */
  const { pad, row, partW, boardW, pinGap, modPin, modW, modMaxW, gap } = SCH;
  const top = pad + 8;
  const chainX = pad + boardW + pinGap;
  const typeOf = new Map(comps.map((c) => [c.id, c.type]));
  const symbolOf = (id) => SYMBOL[typeOf.get(id)] || "box";
  let y = top + 24;
  // Pins sit one `row` apart; a row with parts also keeps its names clear of the values above it.
  let drawn = -Infinity;
  const clearOf = (items) => {
    const up = Math.max(...items.filter((i) => i.kind === "part").map((i) => -titleY(symbolOf(i.id))));
    y = Math.max(y, drawn + VALUE_Y + LABEL_GAP + up);
    drawn = y;
  };
  const rows = [];
  const board = boardComp ? { id: boardComp.id, x: pad, y: top, w: boardW, name: getComponentDef(boardComp.type).name, pins: [] } : null;
  for (const bp of boardPins) {
    const first = rows.length;
    if (bp.rows.length) clearOf(bp.rows[0]);
    board.pins.push({ id: bp.id, y });
    bp.rows.forEach((items, i) => {
      if (i) {
        y += row;
        clearOf(items);
      }
      rows.push({ y, x: chainX, start: i === 0 ? { pin: bp.id } : { branch: first }, items });
    });
    y += row;
  }
  if (board) board.h = Math.max(y - top, 48) + 4;
  if (rest.length) y += board ? row / 2 : 0;
  for (const r of rest) {
    clearOf(r.items);
    rows.push({ y, x: chainX, start: { label: r.label }, items: r.items });
    y += row;
  }
  // x for each item along a row.
  let maxLen = 0;
  for (const r of rows) {
    let x = r.x;
    for (const it of r.items) {
      it.x = x;
      if (it.kind === "part") {
        const c = circuit.components.find((k) => k.id === it.id);
        const def = getComponentDef(c.type);
        it.symbol = symbolOf(c.id);
        it.title = designator(c.id);
        it.value = c.type === "resistor" ? formatOhms(Number(c.properties?.resistance) || 0) : c.type === "led" ? `${c.properties?.color || "red"}` : fitText(partName(circuit, c.id), partW - 6);
        // An LED / diode entered at its cathode is drawn pointing back.
        const enterPin = parsePinRef(it.enter).pin;
        it.flip = (SYMBOL[c.type] === "led" || SYMBOL[c.type] === "diode") && def.pinById.get(enterPin)?.polarity === "-";
        it.name = def.name;
        x += partW;
      } else {
        x += 40;
      }
    }
    maxLen = Math.max(maxLen, x - r.x);
  }
  // Modules sit after the longest chain (or close to the board when there are no chains).
  const modX = chainX + (rows.length ? maxLen : 0) + gap;
  // One width for all of them: wide enough for the longest name, within reason.
  const TITLE_PAD = 22; // both sides, and the space between the designator and the name
  const boxW = Math.min(modMaxW, Math.max(modW, ...modules.map((m) => Math.ceil(textWidth(m.title) + textWidth(m.name) + TITLE_PAD))));
  let my = top;
  for (const m of modules) {
    m.x = modX;
    m.y = my;
    m.w = boxW;
    m.label = fitText(m.name, boxW - TITLE_PAD - textWidth(m.title));
    m.h = 26 + m.pins.length * modPin;
    m.pins.forEach((p, i) => {
      p.y = my + 26 + i * modPin + modPin / 2 - 2;
    });
    my += m.h + 18;
  }
  const width = (modules.length ? modX + boxW : chainX + maxLen + 40) + pad + 8;
  const height = Math.max(y, my, top + 60) + pad;
  return { width, height, board, rows, modules, loose, nets: names };
}
