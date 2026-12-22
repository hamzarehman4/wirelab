// Arduino Uno R3
// Blink an LED

const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);     // the pin drives the LED
}

void loop() {
  digitalWrite(LED_PIN, HIGH);  // on
  delay(500);                   // wait half a second
  digitalWrite(LED_PIN, LOW);   // off
  delay(500);
}
