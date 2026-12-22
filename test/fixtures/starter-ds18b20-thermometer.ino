// Arduino Uno R3
// DS18B20 thermometer (OneWire + DallasTemperature libraries).
// DQ needs the 4.7 kΩ pull-up to VDD that sits next to it on the breadboard.
#include <OneWire.h>
#include <DallasTemperature.h>

const int DQ_PIN = 2;
OneWire oneWire(DQ_PIN);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
  Serial.print("Sensors found: ");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();  // about 0.75 s at full resolution
  float c = sensors.getTempCByIndex(0);
  if (c == DEVICE_DISCONNECTED_C) Serial.println("No sensor — check DQ and the pull-up");
  else {
    Serial.print("Temperature: ");
    Serial.print(c, 1);
    Serial.println(" C");
  }
  delay(1000);
}
