// Arduino Uno R3
// Stopwatch on a TM1637 4-digit display: minutes and seconds, the colon blinking.
#include <TM1637Display.h>

const int CLK_PIN = 2;
const int DIO_PIN = 3;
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
