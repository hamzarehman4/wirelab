# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately through **Report a vulnerability** on the repository's [Security tab](https://github.com/hamzarehman4/wirelab/security), with the steps to reproduce it and what an attacker could do.

You'll get a reply within a week. Once a fix is released, the report can be made public, with credit if you want it.

## Supported versions

Only the latest commit on `main` gets security fixes.

## How WireLab is meant to run

WireLab has **no sign-in**. It is built to run on your own computer, and its design assumes that:

- Every port (web app 3000, compiler 10000, Postgres 5432) listens on `127.0.0.1` only.
- The web app answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]`, plus any names in `ALLOWED_HOSTS`. This blocks websites that point their own domain at your computer (DNS rebinding).
- Requests that carry another website's `Origin` are refused.
- The compiler needs a shared token, compiles as an unprivileged user under a time limit, and refuses sketches that include files outside the sketch.

Putting WireLab on a public address as it is lets anyone who can reach it read and change every project. If you expose it, put it behind a reverse proxy that requires sign-in, and change `POSTGRES_PASSWORD` and `COMPILE_TOKEN` from their defaults.

Problems that need WireLab to be exposed against this advice are still worth reporting, but are lower priority.
