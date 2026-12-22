// Arduino Uno R3
// 28BYJ-48 stepper on its ULN2003 board: a quarter turn one way, then back.
#include <Stepper.h>

const int STEPS_PER_TURN = 2048;
// The library wants the coils in the order IN1, IN3, IN2, IN4.
Stepper motor(STEPS_PER_TURN, 8, 10, 9, 11);

void setup() {
  motor.setSpeed(10);  // rpm (it tops out near 15)
  Serial.begin(9600);
}

void loop() {
  Serial.println("Forward");
  motor.step(STEPS_PER_TURN / 4);
  delay(500);
  Serial.println("Back");
  motor.step(-STEPS_PER_TURN / 4);
  delay(500);
}
