/**
 * Starting points for a new project: the board and a breadboard, optionally with a small worked
 * example. Circuits are built through the same operations the editor uses, so breadboard mounts
 * are real data, and the code uses the pins the circuit actually wires.
 */

import { PITCH } from "./constants.js";
import { DEFAULT_BOARD_ID, codePinName, getBoardProfile } from "./boards.js";
import { getComponentDef } from "./components.js";
import { addComponent, addWire } from "./ops.js";
import { emptyCircuit } from "./schema.js";

/** Where each board sits beside the breadboard, and which pins the examples use. */
const BOARD_SETUP = {
  "esp32-devkit": { place: { x: 4 * PITCH, y: 2 * PITCH }, led: "D25", button: "D26", gnd: "GND_R", gnd2: "GND_L" },
  "arduino-uno": { place: { x: 0, y: 26 * PITCH }, led: "D8", button: "D2", gnd: "GND_T", gnd2: "GND1" },
  "arduino-nano": { place: { x: 8 * PITCH, y: 3 * PITCH }, led: "D8", button: "D2", gnd: "GND_R", gnd2: "GND_L" }
};

const BREADBOARD_AT = { x: 20 * PITCH, y: 0 };
const hole = (row, col) => `bb1.${row}${col}`;
/** World position of a breadboard hole (full board at BREADBOARD_AT). */
const holeXY = (rowY, col) => ({ x: BREADBOARD_AT.x + (col + 1) * PITCH, y: BREADBOARD_AT.y + rowY * PITCH });

const AVR = ["arduino-uno", "arduino-nano"];

/**
 * `boards` limits a starter to the boards it's written for (the common-kit starters run on screen
 * on the Uno and Nano; their libraries are AVR builds).
 */
export const STARTERS = [
  { id: "empty", label: "Empty", description: "Your board and a breadboard, ready to wire." },
  { id: "blink", label: "Blink an LED", description: "LED and 220 Ω resistor on the breadboard, blinking every half second." },
  { id: "button-led", label: "Button and LED", description: "Press a button to switch an LED on and off." },
  { id: "traffic-light", label: "Traffic light", description: "Red, green, yellow in turn on a traffic-light module.", boards: AVR },
  { id: "keypad-code", label: "Keypad door code", description: "Type 1234 then # on a 4×4 keypad; the Serial Monitor says if it opens.", boards: AVR },
  { id: "encoder-counter", label: "Rotary encoder counter", description: "Turn the knob to count up and down, press it to reset.", boards: AVR },
  { id: "ir-remote", label: "IR remote", description: "Press remote buttons; the sketch names them and OK toggles the board's LED.", boards: AVR },
  { id: "ds18b20-thermometer", label: "DS18B20 thermometer", description: "Waterproof-style temperature sensor with its 4.7 kΩ pull-up on the breadboard.", boards: AVR },
  { id: "soil-monitor", label: "Plant soil monitor", description: "Soil moisture in % and a \"water me\" warning.", boards: AVR },
  { id: "joystick-direction", label: "Joystick directions", description: "Reads the two axes and the button and prints up, down, left, right.", boards: AVR },
  { id: "tm1637-timer", label: "4-digit stopwatch", description: "Minutes and seconds on a TM1637 display, the colon blinking.", boards: AVR },
  { id: "stepper-sweep", label: "Stepper motor", description: "28BYJ-48 with its ULN2003 board: a quarter turn one way, then back.", boards: AVR },
  { id: "matrix-smiley", label: "LED matrix face", description: "A smiley and a wink on an 8×8 MAX7219 matrix.", boards: AVR }
];

/** Can this starter be made for this board? */
export function starterFits(starterId, boardId) {
  const s = STARTERS.find((x) => x.id === starterId);
  return Boolean(s && (!s.boards || s.boards.includes(boardId)));
}

/** Code names of the board's pins ("D2" → "2", "A0" → "A0"). */
function pinNames(board) {
  return new Proxy({}, { get: (_t, id) => codePinName(board, String(id)) });
}

function sketchHeader(board) {
  return `// ${board.name}\n`;
}

