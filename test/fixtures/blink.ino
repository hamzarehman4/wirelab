// Blink: D13 HIGH 500 ms, LOW 500 ms; says hello once.
void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
  Serial.println("hello");
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
