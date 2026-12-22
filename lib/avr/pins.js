/** Uno / Nano (ATmega328P) pins as the Lab names them. No dependencies. */

/** Board pin → chip port bit (Uno and Nano: D0–7 = PORTD, D8–13 = PORTB0–5, A0–5 = PORTC0–5). */
export const AVR_PIN_MAP = Object.freeze({
  ...Object.fromEntries(Array.from({ length: 8 }, (_, n) => [`D${n}`, { port: "D", bit: n }])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`D${n + 8}`, { port: "B", bit: n }])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`A${n}`, { port: "C", bit: n, adc: n }])),
  // Nano only: analog-in only, no digital port.
  A6: { port: null, bit: null, adc: 6 },
  A7: { port: null, bit: null, adc: 7 }
});