export function blankSketch(boardId) {
  const board = getBoardProfile(boardId) || getBoardProfile(DEFAULT_BOARD_ID);
  return `${sketchHeader(board)}
void setup() {
  Serial.begin(${board.serial.defaultBaud});
}

void loop() {
}
`;
}

function blinkSketch(board, ledPin) {
  return `${sketchHeader(board)}// Blinks the LED on pin ${ledPin} (through a 220 Ω resistor to its long leg).

const int LED_PIN = ${ledPin};

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(${board.serial.defaultBaud});
  Serial.println("Blink started");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}
`;
}

function buttonSketch(board, ledPin, buttonPin) {
  return `${sketchHeader(board)}// Each press of the button (pin ${buttonPin} to GND) toggles the LED on pin ${ledPin}.

const int LED_PIN = ${ledPin};
const int BUTTON_PIN = ${buttonPin};

bool ledOn = false;
int lastReading = HIGH;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);  // reads LOW while pressed
  Serial.begin(${board.serial.defaultBaud});
}

void loop() {
  int reading = digitalRead(BUTTON_PIN);
  if (lastReading == HIGH && reading == LOW) {
    ledOn = !ledOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
    Serial.println(ledOn ? "LED on" : "LED off");
    delay(30);  // ignore contact bounce
  }
  lastReading = reading;
}
`;
}

/* ───────────── common-kit starters (modules wired straight to the board with jumpers) ───────────── */

