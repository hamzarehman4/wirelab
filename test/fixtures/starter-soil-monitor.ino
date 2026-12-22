// Arduino Uno R3
// Plant soil monitor: the probe reads high in dry soil and lower as the soil gets wet.

const int SOIL_PIN = A0;
const int DRY = 1000;  // reading in dry air — measure yours
const int WET = 350;   // reading in a glass of water

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SOIL_PIN);
  int percent = constrain(map(raw, DRY, WET, 0, 100), 0, 100);
  Serial.print("Moisture: ");
  Serial.print(percent);
  Serial.print(" %");
  Serial.println(percent < 30 ? "  - water me!" : "");
  delay(1000);
}
