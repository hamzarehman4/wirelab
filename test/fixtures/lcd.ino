#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
byte heart[8] = {0, 10, 31, 31, 14, 4, 0, 0};

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.createChar(0, heart);
  lcd.setCursor(0, 0);
  lcd.print("Hello Lab");
  lcd.setCursor(3, 1);
  lcd.write(0);
  lcd.print(" 42");
}

void loop() {}
