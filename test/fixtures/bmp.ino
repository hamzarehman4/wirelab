#include <Wire.h>
#include <Adafruit_BMP280.h>

Adafruit_BMP280 bmp;

void setup() {
  Serial.begin(9600);
  if (!bmp.begin(0x76)) {
    Serial.println("no bmp");
  }
}

void loop() {
  Serial.print("T=");
  Serial.print(bmp.readTemperature(), 2);
  Serial.print(" P=");
  Serial.println(bmp.readPressure() / 100.0, 2);
  delay(500);
}
