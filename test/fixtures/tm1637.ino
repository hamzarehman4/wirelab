#include <TM1637Display.h>

TM1637Display display(2, 3);

void setup() {
  display.setBrightness(7);
  display.showNumberDecEx(1234, 0b01000000, false);
  Serial.begin(9600);
  Serial.println("tm ok");
}

void loop() {}