const KIT = {
  "traffic-light": {
    parts: [["traffic-light", "light1", 36, 46]],
    wires: [["light1.R", "D10", "red"], ["light1.Y", "D11", "yellow"], ["light1.G", "D12", "green"], ["light1.GND", "GND", "black"]],
    code: (p) => `// Traffic light: the module has its own resistors, so its pins go straight to the board.

const int RED_PIN = ${p.D10};
const int YELLOW_PIN = ${p.D11};
const int GREEN_PIN = ${p.D12};

void show(int pin, const char *name, int ms) {
  digitalWrite(RED_PIN, LOW);
  digitalWrite(YELLOW_PIN, LOW);
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(pin, HIGH);
  Serial.println(name);
  delay(ms);
}

void setup() {
  pinMode(RED_PIN, OUTPUT);
  pinMode(YELLOW_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  show(RED_PIN, "Stop", 3000);
  show(GREEN_PIN, "Go", 3000);
  show(YELLOW_PIN, "Get ready to stop", 1000);
}
`
  },
  "keypad-code": {
    // Beside the header row so the ribbon's jumpers stay short and off the keys.
    parts: [["keypad-4x4", "keypad1", 2, 23, { "arduino-nano": [-22, 20] }]],
    wires: [["keypad1.R1", "D9", "orange"], ["keypad1.R2", "D8", "orange"], ["keypad1.R3", "D7", "orange"], ["keypad1.R4", "D6", "orange"], ["keypad1.C1", "D5", "blue"], ["keypad1.C2", "D4", "blue"], ["keypad1.C3", "D3", "blue"], ["keypad1.C4", "D2", "blue"]],
    code: (p) => `// Door code: type 1234 and press #. * starts again. Uses the Keypad library.
#include <Keypad.h>

char keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};
byte rowPins[4] = {${p.D9}, ${p.D8}, ${p.D7}, ${p.D6}};  // R1–R4
byte colPins[4] = {${p.D5}, ${p.D4}, ${p.D3}, ${p.D2}};  // C1–C4
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

const char *SECRET = "1234";
String typed = "";

void setup() {
  Serial.begin(9600);
  Serial.println("Type the code, then #");
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '*') {
    typed = "";
    Serial.println("Cleared");
  } else if (key == '#') {
    Serial.println(typed == SECRET ? "Open!" : "Wrong code");
    typed = "";
  } else {
    typed += key;
    Serial.print("Typed: ");
    Serial.println(typed);
  }
}
`
  },
  "encoder-counter": {
    parts: [["rotary-encoder", "knob1", 40, 46]],
    wires: [["knob1.CLK", "D2", "yellow"], ["knob1.DT", "D3", "green"], ["knob1.SW", "D4", "blue"], ["knob1.VCC", "5V", "red"], ["knob1.GND", "GND", "black"]],
    code: (p) => `// Rotary encoder: each click counts up (clockwise) or down. Press the knob to reset.

const int CLK_PIN = ${p.D2};
const int DT_PIN = ${p.D3};
const int SW_PIN = ${p.D4};

int count = 0;
int lastClk;

void setup() {
  pinMode(CLK_PIN, INPUT);  // the board has pull-ups on CLK and DT
  pinMode(DT_PIN, INPUT);
  pinMode(SW_PIN, INPUT_PULLUP);  // but not on SW
  Serial.begin(9600);
  lastClk = digitalRead(CLK_PIN);
}

void loop() {
  int clk = digitalRead(CLK_PIN);
  if (clk != lastClk && clk == HIGH) {
    count += digitalRead(DT_PIN) != clk ? -1 : 1;
    Serial.print("Count: ");
    Serial.println(count);
  }
  lastClk = clk;
  if (digitalRead(SW_PIN) == LOW && count != 0) {
    count = 0;
    Serial.println("Reset");
  }
}
`
  },
  "ir-remote": {
    parts: [["ir-receiver", "ir1", 40, 40]],
    wires: [["ir1.OUT", "D11", "yellow"], ["ir1.VCC", "5V", "red"], ["ir1.GND", "GND", "black"]],
    code: (p) => `// IR remote: names the button you press. OK switches the board's own LED (pin 13).
#include <IRremote.hpp>

const int IR_PIN = ${p.D11};

const char *buttonName(uint8_t code) {
  switch (code) {
    case 0x45: return "1";
    case 0x46: return "2";
    case 0x47: return "3";
    case 0x44: return "4";
    case 0x40: return "5";
    case 0x43: return "6";
    case 0x07: return "7";
    case 0x15: return "8";
    case 0x09: return "9";
    case 0x19: return "0";
    case 0x16: return "*";
    case 0x0D: return "#";
    case 0x18: return "Up";
    case 0x52: return "Down";
    case 0x08: return "Left";
    case 0x5A: return "Right";
    case 0x1C: return "OK";
    default: return "?";
  }
}

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  IrReceiver.begin(IR_PIN, DISABLE_LED_FEEDBACK);
  Serial.println("Point the remote and press a button");
}

void loop() {
  if (!IrReceiver.decode()) return;
  uint8_t code = IrReceiver.decodedIRData.command;
  bool repeat = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
  IrReceiver.resume();
  if (repeat) return;  // holding a button sends repeats
  Serial.print("Button ");
  Serial.println(buttonName(code));
  if (code == 0x1C) digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
}
`
  },
  "soil-monitor": {
    parts: [["soil-moisture", "soil1", 40, 50]],
    wires: [["soil1.AO", "A0", "yellow"], ["soil1.VCC", "5V", "red"], ["soil1.GND", "GND", "black"]],
    code: (p) => `// Plant soil monitor: the probe reads high in dry soil and lower as the soil gets wet.

const int SOIL_PIN = ${p.A0};
const int DRY = 1000;  // reading in dry air — measure yours
const int WET = 350;   // reading in a glass of water

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SOIL_PIN);
  int percent = constrain(map(raw, DRY, WET, 0, 100), 0, 100);
  Serial.print("Moisture: ");
  Serial.print(percent);
  Serial.print(" %");
  Serial.println(percent < 30 ? "  - water me!" : "");
  delay(1000);
}
`
  },
  "joystick-direction": {
    parts: [["joystick", "stick1", 40, 46]],
    wires: [["stick1.VRX", "A0", "yellow"], ["stick1.VRY", "A1", "green"], ["stick1.SW", "D2", "blue"], ["stick1.VCC", "5V", "red"], ["stick1.GND", "GND", "black"]],
    code: (p) => `// Joystick: two potentiometers (X, Y) and a button. Centre reads about 512 on both.

const int X_PIN = ${p.A0};
const int Y_PIN = ${p.A1};
const int BUTTON_PIN = ${p.D2};

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);  // pressed reads LOW
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(X_PIN);
  int y = analogRead(Y_PIN);
  const char *where = "centre";
  if (x < 300) where = "left";
  else if (x > 700) where = "right";
  else if (y < 300) where = "down";
  else if (y > 700) where = "up";
  Serial.print(where);
  Serial.print("  (x ");
  Serial.print(x);
  Serial.print(", y ");
  Serial.print(y);
  Serial.println(digitalRead(BUTTON_PIN) == LOW ? ")  button pressed" : ")");
  delay(200);
}
`
  },
  "tm1637-timer": {
    parts: [["tm1637", "display1", 42, 46]],
    wires: [["display1.CLK", "D2", "yellow"], ["display1.DIO", "D3", "green"], ["display1.VCC", "5V", "red"], ["display1.GND", "GND", "black"]],
    code: (p) => `// Stopwatch on a TM1637 4-digit display: minutes and seconds, the colon blinking.
#include <TM1637Display.h>

const int CLK_PIN = ${p.D2};
const int DIO_PIN = ${p.D3};
TM1637Display display(CLK_PIN, DIO_PIN);

void setup() {
  display.setBrightness(5);  // 0–7
}

void loop() {
  unsigned long s = millis() / 1000;
  int mmss = (s / 60) % 100 * 100 + s % 60;
  bool colon = (millis() / 500) % 2 == 0;
  display.showNumberDecEx(mmss, colon ? 0b01000000 : 0, true);
  delay(100);
}
`
  },
  "stepper-sweep": {
    parts: [["stepper-28byj48", "stepper1", 34, 46]],
    wires: [["stepper1.IN1", "D8", "blue"], ["stepper1.IN2", "D9", "purple"], ["stepper1.IN3", "D10", "yellow"], ["stepper1.IN4", "D11", "orange"], ["stepper1.VCC", "5V", "red"], ["stepper1.GND", "GND", "black"]],
    code: (p) => `// 28BYJ-48 stepper on its ULN2003 board: a quarter turn one way, then back.
#include <Stepper.h>

const int STEPS_PER_TURN = 2048;
// The library wants the coils in the order IN1, IN3, IN2, IN4.
Stepper motor(STEPS_PER_TURN, ${p.D8}, ${p.D10}, ${p.D9}, ${p.D11});

void setup() {
  motor.setSpeed(10);  // rpm (it tops out near 15)
  Serial.begin(9600);
}

void loop() {
  Serial.println("Forward");
  motor.step(STEPS_PER_TURN / 4);
  delay(500);
  Serial.println("Back");
  motor.step(-STEPS_PER_TURN / 4);
  delay(500);
}
`
  },
  "matrix-smiley": {
    parts: [["max7219-matrix", "matrix1", 40, 50]],
    wires: [["matrix1.DIN", "D12", "yellow"], ["matrix1.CLK", "D11", "green"], ["matrix1.CS", "D10", "blue"], ["matrix1.VCC", "5V", "red"], ["matrix1.GND", "GND", "black"]],
    code: (p) => `// A face on an 8×8 LED matrix (MAX7219): smile, then wink. Uses the LedControl library.
#include <LedControl.h>

LedControl matrix(${p.D12}, ${p.D11}, ${p.D10}, 1);  // DIN, CLK, CS, one matrix

const byte SMILE[8] = {0b00111100, 0b01000010, 0b10100101, 0b10000001, 0b10100101, 0b10011001, 0b01000010, 0b00111100};
const byte WINK[8] = {0b00111100, 0b01000010, 0b10100001, 0b10000001, 0b10100101, 0b10011001, 0b01000010, 0b00111100};

void draw(const byte *rows) {
  for (int r = 0; r < 8; r++) matrix.setRow(0, r, rows[r]);
}

void setup() {
  matrix.shutdown(0, false);  // it starts asleep
  matrix.setIntensity(0, 6);  // 0–15
  matrix.clearDisplay(0);
}

void loop() {
  draw(SMILE);
  delay(1500);
  draw(WINK);
  delay(400);
}
`
  }
};

