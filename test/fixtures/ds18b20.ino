#include <OneWire.h>
#include <DallasTemperature.h>

OneWire oneWire(2);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
  Serial.print("count=");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();
  Serial.print("T0=");
  Serial.print(sensors.getTempCByIndex(0), 2);
  Serial.print(" T1=");
  Serial.println(sensors.getTempCByIndex(1), 2);
}
