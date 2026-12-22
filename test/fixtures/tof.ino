#include <Wire.h>
#include <VL53L0X.h>

VL53L0X sensor;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  sensor.setTimeout(500);
  if (!sensor.init()) {
    Serial.println("tof fail");
    while (1) {}
  }
  Serial.println("tof ok");
}

void loop() {
  Serial.print("mm=");
  Serial.println(sensor.readRangeSingleMillimeters());
  if (sensor.timeoutOccurred()) Serial.println("TIMEOUT");
  delay(50);
}
