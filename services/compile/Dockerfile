# WireLab — compile service (arduino-cli + AVR core + the Lab's libraries).
# Every library is pinned and installed without dependencies (each one's dependencies are in the
# list), so a rebuild gets exactly these versions.
# Listens on $PORT (default 10000).
FROM node:22-bookworm-slim

# Builds natively on x86-64 and ARM64 (Apple Silicon, Raspberry Pi 4/5). The download is checked
# against these SHA-256 sums, taken from the release's checksums file; change them together with
# the version.
ARG ARDUINO_CLI_VERSION=1.5.1
ARG ARDUINO_CLI_SHA256_AMD64=28a8e119c498a25607821c36cb2dc49e8463941b261a0d99091baa7bc692dd2b
ARG ARDUINO_CLI_SHA256_ARM64=1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62
ARG AVR_CORE_VERSION=1.8.8
# Set by Docker BuildKit from the platform being built.
ARG TARGETARCH

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && case "${TARGETARCH:-amd64}" in \
       amd64) asset=64bit; sum="${ARDUINO_CLI_SHA256_AMD64}" ;; \
       arm64) asset=ARM64; sum="${ARDUINO_CLI_SHA256_ARM64}" ;; \
       *) echo "No arduino-cli build for ${TARGETARCH}" >&2; exit 1 ;; \
     esac \
  && curl -fsSL -o /tmp/arduino-cli.tar.gz "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_${asset}.tar.gz" \
  && echo "${sum}  /tmp/arduino-cli.tar.gz" | sha256sum -c - \
  && tar -xzf /tmp/arduino-cli.tar.gz -C /usr/local/bin arduino-cli \
  && rm /tmp/arduino-cli.tar.gz \
  && arduino-cli version

# Toolchain and libraries live in a read-only (for the builder user) location.
ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_DIRECTORIES_DOWNLOADS=/opt/arduino/downloads

RUN arduino-cli core update-index \
  && arduino-cli core install "arduino:avr@${AVR_CORE_VERSION}" \
  && arduino-cli lib install --no-deps \
       "Servo@1.3.0" \
       "Adafruit BusIO@1.17.4" \
       "Adafruit GFX Library@2.0.0" \
       "Adafruit SSD1306@2.5.17" \
       "Adafruit Unified Sensor@1.1.15" \
       "DHT sensor library@1.4.7" \
       "Adafruit NeoPixel@1.15.6" \
       "LiquidCrystal I2C@1.1.2" \
       "Adafruit BMP280 Library@3.0.0" \
       "LiquidCrystal@1.0.7" \
       "Stepper@1.1.3" \
       "AccelStepper@1.64" \
       "OneWire@2.3.8" \
       "DallasTemperature@4.0.6" \
       "RTClib@2.1.4" \
       "BH1750@1.3.0" \
       "Adafruit MPU6050@2.2.9" \
       "VL53L0X@1.3.1" \
       "IRremote@4.7.1" \
       "Keypad@3.1.1" \
       "TM1637@1.2.0" \
       "LedControl@1.0.6" \
  && arduino-cli lib list \
  && rm -rf /opt/arduino/downloads && mkdir /opt/arduino/downloads \
  && chmod -R a+rX /opt/arduino

# Compiles run as this user (no access to the server's environment); the server itself runs as root
# only so it can start them as `builder`.
RUN useradd --create-home --uid 10001 builder \
  && mkdir -p /var/compile && chmod 755 /var/compile

ENV COMPILE_UID=10001 \
    COMPILE_GID=10001 \
    COMPILE_HOME=/home/builder \
    COMPILE_WORK_DIR=/var/compile \
    NODE_ENV=production \
    PORT=10000

WORKDIR /app
COPY package.json server.mjs ./
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fsS http://localhost:${PORT}/health || exit 1
CMD ["node", "server.mjs"]
