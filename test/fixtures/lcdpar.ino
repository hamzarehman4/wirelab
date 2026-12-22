#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Parallel LCD");
  lcd.setCursor(0, 1);
  lcd.print(42);
  Serial.begin(9600);
  Serial.println("lcdp ok");
}

void loop() {}