/**
 * Where a kit module goes (pitches; positions are for the Uno, right of it). The Nano sits further
 * up and left, so its modules move closer — but always below the breadboard.
 */
function kitPlace(boardId, type, x, y) {
  if (boardId !== "arduino-nano") return [x, y];
  const top = -getComponentDef(type).box.y;
  return [x - 14, Math.max(y - 10, 22.5 + top)];
}

/** DS18B20 on the breadboard: GND/DQ/VDD in e30–e32, 4.7 kΩ from DQ (a31) to a35, joined to VDD. */
function addThermometer(circuit) {
  const e30 = holeXY(9, 30);
  circuit = addComponent(circuit, "ds18b20", { x: e30.x, y: e30.y - 2 * PITCH }, { id: "temp1" }).circuit;
  const a31 = holeXY(5, 31);
  circuit = addComponent(circuit, "resistor", a31, { id: "r1", properties: { resistance: 4700 } }).circuit;
  return circuit;
}

function thermometerWires(wire, mcu, setup) {
  wire(hole("b", 35), hole("c", 32), "red");
  wire(`${mcu}.5V`, hole("d", 32), "red");
  wire(`${mcu}.${setup.gnd}`, hole("d", 30), "black");
  wire(`${mcu}.D2`, hole("b", 31), "yellow");
}

