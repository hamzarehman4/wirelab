// Arduino Uno R3
// 7-segment counter

// Segment pins in order a, b, c, d, e, f, g.
const int SEG[7] = {2, 3, 4, 5, 6, 7, 8};

// For each digit 0–9, which segments light (bit 0 = a … bit 6 = g).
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
}

void setup() {
  for (int s = 0; s < 7; s++) pinMode(SEG[s], OUTPUT);
}

void loop() {
  for (int d = 0; d <= 9; d++) {
    show(d);
    delay(1000);
  }
}
