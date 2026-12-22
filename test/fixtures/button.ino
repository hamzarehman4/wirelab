// Button on D2 (INPUT_PULLUP) lights D13 while pressed; prints analogRead(A0) every 200 ms at 115200 baud.
void setup() {
  pinMode(2, INPUT_PULLUP);
  pinMode(13, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(13, digitalRead(2) == LOW);
  static unsigned long t = 0;
  if (millis() - t > 200) {
    t = millis();
    Serial.println(analogRead(A0));
  }
}
