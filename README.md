<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/wirelab-logo-dark.png">
    <img src="public/wirelab-logo.png" alt="WireLab" width="240">
  </picture>
</p>

<h3 align="center">Build circuits for development boards on a 3D breadboard, write the firmware, and watch it run before you touch a real wire.</h3>

<p align="center">
  <a href="https://github.com/hamzarehman4/wirelab/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/hamzarehman4/wirelab/ci.yml?branch=main&style=flat-square&label=CI" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-00b4da?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.9-14213c?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 22.9 or newer">
  <img src="https://img.shields.io/badge/Next.js-15-14213c?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 15">
  <img src="https://img.shields.io/badge/React-19-14213c?style=flat-square&logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/three.js-3D-14213c?style=flat-square&logo=threedotjs&logoColor=white" alt="three.js">
  <img src="https://img.shields.io/badge/PostgreSQL-16-14213c?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Docker-ready-14213c?style=flat-square&logo=docker&logoColor=white" alt="Docker">
</p>

<p align="center">
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-guided-projects"><b>Guided projects</b></a> ·
  <a href="#-development"><b>Development</b></a> ·
  <a href="docs/architecture.md"><b>Architecture</b></a>
</p>

<p align="center">
  <img src="docs/images/demo.gif" alt="Demo: opening the Traffic light example, pressing Start, the lights changing while the Serial Monitor prints Stop and Go, then the same circuit in 3D, 2D and as a schematic" width="100%">
  <br>
  <sub>Open an example, press Start, and watch your code run the circuit.</sub>
</p>

---

WireLab is a lab for microcontrollers and development boards that runs on your own computer. Put a board and parts on a breadboard, wire them up, and press **Start**: your firmware is compiled with the real toolchain and runs on an emulated chip in the browser, and the LEDs, displays, motors and sensors on the bench react to it. When it works, upload the same code to the real board over USB.

| Board | Chip | Status |
|---|---|---|
| Arduino Uno R3 | ATmega328P | ✅ Simulate and upload |
| Arduino Nano | ATmega328P | ✅ Simulate and upload |
| ESP32 DevKit V1 | ESP32 | 🚧 In progress: saved projects open, simulation is coming |

No account, no cloud. Your projects live in your own Postgres database, and once it is set up nothing is fetched from the internet.

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔌 A real bench</h3>
      Switch between <b>3D, 2D and schematic</b> views of the same circuit. Start a wire and the <b>pins that fit light up</b>. Jumper or solid-core wires, a working <b>multimeter</b>, and a library of <b>70+ parts</b>: LEDs, buttons, transistors, sensors, displays, motors and power modules.
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Real code, really running</h3>
      Sketches compile with <code>arduino-cli</code> and run on an <b>emulated ATmega328P</b> (<a href="https://github.com/wokwi/avr8js">avr8js</a>) in a Web Worker. Common libraries just work: Servo, LiquidCrystal, Adafruit SSD1306, DHT, NeoPixel, LedControl, IRremote and more.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🩺 Circuit checks</h3>
      Catches common wiring mistakes as you build and <b>estimates voltages and currents</b>, so you see when a missing resistor would cook an LED.
    </td>
    <td valign="top">
      <h3>💻 A proper editor</h3>
      Monaco editor, <b>Serial Monitor and Plotter</b>, code snippets, and a starting sketch written from your wiring. <b>Ctrl / ⌘ K</b> finds any part or action, in a light or dark theme. <b>Upload to a real board</b> over USB from Chrome or Edge.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🎓 Learn by building</h3>
      <b>18 guided projects</b> that check each step as you go, with short concept cards and a printable build sheet with the parts list and wiring table.
    </td>
    <td valign="top">
      <h3>🤖 AI assistant (optional)</h3>
      It sees your wiring, code, compile errors and the running circuit. Ask why something doesn't work, and it explains and suggests a fix. Its code is compiled and its wiring checked before you decide, and nothing changes until you apply it. Bring your own key for <b>OpenAI, Claude, Gemini, OpenRouter or Groq</b>, or stay fully local with <b>Ollama</b>. Set up several models and switch between them in the chat.
    </td>
  </tr>
</table>

> [!NOTE]
> Voltages and currents are estimates. Passing the checks doesn't prove a circuit is safe to build.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/running-2d.png" alt="An 8×8 LED matrix showing a smiley, driven by the running sketch in the 2D view"><br><sub><b>2D view</b>: a MAX7219 LED matrix answering the sketch</sub></td>
    <td width="50%" align="center"><img src="docs/images/schematic.png" alt="Schematic drawn automatically from the wiring"><br><sub><b>Schematic</b>: drawn automatically from your wiring</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/guided.png" alt="A guided project with step-by-step instructions next to the 3D bench"><br><sub><b>Guided projects</b>: every step is checked as you build</sub></td>
    <td width="50%" align="center"><img src="docs/images/projects.png" alt="The projects page: the Blink circuit drawn as a circuit board with its LED lit, one-click examples, saved projects and guided projects"><br><sub><b>Projects</b>: start from an example, or pick up your own work</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/parts.png" alt="The parts library: categories with counts and 3D pictures of each part"><br><sub><b>Parts library</b>: 71 parts, and which ones run with your sketch</sub></td>
    <td width="50%" align="center"><img src="docs/images/parts-sheet.png" alt="A part's details: whether it runs with your sketch, its supply, notes and pins"><br><sub><b>Part details</b>: supply, notes and every pin</sub></td>
  </tr>
