#include <RTClib.h>

RTC_DS3231 rtc;

void setup() {
  Serial.begin(9600);
  if (!rtc.begin()) {
    Serial.println("no rtc");
    return;
  }
  Serial.print("lost=");
  Serial.println(rtc.lostPower());
  rtc.adjust(DateTime(2026, 3, 4, 5, 6, 7));
  delay(2100);
  DateTime n = rtc.now();
  char buf[32];
  sprintf(buf, "%04d-%02d-%02d %02d:%02d:%02d", n.year(), n.month(), n.day(), n.hour(), n.minute(), n.second());
  Serial.println(buf);
  Serial.print("dow=");
  Serial.println(n.dayOfTheWeek());
}

void loop() {}
