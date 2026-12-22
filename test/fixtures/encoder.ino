#define CLK 2
#define DT 3

int counter = 0;
int lastCLK;

void setup() {
  pinMode(CLK, INPUT);
  pinMode(DT, INPUT);
  Serial.begin(9600);
  lastCLK = digitalRead(CLK);
  Serial.println("enc ready");
}

void loop() {
  int cur = digitalRead(CLK);
  if (cur != lastCLK && cur == 1) {
    if (digitalRead(DT) != cur) counter--;
    else counter++;
    Serial.print("count=");
    Serial.println(counter);
  }
  lastCLK = cur;
}
