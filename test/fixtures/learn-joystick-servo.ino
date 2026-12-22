// Arduino Uno R3
// Joystick-controlled servo

#include <Servo.h>

Servo arm;
const int X_PIN = A0;
const int SERVO_PIN = 9;

void setup() {
  arm.attach(SERVO_PIN);
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(X_PIN);             // 0 (left) … 1023 (right)
  int angle = map(x, 0, 1023, 0, 180);
  arm.write(angle);
  Serial.println(angle);
  delay(15);
}
