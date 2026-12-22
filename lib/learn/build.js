/**
 * Build a guided project's circuit the way a student would: start from the board and breadboard of
 * a new project, push parts into named holes ("e10"), and run jumpers. Used for the reference
 * solutions (tests, and the starting circuit of projects that build on an earlier one).
 */
import { getBoardProfile } from "../boards.js";
import { getComponentDef } from "../components.js";
import { pinWorld } from "../geometry.js";
import { PITCH } from "../constants.js";
import { addComponent, addWire } from "../ops.js";
import { createStarter } from "../templates.js";

const GND_PINS = { "arduino-uno": ["GND1", "GND2", "GND_T"], "arduino-nano": ["GND_R", "GND_L"], "esp32-devkit": ["GND_R", "GND_L"] };

/** A bench builder for one board. */
export function bench(boardId, from = null) {
  const board = getBoardProfile(boardId);
  let circuit = from || createStarter(boardId, "empty").circuit;
  const mcu = circuit.components.find((c) => c.type === board.componentType).id;
  const bbDef = getComponentDef("breadboard-full");
  const holeWorld = (name) => pinWorld(bbDef, bbDef.pinById.get(name), circuit.layout.components.bb1);
  let gndTurn = 0;
  const ref = (x) => {
    if (x === "5V" || x === "3V3" || x === "VIN") return `${mcu}.${x}`;
    if (x === "GND") return `${mcu}.${GND_PINS[boardId][gndTurn++ % GND_PINS[boardId].length]}`;
    if (/^(D\d+|A\d)$/.test(x)) return `${mcu}.${x}`;
    if (/^([a-j]\d+|[tb][pn]\d+)$/.test(x)) return `bb1.${x}`;
    return x;
  };
  return {
    board,
    mcu,
    get circuit() {
      return circuit;
    },
    /** Push `type` into the breadboard so its pin `pinId` sits in `hole` (rotation in degrees). */
    put(type, id, pinId, hole, properties = {}, rotation = 0) {
      const def = getComponentDef(type);
      const h = holeWorld(hole);
      const probe = pinWorld(def, def.pinById.get(pinId), { x: 0, y: 0, rotation });
      circuit = addComponent(circuit, type, { x: h.x - probe.x, y: h.y - probe.y, rotation }, { id, properties }).circuit;
      return id;
    },
    /** Place a part off the breadboard at (x, y) in pitches. */
    place(type, id, x, y, properties = {}) {
      circuit = addComponent(circuit, type, { x: x * PITCH, y: y * PITCH }, { id, properties }).circuit;
      return id;
    },
    /** Jumper between two points: "D13", "5V", "GND", "e12", "tn5", or "led1.anode". */
    wire(a, b, color = "green") {
      const res = addWire(circuit, ref(a), ref(b), { color });
      if (!res.circuit || res.error) throw new Error(`wire ${a} → ${b}: ${res.error || "failed"}`);
      circuit = res.circuit;
    },
    /** 5 V and GND onto the breadboard's top (tp / tn) and bottom (bp / bn) rails. */
    rails({ top = true, bottom = true } = {}) {
      if (top) {
        this.wire("5V", "tp1", "red");
        this.wire("GND", "tn1", "black");
      }
      if (bottom) {
        this.wire("5V", "bp1", "red");
        this.wire("GND", "bn1", "black");
      }
    }
  };
}

/**
 * An LED (cathode e{col}, anode e{col+1}) with its resistor (a{col+1} → a{col+5}), signal into
 * c{col+5} from `pin`, cathode column to the top − rail.
 */
export function ledOnBreadboard(b, { id, rid, col, pin, color = "red", ohms = 220, rail = 1 }) {
  b.put("led", id, "cathode", `e${col}`, { color });
  b.put("resistor", rid, "1", `a${col + 1}`, { resistance: ohms });
  b.wire(pin, `c${col + 5}`, color === "red" ? "red" : color === "green" ? "green" : color === "yellow" ? "yellow" : "blue");
  b.wire(`a${col}`, `tn${rail}`, "black");
}

/** A push-button across the gap (side 1 at e/f{col}, side 2 at e/f{col+2}): pin → side 1, side 2 → bottom − rail. */
export function buttonOnBreadboard(b, { id, col, pin, rail = 3 }) {
  b.put("push-button", id, "1a", `e${col}`);
  b.wire(pin, `a${col}`, "blue");
  b.wire(`j${col + 2}`, `bn${rail}`, "black");
}

/**
 * A separate 5 V USB supply on the top rails for servos (they can pull more than the board's 5V pin
 * gives), its GND joined to the board's GND.
 */
export function servoSupply(b, { at = [60, -7] } = {}) {
  b.place("usb-power", "usb1", at[0], at[1]);
  b.wire("usb1.5V", "tp50", "red");
  b.wire("usb1.GND", "tn50", "black");
  b.wire("GND", "tn1", "black");
}

/** Starting sketch for a guided project: the steps fill it in. */
export function startSketch(board, title) {
  return `// ${board.name}
// ${title}: follow the steps in the Guide tab.

void setup() {
}

void loop() {
}
`;
}
