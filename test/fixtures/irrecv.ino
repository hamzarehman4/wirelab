#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(11, DISABLE_LED_FEEDBACK);
  Serial.println("ir ready");
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.print("cmd=0x");
    Serial.print(IrReceiver.decodedIRData.command, HEX);
    Serial.print(" addr=");
    Serial.print(IrReceiver.decodedIRData.address);
    Serial.print(" proto=");
    Serial.println(getProtocolString(IrReceiver.decodedIRData.protocol));
    IrReceiver.resume();
  }
}
