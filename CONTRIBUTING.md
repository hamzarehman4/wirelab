# Contributing to WireLab

Thanks for helping. Bug reports, new parts, guided projects, fixes and docs are all welcome.

## Set up

You need Docker and Node 22.9 or newer.

```sh
npm install
cp .env.example .env
npm run services     # Postgres and the compiler, in Docker
npm run dev          # http://localhost:3000
```

## Before you open a pull request

```sh
npm run lint
npm test
npm run build
```

If you changed the interface, also run the browser tests (they need `npm run build` and `npm run services` first):

```sh
npm run test:browser
```

CI runs lint, the unit tests, the compile service tests and a production build on every pull request.

## Rules the code keeps

These are explained in [docs/architecture.md](docs/architecture.md). The short version:

- **Parts and boards are defined in one place:** `lib/components.js`, `lib/parts/` and `lib/boards.js`. The editor, checks, simulation and assistant all read them, so a new part goes there first.
- **The circuit and its drawing are separate.** Checks and simulation never read coordinates.
- **Edits return a new document** (`lib/ops.js`); nothing is changed in place.
- **Database changes are new files** in `db/migrations/`, such as `002_name.sql`. Never edit a migration that has been released.

## Adding a part

1. Define it in `lib/parts/` (or `lib/components.js`): pins, category, properties.
2. If a sketch can talk to it, add its device model in `lib/avr/devices/`.
3. Add tests in `test/`, and a fixture sketch in `test/fixtures/` if it runs code.

## Pull requests

- Keep each pull request to one change, and explain what it does and why.
- Add or update tests for what you changed.
- Screenshots help a lot for anything visible.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
