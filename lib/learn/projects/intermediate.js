/**
 * Intermediate track: 6 guided projects with modules (sensors, displays, motors) and libraries.
 * Same shape as the beginner projects (see beginner.js).
 */
import { all, buzzerCircuit, codeHas, codeIncludes, codeSerial, codeUses, hasParts, moduleCircuit, relayLoad } from "../checks.js";
import { bench, servoSupply } from "../build.js";
import { followsControl, lcdClock, lockOpens, parkingBeeps, pumpWaters, screenFollows, serialMatchesControl } from "../watch.js";

const AVR = ["arduino-uno", "arduino-nano"];
const tok = (q, pin, fallback) => (pin ? q.token(pin) : fallback);

/** Both I²C modules on A4 / A5 through two breadboard columns (SDA column 50, SCL column 52). */
function i2cBus(b, mods) {
  b.wire("A4", "j50", "blue");
  b.wire("A5", "j52", "yellow");
  mods.forEach(([id, vcc], i) => {
    const row = ["f", "g", "h"][i];
    b.wire(`${id}.SDA`, `${row}50`, "blue");
    b.wire(`${id}.SCL`, `${row}52`, "yellow");
    b.wire(`${id}.VCC`, vcc === "3V3" ? "3V3" : `bp${40 + i * 3}`, "red");
    b.wire(`${id}.GND`, `bn${40 + i * 3}`, "black");
  });
}

/** The keypad sits beside the board's header (like the keypad starter). */
const KEYPAD_AT = { "arduino-uno": [2, 23], "arduino-nano": [-22, 20] };
const KEYPAD_PINS = { R1: "D9", R2: "D8", R3: "D7", R4: "D6", C1: "D5", C2: "D4", C3: "D3", C4: "D2" };

/** Every keypad line on its own digital pin. */
function keypadCircuit(key = "keypad") {
  return moduleCircuit({ key, type: "keypad-4x4", what: "a 4×4 keypad", pins: Object.fromEntries(Object.keys(KEYPAD_PINS).map((k) => [k, "digital"])) });
}

/** The relay module's ON level from its "Switches on when IN is" setting. */
const relayLevels = (q, f) => {
  const low = (q.part(f.relay?.id)?.properties?.trigger || "low") === "low";
  return low ? { ON: "LOW", OFF: "HIGH" } : { ON: "HIGH", OFF: "LOW" };
};

