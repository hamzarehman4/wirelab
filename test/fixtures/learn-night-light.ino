// Arduino Uno R3
// Night light

const int LIGHT_PIN = A0;
const int LED_PIN = 9;
const int DARK = 300;  // below this reading it's dark — check the Serial Monitor and adjust

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(LIGHT_PIN);
  Serial.println(light);
  if (light < DARK) {
    digitalWrite(LED_PIN, HIGH);  // dark: on
  } else {
    digitalWrite(LED_PIN, LOW);
  }
  delay(100);
}
