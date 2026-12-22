// Arduino Uno R3
// Rotary encoder: each click counts up (clockwise) or down. Press the knob to reset.

const int CLK_PIN = 2;
const int DT_PIN = 3;
const int SW_PIN = 4;

int count = 0;
int lastClk;

void setup() {
  pinMode(CLK_PIN, INPUT);  // the board has pull-ups on CLK and DT
  pinMode(DT_PIN, INPUT);
  pinMode(SW_PIN, INPUT_PULLUP);  // but not on SW
  Serial.begin(9600);
  lastClk = digitalRead(CLK_PIN);
}

void loop() {
  int clk = digitalRead(CLK_PIN);
  if (clk != lastClk && clk == HIGH) {
    count += digitalRead(DT_PIN) != clk ? -1 : 1;
    Serial.print("Count: ");
    Serial.println(count);
  }
  lastClk = clk;
  if (digitalRead(SW_PIN) == LOW && count != 0) {
    count = 0;
    Serial.println("Reset");
  }
}
