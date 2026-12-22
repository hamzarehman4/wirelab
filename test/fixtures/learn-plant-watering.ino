// Arduino Uno R3
// Automatic plant watering

const int SOIL_PIN = A0;
const int RELAY_PIN = 7;
const int RELAY_ON = LOW;    // this relay module switches on when IN is LOW
const int RELAY_OFF = HIGH;

// Calibrate with your sensor: the reading in dry air (0 %) and in a glass of water (100 %).
const int DRY = 972;
const int WET = 358;

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SOIL_PIN);
  int percent = constrain(map(raw, DRY, WET, 0, 100), 0, 100);
  Serial.print("Soil moisture: ");
  Serial.print(percent);
  Serial.println(" %");
  if (percent < 30) {
    digitalWrite(RELAY_PIN, RELAY_ON);    // dry: water
  } else if (percent > 50) {
    digitalWrite(RELAY_PIN, RELAY_OFF);   // wet enough: stop
  }
  delay(500);
}
