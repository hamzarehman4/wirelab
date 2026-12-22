// Arduino Uno R3
// Thermometer

const int SENSOR_PIN = A0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SENSOR_PIN);    // 0–1023 for 0–5 V
  float volts = raw * 5.0 / 1023.0;
  float celsius = volts * 100.0;       // LM35: 10 mV per °C
  Serial.print("Temperature: ");
  Serial.print(celsius, 1);
  Serial.println(" C");
  delay(500);
}
