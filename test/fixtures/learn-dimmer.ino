// Arduino Uno R3
// Potentiometer dimmer

const int POT_PIN = A0;
const int LED_PIN = 9;   // a PWM pin (~)

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(POT_PIN);          // 0–1023
  int level = map(raw, 0, 1023, 0, 255);  // 0–255
  analogWrite(LED_PIN, level);
  Serial.println(raw);
  delay(20);
}
