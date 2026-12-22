# Lab compile service

Compiles WireLab sketches (Arduino Uno / Nano) into Intel HEX for the in-browser virtual board.
Only the Lab's own server calls it, through `/api/compile`.

- `GET /health` → `{ ok, ready, boards, cli, queue, configured }`. `ready` turns true after a warm-up compile succeeds.
- `POST /compile` with `Authorization: Bearer $COMPILE_TOKEN` and `{ board: "uno" | "nano", files: [{ name, content }] }`:
  - → `{ ok: true, hex, size, warnings, log, cached }`
  - or `{ ok: false, errors: [{ file, line, column, message, severity, inSketch }], warnings, log }`.

## Run it

```sh
docker build -t wirelab-compile .
docker run -e COMPILE_TOKEN=change-me -p 10000:10000 wirelab-compile
```

Without Docker (needs `arduino-cli` with `arduino:avr` and the libraries below):
`COMPILE_TOKEN=change-me node server.mjs`. Tests: `COMPILE_TOKEN=test node --test test.mjs`.

## Settings

| Variable | Default | |
|---|---|---|
| `COMPILE_TOKEN` | — | Required. Shared with the web app; without it every compile is refused. |
| `PORT` | 10000 | |
| `COMPILE_UID` / `COMPILE_GID` | 10001 in the image | When the server runs as root, compiles run as this user. |
| `COMPILE_HOME`, `COMPILE_WORK_DIR` | `/home/builder`, `/var/compile` | |

The web app needs `COMPILE_URL` (this service's address) and the same `COMPILE_TOKEN`.

## Safety

- The token is checked in constant time.
- Each compile:
  - runs in its own temporary folder, as an unprivileged user that can't read the server's environment;
  - gets a minimal environment (no secrets);
  - has a 60 s limit, after which its whole process group is killed.
- Source checks refuse:
  - absolute, `..` and computed `#include`;
  - `#embed`;
  - assembler `.incbin` / `.include`.
- File names are checked, and only `.ino/.h/.hpp/.c/.cpp` files are compiled.
- One build runs at a time, with a short queue. When the queue is full, the service returns 503.
- Results are cached in memory by content hash. Only real results are kept: a success, or errors caused by the sketch.
- Compiling never runs the student's code.

## Libraries in the image

arduino-cli with the `arduino:avr` core, and the libraries listed (with pinned versions) in the
[Dockerfile](Dockerfile). To add one, add it and its dependencies to that list and rebuild.

## Hosting

`docker compose up` in the project's root starts it with everything else. On its own, the image runs
on any host that runs containers; the health check path is `/health`.