</table>

## 🚀 Quick start

All you need is [Docker](https://docs.docker.com/get-docker/).

```sh
git clone https://github.com/hamzarehman4/wirelab.git
cd wirelab
cp .env.example .env
docker compose up -d
```

Open **<http://localhost:3000>** and pick an example to start.

> [!TIP]
> The first start builds the images and downloads the Arduino compiler, so it takes several minutes. After that it starts in seconds.

## 🎓 Guided projects

| Beginner | | | Intermediate |
|---|---|---|---|
| Blink an LED | Potentiometer dimmer | 7-segment counter | Parking sensor |
| Traffic light | Buzzer melody | Electronic dice | Weather station |
| Button and LED | Night light | Reaction game | Keypad lock |
| Fade an LED | Thermometer | Servo sweep | Real-time clock |
| | | | Automatic plant watering |
| | | | Joystick-controlled servo |

There are also 12 starter projects, from a rotary encoder counter to a 28BYJ-48 stepper motor and an IR remote.

## 🧩 How it works

```mermaid
flowchart LR
  subgraph Browser
    UI["Bench · Editor · Serial"]
    W["Web Worker<br/>emulated ATmega328P"]
    USB["Web Serial<br/>upload to a real board"]
  end
  subgraph Server["Next.js server"]
    API["API routes"]
  end
  DB[("PostgreSQL<br/>projects & versions")]
  C["Compile service<br/>arduino-cli in Docker"]
  AI["AI provider<br/>(optional)"]

  UI -- "sketch" --> API
  API -- "compile" --> C
  C -- "HEX" --> API
  API -- "HEX" --> UI
  UI --> W
  W -- "pins, serial, I²C" --> UI
  UI --> USB
  API <--> DB
  API -.-> AI
```

| Layer | Built with |
|---|---|
| Interface | Next.js 15, React 19, Tailwind CSS, Monaco editor |
| 3D bench | three.js and React Three Fiber. Every model is drawn in code, nothing is downloaded. |
| Simulation | avr8js, plus simulated devices: LCD1602, SSD1306 OLED, BMP280, DS18B20, MAX7219, TM1637 and more |
| Storage | PostgreSQL 16 with plain SQL migrations |
| Compiler | arduino-cli with the AVR core, in its own isolated container |

More detail is in [docs/architecture.md](docs/architecture.md).

## 🛠️ Development

You need Docker and Node 22.9 or newer.

```sh
npm install
cp .env.example .env
npm run services     # Postgres and the compiler, in Docker
npm run dev          # http://localhost:3000
```

`npm run dev` applies new database migrations by itself. If the whole app is already running in Docker, stop its web container first (`docker compose stop app`), because both use port 3000.

| Command | What it does |
|---|---|
| `npm test` | Unit tests. Nothing else needs to be running. |
| `npm run test:compile` | Compile service tests. The compiling ones need `arduino-cli` with `arduino:avr` and are skipped without it. |
| `npm run test:browser` | The whole app in Chrome. Run `npm run build` and `npm run services` first. |
| `npm run lint` | ESLint (Next.js and React rules) |
| `npm run build` | Production build |

To run the storage tests on a real Postgres server instead of the built-in one:
`TEST_DATABASE_URL=postgres://lab:lab@127.0.0.1:5432/lab npm test`

<details>
<summary><b>Project structure</b></summary>

```
app/               pages and API routes (projects, compile, assistant)
components/        the interface: bench, editor, panels
  three/           the 3D bench and its models
lib/               logic shared by browser and server
  avr/             the virtual board and its devices
  learn/           guided projects and their checks
  upload/          upload to a real Uno or Nano
db/migrations/     SQL migrations, applied in name order
services/compile/  sketch → HEX compile service (Docker)
test/              unit and browser tests
```

</details>

## ⚙️ Settings

All settings are in `.env`, and [.env.example](.env.example) explains each one. If port 5432, 10000 or 3000 is taken, change `POSTGRES_PORT` (and the port in `DATABASE_URL`), `COMPILE_PORT` (and `COMPILE_URL`) or `APP_PORT`.

**The AI assistant** is set up in the app: open **AI settings**, choose a provider, paste your key and pick the models. Nothing needs a restart. For a free model on your own computer, install [Ollama](https://ollama.com), get a model (`ollama pull llama3.2`) and choose Ollama; this works from Docker too (on Linux, start Ollama with `OLLAMA_HOST=0.0.0.0` so the container can reach it). You can also set a provider in `.env` with `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`.

> [!WARNING]
> **There is no sign-in.** Every port is open to this computer only. Don't put WireLab on a public address as it is: anyone who can reach it can read and change every project. Requests addressed to any name other than `localhost` or `127.0.0.1` are refused; add trusted names to `ALLOWED_HOSTS`.

## 💾 Your data

Projects are stored in the `db` Docker volume. `docker compose down` keeps them; `docker compose down -v` deletes them.

- **Back up everything:** `docker compose exec -T db pg_dump -U lab lab > backup.sql`
- **One project:** use **Download** in its menu on the Projects page. **Import** opens the file again, on this computer or another one.
- **Versions:** a snapshot is saved automatically while you edit, and you can name and restore versions from the **Versions** button.

## 🤝 Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the checks to run and how to add a part. To report a security problem, see [SECURITY.md](SECURITY.md).

## 📄 License

WireLab is released under the [MIT License](LICENSE).

<p align="center"><sub>Made for makers, students and anyone who wants to see a circuit work before building it.</sub></p>
