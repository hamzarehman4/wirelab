// Arduino Uno R3
// Keypad lock

#include <Keypad.h>
#include <Servo.h>

char keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};
byte rowPins[4] = {9, 8, 7, 6};  // rows 1–4
byte colPins[4] = {5, 4, 3, 2};  // columns 1–4
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

Servo latch;
const int SERVO_PIN = 10;
const char *SECRET = "1234";
char typed[8];
byte count = 0;

void setup() {
  latch.attach(SERVO_PIN);
  latch.write(0);   // locked
  Serial.begin(9600);
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '#') {
    typed[count] = 0;
    if (strcmp(typed, SECRET) == 0) {
      Serial.println("Open");
      latch.write(90);
      delay(3000);
      latch.write(0);
    } else {
      Serial.println("Wrong code");
    }
    count = 0;
  } else if (key == '*') {
    count = 0;          // start again
  } else if (count < 7) {
    typed[count++] = key;
  }
}
