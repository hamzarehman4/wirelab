// Arduino Uno R3
// Parking sensor

const int TRIG_PIN = 9;
const int ECHO_PIN = 10;
const int BUZZER_PIN = 8;

void setup() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.begin(9600);
}

long readCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);   // a 10 µs pulse starts a measurement
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long us = pulseIn(ECHO_PIN, HIGH, 30000);  // echo time; 0 if nothing in range
  return us / 58;                            // about 58 µs per cm, there and back
}

void loop() {
  long cm = readCm();
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  if (cm > 0 && cm < 50) {
    tone(BUZZER_PIN, 1000, 60);   // a short beep…
    delay(cm * 10);               // …and a shorter gap the closer it gets
  } else {
    noTone(BUZZER_PIN);
    delay(200);
  }
}
