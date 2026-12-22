// Arduino Uno R3
// Traffic light: the module has its own resistors, so its pins go straight to the board.

const int RED_PIN = 10;
const int YELLOW_PIN = 11;
const int GREEN_PIN = 12;

void show(int pin, const char *name, int ms) {
  digitalWrite(RED_PIN, LOW);
  digitalWrite(YELLOW_PIN, LOW);
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(pin, HIGH);
  Serial.println(name);
  delay(ms);
}

void setup() {
  pinMode(RED_PIN, OUTPUT);
  pinMode(YELLOW_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  show(RED_PIN, "Stop", 3000);
  show(GREEN_PIN, "Go", 3000);
  show(YELLOW_PIN, "Get ready to stop", 1000);
}
