/**
 * Concept cards: short explanations that open from a guided step, a hint, or a wiring warning.
 * Plain words first, then the number or the line of code that matters. No card claims more than
 * the Lab can show: estimates are estimates.
 */

export const CONCEPTS = {
  "ohms-law": {
    title: "Ohm's law",
    summary: "Voltage, current and resistance are tied together.",
    body: [
      "Voltage (V, volts) is the push. Current (I, amps) is how much flows. Resistance (R, ohms) is how hard the path is.",
      "Double the voltage across a resistor and twice the current flows. Double the resistance and half the current flows."
    ],
    formula: "V = I × R   ·   I = V ÷ R   ·   R = V ÷ I",
    example: "5 V across 1 kΩ: I = 5 ÷ 1000 = 0.005 A = 5 mA.",
    related: ["led-resistor", "power"]
  },
  led: {
    title: "LEDs have a direction",
    summary: "Current only flows from the long leg (anode, +) to the short leg (cathode, −).",
    body: [
      "An LED is a diode that glows. Fitted backwards, nothing flows and it stays dark (it isn't damaged at 5 V).",
      "The long leg is the anode (+), towards the pin. The short leg — next to the flat edge of the rim — is the cathode (−), towards GND.",
      "An LED drops about 2 V (red, yellow) to 3 V (blue, white) and is happy at 5–20 mA."
    ],
    related: ["led-resistor", "breadboard"]
  },
  "led-resistor": {
    title: "Why an LED needs a resistor",
    summary: "The resistor sets the current; without it the LED and the pin are overloaded.",
    body: [
      "An LED barely limits its own current. Straight on a 5 V pin it would try to draw far more than the 20 mA a pin should give.",
      "A resistor in series takes up the rest of the voltage and so sets the current. It can go on either side of the LED."
    ],
    formula: "R = (supply − LED voltage) ÷ current",
    example: "(5 V − 2 V) ÷ 0.015 A = 200 Ω → use 220 Ω (red-red-brown). 1 kΩ is dimmer but fine.",
    related: ["ohms-law", "led", "power"]
  },
  breadboard: {
    title: "How a breadboard connects",
    summary: "Each numbered column of 5 holes is one connection; the long rails carry 5 V and GND.",
    body: [
      "In the middle area, the 5 holes a–e of one column are joined, and f–j of that column are joined. The gap in the middle separates them.",
      "The long rails along the top and bottom are joined along their length: the red line is for + (5 V), the blue line for − (GND). Wire the board's 5V and GND to them once.",
      "Two legs of one part must sit in different columns, or they are shorted together."
    ],
    related: ["circuit-loop"]
  },
  "circuit-loop": {
    title: "A circuit is a loop",
    summary: "Current needs a path out of the supply, through the parts, and back to GND.",
    body: [
      "If any wire in the loop is missing, nothing flows — the LED stays dark even if the code is right.",
      "Trace it with your finger: pin → resistor → LED → GND → back to the board."
    ],
    related: ["breadboard", "led"]
  },
  "digital-out": {
    title: "Digital outputs",
    summary: "pinMode(pin, OUTPUT) once, then digitalWrite(pin, HIGH or LOW).",
    body: [
      "HIGH puts about 5 V on the pin (on the Uno and Nano), LOW puts 0 V. That switches an LED or a buzzer on and off.",
      "A pin can give about 20 mA safely (40 mA is the absolute limit). Motors and relays need a transistor or a module in between."
    ],
    example: "pinMode(13, OUTPUT);\ndigitalWrite(13, HIGH);\ndelay(500);\ndigitalWrite(13, LOW);",
    related: ["led-resistor", "transistor-switch"]
  },
  "digital-in": {
    title: "Digital inputs",
    summary: "digitalRead(pin) gives HIGH (above about 3 V) or LOW (below about 1.5 V).",
    body: [
      "An input pin only looks at the voltage; it takes almost no current.",
      "Something must always hold it HIGH or LOW. A pin connected to nothing 'floats' and reads random values — see pull-up resistors."
    ],
    example: "if (digitalRead(2) == LOW) { /* pressed */ }",
    related: ["pull-up"]
  },
  "pull-up": {
    title: "Pull-up and pull-down resistors",
    summary: "A resistor gently holds an input HIGH (or LOW) so it never floats.",
    body: [
      "A button only connects when pressed. When released, the pin would be connected to nothing and read noise.",
      "With INPUT_PULLUP the chip connects its own resistor (about 35 kΩ) from the pin to 5 V. Wire the button from the pin to GND: released reads HIGH, pressed reads LOW.",
      "The other way: button from the pin to 5 V, plus a 10 kΩ resistor from the pin to GND (pull-down): pressed reads HIGH."
    ],
    example: "pinMode(2, INPUT_PULLUP);\nbool pressed = digitalRead(2) == LOW;",
    related: ["digital-in", "button"]
  },
  button: {
    title: "The 4-leg push-button",
    summary: "Legs on the same side are always joined; pressing joins the two sides.",
    body: [
      "A tactile button has 4 legs in two pairs. Each pair (1a–1b, 2a–2b) is joined inside the button.",
      "Pressing connects pair 1 to pair 2. So wire the pin to one side and GND to the other side — not both to the same pair.",
      "Pushed across the middle gap of the breadboard, each leg gets its own column."
    ],
    related: ["pull-up", "breadboard"]
  },
  debounce: {
    title: "Bouncing buttons",
    summary: "Contacts rattle for a few milliseconds, so one press can read as several.",
    body: ["Wait a little after a change (delay(30)), or only accept a change that lasts — otherwise a counter can jump by 2 or 3 per press."],
    related: ["button", "millis"]
  },
  pwm: {
    title: "PWM: fading with on/off",
    summary: "analogWrite(pin, 0–255) switches the pin on and off very fast; the LED looks dimmer.",
    body: [
      "PWM (pulse-width modulation) keeps the pin at 5 V for part of each cycle. 255 is always on, 127 is on half the time, 0 is off.",
      "Only pins marked ~ can do it: D3, D5, D6, D9, D10 and D11 on the Uno and Nano.",
      "WireLab measures the pulses the emulated chip makes and shows the average brightness."
    ],
    example: "for (int v = 0; v <= 255; v++) {\n  analogWrite(9, v);\n  delay(5);\n}",
    related: ["digital-out"]
  },
  "analog-in": {
    title: "Analog inputs",
    summary: "analogRead(A0) turns 0–5 V into a number from 0 to 1023.",
    body: [
      "Pins A0–A5 have an analog-to-digital converter. 0 V reads 0, 5 V reads 1023, 2.5 V reads about 512.",
      "To get volts back: volts = reading × 5.0 ÷ 1023."
    ],
    formula: "reading = volts ÷ 5 V × 1023",
    example: "int raw = analogRead(A0);\nfloat volts = raw * 5.0 / 1023.0;",
    related: ["divider", "map"]
  },
  divider: {
    title: "Voltage dividers",
    summary: "Two resistors in series split the voltage; the middle point is what you read.",
    body: [
      "Between 5 V and GND, two resistors share the voltage in proportion to their size. The middle sits at 5 V × R_bottom ÷ (R_top + R_bottom).",
      "A sensor that changes resistance (an LDR, a thermistor) replaces one of them, so the middle voltage changes with light or heat — and analogRead() can see it.",
      "A potentiometer is a divider in one part: its wiper is the middle point."
    ],
    formula: "V_out = V_in × R2 ÷ (R1 + R2)",
    example: "LDR on top, 10 kΩ below: in bright light the LDR is small, so A0 reads high.",
    related: ["analog-in", "ohms-law"]
  },
  map: {
    title: "Scaling numbers with map()",
    summary: "map(value, fromLow, fromHigh, toLow, toHigh) turns one range into another.",
    body: ["analogRead() gives 0–1023 but analogWrite() wants 0–255 and a servo wants 0–180°. map() does the arithmetic (with whole numbers)."],
    example: "int level = map(analogRead(A0), 0, 1023, 0, 255);",
    related: ["analog-in", "pwm"]
  },
  serial: {
    title: "The Serial Monitor",
    summary: "Serial.println() sends text from the board to your screen.",
    body: [
      "Start it once with Serial.begin(9600); — the number (baud rate) must match the Serial Monitor.",
      "Printing values is the easiest way to see what your sketch thinks is happening. The Serial Plotter draws numbers as a graph.",
      "D0 and D1 carry the serial data, so keep other parts off those pins."
    ],
    example: "Serial.begin(9600);\nSerial.print(\"Light: \");\nSerial.println(analogRead(A0));",
    related: []
  },
  tone: {
    title: "Making sounds with tone()",
    summary: "tone(pin, frequency, duration) makes a square wave a passive buzzer can play.",
    body: [
      "A passive buzzer is a small speaker: it plays whatever frequency you send. Middle C is 262 Hz, A is 440 Hz.",
      "An active buzzer has its own oscillator: give it HIGH and it beeps at one fixed pitch.",
      "tone() uses one of the chip's timers, which turns off PWM on D3 and D11 on the Uno while a tone plays."
    ],
    example: "tone(8, 440, 200);  // A for 200 ms\ndelay(250);",
    related: ["digital-out"]
  },
  servo: {
    title: "Servo motors",
    summary: "A servo turns its horn to the angle its pulses ask for: 1 ms ≈ 0°, 2 ms ≈ 180°.",
    body: [
      "The Servo library sends a pulse every 20 ms; its width sets the angle. write(90) points the horn to the middle.",
      "Brown wire to GND, red to 5 V, orange to any digital pin.",
      "A small SG90 can run from the board's 5 V for a demo; bigger servos (MG996R) need their own 5 V supply with the grounds joined."
    ],
    example: "#include <Servo.h>\nServo s;\ns.attach(9);\ns.write(90);",
    related: ["power"]
  },
  millis: {
    title: "Timing without delay()",
    summary: "millis() is the time since start; compare it instead of stopping the sketch.",
    body: [
      "delay(1000) freezes the sketch: buttons aren't read while it waits.",
      "Save when something last happened and check how long ago that was. The sketch keeps looping and can do other things."
    ],
    example: "if (millis() - last >= 500) {\n  last = millis();\n  // every half second\n}",
    related: []
  },
  i2c: {
    title: "I²C: two wires, many modules",
    summary: "SDA (data) and SCL (clock) are shared; each module has its own address.",
    body: [
      "On the Uno and Nano, SDA is A4 and SCL is A5. Every I²C module connects to the same two pins, plus 5 V (or 3.3 V) and GND.",
      "Each module answers to an address (an OLED is usually 0x3C, an LCD backpack 0x27). Two modules with the same address clash.",
      "Libraries (Wire, Adafruit SSD1306, LiquidCrystal_I2C, RTClib…) do the talking."
    ],
    related: ["power"]
  },
  power: {
    title: "Power budget",
    summary: "Add up what every part draws; the board's 5 V pin isn't a power station.",
    body: [
      "Over USB, the whole board gets about 500 mA. One pin should give at most 20 mA; all pins together about 200 mA.",
      "Motors, pumps, big servos and LED strips draw hundreds of mA and make noise: give them their own supply (a battery or adapter) and join the grounds when a pin controls them."
    ],
    related: ["transistor-switch", "relay"]
  },
  "transistor-switch": {
    title: "Switching big loads",
    summary: "A pin can't power a motor; it switches a transistor, a driver or a relay that does.",
    body: [
      "A transistor (or a MOSFET) acts like a switch the pin controls with a few mA, while the load's current flows from its own supply.",
      "Motors need a diode across them (or a driver board) to catch the voltage spike when they switch off."
    ],
    related: ["relay", "power"]
  },
  relay: {
    title: "Relays",
    summary: "A relay is a switch moved by a magnet: the pin controls it, its contacts carry the load.",
    body: [
      "The module's IN pin switches the coil. Many modules are active-LOW: IN LOW turns the relay on.",
      "COM is the common contact; NO (normally open) connects to COM only while the relay is on; NC is connected while it's off.",
      "The contacts are isolated from the board, so they can switch a separate battery or supply. Mains voltage is dangerous — leave it to qualified people."
    ],
    related: ["power", "transistor-switch"]
  },
  short: {
    title: "Short circuits",
    summary: "A path from 5 V straight to GND with nothing in between.",
    body: [
      "With no resistance, the current is only limited by the supply. It can damage the board, the USB port or a battery, and make parts very hot.",
      "Common causes: both legs of a part in the same breadboard column, a wire from 5 V to the − rail, or a pin set HIGH wired straight to GND."
    ],
    related: ["breadboard", "ohms-law"]
  },
  "logic-levels": {
    title: "Logic levels",
    summary: "5 V boards and 3.3 V parts don't always mix.",
    body: [
      "The Uno and Nano use 5 V signals; the ESP32 uses 3.3 V and its pins are damaged above about 3.6 V.",
      "A voltage between the LOW and HIGH thresholds can read as either. Use a divider or a level shifter between 5 V outputs and 3.3 V inputs."
    ],
    related: ["divider"]
  },
  random: {
    title: "Random numbers",
    summary: "random(min, max) picks a whole number from min up to max − 1.",
    body: ["random(1, 7) gives 1 to 6 — the upper number is never picked. Call randomSeed(analogRead(A5)); in setup() so each run starts differently."],
    example: "int roll = random(1, 7);",
    related: []
  },
  arrays: {
    title: "Arrays",
    summary: "A list of values under one name: pins[0], pins[1], …",
    body: ["An array keeps pin numbers or patterns in one place, and a for loop can go through them instead of repeating the same line."],
    example: "const int pins[] = {2, 3, 4};\nfor (int i = 0; i < 3; i++) pinMode(pins[i], OUTPUT);",
    related: []
  }
};

