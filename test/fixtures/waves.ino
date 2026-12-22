// analogWrite 25% on D5 and 75% on D6 (977 Hz); servo on D10 at 90 deg (Servo takes Timer1, so D9 can't PWM); tone 1 kHz on D8.
#include <Servo.h>
Servo s;
void setup() {
  pinMode(5, OUTPUT);
  pinMode(6, OUTPUT);
  pinMode(9, OUTPUT);
  analogWrite(5, 64);
  analogWrite(9, 128);
  analogWrite(6, 191);
  s.attach(10);
  s.write(90);
  tone(8, 1000);
}

void loop() {}
