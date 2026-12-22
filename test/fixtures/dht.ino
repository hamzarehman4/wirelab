#include <DHT.h>

DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  delay(2100);
  float h = dht.readHumidity();
  float t = dht.readTemperature();
  if (isnan(h) || isnan(t)) {
    Serial.println("dht fail");
    return;
  }
  Serial.print("H=");
  Serial.print(h, 1);
  Serial.print(" T=");
  Serial.println(t, 1);
}
