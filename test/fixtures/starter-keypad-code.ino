// Arduino Uno R3
// Door code: type 1234 and press #. * starts again. Uses the Keypad library.
#include <Keypad.h>

char keys[4][4] = {{'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'}};
byte rowPins[4] = {9, 8, 7, 6};  // R1–R4
byte colPins[4] = {5, 4, 3, 2};  // C1–C4
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

const char *SECRET = "1234";
String typed = "";

void setup() {
  Serial.begin(9600);
  Serial.println("Type the code, then #");
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '*') {
    typed = "";
    Serial.println("Cleared");
  } else if (key == '#') {
    Serial.println(typed == SECRET ? "Open!" : "Wrong code");
    typed = "";
  } else {
    typed += key;
    Serial.print("Typed: ");
    Serial.println(typed);
  }
}
