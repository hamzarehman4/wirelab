// Arduino Uno R3
// Fade an LED

const int LED_PIN = 9;  // a PWM pin (~)

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level += 5) {   // brighter
    analogWrite(LED_PIN, level);
    delay(20);
  }
  for (int level = 255; level >= 0; level -= 5) {   // dimmer
    analogWrite(LED_PIN, level);
    delay(20);
  }
}
