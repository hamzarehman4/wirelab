/**
 * Beginner track: 12 guided projects, each built from parts on the breadboard.
 *
 * A project:
 *   id, track, n, title, goal, minutes, parts (shopping list), concepts
 *   start(boardId)       → starting circuit (default: board + breadboard)
 *   steps[]              → { id, title, text[], table?, check(q, f) } or { …, run(log, f, q) }
 *                          A step with `code: true` offers the project's sketch (reviewed in a diff first).
 *   code(p)              → the sketch, for the pins in p (tokens from codePins)
 *   codePins(f, q)       → pins from what the student wired (falls back to `pins`)
 *   pins                 → the pins the reference solution uses
 *   solution(boardId)    → the reference circuit (tests; never shown as "the answer")
 *   challenge            → what to try next
 */
import {
  all,
  buttonCircuit,
  buzzerCircuit,
  codeHas,
  codeSerial,
  codeUses,
  fail,
  hasParts,
  ldrDivider,
  ledCircuit,
  moduleCircuit,
  pass,
  potCircuit,
  sevenSegCircuit
} from "../checks.js";
import { buttonOnBreadboard, bench, ledOnBreadboard, servoSupply } from "../build.js";
import {
  buzzerPlays,
  diceRolls,
  ledBlinks,
  ledFades,
  ledFollowsButton,
  ledsTakeTurns,
  followsControl,
  nightLight,
  serialMatchesControl,
  serialPrints,
  servoSweeps,
  showsDigits
} from "../watch.js";

const AVR = ["arduino-uno", "arduino-nano"];
const tok = (q, pin, fallback) => (pin ? q.token(pin) : fallback);

/** INPUT_PULLUP / LOW, or INPUT / HIGH for a button wired with a pull-down. */
const buttonMode = (f) => (f.button?.mode === "pulldown" ? { MODE: "INPUT", PRESSED: "HIGH" } : { MODE: "INPUT_PULLUP", PRESSED: "LOW" });
const buttonCode = (key = "button") => (q, f) => codeUses(key, f[key]?.mode === "pulldown" ? "input" : "pullup")(q, f);

/** Every pin in f[key].pins appears in one { … } list in the sketch (an array of pins). */
function codeArrayHas(key, what) {
  return (q, f) => {
    if (!f[key]) return fail("Finish the wiring steps above first.");
    const tokens = Object.values(f[key].pins).map((p) => q.token(p));
    const lists = [...q.code.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1].split(",").map((s) => s.trim()));
    if (lists.some((l) => tokens.every((t) => l.includes(t)))) return pass();
    return fail(`Put the ${what} pins in an array, in segment order a–g: {${tokens.join(", ")}}.`, { concept: "arrays" });
  };
}

const SEG_ORDER = ["a", "b", "c", "d", "e", "f", "g"];
const SEG_TABLE = `// For each digit 0–9, which segments light (bit 0 = a … bit 6 = g).
const byte DIGITS[10] = {
  0b0111111,  // 0
  0b0000110,  // 1
  0b1011011,  // 2
  0b1001111,  // 3
  0b1100110,  // 4
  0b1101101,  // 5
  0b1111101,  // 6
  0b0000111,  // 7
  0b1111111,  // 8
  0b1101111   // 9
};

void show(int digit) {
  for (int s = 0; s < 7; s++) {
    digitalWrite(SEG[s], bitRead(DIGITS[digit], s) ? HIGH : LOW);
  }
}`;

/** The counter's display wiring, reused by the dice. Segments a–g → D2–D8. */
function sevenSegBench(boardId) {
  const b = bench(boardId);
  b.rails();
  b.put("seven-segment", "seg1", "g", "e20");
  // Top row: g (20), f (21), COM (22), a (23), b (24). Resistors lead away from the display.
  b.put("resistor", "r1", "1", "a20", { resistance: 220 }, 180); // g → col 16
  b.put("resistor", "r2", "1", "b21", { resistance: 220 }, 180); // f → col 17
  b.put("resistor", "r3", "1", "c23", { resistance: 220 }, 180); // a → col 19
  b.put("resistor", "r4", "1", "d24", { resistance: 220 }); // b → col 28
  // Bottom row: e (20), d (21), COM (22), c (23), dp (24).
  b.put("resistor", "r5", "1", "j20", { resistance: 220 }, 180); // e → col 16
  b.put("resistor", "r6", "1", "h21", { resistance: 220 }, 180); // d → col 17
  b.put("resistor", "r7", "1", "j23", { resistance: 220 }); // c → col 27
  b.wire("D2", "a19", "orange");
  b.wire("D3", "a28", "orange");
  b.wire("D4", "f27", "orange");
  b.wire("D5", "f17", "orange");
  b.wire("D6", "f16", "orange");
  b.wire("D7", "a17", "orange");
  b.wire("D8", "a16", "orange");
  b.wire("a22", "tn18", "black");
  return b;
}

