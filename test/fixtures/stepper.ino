#include <Stepper.h>

Stepper motor(2048, 8, 10, 9, 11);  // IN1, IN3, IN2, IN4

void setup() {
  motor.setSpeed(15);
  Serial.begin(9600);
  motor.step(512);
  Serial.println("half");
  motor.step(-256);
  Serial.println("done");
}

void loop() {}
