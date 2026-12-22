/**
 * A starting sketch written from the circuit: one named constant per wired board pin, pinMode in
 * setup(), and a simple loop that toggles every output and prints every input once per beat.
 *
 * It only uses what the wiring says (the netlist, one resistor hop for LEDs and transistor bases).
 * The editor shows it as a diff and applies it only when the user confirms.
 */

import { attachedTo, codeTokenFor } from "./codeLink.js";
import { getComponentDef } from "./components.js";

const ident = (s) =>
  String(s)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "P$1") || "PIN";

/**
 * @param {any} circuit
 * @param {any} netlist
 * @param {any} board  the project's board profile
 * @returns {{ ok: boolean; reason?: string; content?: string; pins?: Array<{ name: string; pin: string; part: string }>; libraries?: string[] }}
 */
export function generateSketch(circuit, netlist, board) {
  const comp = board && circuit.components.find((c) => c.type === board.componentType);
  if (!comp) return { ok: false, reason: `Add the ${board?.name || "board"} to the circuit first.` };
  const def = getComponentDef(comp.type);
  const inst = comp.id;
  const esp = board.family === "esp32";
  const byId = new Map(circuit.components.map((c) => [c.id, c]));

  const consts = []; // { name, token, comment }
  const usedNames = new Set();
  const constFor = (base, pinId, comment) => {
    let name = ident(base);
    for (let k = 2; usedNames.has(name); k += 1) name = `${ident(base)}_${k}`;
    usedNames.add(name);
    consts.push({ name, token: codeTokenFor(board, pinId), comment, pin: pinId });
    return name;
  };

  const includes = new Set();
  const globals = [];
  const setup = [];
  const outputs = [];
  const inputs = [];
  const helpers = [];
  const fast = []; // checked on every pass of loop() (keypad, encoder, IR remote): a delay() would miss them
  let slow = false;
  const parts = new Map(); // part id → { pins: { partPin: { boardPin, name } } }

  // Which board pin each part pin lands on (directly, or through one resistor).
  for (const pin of def.pins) {
    if (pin.role !== "gpio" || board.pins[pin.id]?.alias) continue;
    for (const a of attachedTo(circuit, netlist, `${inst}.${pin.id}`)) {
      if (a.type === "resistor") continue;
      if (!parts.has(a.inst)) parts.set(a.inst, { pins: {} });
      const slot = parts.get(a.inst).pins;
      if (!slot[a.pin]) slot[a.pin] = { boardPin: pin.id, via: a.via };
    }
  }

  const label = (id) => byId.get(id)?.label || id;
  const note = (id, partPin, boardPin, via) => `${label(id)}${partPin ? ` ${partPin}` : ""}${via ? ` (through ${label(via)})` : ""} → ${boardPin}`;

  /** A digital output that flips with `on` (`activeLow`: LOW is "on"). */
  const digitalOut = (id, partPin, base, what, activeLow = false, why = "") => {
    const p = parts.get(id)?.pins[partPin];
    if (!p) return null;
    const n = constFor(base, p.boardPin, note(id, what, p.boardPin, p.via));
    setup.push(`pinMode(${n}, OUTPUT);`);
    outputs.push(activeLow ? `digitalWrite(${n}, on ? LOW : HIGH);${why ? `  // ${why}` : ""}` : `digitalWrite(${n}, on ? HIGH : LOW);${why ? `  // ${why}` : ""}`);
    return n;
  };
  /** An analog reading printed each beat, or a note when the pin can't read analog values. */
  const analogIn = (id, partPin, base, what) => {
    const p = parts.get(id)?.pins[partPin];
    if (!p) return null;
    const n = constFor(base, p.boardPin, note(id, what, p.boardPin, p.via));
    if (!board.pins[p.boardPin]?.caps.includes("adc")) {
      inputs.push(`// ${label(id)} ${what} is on ${p.boardPin}, which can't read analog values — move it to an analog pin.`);
      return n;
    }
    inputs.push(`Serial.print("${label(id)} ${what}: "); Serial.println(analogRead(${n}));`);
    return n;
  };
  /** A digital reading printed as words (`low` / `high` say what each level means). */
  const digitalIn = (id, partPin, base, what, mode, low, high) => {
    const p = parts.get(id)?.pins[partPin];
    if (!p) return null;
    const n = constFor(base, p.boardPin, note(id, what, p.boardPin, p.via));
    setup.push(`pinMode(${n}, ${mode});`);
    inputs.push(`Serial.print("${label(id)}: "); Serial.println(digitalRead(${n}) == LOW ? "${low}" : "${high}");`);
    return n;
  };
  const needAll = (id, ids, pins) => {
    const missing = ids.filter((k) => !pins[k]);
    if (missing.length) inputs.push(`// ${label(id)}: wire ${missing.join(", ")} to the board as well to use it.`);
    return !missing.length;
  };

  for (const [id, { pins }] of parts) {
    const c = byId.get(id);
    const pdef = getComponentDef(c?.type);
    if (!pdef) continue;
    const one = (partPin) => pins[partPin];
    const obj = ident(id).toLowerCase();
    switch (pdef.type) {
      case "led": {
        const p = one("anode") || one("cathode");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, null, p.boardPin, p.via));
        setup.push(`pinMode(${n}, OUTPUT);`);
        // Anode on the pin: HIGH lights it. Cathode on the pin (sinking): LOW lights it.
        outputs.push(one("anode") ? `digitalWrite(${n}, on ? HIGH : LOW);` : `digitalWrite(${n}, on ? LOW : HIGH);  // cathode on the pin: LOW lights it`);
        break;
      }
      case "rgb-led": {
        for (const ch of ["red", "green", "blue"]) {
          const p = one(ch);
          if (!p) continue;
          const n = constFor(`${id}_${ch}`, p.boardPin, note(id, ch, p.boardPin, p.via));
          setup.push(`pinMode(${n}, OUTPUT);`);
          outputs.push(`digitalWrite(${n}, on ? HIGH : LOW);`);
        }
        break;
      }
      case "buzzer": {
        const p = one("plus");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, null, p.boardPin, p.via));
        setup.push(`pinMode(${n}, OUTPUT);`);
        if (c.properties?.kind === "passive") outputs.push(`if (on) tone(${n}, 1000); else noTone(${n});  // passive buzzer: needs a tone`);
        else outputs.push(`digitalWrite(${n}, on ? HIGH : LOW);`);
        break;
      }
      case "npn-transistor": {
        const p = one("b");
        if (!p) break;
        const n = constFor(`${id}_BASE`, p.boardPin, note(id, "base", p.boardPin, p.via));
        setup.push(`pinMode(${n}, OUTPUT);`);
        outputs.push(`digitalWrite(${n}, on ? HIGH : LOW);  // switches the transistor's load`);
        break;
      }
      case "relay": {
        const p = one("IN");
        if (!p) break;
        const n = constFor(`${id}_IN`, p.boardPin, note(id, "IN", p.boardPin, p.via));
        const low = c.properties?.trigger !== "high";
        setup.push(`pinMode(${n}, OUTPUT);`);
        setup.push(`digitalWrite(${n}, ${low ? "HIGH" : "LOW"});  // relay off at start`);
        outputs.push(low ? `digitalWrite(${n}, on ? LOW : HIGH);  // active-LOW module: LOW switches it on` : `digitalWrite(${n}, on ? HIGH : LOW);`);
        break;
      }
      case "servo":
      case "servo-mg996r": {
        const p = one("SIG");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "signal", p.boardPin, p.via));
        includes.add(esp ? "ESP32Servo.h" : "Servo.h");
        globals.push(`Servo ${obj};`);
        setup.push(`${obj}.attach(${n});`);
        outputs.push(`${obj}.write(on ? 180 : 0);`);
        break;
      }
      case "led-strip": {
        const p = one("DIN");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "DIN", p.boardPin, p.via));
        const count = Number(c.properties?.ledCount) || 8;
        includes.add("Adafruit_NeoPixel.h");
        globals.push(`Adafruit_NeoPixel ${obj}(${count}, ${n}, NEO_GRB + NEO_KHZ800);`);
        setup.push(`${obj}.begin();`);
        setup.push(`${obj}.setBrightness(40);  // keep the current low while testing`);
        outputs.push(`${obj}.fill(on ? ${obj}.Color(0, 150, 0) : 0);`, `${obj}.show();`);
        break;
      }
      case "push-button":
      case "slide-switch": {
        const pinKey = pdef.type === "push-button" ? Object.keys(pins)[0] : "common";
        const p = pins[pinKey];
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, null, p.boardPin, p.via));
        // Wired straight to the pin with nothing else holding it: use the internal pull-up.
        const pullup = !p.via && !attachedTo(circuit, netlist, `${inst}.${p.boardPin}`).some((a) => a.type === "resistor" && !a.via);
        setup.push(`pinMode(${n}, ${pullup ? "INPUT_PULLUP" : "INPUT"});`);
        inputs.push(
          pullup
            ? `Serial.print("${label(id)}: "); Serial.println(digitalRead(${n}) == LOW ? "${pdef.type === "push-button" ? "pressed" : "on"}" : "${pdef.type === "push-button" ? "released" : "off"}");`
            : `Serial.print("${label(id)}: "); Serial.println(digitalRead(${n}) == HIGH ? "HIGH" : "LOW");`
        );
        break;
      }
      case "potentiometer":
      case "ldr":
      case "lm35": {
        const partPin = pdef.type === "potentiometer" ? "wiper" : pdef.type === "lm35" ? "VOUT" : Object.keys(pins)[0];
        const p = pins[partPin];
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, null, p.boardPin, p.via));
        if (!board.pins[p.boardPin]?.caps.includes("adc")) {
          inputs.push(`// ${label(id)} is on ${p.boardPin}, which can't read analog values — move it to an analog pin.`);
          break;
        }
        const max = esp ? 4095 : 1023;
        const vref = esp ? "3.3" : "5.0";
        if (pdef.type === "lm35") inputs.push(`Serial.print("${label(id)} °C: "); Serial.println(analogRead(${n}) * ${vref} / ${max} * 100.0);`);
        else inputs.push(`Serial.print("${label(id)}: "); Serial.println(analogRead(${n}));`);
        break;
      }
      case "pir":
      case "ir-sensor": {
        const p = one("OUT");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "OUT", p.boardPin, p.via));
        setup.push(`pinMode(${n}, INPUT);`);
        inputs.push(
          pdef.type === "pir"
            ? `Serial.print("${label(id)}: "); Serial.println(digitalRead(${n}) == HIGH ? "motion" : "quiet");`
            : `Serial.print("${label(id)}: "); Serial.println(digitalRead(${n}) == LOW ? "obstacle" : "clear");`
        );
        break;
      }
      case "hc-sr04": {
        const t = one("TRIG");
        const e = one("ECHO");
        if (!t || !e) {
          inputs.push(`// ${label(id)}: wire both TRIG and ECHO to the board to read distance.`);
          break;
        }
        const tn = constFor(`${id}_TRIG`, t.boardPin, note(id, "TRIG", t.boardPin, t.via));
        const en = constFor(`${id}_ECHO`, e.boardPin, note(id, "ECHO", e.boardPin, e.via));
        setup.push(`pinMode(${tn}, OUTPUT);`, `pinMode(${en}, INPUT);`);
        if (!helpers.some((h) => h.startsWith("float readDistanceCm"))) {
          helpers.push(
            [
              "float readDistanceCm(int trig, int echo) {",
              "  digitalWrite(trig, LOW);",
              "  delayMicroseconds(2);",
              "  digitalWrite(trig, HIGH);",
              "  delayMicroseconds(10);",
              "  digitalWrite(trig, LOW);",
              "  unsigned long us = pulseIn(echo, HIGH, 30000);  // 0 when nothing echoes back",
              "  return us / 58.0;",
              "}"
            ].join("\n")
          );
        }
        inputs.push(`Serial.print("${label(id)} cm: "); Serial.println(readDistanceCm(${tn}, ${en}));`);
        break;
      }
      case "dht22": {
        const p = one("DATA");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "DATA", p.boardPin, p.via));
        includes.add("DHT.h");
        globals.push(`DHT ${obj}(${n}, DHT22);`);
        setup.push(`${obj}.begin();`);
        inputs.push(`Serial.print("${label(id)} °C: "); Serial.print(${obj}.readTemperature()); Serial.print("  %RH: "); Serial.println(${obj}.readHumidity());`);
        slow = true;
        break;
      }
      /* ───── Wave 1 ───── */
      case "touch-ttp223":
        digitalIn(id, "OUT", `${id}_PIN`, "OUT", "INPUT", "not touched", "touched");
        break;
      case "tilt-switch":
      case "reed-switch": {
        const key = Object.keys(pins)[0];
        const words = pdef.type === "tilt-switch" ? ["upright", "tilted"] : ["magnet near", "no magnet"];
        digitalIn(id, key, `${id}_PIN`, null, "INPUT_PULLUP", ...words);
        break;
      }
      case "sound-sensor":
      case "soil-moisture":
      case "rain-sensor":
      case "flame-sensor":
      case "mq2-gas": {
        analogIn(id, "AO", `${id}_AO`, "AO");
        const words = {
          "sound-sensor": ["quiet", "loud"],
          "soil-moisture": ["wet", "dry"],
          "rain-sensor": ["rain", "dry"],
          "flame-sensor": ["flame", "no flame"],
          "mq2-gas": ["gas", "clean air"]
        }[pdef.type];
        digitalIn(id, "DO", `${id}_DO`, "DO", "INPUT", ...words);
        break;
      }
      case "water-level":
        analogIn(id, "S", `${id}_PIN`, "level");
        break;
      case "slide-pot":
        analogIn(id, "wiper", `${id}_PIN`, "position");
        break;
      case "joystick":
        analogIn(id, "VRX", `${id}_X`, "X");
        analogIn(id, "VRY", `${id}_Y`, "Y");
        if (one("SW")) {
          const n = constFor(`${id}_SW`, one("SW").boardPin, note(id, "SW", one("SW").boardPin, one("SW").via));
          setup.push(`pinMode(${n}, INPUT_PULLUP);  // the stick's button pulls SW to GND`);
          inputs.push(`Serial.print("${label(id)} button: "); Serial.println(digitalRead(${n}) == LOW ? "pressed" : "released");`);
        }
        break;
      case "rotary-encoder": {
        if (!needAll(id, ["CLK", "DT"], pins)) break;
        const clk = constFor(`${id}_CLK`, one("CLK").boardPin, note(id, "CLK", one("CLK").boardPin, one("CLK").via));
        const dt = constFor(`${id}_DT`, one("DT").boardPin, note(id, "DT", one("DT").boardPin, one("DT").via));
        globals.push(`int ${obj}Count = 0;`, `int ${obj}LastClk = HIGH;`);
        setup.push(`pinMode(${clk}, INPUT);`, `pinMode(${dt}, INPUT);`, `${obj}LastClk = digitalRead(${clk});`);
        fast.push(
          `int ${obj}Clk = digitalRead(${clk});`,
          `if (${obj}Clk != ${obj}LastClk && ${obj}Clk == HIGH) ${obj}Count += digitalRead(${dt}) != ${obj}Clk ? -1 : 1;  // one click`,
          `${obj}LastClk = ${obj}Clk;`
        );
        inputs.push(`Serial.print("${label(id)} clicks: "); Serial.println(${obj}Count);`);
        if (one("SW")) {
          const n = constFor(`${id}_SW`, one("SW").boardPin, note(id, "SW", one("SW").boardPin, one("SW").via));
          setup.push(`pinMode(${n}, INPUT_PULLUP);  // no pull-up on the board for SW`);
          inputs.push(`Serial.print("${label(id)} knob: "); Serial.println(digitalRead(${n}) == LOW ? "pressed" : "released");`);
        }
        break;
      }
      case "keypad-4x4": {
        const rows = ["R1", "R2", "R3", "R4"];
        const cols = ["C1", "C2", "C3", "C4"];
        if (!needAll(id, [...rows, ...cols], pins)) break;
        includes.add("Keypad.h");
        const rn = rows.map((r) => constFor(`${id}_${r}`, one(r).boardPin, note(id, r, one(r).boardPin, one(r).via)));
        const cn = cols.map((k) => constFor(`${id}_${k}`, one(k).boardPin, note(id, k, one(k).boardPin, one(k).via)));
        globals.push(
          `char ${obj}Keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};`,
          `byte ${obj}Rows[4] = {${rn.join(", ")}};`,
          `byte ${obj}Cols[4] = {${cn.join(", ")}};`,
          `Keypad ${obj} = Keypad(makeKeymap(${obj}Keys), ${obj}Rows, ${obj}Cols, 4, 4);`
        );
        fast.push(`char ${obj}Key = ${obj}.getKey();`, `if (${obj}Key) { Serial.print("${label(id)} key: "); Serial.println(${obj}Key); }`);
        break;
      }
      case "ir-receiver": {
        const p = one("OUT");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "OUT", p.boardPin, p.via));
        includes.add("IRremote.hpp");
        setup.push(`IrReceiver.begin(${n}, DISABLE_LED_FEEDBACK);`);
        fast.push(
          "if (IrReceiver.decode()) {",
          `  Serial.print("${label(id)} button: 0x"); Serial.println(IrReceiver.decodedIRData.command, HEX);`,
          "  IrReceiver.resume();",
          "}"
        );
        break;
      }
      case "ds18b20": {
        const p = one("DQ");
        if (!p) break;
        const n = constFor(`${id}_PIN`, p.boardPin, note(id, "DQ", p.boardPin, p.via));
        includes.add("OneWire.h");
        includes.add("DallasTemperature.h");
        globals.push(`OneWire ${obj}Wire(${n});  // needs a 4.7 kΩ pull-up from DQ to VDD`, `DallasTemperature ${obj}(&${obj}Wire);`);
        setup.push(`${obj}.begin();`);
        inputs.push(`${obj}.requestTemperatures();`, `Serial.print("${label(id)} °C: "); Serial.println(${obj}.getTempCByIndex(0));`);
        break;
      }
      case "seven-segment":
        for (const seg of ["a", "b", "c", "d", "e", "f", "g", "dp"]) digitalOut(id, seg, `${id}_${seg}`, `segment ${seg}`);
        break;
      case "traffic-light":
        for (const [k, w] of [["R", "red"], ["Y", "yellow"], ["G", "green"]]) digitalOut(id, k, `${id}_${w}`, w);
        break;
      case "laser-module":
        digitalOut(id, "S", `${id}_PIN`, "S");
        break;
      case "vibration-motor":
        digitalOut(id, "IN", `${id}_PIN`, "IN");
        break;
      case "pnp-transistor":
        digitalOut(id, "b", `${id}_BASE`, "base", true, "PNP: LOW switches it on");
        break;
      case "mosfet-n":
        digitalOut(id, "G", `${id}_GATE`, "gate", false, "switches the MOSFET's load");
        break;
      case "optocoupler-pc817":
        digitalOut(id, "A", `${id}_PIN`, "LED", false, "lights the LED inside, which switches the other side");
        break;
      case "l298n": {
        for (const [en, a, b] of [
          ["ENA", "IN1", "IN2"],
          ["ENB", "IN3", "IN4"]
        ]) {
          if (!one(a) && !one(b)) continue;
          const an = one(a) && constFor(`${id}_${a}`, one(a).boardPin, note(id, a, one(a).boardPin, one(a).via));
          const bn = one(b) && constFor(`${id}_${b}`, one(b).boardPin, note(id, b, one(b).boardPin, one(b).via));
          for (const n of [an, bn].filter(Boolean)) setup.push(`pinMode(${n}, OUTPUT);`);
          if (an) outputs.push(`digitalWrite(${an}, on ? HIGH : LOW);  // ${a} HIGH + ${b} LOW: forward`);
          if (bn) outputs.push(`digitalWrite(${bn}, LOW);`);
          const e = one(en);
          if (e) {
            const n = constFor(`${id}_${en}`, e.boardPin, note(id, en, e.boardPin, e.via));
            setup.push(`pinMode(${n}, OUTPUT);`);
            setup.push(board.pins[e.boardPin]?.caps.includes("pwm") ? `analogWrite(${n}, 200);  // speed 0–255 (remove the ${en} jumper)` : `digitalWrite(${n}, HIGH);  // full speed (${e.boardPin} has no PWM)`);
          }
        }
        break;
      }
      case "stepper-28byj48": {
        const ins = ["IN1", "IN2", "IN3", "IN4"];
        if (!needAll(id, ins, pins)) break;
        const n = ins.map((k) => constFor(`${id}_${k}`, one(k).boardPin, note(id, k, one(k).boardPin, one(k).via)));
        includes.add("Stepper.h");
        globals.push(`Stepper ${obj}(2048, ${n[0]}, ${n[2]}, ${n[1]}, ${n[3]});  // 2048 steps a turn; IN1, IN3, IN2, IN4 order`);
        setup.push(`${obj}.setSpeed(10);  // rpm (the 28BYJ-48 tops out near 15)`);
        outputs.push(`${obj}.step(on ? 512 : -512);  // a quarter turn each way`);
        break;
      }
      case "tm1637": {
        if (!needAll(id, ["CLK", "DIO"], pins)) break;
        const k = constFor(`${id}_CLK`, one("CLK").boardPin, note(id, "CLK", one("CLK").boardPin, one("CLK").via));
        const d = constFor(`${id}_DIO`, one("DIO").boardPin, note(id, "DIO", one("DIO").boardPin, one("DIO").via));
        includes.add("TM1637Display.h");
        globals.push(`TM1637Display ${obj}(${k}, ${d});`);
        setup.push(`${obj}.setBrightness(5);`);
        outputs.push(`${obj}.showNumberDec(millis() / 1000);  // seconds since start`);
        break;
      }
      case "max7219-matrix": {
        if (!needAll(id, ["DIN", "CLK", "CS"], pins)) break;
        const [d, k, cs] = ["DIN", "CLK", "CS"].map((x) => constFor(`${id}_${x}`, one(x).boardPin, note(id, x, one(x).boardPin, one(x).via)));
        includes.add("LedControl.h");
        globals.push(`LedControl ${obj}(${d}, ${k}, ${cs}, 1);  // DIN, CLK, CS, one matrix`);
        setup.push(`${obj}.shutdown(0, false);  // wake it up`, `${obj}.setIntensity(0, 8);`, `${obj}.clearDisplay(0);`);
        outputs.push(`for (int row = 0; row < 8; row++) ${obj}.setRow(0, row, (row % 2 == 0) == on ? 0xAA : 0x55);  // checkerboard`);
        break;
      }
      case "lcd-parallel": {
        const need = ["RS", "E", "D4", "D5", "D6", "D7"];
        if (!needAll(id, need, pins)) break;
        const n = need.map((x) => constFor(`${id}_${x}`, one(x).boardPin, note(id, x, one(x).boardPin, one(x).via)));
        includes.add("LiquidCrystal.h");
        globals.push(`LiquidCrystal ${obj}(${n.join(", ")});  // RS, E, D4–D7 (RW to GND)`);
        setup.push(`${obj}.begin(16, 2);`, `${obj}.print("Hello!");`);
        outputs.push(`${obj}.setCursor(0, 1);`, `${obj}.print(millis() / 1000);`);
        break;
      }
      case "shift-register-595": {
        if (!needAll(id, ["SER", "SRCLK", "RCLK"], pins)) break;
        const [d, k, l] = ["SER", "SRCLK", "RCLK"].map((x) => constFor(`${id}_${x}`, one(x).boardPin, note(id, x, one(x).boardPin, one(x).via)));
        setup.push(`pinMode(${d}, OUTPUT);`, `pinMode(${k}, OUTPUT);`, `pinMode(${l}, OUTPUT);`);
        outputs.push(`digitalWrite(${l}, LOW);`, `shiftOut(${d}, ${k}, MSBFIRST, on ? 0b10101010 : 0b01010101);  // QH … QA`, `digitalWrite(${l}, HIGH);  // latch: the outputs change now`);
        break;
      }
      default:
        break;
    }
  }

  // I²C modules: libraries and a first line of output.
  const sda = board.i2c?.sda && netlist.netOf(`${inst}.${board.i2c.sda}`);
  const onBus = (c) => {
    const d = getComponentDef(c.type);
    const pin = d?.pins.find((p) => p.role === "i2c-sda");
    return pin && sda && netlist.netOf(`${c.id}.${pin.id}`) === sda;
  };
  for (const c of circuit.components) {
    if (!["lcd", "oled", "bmp280", "bh1750", "mpu6050", "vl53l0x", "ds3231"].includes(c.type)) continue;
    const obj = ident(c.id).toLowerCase();
    if (!onBus(c)) {
      inputs.push(`// ${label(c.id)}: not wired to the board's SDA/SCL (${board.i2c.sda}/${board.i2c.scl}) yet.`);
      continue;
    }
    includes.add("Wire.h");
    // BH1750 and VL53L0X expect the sketch to start the bus (the other libraries do it themselves).
    if ((c.type === "bh1750" || c.type === "vl53l0x") && !setup.includes("Wire.begin();")) setup.push("Wire.begin();");
    if (c.type === "lcd") {
      includes.add("LiquidCrystal_I2C.h");
      globals.push(`LiquidCrystal_I2C ${obj}(0x27, 16, 2);  // try 0x3F if the screen stays blank`);
      setup.push(`${obj}.init();`, `${obj}.backlight();`, `${obj}.print("Hello!");`);
    } else if (c.type === "oled") {
      includes.add("Adafruit_GFX.h");
      includes.add("Adafruit_SSD1306.h");
      globals.push(`Adafruit_SSD1306 ${obj}(128, 64, &Wire, -1);`);
      setup.push(
        `if (${obj}.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {`,
        `  ${obj}.clearDisplay();`,
        `  ${obj}.setTextColor(SSD1306_WHITE);`,
        `  ${obj}.setCursor(0, 0);`,
        `  ${obj}.print("Hello!");`,
        `  ${obj}.display();`,
        "}"
      );
    } else if (c.type === "bh1750") {
      includes.add("BH1750.h");
      globals.push(`BH1750 ${obj};`);
      setup.push(`if (!${obj}.begin()) Serial.println("${label(c.id)} not found (ADDR to GND: 0x23)");`);
      inputs.push(`Serial.print("${label(c.id)} lux: "); Serial.println(${obj}.readLightLevel());`);
    } else if (c.type === "mpu6050") {
      includes.add("Adafruit_MPU6050.h");
      includes.add("Adafruit_Sensor.h");
      globals.push(`Adafruit_MPU6050 ${obj};`);
      setup.push(`if (!${obj}.begin()) Serial.println("${label(c.id)} not found at 0x68 (0x69 when AD0 is high)");`);
      inputs.push(
        `sensors_event_t ${obj}A, ${obj}G, ${obj}T;`,
        `${obj}.getEvent(&${obj}A, &${obj}G, &${obj}T);`,
        `Serial.print("${label(c.id)} accel x/y/z m/s²: "); Serial.print(${obj}A.acceleration.x); Serial.print(" "); Serial.print(${obj}A.acceleration.y); Serial.print(" "); Serial.println(${obj}A.acceleration.z);`
      );
    } else if (c.type === "vl53l0x") {
      includes.add("VL53L0X.h");
      globals.push(`VL53L0X ${obj};`);
      setup.push(`${obj}.setTimeout(500);`, `if (!${obj}.init()) Serial.println("${label(c.id)} not found");`);
      inputs.push(`Serial.print("${label(c.id)} mm: "); Serial.println(${obj}.readRangeSingleMillimeters());  // 8190 or more: nothing in range`);
    } else if (c.type === "ds3231") {
      includes.add("RTClib.h");
      globals.push(`RTC_DS3231 ${obj};`);
      setup.push(
        `if (!${obj}.begin()) Serial.println("${label(c.id)} not found");`,
        `else if (${obj}.lostPower()) ${obj}.adjust(DateTime(F(__DATE__), F(__TIME__)));  // set it once from the compile time`
      );
      inputs.push(
        `DateTime ${obj}Now = ${obj}.now();`,
        `Serial.print("${label(c.id)}: "); Serial.print(${obj}Now.hour()); Serial.print(":"); Serial.print(${obj}Now.minute()); Serial.print(":"); Serial.println(${obj}Now.second());`
      );
    } else {
      includes.add("Adafruit_BMP280.h");
      globals.push(`Adafruit_BMP280 ${obj};`);
      setup.push(`if (!${obj}.begin(0x76)) Serial.println("${label(c.id)} not found at 0x76 (try 0x77)");`);
      inputs.push(`Serial.print("${label(c.id)} hPa: "); Serial.println(${obj}.readPressure() / 100.0);`);
    }
  }

  if (!consts.length && !globals.length) {
    return { ok: false, reason: `Nothing is wired to the ${board.name}'s pins yet. Wire a part to a pin first.` };
  }

  const baud = board.serial?.defaultBaud || 9600;
  const ind = (lines) => lines.flatMap((l) => l.split("\n")).map((l) => `  ${l}`);
  const lines = [
    `// Starting sketch written from the circuit in WireLab (${board.name}).`,
    "// Check the pins against your real wiring before uploading, then make it yours.",
    ""
  ];
  if (includes.size) {
    lines.push(...[...includes].map((h) => `#include <${h}>`), "");
  }
  const width = Math.max(...consts.map((k) => `const int ${k.name} = ${k.token};`.length), 0);
  for (const k of consts) {
    const decl = `const int ${k.name} = ${k.token};`;
    lines.push(`${decl.padEnd(width)}  // ${k.comment}`);
  }
  if (consts.length) lines.push("");
  if (globals.length) lines.push(...globals, "");
  if (helpers.length) lines.push(...helpers.flatMap((h) => [h, ""]));
  lines.push("void setup() {", `  Serial.begin(${baud});`, ...ind(setup), "}", "");
  lines.push("void loop() {");
  const beat = slow ? 2000 : 500;
  if (fast.length) {
    // Keys, clicks and remote buttons come at any moment: check them on every pass, and do the rest
    // once per beat with millis() instead of delay().
    lines.push(...ind(fast), "", "  static unsigned long last = 0;", `  if (millis() - last < ${beat}) return;${slow ? "  // the DHT22 needs 2 s between readings" : ""}`, "  last = millis();", "");
  }
  if (outputs.length) {
    lines.push("  static bool on = false;", "  on = !on;  // every output flips each time round", ...ind(outputs));
    if (inputs.length) lines.push("");
  }
  lines.push(...ind(inputs));
  if (!fast.length) lines.push(`  delay(${beat});${slow ? "  // the DHT22 needs 2 s between readings" : ""}`);
  lines.push("}", "");

  return {
    ok: true,
    content: lines.join("\n"),
    pins: consts.map((k) => ({ name: k.name, pin: k.pin, part: k.comment })),
    libraries: [...includes].filter((h) => h !== "Wire.h")
  };
}
