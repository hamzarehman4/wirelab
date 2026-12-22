// Arduino Uno R3
// A face on an 8×8 LED matrix (MAX7219): smile, then wink. Uses the LedControl library.
#include <LedControl.h>

LedControl matrix(12, 11, 10, 1);  // DIN, CLK, CS, one matrix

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
