/*
 * ============================================================
 *  ROBOT ARM - DIAGNOSTIC TEST + WEB COMPATIBLE FIRMWARE
 *  ESP32 + PCA9685 (Adafruit_PWMServoDriver)
 * ============================================================
 *  Saat booting otomatis:
 *    1. Scan I2C  -> cek apakah PCA9685 (0x40) terdeteksi
 *    2. Sweep tiap servo CH1..CH6 pelan-pelan (90 -> 60 -> 120 -> 90)
 *
 *  Perintah lewat Serial Monitor (115200, line ending: Newline):
 *    scan             -> scan ulang I2C
 *    test             -> sweep semua servo CH1..CH6
 *    test0            -> sweep CH0..CH5 (kalau servo dicolok mulai CH0)
 *    ch <n> <sudut>   -> gerakkan 1 channel, contoh: ch 1 120
 *    home             -> semua servo ke titik 0 kalibrasi
 *
 *  Format dari WEB (tetap didukung, sama seperti firmware lama):
 *    b,s,e,wp,wr,g,speed,hold   contoh: 90,90,90,90,90,40,5,0
 * ============================================================
 */

#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

#define SDA_PIN   21
#define SCL_PIN   22
#define PCA_ADDR  0x40

#define SERVOMIN  77    // ~500us  (0 derajat)
#define SERVOMAX  537   // ~2500us (180 derajat)

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(PCA_ADDR);

// Index 0 tidak dipakai. ch1=Base ... ch6=Gripper
const char* servoNames[7] = {"-", "Base", "Shoulder", "Elbow", "Wrist Pitch", "Wrist Roll", "Gripper"};
float homeAngles[7]    = {0, 70, 10, 170, 45, 17, 0};
float currentAngles[7] = {0, 70, 10, 170, 45, 17, 0};
float startAngles[7]   = {0, 70, 10, 170, 45, 17, 0};
float targetAngles[7]  = {0, 70, 10, 170, 45, 17, 0};

unsigned long moveStartTime = 0;
unsigned long moveDurationMs = 1000;
bool isMoving = false;
bool pcaFound = false;

const int durationTable[11] = {0, 3000, 2500, 2000, 1500, 1200, 900, 600, 400, 200, 0};

// ------------------------------------------------------------
int angleToPWM(float angle) {
  angle = constrain(angle, 0.0, 180.0);
  return (int)(SERVOMIN + (SERVOMAX - SERVOMIN) * (angle / 180.0));
}

float easeInOutCosine(float t) {
  return 0.5 * (1.0 - cos(t * PI));
}

void writeChannel(int ch, float angle) {
  pwm.setPWM(ch, 0, angleToPWM(angle));
}

void writeAllPWM() {
  for (int i = 1; i <= 6; i++) {
    writeChannel(i, currentAngles[i]);
  }
}

// ------------------------------------------------------------
void scanI2C() {
  Serial.println(F("\n[SCAN] Scanning I2C bus..."));
  int found = 0;
  pcaFound = false;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print(F("  -> Device ditemukan di 0x"));
      if (addr < 16) Serial.print('0');
      Serial.print(addr, HEX);
      if (addr == PCA_ADDR) {
        Serial.print(F("  (PCA9685 OK)"));
        pcaFound = true;
      }
      Serial.println();
      found++;
    }
  }
  if (found == 0) {
    Serial.println(F("  !! TIDAK ADA device I2C."));
    Serial.println(F("  !! Cek kabel: SDA->GPIO21, SCL->GPIO22, VCC PCA->3.3V, GND PCA->GND ESP32"));
  } else if (!pcaFound) {
    Serial.println(F("  !! PCA9685 (0x40) TIDAK ditemukan. Cek jumper alamat A0-A5 di board PCA."));
  }
}

// Gerak pelan 1 channel dari 'from' ke 'to' (blocking, khusus mode tes)
void slowMove(int ch, float from, float to, int stepDelay = 15) {
  int dir = (to > from) ? 1 : -1;
  for (float a = from; (dir > 0) ? (a <= to) : (a >= to); a += dir) {
    writeChannel(ch, a);
    delay(stepDelay);
  }
}

void sweepTest(int firstCh) {
  Serial.println(F("\n[TEST] Sweep tiap servo satu per satu..."));
  Serial.println(F("       Perhatikan servo mana yang bergerak!"));
  for (int i = 0; i < 6; i++) {
    int ch = firstCh + i;
    Serial.print(F("  CH"));
    Serial.print(ch);
    if (firstCh == 1) {
      Serial.print(F(" ("));
      Serial.print(servoNames[ch]);
      Serial.print(F(")"));
    }
    Serial.println(F(" : 90 -> 60 -> 120 -> 90"));

    writeChannel(ch, 90);
    delay(400);
    slowMove(ch, 90, 60);
    slowMove(ch, 60, 120);
    slowMove(ch, 120, 90);
    delay(300);
  }
  Serial.println(F("[TEST] Selesai."));
  Serial.println(F("  - Semua servo gerak?      -> Hardware OK"));
  Serial.println(F("  - Tidak ada yang gerak?   -> Cek POWER servo (V+ PCA9685, 5-6V, >=3A)"));
  Serial.println(F("  - Servo yang gerak geser? -> Coba ketik 'test0' (servo dicolok mulai CH0)"));

  // Kembalikan semua ke posisi home
  for (int i = 1; i <= 6; i++) currentAngles[i] = targetAngles[i] = homeAngles[i];
  writeAllPWM();
}