/** Wiring / estimate / code-check issue codes → the card that explains them. */
export const ISSUE_CONCEPTS = {
  "led-no-resistor": "led-resistor",
  "led-current": "led-resistor",
  "led-dim": "led-resistor",
  "led-dark": "circuit-loop",
  "led-reversed": "led",
  "led-shorted": "breadboard",
  "sim-led-over": "led-resistor",
  "sim-led-burn": "led-resistor",
  "sim-led-reverse": "led",
  "sim-pin-current": "led-resistor",
  "floating-input": "pull-up",
  "sim-floating": "pull-up",
  "button-pullup": "pull-up",
  "button-open": "button",
  "code-needs-pullup": "pull-up",
  "sim-onewire-pullup": "pull-up",
  "sim-undefined": "logic-levels",
  "short-circuit": "short",
  "sim-short": "short",
  "gpio-to-ground": "short",
  "gpio-to-supply": "short",
  "ground-on-supply": "short",
  "ldr-divider": "divider",
  "not-analog": "analog-in",
  "code-no-adc": "analog-in",
  "code-no-pwm": "pwm",
  "code-no-pinmode": "digital-out",
  "code-mode-input": "digital-out",
  "code-mode-output": "digital-in",
  "code-serial-pin": "serial",
  "serial-pin": "serial",
  "motor-on-gpio": "transistor-switch",
  "motor-diode": "transistor-switch",
  "relay-load": "relay",
  "sim-servo-board-power": "power",
  "supply-current": "power",
  "unpowered": "circuit-loop",
  "ground-missing": "circuit-loop",
  "over-voltage": "logic-levels",
  "input-over-voltage": "logic-levels",
  "sim-module-overvoltage": "logic-levels",
  "sim-pin-overvoltage": "logic-levels",
  "hole-under-board": "breadboard"
};

export function conceptFor(issueCode) {
  return ISSUE_CONCEPTS[issueCode] || null;
}