const thermometerSketch = (p) => `// DS18B20 thermometer (OneWire + DallasTemperature libraries).
// DQ needs the 4.7 kΩ pull-up to VDD that sits next to it on the breadboard.
#include <OneWire.h>
#include <DallasTemperature.h>

const int DQ_PIN = ${p.D2};
OneWire oneWire(DQ_PIN);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
  Serial.print("Sensors found: ");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();  // about 0.75 s at full resolution
  float c = sensors.getTempCByIndex(0);
  if (c == DEVICE_DISCONNECTED_C) Serial.println("No sensor — check DQ and the pull-up");
  else {
    Serial.print("Temperature: ");
    Serial.print(c, 1);
    Serial.println(" C");
  }
  delay(1000);
}
`;

/**
 * A new project's circuit and files.
 * @param {string} boardId
 * @param {string} starterId
 */
export function createStarter(boardId, starterId = "empty") {
  const board = getBoardProfile(boardId) || getBoardProfile(DEFAULT_BOARD_ID);
  const setup = BOARD_SETUP[board.id];
  let circuit = emptyCircuit();
  circuit = addComponent(circuit, "breadboard-full", BREADBOARD_AT, { id: "bb1" }).circuit;
  const added = addComponent(circuit, board.componentType, { ...setup.place, rotation: 0 }, { id: board.componentType === "esp32-devkit" ? "esp32" : board.componentType === "arduino-uno" ? "uno" : "nano" });
  circuit = added.circuit;
  const mcu = added.id;
  const wire = (from, to, color) => {
    circuit = addWire(circuit, from, to, { color }).circuit;
  };

  let code = blankSketch(board.id);
  if (starterId === "blink" || starterId === "button-led") {
    // LED: cathode in e10, anode in e11. Resistor: a11 → a15. Signal into column 15.
    const e10 = holeXY(9, 10);
    circuit = addComponent(circuit, "led", { x: e10.x, y: e10.y - 3 * PITCH }, { properties: { color: "red" } }).circuit;
    const a11 = holeXY(5, 11);
    circuit = addComponent(circuit, "resistor", a11, { properties: { resistance: 220 } }).circuit;
    wire(`${mcu}.${setup.led}`, hole("c", 15), "yellow");
    wire(hole("a", 10), "bb1.tn5", "black");
    wire(`${mcu}.${setup.gnd}`, "bb1.tn1", "black");
    code = blinkSketch(board, codePinName(board, setup.led));
  }
  if (KIT[starterId] && starterFits(starterId, board.id)) {
    const kit = KIT[starterId];
    for (const [type, id, x, y, at] of kit.parts) {
      const [px, py] = at?.[board.id] || kitPlace(board.id, type, x, y);
      circuit = addComponent(circuit, type, { x: px * PITCH, y: py * PITCH }, { id }).circuit;
    }
    for (const [from, to, color] of kit.wires) wire(from, `${mcu}.${to === "GND" ? setup.gnd : to}`, color);
    code = sketchHeader(board) + kit.code(pinNames(board));
  }
  if (starterId === "ds18b20-thermometer" && starterFits(starterId, board.id)) {
    circuit = addThermometer(circuit);
    thermometerWires(wire, mcu, setup);
    code = sketchHeader(board) + thermometerSketch(pinNames(board));
  }
  if (starterId === "button-led") {
    // Button across the channel: side 1 in column 20 (e/f), side 2 in column 22.
    const e20 = holeXY(9, 20);
    circuit = addComponent(circuit, "push-button", e20).circuit;
    wire(`${mcu}.${setup.button}`, hole("a", 20), "blue");
    wire(hole("j", 22), "bb1.bn20", "black");
    wire(`${mcu}.${setup.gnd2}`, "bb1.bn1", "black");
    code = buttonSketch(board, codePinName(board, setup.led), codePinName(board, setup.button));
  }
  return { circuit, files: [{ name: "sketch.ino", content: code }] };
}