export const BEGINNER = [
  /* 1 ───────────── */
  {
    id: "blink",
    title: "Blink an LED",
    goal: "Make an LED flash on and off every half second — the “hello world” of electronics.",
    minutes: 15,
    parts: [
      ["led", 1, "LED (any colour)"],
      ["resistor", 1, "220 Ω resistor (red-red-brown)"]
    ],
    concepts: ["led", "led-resistor", "breadboard", "digital-out"],
    steps: [
      {
        id: "parts",
        title: "Put an LED and a 220 Ω resistor on the breadboard",
        text: ["Drag an LED and a resistor from the library onto the breadboard. The LED's two legs must sit in different columns.", "A new resistor is 220 Ω already — that's the right value for an LED on 5 V."],
        check: hasParts([
          { type: "led", what: "an LED" },
          { type: "resistor", what: "a 220 Ω resistor" }
        ])
      },
      {
        id: "wire",
        title: "Wire the LED to D13 and GND",
        text: ["Current flows from the pin, through the resistor and the LED, back to GND. Every part of that loop has to be connected."],
        table: [
          ["D13", "one end of the resistor"],
          ["Other end of the resistor", "LED long leg (anode, +)"],
          ["LED short leg (cathode, −)", "− rail (blue line)"],
          ["− rail", "a GND pin on the board"]
        ],
        concepts: ["led", "led-resistor", "breadboard"],
        check: ledCircuit({ key: "led" })
      },
      {
        id: "code",
        title: "Write the blink sketch",
        text: ["setup() runs once: make the LED's pin an output. loop() runs forever: switch the pin HIGH, wait, switch it LOW, wait."],
        code: true,
        concepts: ["digital-out"],
        check: codeUses("led", "output")
      },
      {
        id: "try",
        title: "Press Start and watch it blink",
        text: ["Start compiles your sketch and runs it on a virtual board. The LED on the bench should flash."],
        run: ledBlinks("led", 4)
      }
    ],
    pins: { LED: "13" },
    codePins: (f, q) => ({ LED: tok(q, f.led?.pin, "13") }),
    code: (p) => `const int LED_PIN = ${p.LED};

void setup() {
  pinMode(LED_PIN, OUTPUT);     // the pin drives the LED
}

void loop() {
  digitalWrite(LED_PIN, HIGH);  // on
  delay(500);                   // wait half a second
  digitalWrite(LED_PIN, LOW);   // off
  delay(500);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ bottom: false });
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
      return b.circuit;
    },
    challenge: "Blink SOS in Morse code: three short flashes, three long, three short."
  },

  /* 2 ───────────── */
  {
    id: "traffic-light",
    title: "Traffic light",
    goal: "Red, green, then yellow — three LEDs taking turns like a real traffic light.",
    minutes: 25,
    parts: [
      ["led", 3, "LEDs: red, yellow, green"],
      ["resistor", 3, "220 Ω resistors"]
    ],
    concepts: ["led-resistor", "digital-out"],
    steps: [
      {
        id: "parts",
        title: "Put a red, a yellow and a green LED on the breadboard, each with a 220 Ω resistor",
        text: ["Add three LEDs and set each one's colour in the Inspector. Space them out so each LED and its resistor have their own columns."],
        check: hasParts([
          { type: "led", what: "a red LED", where: (c) => c.properties?.color === "red" },
          { type: "led", what: "a yellow LED", where: (c) => c.properties?.color === "yellow" },
          { type: "led", what: "a green LED", where: (c) => c.properties?.color === "green" },
          { type: "resistor", n: 3, what: "220 Ω resistors" }
        ])
      },
      {
        id: "wire",
        title: "Wire each LED to its own pin",
        text: ["Each LED is the same little circuit as in Blink: pin → resistor → long leg, short leg → GND. The three short legs can share the − rail."],
        table: [
          ["D12", "resistor → red LED"],
          ["D11", "resistor → yellow LED"],
          ["D10", "resistor → green LED"],
          ["All short legs", "− rail → GND"]
        ],
        concepts: ["led-resistor", "breadboard"],
        check: all(ledCircuit({ key: "red", color: "red", label: "a red LED" }), ledCircuit({ key: "yellow", color: "yellow", label: "a yellow LED" }), ledCircuit({ key: "green", color: "green", label: "a green LED" }))
      },
      {
        id: "code",
        title: "Write the light sequence",
        text: ["A small function light(pin, ms) switches all three off, turns one on and waits. loop() calls it for red, green and yellow."],
        code: true,
        check: all(codeUses("red", "output"), codeUses("yellow", "output"), codeUses("green", "output"))
      },
      {
        id: "try",
        title: "Press Start and watch the sequence",
        text: ["Each light should come on by itself, in turn."],
        run: ledsTakeTurns(["red", "yellow", "green"])
      }
    ],
    pins: { RED: "12", YELLOW: "11", GREEN: "10" },
    codePins: (f, q) => ({ RED: tok(q, f.red?.pin, "12"), YELLOW: tok(q, f.yellow?.pin, "11"), GREEN: tok(q, f.green?.pin, "10") }),
    code: (p) => `const int RED = ${p.RED};
const int YELLOW = ${p.YELLOW};
const int GREEN = ${p.GREEN};

// All lights off, one on, then wait.
void light(int pin, int ms) {
  digitalWrite(RED, LOW);
  digitalWrite(YELLOW, LOW);
  digitalWrite(GREEN, LOW);
  digitalWrite(pin, HIGH);
  delay(ms);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void loop() {
  light(RED, 3000);
  light(GREEN, 3000);
  light(YELLOW, 1000);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ bottom: false });
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 8, pin: "D12", color: "red", rail: 2 });
      ledOnBreadboard(b, { id: "led2", rid: "r2", col: 16, pin: "D11", color: "yellow", rail: 9 });
      ledOnBreadboard(b, { id: "led3", rid: "r3", col: 24, pin: "D10", color: "green", rail: 16 });
      return b.circuit;
    },
    challenge: "Add a pedestrian button: when pressed, the light finishes its cycle and stays red for 5 seconds."
  },

  /* 3 ───────────── */
  {
    id: "button-led",
    title: "Button and LED",
    goal: "The LED is on while you hold the button down — your first input.",
    minutes: 20,
    parts: [
      ["led", 1, "LED"],
      ["resistor", 1, "220 Ω resistor"],
      ["push-button", 1, "push-button"]
    ],
    concepts: ["button", "pull-up", "digital-in"],
    steps: [
      {
        id: "parts",
        title: "Add an LED with its resistor, and a push-button across the middle gap",
        text: ["The button's legs come in pairs that are always joined. Pushed across the gap, each pair ends up in its own column."],
        check: hasParts([
          { type: "led", what: "an LED" },
          { type: "resistor", what: "a 220 Ω resistor" },
          { type: "push-button", what: "a push-button" }
        ])
      },
      {
        id: "wire-led",
        title: "Wire the LED to D13",
        text: ["The same circuit as Blink: D13 → resistor → long leg, short leg → GND."],
        check: ledCircuit({ key: "led" })
      },
      {
        id: "wire-button",
        title: "Wire the button between D2 and GND",
        text: ["One side of the button to D2, the other side to GND. The sketch will turn on the pin's built-in pull-up resistor, so D2 reads HIGH until the button pulls it LOW."],
        table: [
          ["D2", "button, side 1"],
          ["Button, side 2", "− rail (GND)"]
        ],
        concepts: ["button", "pull-up"],
        check: buttonCircuit({ key: "button" })
      },
      {
        id: "code",
        title: "Read the button and switch the LED",
        text: ["pinMode(…, INPUT_PULLUP) turns on the pull-up. In loop(), digitalRead() is LOW while the button is pressed."],
        code: true,
        concepts: ["pull-up", "digital-in"],
        check: all(codeUses("led", "output"), buttonCode())
      },
      {
        id: "try",
        title: "Press Start, then hold the button",
        text: ["While it runs, press and hold the button on the bench. The LED should be on only while you hold it."],
        run: ledFollowsButton("led", "button")
      }
    ],
    pins: { LED: "13", BUTTON: "2", MODE: "INPUT_PULLUP", PRESSED: "LOW" },
    codePins: (f, q) => ({ LED: tok(q, f.led?.pin, "13"), BUTTON: tok(q, f.button?.pin, "2"), ...buttonMode(f) }),
    code: (p) => `const int LED_PIN = ${p.LED};
const int BUTTON_PIN = ${p.BUTTON};

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, ${p.MODE});  ${p.MODE === "INPUT_PULLUP" ? "// reads HIGH, and LOW while pressed" : "// the 10 kΩ pull-down keeps it LOW until pressed"}
}

void loop() {
  if (digitalRead(BUTTON_PIN) == ${p.PRESSED}) {  // pressed
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails();
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
      buttonOnBreadboard(b, { id: "btn1", col: 30, pin: "D2", rail: 24 });
      return b.circuit;
    },
    challenge: "Make each press toggle the LED (press once: on, press again: off). Remember the last reading to spot the moment it changes."
  },

  /* 4 ───────────── */
  {
    id: "fade",
    title: "Fade an LED",
    goal: "Make an LED breathe: slowly brighter, then slowly dimmer, using PWM.",
    minutes: 15,
    parts: [
      ["led", 1, "LED"],
      ["resistor", 1, "220 Ω resistor"]
    ],
    concepts: ["pwm"],
    steps: [
      {
        id: "parts",
        title: "Put an LED and a 220 Ω resistor on the breadboard",
        text: ["The same two parts as Blink."],
        check: hasParts([
          { type: "led", what: "an LED" },
          { type: "resistor", what: "a 220 Ω resistor" }
        ])
      },
      {
        id: "wire",
        title: "Wire the LED to D9, a PWM pin",
        text: ["Only pins marked ~ can fade. D9 is one of them (D3, D5, D6, D10 and D11 are the others)."],
        concepts: ["pwm"],
        check: ledCircuit({ key: "led", pwm: true })
      },
      {
        id: "code",
        title: "Fade with analogWrite()",
        text: ["analogWrite(pin, level) sets the brightness: 0 is off, 255 is full. Two for loops step it up and back down."],
        code: true,
        concepts: ["pwm"],
        check: codeUses("led", "pwm")
      },
      {
        id: "try",
        title: "Press Start and watch it breathe",
        text: ["The LED should glow brighter and dimmer, smoothly."],
        run: ledFades("led", 5)
      }
    ],
    pins: { LED: "9" },
    codePins: (f, q) => ({ LED: tok(q, f.led?.pin, "9") }),
    code: (p) => `const int LED_PIN = ${p.LED};  // a PWM pin (~)

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level += 5) {   // brighter
    analogWrite(LED_PIN, level);
    delay(20);
  }
  for (int level = 255; level >= 0; level -= 5) {   // dimmer
    analogWrite(LED_PIN, level);
    delay(20);
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ bottom: false });
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D9" });
      return b.circuit;
    },
    challenge: "Make two LEDs fade in opposite directions: one gets brighter while the other gets dimmer."
  },

  /* 5 ───────────── */
  {
    id: "dimmer",
    title: "Potentiometer dimmer",
    goal: "Turn a knob to set the LED's brightness — reading an analog input.",
    minutes: 25,
    parts: [
      ["led", 1, "LED"],
      ["resistor", 1, "220 Ω resistor"],
      ["potentiometer", 1, "10 kΩ potentiometer"]
    ],
    concepts: ["analog-in", "divider", "map", "pwm"],
    steps: [
      {
        id: "parts",
        title: "Add an LED with its resistor, and a potentiometer",
        text: ["A potentiometer (pot) is a resistor with a slider: its middle leg (the wiper) moves between the two ends."],
        check: hasParts([
          { type: "led", what: "an LED" },
          { type: "resistor", what: "a 220 Ω resistor" },
          { type: "potentiometer", what: "a potentiometer" }
        ])
      },
      {
        id: "wire-led",
        title: "Wire the LED to D9 (PWM)",
        check: ledCircuit({ key: "led", pwm: true }),
        text: ["Pin → resistor → long leg, short leg → GND, on a ~ pin so it can dim."]
      },
      {
        id: "wire-pot",
        title: "Wire the potentiometer: ends to 5 V and GND, middle to A0",
        text: ["The pot divides 5 V: its wiper gives 0 V at one end, 5 V at the other, and anything between."],
        table: [
          ["Pot outer leg", "5 V (+ rail)"],
          ["Pot other outer leg", "GND (− rail)"],
          ["Pot middle leg (wiper)", "A0"]
        ],
        concepts: ["divider", "analog-in"],
        check: potCircuit({ key: "pot" })
      },
      {
        id: "code",
        title: "Read the knob, set the brightness",
        text: ["analogRead() gives 0–1023; analogWrite() wants 0–255. map() converts one range to the other."],
        code: true,
        concepts: ["map", "analog-in"],
        check: all(codeUses("pot", "analog"), codeUses("led", "pwm"))
      },
      {
        id: "try",
        title: "Press Start and turn the knob",
        text: ["Select the potentiometer on the bench and drag its slider. The LED should follow."],
        run: followsControl("led", "pot", { n: 3, verb: "Turn" })
      }
    ],
    pins: { LED: "9", POT: "A0" },
    codePins: (f, q) => ({ LED: tok(q, f.led?.pin, "9"), POT: tok(q, f.pot?.pin, "A0") }),
    code: (p) => `const int POT_PIN = ${p.POT};
const int LED_PIN = ${p.LED};   // a PWM pin (~)

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(POT_PIN);          // 0–1023
  int level = map(raw, 0, 1023, 0, 255);  // 0–255
  analogWrite(LED_PIN, level);
  Serial.println(raw);
  delay(20);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails();
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D9" });
      b.put("potentiometer", "pot1", "1", "h40");
      b.wire("j40", "bn32", "black");
      b.wire("j42", "bp34", "red");
      b.wire("A0", "f41", "yellow");
      return b.circuit;
    },
    challenge: "Show the knob's position on three LEDs, like a bar graph."
  },

  /* 6 ───────────── */
  {
    id: "melody",
    title: "Buzzer melody",
    goal: "Play a scale on a passive buzzer with tone().",
    minutes: 15,
    parts: [["buzzer", 1, "passive buzzer"]],
    concepts: ["tone", "arrays"],
    steps: [
      {
        id: "parts",
        title: "Add a buzzer and set it to Passive",
        text: ["Select the buzzer and choose Type → Passive in the Inspector. A passive buzzer plays any note you send it."],
        check: hasParts([{ type: "buzzer", what: "a buzzer" }])
      },
      {
        id: "wire",
        title: "Wire the buzzer between D8 and GND",
        table: [
          ["D8", "buzzer + (long leg)"],
          ["Buzzer −", "GND (− rail)"]
        ],
        text: ["A buzzer draws little current, so it doesn't need a resistor here."],
        concepts: ["tone"],
        check: buzzerCircuit({ key: "buzzer", passive: true })
      },
      {
        id: "code",
        title: "Play the notes of a scale",
        text: ["The notes' frequencies go in an array. A for loop plays each with tone(pin, frequency, duration)."],
        code: true,
        concepts: ["tone", "arrays"],
        check: codeUses("buzzer", "tone")
      },
      {
        id: "try",
        title: "Press Start and listen",
        text: ["The Run panel shows each note's frequency as the buzzer plays it."],
        run: buzzerPlays("buzzer", 4)
      }
    ],
    pins: { BUZZER: "8" },
    codePins: (f, q) => ({ BUZZER: tok(q, f.buzzer?.pin, "8") }),
    code: (p) => `const int BUZZER_PIN = ${p.BUZZER};

// C major scale, in Hz.
const int notes[] = {262, 294, 330, 349, 392, 440, 494, 523};
const int noteCount = 8;

void setup() {
}

void loop() {
  for (int i = 0; i < noteCount; i++) {
    tone(BUZZER_PIN, notes[i], 250);  // play for 250 ms
    delay(300);                       // a short gap between notes
  }
  delay(1000);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.put("buzzer", "bz1", "plus", "h20", { kind: "passive" });
      b.wire("D8", "f20", "yellow");
      b.wire("j23", "bn18", "black");
      return b.circuit;
    },
    challenge: "Play a tune you know: put its notes and their lengths in two arrays."
  },

  /* 7 ───────────── */
  {
    id: "night-light",
    title: "Night light",
    goal: "An LED that switches on by itself when it gets dark.",
    minutes: 25,
    parts: [
      ["ldr", 1, "light sensor (LDR)"],
      ["resistor", 2, "resistors: 10 kΩ and 220 Ω"],
      ["led", 1, "LED"]
    ],
    concepts: ["divider", "analog-in", "serial"],
    steps: [
      {
        id: "parts",
        title: "Add an LDR, a 10 kΩ resistor, an LED and a 220 Ω resistor",
        text: ["An LDR's resistance drops in bright light. Set one resistor to 10 kΩ in the Inspector (brown-black-orange)."],
        check: hasParts([
          { type: "ldr", what: "a light sensor (LDR)" },
          { type: "led", what: "an LED" },
          { type: "resistor", n: 2, what: "resistors (10 kΩ and 220 Ω)" }
        ])
      },
      {
        id: "wire-ldr",
        title: "Make a voltage divider into A0",
        text: ["The LDR and the 10 kΩ resistor in series between 5 V and GND. The point between them goes to A0: it rises with light."],
        table: [
          ["5 V", "LDR, one leg"],
          ["LDR, other leg", "A0, and the 10 kΩ resistor"],
          ["10 kΩ resistor, other end", "GND"]
        ],
        concepts: ["divider"],
        check: ldrDivider({ key: "ldr" })
      },
      {
        id: "wire-led",
        title: "Wire the LED to D9",
        text: ["The usual LED circuit with the 220 Ω resistor."],
        check: ledCircuit({ key: "led" })
      },
      {
        id: "code",
        title: "Switch the LED when the reading is low",
        text: ["Print the reading to the Serial Monitor to see your numbers, then pick a threshold: below it, it's dark."],
        code: true,
        concepts: ["analog-in", "serial"],
        check: all(codeUses("ldr", "analog"), codeUses("led", "output"))
      },
      {
        id: "try",
        title: "Press Start, then make it dark and bright",
        text: ["Select the LDR on the bench and slide the light level down, then up. The LED should come on in the dark and go off in bright light."],
        run: nightLight("led", "ldr")
      }
    ],
    pins: { LDR: "A0", LED: "9", CMP: "<", DARK: "300" },
    codePins: (f, q) => ({ LDR: tok(q, f.ldr?.pin, "A0"), LED: tok(q, f.led?.pin, "9"), CMP: f.ldr?.top === "resistor" ? ">" : "<", DARK: f.ldr?.top === "resistor" ? "720" : "300" }),
    code: (p) => `const int LIGHT_PIN = ${p.LDR};
const int LED_PIN = ${p.LED};
const int DARK = ${p.DARK};  // ${p.CMP === "<" ? "below" : "above"} this reading it's dark — check the Serial Monitor and adjust

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(LIGHT_PIN);
  Serial.println(light);
  if (light ${p.CMP} DARK) {
    digitalWrite(LED_PIN, HIGH);  // dark: on
  } else {
    digitalWrite(LED_PIN, LOW);
  }
  delay(100);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails();
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D9" });
      b.put("ldr", "ldr1", "1", "h40");
      b.wire("j40", "bp32", "red");
      b.put("resistor", "r2", "1", "g42", { resistance: 10000 });
      b.wire("j46", "bn37", "black");
      b.wire("A0", "f42", "yellow");
      return b.circuit;
    },
    challenge: "Make the LED brighter the darker it gets, with analogWrite() and map()."
  },

  /* 8 ───────────── */
  {
    id: "thermometer",
    title: "Thermometer",
    goal: "Read an LM35 temperature sensor and print °C to the Serial Monitor.",
    minutes: 20,
    parts: [["lm35", 1, "LM35 temperature sensor"]],
    concepts: ["analog-in", "serial"],
    steps: [
      {
        id: "parts",
        title: "Add an LM35 temperature sensor",
        text: ["The LM35 gives 10 mV for every °C: 25 °C is 0.25 V."],
        check: hasParts([{ type: "lm35", what: "an LM35 temperature sensor" }])
      },
      {
        id: "wire",
        title: "Power it and read its middle pin on A0",
        table: [
          ["LM35 +Vs (left, flat side facing you)", "5 V"],
          ["LM35 Vout (middle)", "A0"],
          ["LM35 GND (right)", "GND"]
        ],
        concepts: ["analog-in"],
        check: moduleCircuit({ key: "lm35", type: "lm35", what: "an LM35", pins: { VS: "5V", VOUT: "analog", GND: "GND" } })
      },
      {
        id: "code",
        title: "Convert the reading to °C and print it",
        text: ["Reading → volts: × 5.0 ÷ 1023. Volts → °C: × 100 (10 mV per °C). Use float so the decimals aren't lost."],
        code: true,
        concepts: ["analog-in", "serial"],
        check: all(codeUses("lm35", "analog", { sub: "VOUT" }), codeSerial())
      },
      {
        id: "try",
        title: "Press Start and change the temperature",
        text: ["Open the Serial Monitor. Select the LM35 and move its temperature slider: the printed value should follow (within about 1 °C)."],
        run: serialMatchesControl("lm35", { value: (c) => (typeof c === "number" ? c : 25), tol: 1, unit: " °C", what: "the temperature", move: "Move the temperature slider", distinct: 2 })
      }
    ],
    pins: { LM35: "A0" },
    codePins: (f, q) => ({ LM35: tok(q, f.lm35?.pins?.VOUT, "A0") }),
    code: (p) => `const int SENSOR_PIN = ${p.LM35};

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SENSOR_PIN);    // 0–1023 for 0–5 V
  float volts = raw * 5.0 / 1023.0;
  float celsius = volts * 100.0;       // LM35: 10 mV per °C
  Serial.print("Temperature: ");
  Serial.print(celsius, 1);
  Serial.println(" C");
  delay(500);
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails({ top: false });
      b.put("lm35", "lm35a", "VS", "h20");
      b.wire("j20", "bp16", "red");
      b.wire("j22", "bn18", "black");
      b.wire("A0", "f21", "yellow");
      return b.circuit;
    },
    challenge: "Light a red LED above 30 °C and a blue one below 15 °C."
  },

  /* 9 ───────────── */
  {
    id: "servo-sweep",
    title: "Servo sweep",
    goal: "Swing a servo's arm from 0° to 180° and back.",
    minutes: 15,
    parts: [
      ["servo", 1, "SG90 micro servo"],
      ["usb-power", 1, "5 V USB supply for the servo"]
    ],
    concepts: ["servo", "power"],
    steps: [
      {
        id: "parts",
        title: "Add a micro servo and a 5 V USB supply",
        text: [
          "A servo turns its arm to an angle you choose. It has three wires: brown (GND), red (5 V) and orange (signal).",
          "When it stalls, a servo can pull about 650 mA — more than the board's 5V pin should give — so it gets its own 5 V supply."
        ],
        check: hasParts([
          { type: "servo", what: "a micro servo" },
          { type: "usb-power", what: "a USB power (5 V) supply" }
        ])
      },
      {
        id: "wire",
        title: "Power the servo from the supply, signal to D9, grounds joined",
        table: [
          ["USB supply +5 V", "+ rail (top)"],
          ["USB supply GND", "− rail (top), and a GND pin on the board"],
          ["Servo red (V+) / brown (GND)", "+ rail / − rail"],
          ["Servo orange (signal)", "D9"]
        ],
        text: ["Join the supply's GND to the board's GND: the signal on D9 is measured against GND, so both must share it. Don't join the two 5 V outputs."],
        concepts: ["servo", "power"],
        check: moduleCircuit({ key: "servo", type: "servo", what: "a micro servo", pins: { GND: "GND", VCC: "5V", SIG: "digital" } })
      },
      {
        id: "code",
        title: "Sweep with the Servo library",
        text: ["#include <Servo.h>, make a Servo, attach() it to the pin, then write() angles from 0 to 180 and back."],
        code: true,
        concepts: ["servo"],
        check: all(codeUses("servo", "servo", { sub: "SIG" }), codeHas(/\.\s*write\s*\(/, "Move the arm with myServo.write(angle);"))
      },
      {
        id: "try",
        title: "Press Start and watch the arm",
        text: ["The arm should sweep across most of its range."],
        run: servoSweeps("servo", 120)
      }
    ],
    pins: { SERVO: "9" },
    codePins: (f, q) => ({ SERVO: tok(q, f.servo?.pins?.SIG, "9") }),
    code: (p) => `#include <Servo.h>

Servo myServo;
const int SERVO_PIN = ${p.SERVO};

void setup() {
  myServo.attach(SERVO_PIN);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 2) {
    myServo.write(angle);
    delay(15);
  }
  for (int angle = 180; angle >= 0; angle -= 2) {
    myServo.write(angle);
    delay(15);
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      servoSupply(b);
      b.place("servo", "servo1", 34, 25);
      b.wire("servo1.GND", "tn30", "black");
      b.wire("servo1.VCC", "tp30", "red");
      b.wire("servo1.SIG", "D9", "orange");
      return b.circuit;
    },
    challenge: "Control the angle with a potentiometer (map 0–1023 to 0–180)."
  },

  /* 10 ───────────── */
  {
    id: "seven-segment-counter",
    title: "7-segment counter",
    goal: "Count from 0 to 9 on a 7-segment display.",
    minutes: 40,
    parts: [
      ["seven-segment", 1, "1-digit 7-segment display (common cathode)"],
      ["resistor", 7, "220 Ω resistors"]
    ],
    concepts: ["led-resistor", "arrays"],
    steps: [
      {
        id: "parts",
        title: "Push a 7-segment display across the gap, and add 7 resistors",
        text: ["Each segment (a–g) is an LED, so each needs its own 220 Ω resistor. The middle pin of each row is the common cathode (−)."],
        check: hasParts([
          { type: "seven-segment", what: "a 7-segment display" },
          { type: "resistor", n: 7, what: "220 Ω resistors" }
        ])
      },
      {
        id: "wire",
        title: "Wire segments a–g to D2–D8, each through a resistor; common to GND",
        text: ["a is the top bar, then clockwise b, c, d, e, f; g is the middle bar. Lead each resistor away from the display into a free column, and run the jumper from there."],
        table: [
          ["a, b, c, d", "220 Ω → D2, D3, D4, D5"],
          ["e, f, g", "220 Ω → D6, D7, D8"],
          ["Common (middle pin)", "GND"]
        ],
        concepts: ["led-resistor", "breadboard"],
        check: sevenSegCircuit({ key: "seg" })
      },
      {
        id: "code",
        title: "Show digits from a table",
        text: ["The segment pins go in an array, in order a–g. A second array says which segments each digit lights. show(d) writes them out."],
        code: true,
        concepts: ["arrays"],
        check: all(codeArrayHas("seg", "segment"), codeHas(/\bpinMode\s*\(/, "Set each segment pin as an OUTPUT in setup()."), codeHas(/\bdigitalWrite\s*\(/, "Light segments with digitalWrite()."))
      },
      {
        id: "try",
        title: "Press Start and watch it count",
        text: ["The display should count up, one digit a second. If a digit looks wrong, two segment wires are probably swapped."],
        run: showsDigits("seg", 5)
      }
    ],
    pins: { a: "2", b: "3", c: "4", d: "5", e: "6", f: "7", g: "8" },
    codePins: (f, q) => Object.fromEntries(SEG_ORDER.map((s, i) => [s, tok(q, f.seg?.pins?.[s], String(2 + i))])),
    code: (p) => `// Segment pins in order a, b, c, d, e, f, g.
const int SEG[7] = {${SEG_ORDER.map((s) => p[s]).join(", ")}};

${SEG_TABLE}

void setup() {
  for (int s = 0; s < 7; s++) pinMode(SEG[s], OUTPUT);
}

void loop() {
  for (int d = 0; d <= 9; d++) {
    show(d);
    delay(1000);
  }
}
`,
    solution: (boardId) => sevenSegBench(boardId).circuit,
    challenge: "Count down from 9 to 0 and then flash 0 three times."
  },

  /* 11 ───────────── */
  {
    id: "dice",
    title: "Electronic dice",
    goal: "Press a button to roll: the display shows a random number from 1 to 6.",
    minutes: 25,
    parts: [
      ["seven-segment", 1, "7-segment display (already wired)"],
      ["resistor", 7, "220 Ω resistors (already wired)"],
      ["push-button", 1, "push-button"]
    ],
    concepts: ["random", "pull-up"],
    start: (boardId) => sevenSegBench(boardId).circuit,
    steps: [
      {
        id: "display",
        title: "The display from the counter is already wired",
        text: ["This project starts with the 7-segment counter's circuit. If you changed it, the check below tells you what's missing."],
        check: sevenSegCircuit({ key: "seg" })
      },
      {
        id: "wire-button",
        title: "Add a push-button between D10 and GND",
        text: ["Across the gap, one side to D10, the other side to GND."],
        concepts: ["button", "pull-up"],
        check: buttonCircuit({ key: "button" })
      },
      {
        id: "code",
        title: "Roll a random number on each press",
        text: ["Look for the moment the button goes from not pressed to pressed, then show(random(1, 7)) — the upper number is never picked."],
        code: true,
        concepts: ["random"],
        check: all(codeArrayHas("seg", "segment"), buttonCode(), codeHas(/\brandom\s*\(/, "Pick the number with random(1, 7);", { concept: "random" }))
      },
      {
        id: "try",
        title: "Press Start and roll a few times",
        text: ["Press the button on the bench several times. Every roll should be 1 to 6."],
        run: diceRolls("seg", "button", 3)
      }
    ],
    pins: { a: "2", b: "3", c: "4", d: "5", e: "6", f: "7", g: "8", BUTTON: "10", MODE: "INPUT_PULLUP", PRESSED: "LOW" },
    codePins: (f, q) => ({ ...Object.fromEntries(SEG_ORDER.map((s, i) => [s, tok(q, f.seg?.pins?.[s], String(2 + i))])), BUTTON: tok(q, f.button?.pin, "10"), ...buttonMode(f) }),
    code: (p) => `// Segment pins in order a, b, c, d, e, f, g.
const int SEG[7] = {${SEG_ORDER.map((s) => p[s]).join(", ")}};
const int BUTTON_PIN = ${p.BUTTON};

${SEG_TABLE}

int lastReading = ${p.PRESSED === "LOW" ? "HIGH" : "LOW"};
bool seeded = false;

void setup() {
  for (int s = 0; s < 7; s++) pinMode(SEG[s], OUTPUT);
  pinMode(BUTTON_PIN, ${p.MODE});
}

void loop() {
  int reading = digitalRead(BUTTON_PIN);
  if (reading != lastReading && reading == ${p.PRESSED}) {  // just pressed
    if (!seeded) {
      randomSeed(micros());  // your press time makes each game different
      seeded = true;
    }
    show(random(1, 7));      // 1 to 6
    delay(30);               // ignore contact bounce
  }
  lastReading = reading;
}
`,
    solution(boardId) {
      const b = sevenSegBench(boardId);
      buttonOnBreadboard(b, { id: "btn1", col: 40, pin: "D10", rail: 32 });
      return b.circuit;
    },
    challenge: "Animate the roll: flash a few random numbers quickly before settling on the result."
  },

  /* 12 ───────────── */
  {
    id: "reaction-game",
    title: "Reaction game",
    goal: "When the LED lights, press the button as fast as you can. The Serial Monitor shows your time.",
    minutes: 25,
    parts: [
      ["led", 1, "LED"],
      ["resistor", 1, "220 Ω resistor"],
      ["push-button", 1, "push-button"]
    ],
    concepts: ["millis", "random", "serial"],
    steps: [
      {
        id: "parts",
        title: "Add an LED with its resistor, and a push-button",
        check: hasParts([
          { type: "led", what: "an LED" },
          { type: "resistor", what: "a 220 Ω resistor" },
          { type: "push-button", what: "a push-button" }
        ]),
        text: ["The same parts as Button and LED."]
      },
      {
        id: "wire",
        title: "LED on D13, button between D2 and GND",
        check: all(ledCircuit({ key: "led" }), buttonCircuit({ key: "button" })),
        text: ["You've wired both of these before."]
      },
      {
        id: "code",
        title: "Time the press with millis()",
        text: ["Wait a random time, light the LED and note millis(). Wait for the press, then print millis() minus the start."],
        code: true,
        concepts: ["millis", "random"],
        check: all(codeUses("led", "output"), buttonCode(), codeHas(/\bmillis\s*\(/, "Measure time with millis().", { concept: "millis" }), codeSerial())
      },
      {
        id: "try",
        title: "Press Start and play",
        text: ["Open the Serial Monitor. When the LED lights, press the button on the bench."],
        run: serialPrints(/\d+\s*ms\b/, { hint: "When the LED lights, press the button. Your time appears in the Serial Monitor." })
      }
    ],
    pins: { LED: "13", BUTTON: "2", MODE: "INPUT_PULLUP", PRESSED: "LOW" },
    codePins: (f, q) => ({ LED: tok(q, f.led?.pin, "13"), BUTTON: tok(q, f.button?.pin, "2"), ...buttonMode(f) }),
    code: (p) => `const int LED_PIN = ${p.LED};
const int BUTTON_PIN = ${p.BUTTON};

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, ${p.MODE});
  Serial.begin(9600);
  Serial.println("Press the button as soon as the LED lights.");
}

void loop() {
  delay(random(1000, 3000));       // a surprise wait
  digitalWrite(LED_PIN, HIGH);
  unsigned long start = millis();
  while (digitalRead(BUTTON_PIN) != ${p.PRESSED}) {
    // wait for the press
  }
  unsigned long reaction = millis() - start;
  digitalWrite(LED_PIN, LOW);
  Serial.print("Reaction time: ");
  Serial.print(reaction);
  Serial.println(" ms");
  while (digitalRead(BUTTON_PIN) == ${p.PRESSED}) {
    // wait for the release
  }
}
`,
    solution(boardId) {
      const b = bench(boardId);
      b.rails();
      ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
      buttonOnBreadboard(b, { id: "btn1", col: 30, pin: "D2", rail: 24 });
      return b.circuit;
    },
    challenge: "Catch cheaters: if the button is already pressed when the LED lights, print “Too early!”."
  }
].map((p, i) => ({ ...p, track: "beginner", n: i + 1, boards: AVR }));
