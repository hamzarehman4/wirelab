// Arduino Uno R3
// Joystick: two potentiometers (X, Y) and a button. Centre reads about 512 on both.

const int X_PIN = A0;
const int Y_PIN = A1;
const int BUTTON_PIN = 2;

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);  // pressed reads LOW
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(X_PIN);
  int y = analogRead(Y_PIN);
  const char *where = "centre";
  if (x < 300) where = "left";
  else if (x > 700) where = "right";
  else if (y < 300) where = "down";
  else if (y > 700) where = "up";
  Serial.print(where);
  Serial.print("  (x ");
  Serial.print(x);
  Serial.print(", y ");
  Serial.print(y);
  Serial.println(digitalRead(BUTTON_PIN) == LOW ? ")  button pressed" : ")");
  delay(200);
}