/** Small snippets offered in the code editor. */
export const CODE_SNIPPETS = [
  { id: "digital-out", label: "Digital output", code: "pinMode(PIN, OUTPUT);\ndigitalWrite(PIN, HIGH);\n" },
  { id: "button", label: "Read a button (INPUT_PULLUP)", code: "pinMode(PIN, INPUT_PULLUP);\nbool pressed = digitalRead(PIN) == LOW;\n" },
  { id: "analog", label: "Read an analog pin", code: "int raw = analogRead(PIN);\nSerial.println(raw);\n" },
  { id: "pwm", label: "Fade with PWM", code: "for (int v = 0; v <= 255; v++) {\n  analogWrite(PIN, v);\n  delay(5);\n}\n" },
  { id: "serial", label: "Print to Serial Monitor", code: 'Serial.print("Value: ");\nSerial.println(value);\n' },
  {
    id: "ultrasonic",
    label: "HC-SR04 distance",
    code: "digitalWrite(TRIG_PIN, LOW);\ndelayMicroseconds(2);\ndigitalWrite(TRIG_PIN, HIGH);\ndelayMicroseconds(10);\ndigitalWrite(TRIG_PIN, LOW);\nlong us = pulseIn(ECHO_PIN, HIGH, 30000);\nfloat cm = us / 58.0;\n"
  },
  { id: "millis", label: "Timer without delay()", code: "static unsigned long last = 0;\nif (millis() - last >= 1000) {\n  last = millis();\n  // runs once a second\n}\n" },

  // Parts (each needs the #include in its first comment line at the top of the sketch).
  {
    id: "keypad",
    group: "parts",
    label: "Keypad 4×4: read a key",
    code: "// #include <Keypad.h> at the top; these lines above setup():\nchar keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};\nbyte rowPins[4] = {9, 8, 7, 6};  // R1–R4\nbyte colPins[4] = {5, 4, 3, 2};  // C1–C4\nKeypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);\n\n// in loop():\nchar key = keypad.getKey();\nif (key) Serial.println(key);\n"
  },
  {
    id: "encoder",
    group: "parts",
    label: "Rotary encoder: count clicks",
    code: "// above setup(): const int CLK = 2, DT = 3; int count = 0; int lastClk;\n// in setup(): pinMode(CLK, INPUT); pinMode(DT, INPUT); lastClk = digitalRead(CLK);\n// in loop() (no long delay() — it would miss clicks):\nint clk = digitalRead(CLK);\nif (clk != lastClk && clk == HIGH) {\n  count += digitalRead(DT) != clk ? -1 : 1;\n  Serial.println(count);\n}\nlastClk = clk;\n"
  },
  {
    id: "ir-remote",
    group: "parts",
    label: "IR remote: read a button",
    code: "// #include <IRremote.hpp> at the top; in setup(): IrReceiver.begin(11, DISABLE_LED_FEEDBACK);\n// in loop():\nif (IrReceiver.decode()) {\n  Serial.println(IrReceiver.decodedIRData.command, HEX);  // e.g. 0x45 = button 1\n  IrReceiver.resume();\n}\n"
  },
  {
    id: "ds18b20",
    group: "parts",
    label: "DS18B20 temperature",
    code: "// #include <OneWire.h> and <DallasTemperature.h> at the top; above setup():\n// OneWire oneWire(2); DallasTemperature sensors(&oneWire);   (4.7 kΩ from DQ to VDD)\n// in setup(): sensors.begin();\nsensors.requestTemperatures();\nfloat c = sensors.getTempCByIndex(0);\nSerial.println(c);\n"
  },
  {
    id: "tm1637",
    group: "parts",
    label: "TM1637: show a number",
    code: "// #include <TM1637Display.h> at the top; above setup(): TM1637Display display(2, 3);  // CLK, DIO\ndisplay.setBrightness(5);\ndisplay.showNumberDec(1234);\n"
  },
  {
    id: "max7219",
    group: "parts",
    label: "MAX7219 8×8: draw a row",
    code: "// #include <LedControl.h> at the top; above setup(): LedControl lc(12, 11, 10, 1);  // DIN, CLK, CS\n// in setup(): lc.shutdown(0, false); lc.setIntensity(0, 8); lc.clearDisplay(0);\nlc.setRow(0, 0, 0b10100101);  // row 0, left column = bit 7\nlc.setLed(0, 7, 7, true);      // one LED: row 7, column 7\n"
  },
  {
    id: "lcd-parallel",
    group: "parts",
    label: "LCD 1602 (parallel): print",
    code: "// #include <LiquidCrystal.h> at the top; above setup(): LiquidCrystal lcd(12, 11, 5, 4, 3, 2);  // RS, E, D4–D7\n// in setup(): lcd.begin(16, 2);\nlcd.setCursor(0, 0);\nlcd.print(\"Hello!\");\n"
  },
  {
    id: "shift-595",
    group: "parts",
    label: "74HC595: set 8 outputs",
    code: "digitalWrite(LATCH_PIN, LOW);\nshiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, 0b10101010);  // QH … QA\ndigitalWrite(LATCH_PIN, HIGH);  // the outputs change now\n"
  },
  {
    id: "stepper",
    group: "parts",
    label: "28BYJ-48 stepper: turn",
    code: "// #include <Stepper.h> at the top; above setup(): Stepper motor(2048, 8, 10, 9, 11);  // IN1, IN3, IN2, IN4\n// in setup(): motor.setSpeed(10);  // rpm\nmotor.step(512);   // a quarter turn\nmotor.step(-512);  // and back\n"
  },
  {
    id: "l298n",
    group: "parts",
    label: "L298N: run a DC motor",
    code: "digitalWrite(IN1_PIN, HIGH);  // IN1 HIGH + IN2 LOW: forward\ndigitalWrite(IN2_PIN, LOW);\nanalogWrite(ENA_PIN, 180);    // speed 0–255 (ENA jumper removed)\n"
  },
  {
    id: "rtc",
    group: "parts",
    label: "DS3231 clock: read the time",
    code: "// #include <RTClib.h> at the top; above setup(): RTC_DS3231 rtc;\n// in setup(): rtc.begin(); if (rtc.lostPower()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));\nDateTime now = rtc.now();\nSerial.print(now.hour()); Serial.print(':'); Serial.println(now.minute());\n"
  },
  {
    id: "bh1750",
    group: "parts",
    label: "BH1750 light (lux)",
    code: "// #include <Wire.h> and <BH1750.h> at the top; above setup(): BH1750 lightMeter;\n// in setup(): Wire.begin(); lightMeter.begin();\nfloat lux = lightMeter.readLightLevel();\nSerial.println(lux);\n"
  },
  {
    id: "mpu6050",
    group: "parts",
    label: "MPU6050: tilt and turn",
    code: "// #include <Adafruit_MPU6050.h> and <Adafruit_Sensor.h> at the top; above setup(): Adafruit_MPU6050 mpu;\n// in setup(): mpu.begin();\nsensors_event_t a, g, t;\nmpu.getEvent(&a, &g, &t);\nSerial.println(a.acceleration.z);  // about 9.8 m/s² lying flat\n"
  },
  {
    id: "vl53l0x",
    group: "parts",
    label: "VL53L0X distance (mm)",
    code: "// #include <Wire.h> and <VL53L0X.h> at the top; above setup(): VL53L0X sensor;\n// in setup(): Wire.begin(); sensor.setTimeout(500); sensor.init();\nint mm = sensor.readRangeSingleMillimeters();  // 8190+: nothing in range\nSerial.println(mm);\n"
  }
];
