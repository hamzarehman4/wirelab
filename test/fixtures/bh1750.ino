#include <Wire.h>
#include <BH1750.h>

BH1750 lightMeter;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  if (!lightMeter.begin()) Serial.println("bh fail");
}

void loop() {
  float lux = lightMeter.readLightLevel();
  Serial.print("lux=");
  Serial.println(lux, 1);
  delay(200);
}
