/**
 * Read a circuit and its sketch the way a teacher checks a student's bench: which board pin each
 * part pin reaches (directly or through one resistor), whether it reaches GND or 5 V, which
 * breadboard hole it sits in, and what the sketch does with that pin.
 *
 * Used by the guided projects' step checks (lib/learn/checks.js). Pure: no React, no DOM.
 */
import { getComponentDef } from "../components.js";
import { blankCommentsAndStrings } from "../codeLink.js";
import { partName } from "../names.js";
import { parsePinRef } from "../schema.js";

const BOARD_CATEGORY = "microcontrollers";
/** Board pins that are other names for a GPIO (Uno SDA / SCL header pins). */
const SAME_AS = { SDA: "A4", SCL: "A5" };

/**
 * @param {{ circuit: any; netlist: any; board: any; codeLink?: any; files?: Array<{ name: string; content: string }> }} input
 *        `board` is the project's board profile (lib/boards.js).
 */
export function makeQuery({ circuit, netlist, board, codeLink = null, files = [] }) {
  const boardComp = circuit.components.find((c) => c.type === board?.componentType) || circuit.components.find((c) => getComponentDef(c.type)?.category === BOARD_CATEGORY) || null;
  const inst = boardComp?.id || null;
  const pinOf = (ref) => netlist.pinOf(ref);
  const net = (ref) => netlist.netOf(ref);
  /** Pins of real parts on the same net (holes left out), the pin itself included. */
  const on = (ref) => {
    const k = net(ref);
    return k ? netlist.partPins(k) : [];
  };
  const isBoardPin = (r) => parsePinRef(r)?.inst === inst;

  const q = {
    circuit,
    netlist,
    board,
    inst,
    name: (id) => partName(circuit, id),
    parts: (type) => circuit.components.filter((c) => c.type === type),
    part: (id) => circuit.components.find((c) => c.id === id) || null,
    def: (id) => getComponentDef(q.part(id)?.type),
    /** "Anode (+, long leg)" for "led1.anode". */
    pinLabel(ref) {
      const p = pinOf(ref);
      return p?.pin.label || parsePinRef(ref)?.pin || ref;
    },
    same: (a, b) => Boolean(net(a)) && net(a) === net(b),
    /** Something other than this pin is on its net (a wire or another part, not just a hole). */
    connected: (ref) => on(ref).some((r) => r !== ref),
    /** Board pin ids on the net ("D13", "5V", "GND_T"…). */
    boardPins: (ref) => on(ref).filter(isBoardPin).map((r) => parsePinRef(r).pin),
    /** A GPIO the net reaches directly ("D13", "A0"), or null. */
    signalPin(ref) {
      for (const r of on(ref)) {
        if (!isBoardPin(r)) continue;
        const p = pinOf(r);
        if (p?.pin.role === "gpio") return SAME_AS[p.pin.id] || p.pin.id;
      }
      return null;
    },
    /** The net is a ground: a board GND or a supply's − (a module's GND pin alone doesn't count). */
    isGround: (ref) => on(ref).some((r) => {
      const p = pinOf(r);
      return p?.pin.role === "ground" && [BOARD_CATEGORY, "power"].includes(p.def.category);
    }),
    /** The supply on the net: "5V" / "3V3" for board pins, "<id>.plus" for a battery, else null. */
    supply(ref) {
      for (const r of on(ref)) {
        const p = pinOf(r);
        if (p?.pin.role !== "power-out" || ![BOARD_CATEGORY, "power"].includes(p.def.category)) continue;
        return isBoardPin(r) ? p.pin.id : r;
      }
      return null;
    },
    /** Volts of the supply on the net (board 5V / 3V3, a USB supply, a battery's setting), or null. */
    supplyVolts(ref) {
      for (const r of on(ref)) {
        const p = pinOf(r);
        if (p?.pin.role !== "power-out" || ![BOARD_CATEGORY, "power"].includes(p.def.category)) continue;
        if (typeof p.pin.voltage === "number") return p.pin.voltage;
        if (p.pin.voltageProperty) return Number(p.comp.properties?.[p.pin.voltageProperty]) || null;
        return p.pin.id === "3V3" ? 3.3 : 5;
      }
      return null;
    },
    /** The net reaches one of the board's own GND pins (a shared reference for its signals). */
    boardGround: (ref) => on(ref).some((r) => isBoardPin(r) && pinOf(r)?.pin.role === "ground"),
    /** Resistors with one lead on this net: [{ id, ohms, other }] (`other` is the far lead). */
    resistorsOn(ref) {
      return on(ref)
        .map((r) => pinOf(r))
        .filter((p) => p?.def.type === "resistor" && p.comp.id !== parsePinRef(ref)?.inst)
        .map((p) => ({ id: p.comp.id, ohms: Number(p.comp.properties?.resistance) || 0, other: `${p.comp.id}.${p.pin.id === "1" ? "2" : "1"}` }));
    },
    /** The GPIO a pin reaches directly or through one resistor: { pin, via } or null. */
    reach(ref) {
      const direct = q.signalPin(ref);
      if (direct) return { pin: direct, via: null };
      for (const rs of q.resistorsOn(ref)) {
        const p = q.signalPin(rs.other);
        if (p) return { pin: p, via: rs.id, ohms: rs.ohms };
      }
      return null;
    },
    /** Ground directly or through one resistor: { via } or null. */
    reachGround(ref) {
      if (q.isGround(ref)) return { via: null };
      const rs = q.resistorsOn(ref).find((x) => q.isGround(x.other));
      return rs ? { via: rs.id, ohms: rs.ohms } : null;
    },
    /** Other parts' pins on the net (no board pins, no holes). */
    others: (ref) => on(ref).filter((r) => r !== ref && !isBoardPin(r)),
    /** Breadboard hole a part pin is pushed into ("e12"), or null. */
    hole(ref) {
      for (const k of circuit.connections) {
        if (k.kind !== "mount") continue;
        const other = k.from === ref ? k.to : k.to === ref ? k.from : null;
        if (other && pinOf(other)?.pin.role === "hole") return parsePinRef(other).pin;
      }
      return null;
    },
    /** "Anode (+, long leg), in e11" — for hints. */
    where(ref) {
      const h = q.hole(ref);
      return h ? `${q.pinLabel(ref)}, in ${h}` : q.pinLabel(ref);
    },
    /** The board can do PWM (analogWrite) on this pin. */
    pwm: (pin) => Boolean(board?.pins?.[pin]?.caps?.includes("pwm")),
    analog: (pin) => /^A\d$/.test(pin || ""),
    /** What code writes for a board pin ("13", "A0"). */
    token(pin) {
      const p = board?.pins?.[pin];
      if (!p) return pin;
      if (board.family === "esp32") return String(p.gpio);
      return /^A\d$/.test(pin) ? pin : String(p.gpio);
    },

    /* ── the sketch ── */
    usage: codeLink?.usage || new Map(),
    /** How the sketch uses a board pin (codeLink pinUsage entry), or null. */
    uses(pin) {
      if (!pin) return null;
      for (const u of q.usage.values()) if (u.pin === pin) return u;
      return null;
    },
    /** Every board pin the sketch sets as an OUTPUT / writes. */
    outputsInCode: () => [...q.usage.values()].filter((u) => u.pin && (u.mode === "output" || u.writes || u.analogWrite)).map((u) => u.pin),
    codeIssues: codeLink?.issues || [],
    scan: codeLink?.scan || null,
    /** All source files with comments and strings blanked (for "does the sketch call X" checks). */
    code: (files || [])
      .filter((f) => /\.(ino|cpp|c|h)$/i.test(f.name))
      .map((f) => blankCommentsAndStrings(f.content || ""))
      .join("\n"),
    /** Source as written (strings kept). */
    source: (files || []).map((f) => f.content || "").join("\n")
  };
  return q;
}
