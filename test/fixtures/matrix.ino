#include <LedControl.h>

LedControl lc = LedControl(12, 11, 10, 1);  // DIN, CLK, CS

void setup() {
  lc.shutdown(0, false);
  lc.setIntensity(0, 8);
  lc.clearDisplay(0);
  lc.setLed(0, 0, 0, true);
  lc.setRow(0, 7, 0b10100101);
  Serial.begin(9600);
  Serial.println("matrix ok");
}

void loop() {}
