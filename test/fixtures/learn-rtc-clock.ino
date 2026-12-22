// Arduino Uno R3
// Real-time clock

#include <Wire.h>
#include <RTClib.h>
#include <LiquidCrystal_I2C.h>

RTC_DS3231 rtc;
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  if (!rtc.begin()) {
    lcd.print("No clock found");
    while (true) {}
  }
  // A new module (or a flat coin cell) loses the time: set it from the computer's clock.
  if (rtc.lostPower()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
}

void print2(int v) {
  if (v < 10) lcd.print('0');
  lcd.print(v);
}

void loop() {
  DateTime now = rtc.now();
  lcd.setCursor(4, 0);
  print2(now.hour());
  lcd.print(':');
  print2(now.minute());
  lcd.print(':');
  print2(now.second());
  lcd.setCursor(3, 1);
  lcd.print(now.year());
  lcd.print('-');
  print2(now.month());
  lcd.print('-');
  print2(now.day());
  delay(200);
}
