#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(9600);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("no oled");
    return;
  }
  display.clearDisplay();
  display.fillRect(0, 0, 10, 10, SSD1306_WHITE);   // top-left square
  display.drawPixel(127, 63, SSD1306_WHITE);       // bottom-right pixel
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(20, 30);
  display.print("Hi");
  display.display();
  Serial.println("oled ok");
}

void loop() {}