export const INTERMEDIATE = [
  /* 1 ───────────── */
  {
    id: "parking-sensor",
    title: "Parking sensor",
    goal: "Measure distance with an HC-SR04 and beep faster as something gets closer.",
    minutes: 35,
    parts: [
      ["hc-sr04", 1, "HC-SR04 ultrasonic sensor"],
      ["buzzer", 1, "buzzer"]
    ],
    concepts: ["tone", "serial"],
    steps: [
      {
        id: "parts",
        title: "Add an HC-SR04 and a buzzer",
        text: ["The HC-SR04 sends a click of ultrasound and times the echo. Sound travels about 1 cm every 29 µs, so there and back is 58 µs per cm."],
        check: hasParts([
          { type: "hc-sr04", what: "an HC-SR04 ultrasonic sensor" },
          { type: "buzzer", what: "a buzzer" }
        ])
      },
      {
        id: "wire",
        title: "Wire the sensor and the buzzer",
        table: [
          ["HC-SR04 VCC", "5 V"],
          ["HC-SR04 Trig", "D9"],
          ["HC-SR04 Echo", "D10"],
          ["HC-SR04 GND", "GND"],
          ["Buzzer +", "D8 (− to GND)"]
        ],
        text: ["Power the sensor from the + and − rails."],
        check: all(moduleCircuit({ key: "sonar", type: "hc-sr04", what: "an HC-SR04", pins: { VCC: "5V", TRIG: "digital", ECHO: "digital", GND: "GND" } }), buzzerCircuit({ key: "buzzer" }))
      },
      {
        id: "code",
        title: "Measure, print, and beep",
        text: ["A 10 µs pulse on Trig starts a measurement; pulseIn() on Echo returns the echo time in µs. Divide by 58 for cm. Closer means a shorter gap between beeps."],
        code: true,
        concepts: ["tone", "serial"],
        check: all(codeUses("sonar", "output", { sub: "TRIG", label: "Trig" }), codeHas(/\bpulseIn\s*\(/, "Time the echo with pulseIn(ECHO_PIN, HIGH, 30000);"), codeUses("buzzer", "tone"), codeSerial())
      },
      {
        id: "try-distance",
        title: "Press Start and check the distance",
        text: ["Open the Serial Monitor. Select the sensor and move its distance slider: the printed cm should follow."],
        run: serialMatchesControl("sonar", { value: (c) => (c && typeof c === "object" && typeof c.distanceCm === "number" ? c.distanceCm : 50), tol: 2, unit: " cm", what: "the distance", move: "Move the distance slider", distinct: 2 })
      },
      {
        id: "try-beep",
        title: "Bring something close, then take it away",
        text: ["Under 20 cm the buzzer should beep; past 1 metre it should be quiet."],
        run: parkingBeeps("buzzer", "sonar")
      }
    ],
    pins: { TRIG: "9", ECHO: "10", BUZZER: "8" },
    codePins: (f, q) => ({ TRIG: tok(q, f.sonar?.pins?.TRIG, "9"), ECHO: tok(q, f.sonar?.pins?.ECHO, "10"), BUZZER: tok(q, f.buzzer?.pin, "8") }),
    code: (p) => `const int TRIG_PIN = ${p.TRIG};
const int ECHO_PIN = ${p.ECHO};
const int BUZZER_PIN = ${p.BUZZER};

void setup() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.begin(9600);
}

long readCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);   // a 10 µs pulse starts a measurement
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long us = pulseIn(ECHO_PIN, HIGH, 30000);  // echo time; 0 if nothing in range
  return us / 58;                            // about 58 µs per cm, there and back
}

void loop() {
  long cm = readCm();
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  if (cm > 0 && cm < 50) {
    tone(BUZZER_PIN, 1000, 60);   // a short beep…
    delay(cm * 10);               // …and a shorter gap the closer it gets
  } else {
    noTone(BUZZER_PIN);
    delay(200);
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.place("hc-sr04", "sonar1", 30, 23);
      b.wire("sonar1.VCC", "bp36", "red");
      b.wire("sonar1.GND", "bn40", "black");
      b.wire("sonar1.TRIG", "D9", "orange");
      b.wire("sonar1.ECHO", "D10", "yellow");
      b.put("buzzer", "bz1", "plus", "h20", { kind: "passive" });
      b.wire("D8", "f20", "green");
      b.wire("j23", "bn18", "black");
      return b.circuit;
    },
    challenge: "Add a red LED that stays on below 10 cm, and a green one when the way is clear."
  },

  /* 2 ───────────── */
  {
    id: "weather-station",
    title: "Weather station",
    goal: "Show temperature and air pressure from a BMP280 on an OLED screen.",
    minutes: 40,
    parts: [
      ["bmp280", 1, "BMP280 sensor"],
      ["oled", 1, "0.96″ OLED (SSD1306, I²C)"]
    ],
    concepts: ["i2c", "serial"],
    steps: [
      {
        id: "parts",
        title: "Add a BMP280 sensor and an OLED screen",
        text: ["Both talk over I²C, so they share the same two data wires."],
        check: hasParts([
          { type: "bmp280", what: "a BMP280 sensor" },
          { type: "oled", what: "an OLED screen" }
        ])
      },
      {
        id: "wire",
        title: "Put both on the I²C bus",
        table: [
          ["BMP280 VCC", "3.3V (this board runs on 3.3 V)"],
          ["OLED VCC", "5 V"],
          ["GND (both)", "GND"],
          ["SDA (both)", "A4"],
          ["SCL (both)", "A5"]
        ],
        text: ["Use two breadboard columns as the bus: one for SDA, one for SCL, each wired once to the board. The bare BMP280 board has no regulator, so it takes 3.3 V."],
        concepts: ["i2c"],
        check: all(
          moduleCircuit({ key: "bmp", type: "bmp280", what: "a BMP280", pins: { VCC: "3V3", GND: "GND", SCL: "SCL", SDA: "SDA" }, concept: "i2c" }),
          moduleCircuit({ key: "oled", type: "oled", what: "an OLED", pins: { GND: "GND", VCC: "power", SCL: "SCL", SDA: "SDA" }, concept: "i2c" })
        )
      },
      {
        id: "code",
        title: "Read the sensor, draw the screen",
        text: ["Adafruit_BMP280 reads the sensor (address 0x76). Adafruit_SSD1306 draws text into a buffer; display() sends it to the screen."],
        code: true,
        concepts: ["i2c"],
        check: all(codeIncludes("Adafruit_BMP280.h", "Add #include <Adafruit_BMP280.h> for the sensor."), codeIncludes("Adafruit_SSD1306.h", "Add #include <Adafruit_SSD1306.h> for the screen."), codeHas(/\.\s*display\s*\(\s*\)/, "Call display.display(); after drawing, or the screen stays blank."))
      },
      {
        id: "try",
        title: "Press Start and change the weather",
        text: ["Select the BMP280 and move its temperature or pressure slider. The screen should update."],
        run: screenFollows("oled", "bmp", { what: "the screen" })
      }
    ],
    pins: {},
    codePins: () => ({}),
    code: () => `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BMP280.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_BMP280 bmp;

void setup() {
  Serial.begin(9600);
  if (!bmp.begin(0x76)) Serial.println("BMP280 not found: check SDA, SCL and power");
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float c = bmp.readTemperature();
  float hpa = bmp.readPressure() / 100.0;   // Pa → hPa

  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 4);
  display.print(c, 1);
  display.println(" C");
  display.setCursor(0, 36);
  display.print(hpa, 0);
  display.println(" hPa");
  display.display();

  Serial.print(c, 1);
  Serial.print(" C  ");
  Serial.print(hpa, 1);
  Serial.println(" hPa");
  delay(1000);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.place("bmp280", "bmp1", 31, 24);
      b.place("oled", "oled1", 44, 27);
      i2cBus(b, [["bmp1", "3V3"], ["oled1"]]);
      return b.circuit;
    },
    challenge: "Add a trend arrow: compare the pressure with the reading from a minute ago (falling pressure often means rain)."
  },

  /* 3 ───────────── */
  {
    id: "keypad-lock",
    title: "Keypad lock",
    goal: "Type the right code on a keypad and a servo opens the latch for 3 seconds.",
    minutes: 40,
    parts: [
      ["keypad-4x4", 1, "4×4 membrane keypad"],
      ["servo", 1, "micro servo"],
      ["usb-power", 1, "5 V USB supply for the servo"]
    ],
    concepts: ["servo", "arrays"],
    steps: [
      {
        id: "parts",
        title: "Add a 4×4 keypad and a micro servo",
        text: ["The keypad has 8 wires: 4 rows and 4 columns. Pressing a key joins its row to its column."],
        check: hasParts([
          { type: "keypad-4x4", what: "a 4×4 keypad" },
          { type: "servo", what: "a micro servo" },
          { type: "usb-power", what: "a USB power (5 V) supply for the servo" }
        ])
      },
      {
        id: "wire-keypad",
        title: "Wire the keypad to D9–D2",
        table: [
          ["Rows 1–4", "D9, D8, D7, D6"],
          ["Columns 1–4", "D5, D4, D3, D2"]
        ],
        text: ["Keep D0 and D1 free: they carry the USB serial data."],
        check: keypadCircuit("keypad")
      },
      {
        id: "wire-servo",
        title: "Wire the servo: its own 5 V, signal to D10",
        table: [
          ["USB supply +5 V / GND", "top + / − rails"],
          ["Top − rail", "a GND pin on the board (grounds joined)"],
          ["Servo red / brown", "+ rail / − rail"],
          ["Servo orange", "D10"]
        ],
        text: ["As in Servo sweep, the servo gets its own 5 V supply; only the grounds are joined."],
        concepts: ["servo"],
        check: moduleCircuit({ key: "servo", type: "servo", what: "a micro servo", pins: { GND: "GND", VCC: "5V", SIG: "digital" } })
      },
      {
        id: "code",
        title: "Collect keys, compare the code, move the latch",
        text: ["The Keypad library scans the rows and columns; getKey() returns a key once per press. Store keys until #, then compare with the secret."],
        code: true,
        concepts: ["arrays", "servo"],
        check: all(codeIncludes("Keypad.h", "Add #include <Keypad.h>."), codeHas(/\bgetKey\s*\(/, "Read keys with keypad.getKey();"), codeUses("servo", "servo", { sub: "SIG" }))
      },
      {
        id: "try",
        title: "Press Start and type 1 2 3 4 #",
        text: ["Select the keypad on the bench and press the keys. The servo should swing to 90° and come back after 3 seconds."],
        run: lockOpens("servo", "keypad")
      }
    ],
    pins: { R1: "9", R2: "8", R3: "7", R4: "6", C1: "5", C2: "4", C3: "3", C4: "2", SERVO: "10" },
    codePins: (f, q) => ({ ...Object.fromEntries(Object.keys(KEYPAD_PINS).map((k) => [k, tok(q, f.keypad?.pins?.[k], KEYPAD_PINS[k].slice(1))])), SERVO: tok(q, f.servo?.pins?.SIG, "10") }),
    code: (p) => `#include <Keypad.h>
#include <Servo.h>

char keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};
byte rowPins[4] = {${p.R1}, ${p.R2}, ${p.R3}, ${p.R4}};  // rows 1–4
byte colPins[4] = {${p.C1}, ${p.C2}, ${p.C3}, ${p.C4}};  // columns 1–4
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

Servo latch;
const int SERVO_PIN = ${p.SERVO};
const char *SECRET = "1234";
char typed[8];
byte count = 0;

void setup() {
  latch.attach(SERVO_PIN);
  latch.write(0);   // locked
  Serial.begin(9600);
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '#') {
    typed[count] = 0;
    if (strcmp(typed, SECRET) == 0) {
      Serial.println("Open");
      latch.write(90);
      delay(3000);
      latch.write(0);
    } else {
      Serial.println("Wrong code");
    }
    count = 0;
  } else if (key == '*') {
    count = 0;          // start again
  } else if (count < 7) {
    typed[count++] = key;
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      const [x, y] = KEYPAD_AT[boardId] || KEYPAD_AT["arduino-uno"];
      b.place("keypad-4x4", "keypad1", x, y);
      for (const [k, pin] of Object.entries(KEYPAD_PINS)) b.wire(`keypad1.${k}`, pin, k.startsWith("R") ? "orange" : "blue");
      servoSupply(b);
      b.place("servo", "servo1", 36, 25);
      b.wire("servo1.GND", "tn32", "black");
      b.wire("servo1.VCC", "tp32", "red");
      b.wire("servo1.SIG", "D10", "yellow");
      return b.circuit;
    },
    challenge: "Lock out the keypad for 10 seconds after three wrong codes in a row."
  },

  /* 4 ───────────── */
  {
    id: "rtc-clock",
    title: "Real-time clock",
    goal: "A desk clock: a DS3231 keeps the time, a 16×2 LCD shows it.",
    minutes: 35,
    parts: [
      ["ds3231", 1, "DS3231 RTC module"],
      ["lcd", 1, "16×2 LCD with I²C backpack"]
    ],
    concepts: ["i2c"],
    steps: [
      {
        id: "parts",
        title: "Add a DS3231 clock module and an I²C LCD",
        text: ["The DS3231 counts time on its own crystal and keeps going on its coin cell when the board is off."],
        check: hasParts([
          { type: "ds3231", what: "a DS3231 clock module" },
          { type: "lcd", what: "a 16×2 I²C LCD" }
        ])
      },
      {
        id: "wire",
        title: "Put both on the I²C bus",
        table: [
          ["VCC (both)", "5 V"],
          ["GND (both)", "GND"],
          ["SDA (both)", "A4"],
          ["SCL (both)", "A5"]
        ],
        concepts: ["i2c"],
        text: ["The clock answers at 0x68 and the LCD at 0x27, so they share the bus without clashing."],
        check: all(
          moduleCircuit({ key: "rtc", type: "ds3231", what: "a DS3231", pins: { SCL: "SCL", SDA: "SDA", VCC: "power", GND: "GND" }, concept: "i2c" }),
          moduleCircuit({ key: "lcd", type: "lcd", what: "an I²C LCD", pins: { GND: "GND", VCC: "5V", SDA: "SDA", SCL: "SCL" }, concept: "i2c" })
        )
      },
      {
        id: "code",
        title: "Read the time, print it on the LCD",
        text: ["RTClib's rtc.now() returns the date and time. Print each number with two digits (09, not 9)."],
        code: true,
        concepts: ["i2c"],
        check: all(codeIncludes("RTClib.h", "Add #include <RTClib.h> for the clock."), codeIncludes("LiquidCrystal_I2C.h", "Add #include <LiquidCrystal_I2C.h> for the LCD."), codeHas(/\.\s*now\s*\(\s*\)/, "Read the time with rtc.now();"))
      },
      {
        id: "try",
        title: "Press Start and watch the seconds",
        text: ["The LCD should show the time (HH:MM:SS) with the seconds ticking."],
        run: lcdClock("lcd")
      }
    ],
    pins: {},
    codePins: () => ({}),
    code: () => `#include <Wire.h>
#include <RTClib.h>
#include <LiquidCrystal_I2C.h>

RTC_DS3231 rtc;
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  if (!rtc.begin()) {
    lcd.print("No clock found");
    while (true) {}
  }
  // A new module (or a flat coin cell) loses the time: set it from the computer's clock.
  if (rtc.lostPower()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
}

void print2(int v) {
  if (v < 10) lcd.print('0');
  lcd.print(v);
}

void loop() {
  DateTime now = rtc.now();
  lcd.setCursor(4, 0);
  print2(now.hour());
  lcd.print(':');
  print2(now.minute());
  lcd.print(':');
  print2(now.second());
  lcd.setCursor(3, 1);
  lcd.print(now.year());
  lcd.print('-');
  print2(now.month());
  lcd.print('-');
  print2(now.day());
  delay(200);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.place("ds3231", "rtc1", 31, 25);
      b.place("lcd", "lcd1", 42, 27);
      i2cBus(b, [["rtc1"], ["lcd1"]]);
      return b.circuit;
    },
    challenge: "Add an alarm: a buzzer that beeps at a time you set in the sketch."
  },

  /* 5 ───────────── */
  {
    id: "plant-watering",
    title: "Automatic plant watering",
    goal: "A soil sensor and a relay: the pump runs when the soil is dry and stops when it's wet.",
    minutes: 45,
    parts: [
      ["soil-moisture", 1, "soil moisture sensor"],
      ["relay", 1, "relay module"],
      ["dc-motor", 1, "small pump (DC motor)"],
      ["battery", 1, "battery pack for the pump"]
    ],
    concepts: ["relay", "power", "analog-in", "map"],
    steps: [
      {
        id: "parts",
        title: "Add a soil sensor, a relay module, a pump and its battery",
        text: ["The pump is a DC motor here. It runs from its own battery: a motor draws far more than a pin can give, and its noise would upset the board."],
        check: hasParts([
          { type: "soil-moisture", what: "a soil moisture sensor" },
          { type: "relay", what: "a relay module" },
          { type: "dc-motor", what: "a DC motor (the pump)" },
          { type: "battery", what: "a battery" }
        ])
      },
      {
        id: "wire-sensor",
        title: "Wire the soil sensor to A0",
        table: [
          ["Sensor VCC", "5 V"],
          ["Sensor GND", "GND"],
          ["Sensor AO", "A0"]
        ],
        concepts: ["analog-in"],
        check: moduleCircuit({ key: "soil", type: "soil-moisture", what: "a soil moisture sensor", pins: { VCC: "5V", GND: "GND", AO: "analog" } })
      },
      {
        id: "wire-relay",
        title: "Wire the relay module's coil side",
        table: [
          ["Relay VCC", "5 V"],
          ["Relay GND", "GND"],
          ["Relay IN", "D7"]
        ],
        concepts: ["relay"],
        check: moduleCircuit({ key: "relay", type: "relay", what: "a relay module", pins: { VCC: "5V", GND: "GND", IN: "digital" }, concept: "relay" })
      },
      {
        id: "wire-pump",
        title: "Switch the pump with the relay's contacts",
        table: [
          ["Battery +", "relay COM"],
          ["Relay NO", "pump, one terminal"],
          ["Pump, other terminal", "battery −"]
        ],
        text: ["NO (normally open) only connects to COM while the relay is on — so the pump only runs when the sketch says so. The contacts are isolated from the board."],
        concepts: ["relay", "power"],
        check: relayLoad({ key: "pump", relayKey: "relay" })
      },
      {
        id: "code",
        title: "Turn the reading into %, water below 30 %",
        text: ["Calibrate: the reading in dry air and in water become 0 % and 100 % with map(). Stop at 50 %, not 30 %, so the pump doesn't flick on and off at the edge."],
        code: true,
        concepts: ["map", "relay"],
        check: all(codeUses("soil", "analog", { sub: "AO" }), codeUses("relay", "output", { sub: "IN", label: "the relay's IN" }))
      },
      {
        id: "try",
        title: "Press Start, then dry and wet the soil",
        text: ["Select the soil sensor and slide the moisture under 20 %: the relay clicks on and the pump turns. Slide it over 60 %: it stops."],
        run: pumpWaters("relay", "soil", "pump")
      }
    ],
    pins: { SOIL: "A0", RELAY: "7", ON: "LOW", OFF: "HIGH" },
    codePins: (f, q) => ({ SOIL: tok(q, f.soil?.pins?.AO, "A0"), RELAY: tok(q, f.relay?.pins?.IN, "7"), ...relayLevels(q, f) }),
    code: (p) => `const int SOIL_PIN = ${p.SOIL};
const int RELAY_PIN = ${p.RELAY};
const int RELAY_ON = ${p.ON};    // this relay module switches on when IN is ${p.ON}
const int RELAY_OFF = ${p.OFF};

// Calibrate with your sensor: the reading in dry air (0 %) and in a glass of water (100 %).
const int DRY = 972;
const int WET = 358;

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SOIL_PIN);
  int percent = constrain(map(raw, DRY, WET, 0, 100), 0, 100);
  Serial.print("Soil moisture: ");
  Serial.print(percent);
  Serial.println(" %");
  if (percent < 30) {
    digitalWrite(RELAY_PIN, RELAY_ON);    // dry: water
  } else if (percent > 50) {
    digitalWrite(RELAY_PIN, RELAY_OFF);   // wet enough: stop
  }
  delay(500);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.place("soil-moisture", "soil1", 30, 25);
      b.wire("soil1.VCC", "bp30", "red");
      b.wire("soil1.GND", "bn30", "black");
      b.wire("soil1.AO", "A0", "yellow");
      b.place("relay", "relay1", 40, 25);
      b.wire("relay1.VCC", "bp40", "red");
      b.wire("relay1.GND", "bn40", "black");
      b.wire("relay1.IN", "D7", "orange");
      b.place("dc-motor", "pump1", 56, 25);
      b.place("battery", "bat1", 56, 33);
      b.wire("bat1.plus", "relay1.COM", "red");
      b.wire("relay1.NO", "pump1.1", "red");
      b.wire("pump1.2", "bat1.minus", "black");
      return b.circuit;
    },
    challenge: "Water in short bursts (5 s on, 30 s off) so the water has time to soak in before the next reading."
  },

  /* 6 ───────────── */
  {
    id: "joystick-servo",
    title: "Joystick-controlled servo",
    goal: "Steer a servo with a joystick — the start of a robot arm.",
    minutes: 25,
    parts: [
      ["joystick", 1, "joystick module"],
      ["servo", 1, "micro servo"],
      ["usb-power", 1, "5 V USB supply for the servo"]
    ],
    concepts: ["analog-in", "map", "servo"],
    steps: [
      {
        id: "parts",
        title: "Add a joystick module and a micro servo",
        text: ["The joystick is two potentiometers (X and Y) and a push-button."],
        check: hasParts([
          { type: "joystick", what: "a joystick module" },
          { type: "servo", what: "a micro servo" },
          { type: "usb-power", what: "a USB power (5 V) supply for the servo" }
        ])
      },
      {
        id: "wire",
        title: "Joystick X to A0, servo signal to D9",
        table: [
          ["Joystick +5V / GND", "5 V / GND"],
          ["Joystick VRx", "A0"],
          ["Servo red / brown", "USB supply + / − rails (− joined to the board's GND)"],
          ["Servo orange", "D9"]
        ],
        concepts: ["analog-in", "servo"],
        check: all(
          moduleCircuit({ key: "joy", type: "joystick", what: "a joystick", pins: { GND: "GND", VCC: "5V", VRX: "analog", VRY: { need: "analog", optional: true }, SW: { need: "digital", optional: true } } }),
          moduleCircuit({ key: "servo", type: "servo", what: "a micro servo", pins: { GND: "GND", VCC: "5V", SIG: "digital" } })
        )
      },
      {
        id: "code",
        title: "Map the stick's position to an angle",
        text: ["analogRead() of VRx gives 0 (left) to 1023 (right). map() turns that into 0–180° for write()."],
        code: true,
        concepts: ["map", "servo"],
        check: all(codeUses("joy", "analog", { sub: "VRX", label: "the joystick's VRx" }), codeUses("servo", "servo", { sub: "SIG" }), codeHas(/\.\s*write\s*\(/, "Move the servo with arm.write(angle);"))
      },
      {
        id: "try",
        title: "Press Start and move the stick",
        text: ["Select the joystick and drag its left-right slider. The servo should follow."],
        run: followsControl("servo", "joy", { n: 3, verb: "Move" })
      }
    ],
    pins: { X: "A0", SERVO: "9" },
    codePins: (f, q) => ({ X: tok(q, f.joy?.pins?.VRX, "A0"), SERVO: tok(q, f.servo?.pins?.SIG, "9") }),
    code: (p) => `#include <Servo.h>

Servo arm;
const int X_PIN = ${p.X};
const int SERVO_PIN = ${p.SERVO};

void setup() {
  arm.attach(SERVO_PIN);
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(X_PIN);             // 0 (left) … 1023 (right)
  int angle = map(x, 0, 1023, 0, 180);
  arm.write(angle);
  Serial.println(angle);
  delay(15);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.place("joystick", "joy1", 30, 25);
      b.wire("joy1.GND", "bn30", "black");
      b.wire("joy1.VCC", "bp30", "red");
      b.wire("joy1.VRX", "A0", "yellow");
      servoSupply(b);
      b.place("servo", "servo1", 42, 25);
      b.wire("servo1.GND", "tn38", "black");
      b.wire("servo1.VCC", "tp38", "red");
      b.wire("servo1.SIG", "D9", "orange");
      return b.circuit;
    },
    challenge: "Use the Y axis for a second servo and the stick's button to return both to 90°."
  }
].map((p, i) => ({ ...p, track: "intermediate", n: i + 1, boards: AVR }));

