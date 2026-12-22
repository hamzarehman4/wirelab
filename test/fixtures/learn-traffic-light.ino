// Arduino Uno R3
// Traffic light

const int RED = 12;
const int YELLOW = 11;
const int GREEN = 10;

// All lights off, one on, then wait.
void light(int pin, int ms) {
  digitalWrite(RED, LOW);
  digitalWrite(YELLOW, LOW);
  digitalWrite(GREEN, LOW);
  digitalWrite(pin, HIGH);
  delay(ms);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void loop() {
  light(RED, 3000);
  light(GREEN, 3000);
  light(YELLOW, 1000);
}
