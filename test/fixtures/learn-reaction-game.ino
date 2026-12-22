// Arduino Uno R3
// Reaction game

const int LED_PIN = 13;
const int BUTTON_PIN = 2;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  Serial.begin(9600);
  Serial.println("Press the button as soon as the LED lights.");
}

void loop() {
  delay(random(1000, 3000));       // a surprise wait
  digitalWrite(LED_PIN, HIGH);
  unsigned long start = millis();
  while (digitalRead(BUTTON_PIN) != LOW) {
    // wait for the press
  }
  unsigned long reaction = millis() - start;
  digitalWrite(LED_PIN, LOW);
  Serial.print("Reaction time: ");
  Serial.print(reaction);
  Serial.println(" ms");
  while (digitalRead(BUTTON_PIN) == LOW) {
    // wait for the release
  }
}
