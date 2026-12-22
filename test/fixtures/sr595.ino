const int dataPin = 11, clockPin = 12, latchPin = 8;

void setup() {
  pinMode(dataPin, OUTPUT);
  pinMode(clockPin, OUTPUT);
  pinMode(latchPin, OUTPUT);
  digitalWrite(latchPin, LOW);
  shiftOut(dataPin, clockPin, MSBFIRST, 0xA5);
  shiftOut(dataPin, clockPin, MSBFIRST, 0x3C);
  digitalWrite(latchPin, HIGH);
  Serial.begin(9600);
  Serial.println("595 ok");
}

void loop() {}