void goHome() {
  for (int i = 1; i <= 6; i++) {
    startAngles[i] = currentAngles[i];
    targetAngles[i] = homeAngles[i];
  }
  moveDurationMs = 1200;
  moveStartTime = millis();
  isMoving = true;
  Serial.println(F("MOVING"));
}

// ------------------------------------------------------------
void handleCommand(String data) {
  data.trim();
  if (data.length() == 0) return;

  // --- Perintah diagnostik ---
  if (data.equalsIgnoreCase("scan")) { scanI2C(); return; }
  if (data.equalsIgnoreCase("test")) { sweepTest(1); return; }
  if (data.equalsIgnoreCase("test0")) { sweepTest(0); return; }
  if (data.equalsIgnoreCase("home")) { goHome(); return; }

  if (data.startsWith("ch ") || data.startsWith("CH ")) {
    int ch, ang;
    if (sscanf(data.c_str() + 3, "%d %d", &ch, &ang) == 2 && ch >= 0 && ch <= 15) {
      ang = constrain(ang, 0, 180);
      writeChannel(ch, ang);
      if (ch >= 1 && ch <= 6) currentAngles[ch] = targetAngles[ch] = ang;
      Serial.print(F("[CH] Channel "));
      Serial.print(ch);
      Serial.print(F(" -> "));
      Serial.println(ang);
    } else {
      Serial.println(F("[CH] Format salah. Contoh: ch 1 120"));
    }
    return;
  }

  // --- Format dari WEB: b,s,e,wp,wr,g,speed,hold ---
  int b, s, e, wp, wr, g, sp, hold;
  if (sscanf(data.c_str(), "%d,%d,%d,%d,%d,%d,%d,%d", &b, &s, &e, &wp, &wr, &g, &sp, &hold) == 8) {
    targetAngles[1] = constrain(b, 0, 180);
    targetAngles[2] = constrain(s, 0, 180);
    targetAngles[3] = constrain(e, 0, 180);
    targetAngles[4] = constrain(wp, 0, 180);
    targetAngles[5] = constrain(wr, 0, 180);
    targetAngles[6] = constrain(g, 0, 180);

    moveDurationMs = durationTable[constrain(sp, 1, 10)];
    for (int i = 1; i <= 6; i++) startAngles[i] = currentAngles[i];

    isMoving = true;
    moveStartTime = millis();
    Serial.println(F("MOVING"));
  } else {
    Serial.print(F("[?] Perintah tidak dikenal: "));
    Serial.println(data);
  }
}

// ------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println(F("\n===================================="));
  Serial.println(F("  ROBOT ARM DIAGNOSTIC FIRMWARE"));
  Serial.println(F("===================================="));

  Wire.begin(SDA_PIN, SCL_PIN);
  scanI2C();

  pwm.begin();
  pwm.setOscillatorFrequency(27000000);
  pwm.setPWMFreq(50);
  delay(100);

  if (pcaFound) {
    writeAllPWM();
    delay(500);
    sweepTest(1);
  } else {
    Serial.println(F("\n!! Sweep dilewati karena PCA9685 tidak terdeteksi."));
  }

  Serial.println(F("\nKetik: scan | test | test0 | ch <n> <sudut> | home"));
  Serial.println(F("READY"));
}

void loop() {
  if (Serial.available()) {
    String data = Serial.readStringUntil('\n');
    handleCommand(data);
  }

  if (isMoving) {
    if (moveDurationMs == 0) {
      for (int i = 1; i <= 6; i++) currentAngles[i] = targetAngles[i];
      writeAllPWM();
      isMoving = false;
      Serial.println(F("DONE"));
    } else {
      unsigned long elapsed = millis() - moveStartTime;
      float progress = (float)elapsed / (float)moveDurationMs;
      if (progress >= 1.0) progress = 1.0;

      float k = easeInOutCosine(progress);
      for (int i = 1; i <= 6; i++) {
        currentAngles[i] = startAngles[i] + (targetAngles[i] - startAngles[i]) * k;
      }
      writeAllPWM();

      if (progress >= 1.0) {
        isMoving = false;
        Serial.println(F("DONE"));
      }
    }
  }

  delay(10);
}
