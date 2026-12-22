<p align="center"><img src="public/wirelab-logo.png" alt="WireLab" width="280"></p>

# WireLab

Build Arduino circuits on a 3D breadboard, write the code, and run it on screen before you wire real parts. It runs on your own computer: no account, and your projects stay in your own Postgres database.

- **Bench** — 3D, 2D and schematic views, jumper wires, a multimeter, and a parts library with sensors, displays and motors
- **Simulation** — your compiled sketch runs on an emulated ATmega328P (Arduino Uno and Nano), and the parts on the bench answer it
- **Circuit checks** — common wiring mistakes, plus estimated voltages and currents
- **Code** — editor, Serial Monitor and Plotter, a starting sketch written from your wiring, upload to a real board over USB (Chrome or Edge)
- **Learning** — 18 guided projects that check each step as you build
- **AI assistant** (optional) — with any OpenAI-compatible provider, or a local model through Ollama

Voltages and currents are estimates, and passing the checks doesn't prove a circuit is safe.

## Run it

You need [Docker](https://docs.docker.com/get-docker/).

```sh
cp .env.example .env
docker compose up -d
```

Open <http://localhost:3000>. The first start builds the images and downloads the Arduino compiler, so it takes several minutes.

## Work on the code

You also need Node 22.9 or newer.

```sh
npm install
cp .env.example .env
npm run services     # Postgres and the compiler, in Docker
npm run dev          # http://localhost:3000
```

`npm run dev` applies new database migrations by itself. If the whole Lab is already running in Docker, stop its web app first (`docker compose stop app`), because both use port 3000.

| Command | What it does |
|---|---|
| `npm test` | Unit tests. Nothing else needs to be running. |
| `npm run test:compile` | Compile service tests. The compiling ones need `arduino-cli` with `arduino:avr` and are skipped without it. |
| `npm run test:browser` | The whole Lab in Chrome. Run `npm run build` and `npm run services` first. |
| `npm run build` | Production build |

To run the storage tests on a real server instead of the built-in one:
`TEST_DATABASE_URL=postgres://lab:lab@127.0.0.1:5432/lab npm test`

## Settings

All settings are in `.env`; [.env.example](.env.example) explains each one. If port 5432, 10000 or 3000 is taken, change `POSTGRES_PORT` (and the port in `DATABASE_URL`), `COMPILE_PORT` (and `COMPILE_URL`) or `APP_PORT`.

**There is no sign-in.** Every port is open to this computer only. Don't put the Lab on a public address as it is: anyone who can reach it can read and change every project.

## Your data

Projects are in the `db` Docker volume. `docker compose down` keeps them; `docker compose down -v` deletes them.

- Back up everything: `docker compose exec -T db pg_dump -U lab lab > backup.sql`
- One project: **Download** in its menu on the Projects page. **Import** opens the file again, here or on another computer.

## How it's built

See [docs/architecture.md](docs/architecture.md).

## License

[MIT](LICENSE)
