# Architecture

```
Browser (components/)                          Server (app/api/, lib/)
─────────────────────                          ───────────────────────
LabWorkspace: circuit, files, board            api.js        origin check, one error shape
 ├ Scene3D / CircuitCanvas / SchematicView     store.js      projects and versions in Postgres
 ├ LibraryPanel, Inspector, Run, Guide         compile.js  ─→ services/compile (arduino-cli, Docker)
 ├ CodeEditor (Monaco), Serial, Plotter        assistant.js ─→ the AI provider you set up (optional)
 ├ useRun ─→ Web Worker (lib/avr, avr8js)
 └ useUpload ─→ Web Serial (lib/upload)
```

Most of `lib/` is plain JavaScript that runs in both the browser and the server.

## Rules the code keeps

- **One source of truth for parts:** `lib/components.js` and `lib/parts/` (parts), `lib/boards.js` (boards). The editor, checks, simulation and assistant all read them.
- **Circuit and drawing are separate.** `components` and `connections` say what is wired; `layout` says where it's drawn. Checks and simulation never read coordinates.
- **Editing never changes a document in place.** `lib/ops.js` returns a new one; undo keeps the old ones.
- **Every save is cleaned** by `lib/schema.js`: unknown parts, bad pins and anything over the limits are dropped and reported. A document from a newer version is refused.
- **Two tabs can't overwrite each other.** A save carries the revision it started from; an older one gets a 409.

## Where things are

| Path | What |
|---|---|
| `lib/constants.js` | Grid size, limits, wire colours, document version |
| `lib/breadboard.js`, `geometry.js`, `netlist.js` | Breadboard buses, pin positions, what is connected to what |
| `lib/validate.js` | Wiring checks |
| `lib/dc.js`, `dcModels.js` | Circuit estimate: steady voltages and currents |
| `lib/codeLink.js`, `codegen.js` | Reading a sketch against the wiring; writing one from it |
| `lib/avr/` | The virtual board; `devices/` are the modules a sketch can talk to |
| `lib/upload/` | Upload to a real Uno or Nano, and the guard that refuses other boards |
| `lib/learn/` | Guided projects, their checks and concept cards |
| `lib/templates.js` | Starter projects and code snippets |
| `components/LabWorkspace.jsx` | The project screen: the bench fills the window, the panels float on it; `insets` tells the views what is covered |
| `components/CommandPalette.jsx`, `lib/search.js` | The Ctrl / ⌘ K search |
| `lib/suggestPins.js` | The pins lit up while a wire is drawn |
| `lib/assistant.js`, `lib/assistantParse.js` | What the AI model is told about the project, and how its suggestions are read |
| `lib/assistantCheck.js` | What a suggestion would fix or break, worked out before the user applies it |
| `lib/ai/` | The AI providers, their saved keys, and how each is spoken to |
| `lib/theme.js`, `app/globals.css` | Light and dark: every themed colour is a CSS variable |
| `components/three/` | The 3D bench; models are drawn in code, nothing is downloaded |
| `db/migrations/` | SQL files, applied once each in name order by `scripts/migrate.mjs` |
| `services/compile/` | Sketch → HEX, isolated in its own container |

## Database

`projects` holds one row per project: the circuit and files as `jsonb`, and a `revision` that goes up on every save. Deleting sets `deleted_at`; the project can be restored for 30 days and is then removed.

`project_versions` holds snapshots: automatic (at most every 10 minutes while editing), named, and one taken before each restore. The newest 40 per project are kept.

`ai_connections` holds the AI providers set up in the app, with their keys and chosen models.

To change the database, add a new file such as `db/migrations/003_name.sql`. Don't edit one that has been released.

## API

Errors are `{ ok: false, error }` with a message that can be shown as it is.

| Request | Does |
|---|---|
| `GET /api/projects` (`?deleted=1`) | List |
| `POST /api/projects` | Create `{ name?, board, starter? }` or `{ board, guide }`; or `{ op: "duplicate" \| "restore", id }`, `{ op: "import", file }` |
| `GET`, `PATCH`, `DELETE /api/projects/:id` | Open, save `{ revision, … }`, delete |
| `GET /api/projects/:id/export` | Download as a file |
| `GET`, `POST /api/projects/:id/versions` | List; `{ op: "save", label }` or `{ op: "restore", versionId, revision }` |
| `GET`, `POST /api/compile` | Is the compiler ready; compile `{ board, files }` |
| `GET`, `POST /api/ai` | List the AI providers (never their keys); save one, or `{ op: "models" }` / `{ op: "test", model }` to try it |
| `PATCH`, `DELETE /api/ai/:id` | Change or remove a provider |
| `POST /api/assistant` | Ask `{ projectId, message, model?, history?, now? }` (server-sent events); `now` is what the browser sees: compile errors, readings |
