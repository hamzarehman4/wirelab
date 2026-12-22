// Arduino Uno R3
// Button and LED

const int LED_PIN = 13;
const int BUTTON_PIN = 2;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);  // reads HIGH, and LOW while pressed
}

void loop() {
  if (digitalRead(BUTTON_PIN) == LOW) {  // pressed
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}
