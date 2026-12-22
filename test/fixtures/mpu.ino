#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(9600);
  if (!mpu.begin()) {
    Serial.println("no mpu");
    while (1) delay(10);
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  Serial.print("ax=");
  Serial.print(a.acceleration.x, 2);
  Serial.print(" ay=");
  Serial.print(a.acceleration.y, 2);
  Serial.print(" az=");
  Serial.print(a.acceleration.z, 2);
  Serial.print(" gz=");
  Serial.print(g.gyro.z, 3);
  Serial.print(" t=");
  Serial.println(t.temperature, 1);
  delay(100);
}
