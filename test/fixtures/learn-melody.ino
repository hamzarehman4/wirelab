// Arduino Uno R3
// Buzzer melody

const int BUZZER_PIN = 8;

// C major scale, in Hz.
const int notes[] = {262, 294, 330, 349, 392, 440, 494, 523};
const int noteCount = 8;

void setup() {
}

void loop() {
  for (int i = 0; i < noteCount; i++) {
    tone(BUZZER_PIN, notes[i], 250);  // play for 250 ms
    delay(300);                       // a short gap between notes
  }
  delay(1000);
}
