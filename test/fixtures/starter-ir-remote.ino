// Arduino Uno R3
// IR remote: names the button you press. OK switches the board's own LED (pin 13).
#include <IRremote.hpp>

const int IR_PIN = 11;

const char *buttonName(uint8_t code) {
  switch (code) {
    case 0x45: return "1";
    case 0x46: return "2";
    case 0x47: return "3";
    case 0x44: return "4";
    case 0x40: return "5";
    case 0x43: return "6";
    case 0x07: return "7";
    case 0x15: return "8";
    case 0x09: return "9";
    case 0x19: return "0";
    case 0x16: return "*";
    case 0x0D: return "#";
    case 0x18: return "Up";
    case 0x52: return "Down";
    case 0x08: return "Left";
    case 0x5A: return "Right";
    case 0x1C: return "OK";
    default: return "?";
  }
}

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  IrReceiver.begin(IR_PIN, DISABLE_LED_FEEDBACK);
  Serial.println("Point the remote and press a button");
}

void loop() {
  if (!IrReceiver.decode()) return;
  uint8_t code = IrReceiver.decodedIRData.command;
  bool repeat = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
  IrReceiver.resume();
  if (repeat) return;  // holding a button sends repeats
  Serial.print("Button ");
  Serial.println(buttonName(code));
  if (code == 0x1C) digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
}
