/** Projects in Postgres: create, save, versions, trash, limits, import / export. */
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";

import { LAB_LIMITS } from "../lib/constants.js";
import { createStarter } from "../lib/templates.js";
import {
  createProject,
  deleteProject,
  duplicateProject,
  exportProject,
  getProject,
  importProject,
  listProjects,
  listVersions,
  restoreProject,
  restoreVersion,
  saveNamedVersion,
  saveProject
} from "../lib/store.js";
import { migrate } from "../scripts/migrate.mjs";
import { testDatabase } from "./database.mjs";

let t;
let db;
before(async () => {
  t = await testDatabase();
  db = t.db;
});
after(() => t.close());
beforeEach(() => db.query("TRUNCATE projects CASCADE"));

const status = (code, re = /./) => (e) => e.status === code && re.test(e.message);
const age = (id, days) => db.query("UPDATE projects SET deleted_at = now() - $2 * interval '1 day' WHERE id = $1", [id, days]);

test("migrations run once; running them again changes nothing", async () => {
  const client = await db.connect();
  assert.deepEqual(await migrate(client), []);
  client.release();
});

test("a project comes back exactly as it was saved, with ISO dates", async () => {
  const p = await createProject(db, { name: "  My   lamp ", board: "arduino-uno", starter: "blink" });
  assert.equal(p.name, "My lamp");
  assert.equal(p.revision, 1);
  assert.match(p.createdAt, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.deepEqual(p.circuit, createStarter("arduino-uno", "blink").circuit);
  const files = [{ name: "sketch.ino", content: 'void setup() { Serial.println("ü 漢字 \\\\ \' $1"); }\n' }, { name: "pins.h", content: "" }];
  const { project } = await saveProject(db, p.id, { revision: 1, files });
  assert.equal(project.revision, 2);
  assert.deepEqual((await getProject(db, p.id)).files, files);
  assert.deepEqual((await getProject(db, p.id)).circuit, p.circuit, "a save only touches what it carries");
});

test("a NUL character in a file can't break saving", async () => {
  const p = await createProject(db, {});
  await saveProject(db, p.id, { revision: 1, files: [{ name: "a.ino", content: "a\0b" }] });
  assert.equal((await getProject(db, p.id)).files[0].content, "ab");
});

test("a save from a stale tab is refused and says what the newer revision is", async () => {
  const p = await createProject(db, { name: "A" });
  await saveProject(db, p.id, { revision: 1, name: "B" });
  await assert.rejects(saveProject(db, p.id, { revision: 1, name: "C" }), (e) => e.status === 409 && e.extra.revision === 2);
  assert.equal((await getProject(db, p.id)).name, "B");
});

test("two saves at the same moment: exactly one wins", async () => {
  if (!t.real) return; // PGlite has a single connection, so nothing can overlap there
  const p = await createProject(db, { name: "A" });
  const out = await Promise.allSettled([1, 2, 3, 4].map((n) => saveProject(db, p.id, { revision: 1, name: `N${n}` })));
  assert.equal(out.filter((o) => o.status === "fulfilled").length, 1);
  assert.ok(out.filter((o) => o.status === "rejected").every((o) => o.reason.status === 409));
});

test("bad saves are refused with a clear message and write nothing", async () => {
  const p = await createProject(db, { name: "A" });
  await assert.rejects(saveProject(db, p.id, { name: "B" }), status(400, /revision/));
  await assert.rejects(saveProject(db, p.id, { revision: 1 }), status(400, /Nothing/));
  await assert.rejects(saveProject(db, p.id, { revision: 1, name: "  " }), status(400, /name/));
  await assert.rejects(saveProject(db, p.id, { revision: 1, board: "toaster" }), status(400, /board/));
  await assert.rejects(saveProject(db, p.id, { revision: 1, circuit: { schemaVersion: 99 } }), status(409));
  for (const id of ["nope", "' OR 1=1 --", undefined, "00000000-0000-4000-8000-000000000001"]) await assert.rejects(getProject(db, id), status(404));
  assert.equal((await getProject(db, p.id)).revision, 1);
});

test("versions: automatic at most every few minutes, named ones on request, restore can be undone", async () => {
  const p = await createProject(db, { name: "A" });
  const sketch = (s) => [{ name: "a.ino", content: s }];
  await saveProject(db, p.id, { revision: 1, files: sketch("one") });
  await saveProject(db, p.id, { revision: 2, files: sketch("two") });
  assert.deepEqual((await listVersions(db, p.id)).map((v) => v.reason), ["auto"], "the second save came too soon for another");

  const named = await saveNamedVersion(db, p.id, "Works");
  await saveProject(db, p.id, { revision: 3, files: sketch("three") });
  await assert.rejects(restoreVersion(db, p.id, named.id, 3), status(409));
  const back = await restoreVersion(db, p.id, named.id, 4);
  assert.equal(back.files[0].content, "two");
  assert.equal(back.revision, 5);
  const list = await listVersions(db, p.id);
  assert.deepEqual(list.map((v) => v.reason), ["before-restore", "named", "auto"]);
  assert.equal((await restoreVersion(db, p.id, list[0].id, 5)).files[0].content, "three");

  const other = await createProject(db, {});
  await assert.rejects(restoreVersion(db, other.id, named.id, 1), status(404, /Version/), "a version of another project");
  assert.equal((await listVersions(db, other.id)).length, 0, "a failed restore leaves no version behind");
});

test("only the newest versions are kept", async () => {
  const p = await createProject(db, {});
  for (let i = 0; i < LAB_LIMITS.versionsKept + 3; i += 1) await saveNamedVersion(db, p.id, `v${i}`);
  const { rows } = await db.query("SELECT label FROM project_versions ORDER BY created_at");
  assert.equal(rows.length, LAB_LIMITS.versionsKept);
  assert.equal(rows[0].label, "v3");
});

test("deleted projects can be restored for 30 days, then they and their versions are gone", async () => {
  const a = await createProject(db, { name: "A" });
  const b = await createProject(db, { name: "B" });
  await saveNamedVersion(db, b.id, "x");
  await deleteProject(db, a.id);
  await deleteProject(db, b.id);
  await assert.rejects(getProject(db, a.id), status(404));
  await assert.rejects(deleteProject(db, a.id), status(404));
  await age(a.id, 29);
  await age(b.id, 31);
  assert.deepEqual((await listProjects(db, { deleted: true })).map((p) => p.name), ["A"]);
  assert.equal((await db.query("SELECT 1 FROM project_versions")).rows.length, 0);
  assert.equal((await restoreProject(db, a.id)).deletedAt, null);
  assert.deepEqual((await listProjects(db)).map((p) => p.name), ["A"]);
});

test("limits: a full list or a full trash stops new projects; restoring only needs room in the list", async () => {
  const fill = (n, deleted) => db.query(`INSERT INTO projects (name, board, deleted_at) SELECT 'P', 'arduino-uno', ${deleted ? "now()" : "NULL"} FROM generate_series(1, $1::int)`, [n]);
  const p = await createProject(db, {});
  await fill(LAB_LIMITS.trashed, true);
  await assert.rejects(createProject(db, {}), status(409, /deleted 500 projects/));
  await assert.rejects(duplicateProject(db, p.id), status(409));
  const [gone] = await listProjects(db, { deleted: true });
  await restoreProject(db, gone.id);
  await db.query("TRUNCATE projects CASCADE");
  await fill(LAB_LIMITS.projects, false);
  await assert.rejects(createProject(db, {}), status(409, /up to 500 projects/));
});

test("guided projects start with their guide, listed for Continue; wrong boards and unknown ids are refused", async () => {
  await createProject(db, { board: "arduino-nano", guide: "fade" });
  const [p] = await listProjects(db);
  assert.deepEqual(p.guide, { id: "fade", done: 0, completed: false });
  await assert.rejects(createProject(db, { board: "esp32-devkit", guide: "fade" }), status(400, /Uno or Nano/));
  await assert.rejects(createProject(db, { board: "arduino-uno", guide: "nope" }), status(400, /Unknown guided project/));
});

test("a downloaded project imports as an identical new project; bad files are refused, bad parts reported", async () => {
  const p = await createProject(db, { name: "Traffic", board: "arduino-uno", starter: "traffic-light" });
  const file = JSON.parse(JSON.stringify(await exportProject(db, p.id)));
  const { project, dropped } = await importProject(db, file);
  assert.notEqual(project.id, p.id);
  assert.deepEqual(dropped, []);
  assert.deepEqual([project.name, project.board, project.circuit, project.files], [p.name, p.board, p.circuit, p.files]);
  for (const bad of [null, {}, { ...file, format: "x" }, { ...file, version: 2 }, { ...file, board: "toaster" }]) await assert.rejects(importProject(db, bad), status(400));
  const odd = await importProject(db, { ...file, circuit: { ...file.circuit, components: [...file.circuit.components, { id: "x1", type: "warp-core" }] } });
  assert.equal(odd.dropped.length, 1);
});

test("a copy keeps the name readable and within the limit", async () => {
  const p = await createProject(db, { name: "x".repeat(80) });
  const copy = await duplicateProject(db, p.id);
  assert.equal(copy.name.length, 80);
  assert.match(copy.name, / \(copy\)$/);
  assert.equal(copy.circuit, undefined);
});
