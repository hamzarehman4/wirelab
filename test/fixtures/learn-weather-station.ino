// Arduino Uno R3
// Weather station

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BMP280.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_BMP280 bmp;

void setup() {
  Serial.begin(9600);
  if (!bmp.begin(0x76)) Serial.println("BMP280 not found: check SDA, SCL and power");
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float c = bmp.readTemperature();
  float hpa = bmp.readPressure() / 100.0;   // Pa → hPa

  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 4);
  display.print(c, 1);
  display.println(" C");
  display.setCursor(0, 36);
  display.print(hpa, 0);
  display.println(" hPa");
  display.display();

  Serial.print(c, 1);
  Serial.print(" C  ");
  Serial.print(hpa, 1);
  Serial.println(" hPa");
  delay(1000);
}
