/**
 * Projects in Postgres (server only). Every document is cleaned by schema.js before it's stored.
 * `db` is a pg Pool, or anything with the same query() / connect().
 */

import { getBoardProfile, DEFAULT_BOARD_ID } from "./boards.js";
import { CIRCUIT_SCHEMA_VERSION, LAB_LIMITS } from "./constants.js";
import { inTransaction } from "./db.js";
import { LabError } from "./errors.js";
import { cleanDescription, cleanProjectName, sanitizeCircuit, sanitizeFiles } from "./schema.js";
import { createStarter, STARTERS, starterFits } from "./templates.js";
import { createGuided, getGuided } from "./learn/index.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUMMARY = "id, name, description, board, revision, created_at, updated_at, deleted_at";
const FULL = `${SUMMARY}, schema_version, circuit, files`;
const TRASH_DAYS = 30;

/** What a downloaded project file says it is. */
export const PROJECT_FILE_FORMAT = "electronic-lab-project";

const json = (v) => JSON.stringify(v); // pg would turn a JS array into a Postgres array
const iso = (d) => (d ? new Date(d).toISOString() : null);

function checkId(id, what = "Project") {
  if (!UUID_RE.test(String(id || ""))) throw new LabError(404, `${what} not found.`);
  return String(id);
}

function toSummary(row) {
  const out = {
    id: row.id,
    name: row.name,
    description: row.description || "",
    board: row.board,
    revision: row.revision,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    deletedAt: iso(row.deleted_at)
  };
  // Which guided project it follows (for "Continue" in the guided list).
  const g = row.guide;
  if (g && typeof g === "object" && typeof g.id === "string") out.guide = { id: g.id, done: Array.isArray(g.done) ? g.done.length : 0, completed: Boolean(g.completedAt) };
  return out;
}

const toProject = (row) => ({ ...toSummary(row), schemaVersion: row.schema_version, circuit: row.circuit, files: row.files });
const toVersion = (v) => ({ id: v.id, revision: v.revision, label: v.label, reason: v.reason, createdAt: iso(v.created_at) });

export async function listProjects(db, { deleted = false } = {}) {
  await db.query(`DELETE FROM projects WHERE deleted_at < now() - interval '${TRASH_DAYS} days'`);
  const { rows } = await db.query(
    deleted
      ? `SELECT ${SUMMARY} FROM projects WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`
      : `SELECT ${SUMMARY}, circuit->'guide' AS guide FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC`
  );
  return rows.map(toSummary);
}

/** Room for one more project. Deleted ones still take space until they're cleared, so they have a cap too. */
async function checkRoom(db, { restoring = false } = {}) {
  const { rows } = await db.query("SELECT count(*) FILTER (WHERE deleted_at IS NULL)::int AS active, count(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS trashed FROM projects");
  const { active, trashed } = rows[0];
  if (active >= LAB_LIMITS.projects) throw new LabError(409, `You can keep up to ${LAB_LIMITS.projects} projects. Delete one to make room.`);
  if (!restoring && trashed >= LAB_LIMITS.trashed) {
    throw new LabError(409, `You've deleted ${trashed} projects in the last ${TRASH_DAYS} days. They're cleared ${TRASH_DAYS} days after deletion; you can add new ones as they clear.`);
  }
}

async function insertProject(db, { name, description, board, circuit, files }) {
  await checkRoom(db);
  const { rows } = await db.query(
    `INSERT INTO projects (name, description, board, schema_version, circuit, files) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${FULL}`,
    [name, description, board, CIRCUIT_SCHEMA_VERSION, json(circuit), json(files)]
  );
  return toProject(rows[0]);
}

/**
 * @param {{ name?: string; description?: string; board?: string; starter?: string; guide?: string }} input
 */
export async function createProject(db, input = {}) {
  const board = getBoardProfile(input.board) ? String(input.board) : DEFAULT_BOARD_ID;
  // A guided project (lib/learn): its own starting circuit and sketch, and the guide recorded.
  const guided = input.guide ? createGuided(board, input.guide) : null;
  if (input.guide && !guided) throw new LabError(400, getGuided(input.guide) ? "That guided project runs on the Arduino Uno or Nano." : "Unknown guided project.");
  const starter = starterFits(input.starter, board) ? input.starter : "empty";
  const name = cleanProjectName(input.name) || guided?.name || STARTERS.find((s) => s.id === starter && s.id !== "empty")?.label || "Untitled project";
  const { circuit, files } = guided || createStarter(board, starter);
  return insertProject(db, { name, description: cleanDescription(input.description), board, circuit, files });
}

const cleanCircuit = (raw) => {
  try {
    return sanitizeCircuit(raw);
  } catch (e) {
    throw new LabError(e.status || 400, e.message);
  }
};

/** Add a project from a downloaded file ({ format, version, name, description, board, circuit, files }). */
export async function importProject(db, file) {
  if (file?.format !== PROJECT_FILE_FORMAT) throw new LabError(400, "That isn't a WireLab project file.");
  if (file.version !== 1) throw new LabError(400, "This project file was made by a newer version of the Lab.");
  if (!getBoardProfile(file.board)) throw new LabError(400, "This project uses a board the Lab doesn't know.");
  const c = cleanCircuit(file.circuit);
  const f = sanitizeFiles(file.files);
  const project = await insertProject(db, {
    name: cleanProjectName(file.name) || "Imported project",
    description: cleanDescription(file.description),
    board: String(file.board),
    circuit: c.circuit,
    files: f.files
  });
  return { project, dropped: [...c.dropped, ...f.dropped] };
}

export async function exportProject(db, id) {
  const p = await getProject(db, id);
  return { format: PROJECT_FILE_FORMAT, version: 1, name: p.name, description: p.description, board: p.board, circuit: p.circuit, files: p.files };
}

async function loadRow(db, id, { lock = false } = {}) {
  const { rows } = await db.query(`SELECT ${FULL} FROM projects WHERE id = $1 AND deleted_at IS NULL${lock ? " FOR UPDATE" : ""}`, [checkId(id)]);
  if (!rows[0]) throw new LabError(404, "Project not found.");
  return rows[0];
}

export async function getProject(db, id) {
  return toProject(await loadRow(db, id));
}

async function insertVersion(db, row, reason, label = "") {
  const { rows } = await db.query(
    `INSERT INTO project_versions (project_id, revision, label, reason, board, schema_version, circuit, files)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, revision, label, reason, created_at`,
    [row.id, row.revision, String(label || "").trim().slice(0, 80), reason, row.board, row.schema_version, json(row.circuit), json(row.files)]
  );
  // Keep the newest versions only.
  await db.query("DELETE FROM project_versions WHERE id IN (SELECT id FROM project_versions WHERE project_id = $1 ORDER BY created_at DESC OFFSET $2)", [row.id, LAB_LIMITS.versionsKept]);
  return toVersion(rows[0]);
}

const conflict = (row) => new LabError(409, "This project was changed in another tab or window.", { revision: row.revision, updatedAt: iso(row.updated_at) });

/** Check and clean a save; returns the columns to write and what had to be dropped. */
function cleanSave(input) {
  const cols = {};
  const dropped = [];
  if (input.name !== undefined) {
    cols.name = cleanProjectName(input.name);
    if (!cols.name) throw new LabError(400, "Give the project a name.");
  }
  if (input.description !== undefined) cols.description = cleanDescription(input.description);
  if (input.board !== undefined) {
    if (!getBoardProfile(input.board)) throw new LabError(400, "Unknown board.");
    cols.board = String(input.board);
  }
  if (input.circuit !== undefined) {
    const res = cleanCircuit(input.circuit);
    cols.circuit = json(res.circuit);
    cols.schema_version = CIRCUIT_SCHEMA_VERSION;
    dropped.push(...res.dropped);
  }
  if (input.files !== undefined) {
    const res = sanitizeFiles(input.files);
    cols.files = json(res.files);
    dropped.push(...res.dropped);
  }
  if (!Object.keys(cols).length) throw new LabError(400, "Nothing to save.");
  return { cols, dropped };
}

async function writeSave(tx, id, revision, cols) {
  const keys = Object.keys(cols); // fixed column names from cleanSave, never from the request
  const { rows } = await tx.query(
    `UPDATE projects SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(", ")}, revision = revision + 1, updated_at = now()
     WHERE id = $1 AND revision = $2 AND deleted_at IS NULL RETURNING ${FULL}`,
    [checkId(id), revision, ...keys.map((k) => cols[k])]
  );
  if (!rows[0]) throw conflict(await loadRow(tx, id));
  return rows[0];
}

/**
 * Save edits. `revision` must be the revision the editor loaded; if another tab saved in between,
 * nothing is written and a 409 carries the newer revision.
 * @param {{ revision: number; name?: string; description?: string; board?: string; circuit?: unknown; files?: unknown }} input
 */
export async function saveProject(db, id, input) {
  const revision = Number(input?.revision);
  if (!Number.isInteger(revision) || revision < 1) throw new LabError(400, "Missing revision.");
  const { cols, dropped } = cleanSave(input);
  return inTransaction(db, async (tx) => {
    const row = await writeSave(tx, id, revision, cols);
    // An automatic version at most every few minutes while someone edits.
    const { rows } = await tx.query("SELECT 1 FROM project_versions WHERE project_id = $1 AND created_at > now() - $2 * interval '1 millisecond' LIMIT 1", [row.id, LAB_LIMITS.autoVersionEveryMs]);
    if (!rows.length) await insertVersion(tx, row, "auto");
    return { project: toProject(row), dropped };
  });
}

export async function deleteProject(db, id) {
  const { rows } = await db.query("UPDATE projects SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING id", [checkId(id)]);
  if (!rows[0]) throw new LabError(404, "Project not found.");
  return { id: rows[0].id };
}

export async function restoreProject(db, id) {
  checkId(id);
  await checkRoom(db, { restoring: true });
  const { rows } = await db.query(`UPDATE projects SET deleted_at = NULL, updated_at = now() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING ${SUMMARY}`, [id]);
  if (!rows[0]) throw new LabError(404, "Project not found.");
  return toSummary(rows[0]);
}

export async function duplicateProject(db, id) {
  const row = await loadRow(db, id);
  const copy = await insertProject(db, { ...row, name: cleanProjectName(`${row.name.slice(0, LAB_LIMITS.nameLength - 7)} (copy)`) });
  const { circuit, files, schemaVersion, ...summary } = copy;
  return summary;
}

export async function listVersions(db, id) {
  await loadRow(db, id);
  const { rows } = await db.query("SELECT id, revision, label, reason, created_at FROM project_versions WHERE project_id = $1 ORDER BY created_at DESC LIMIT $2", [id, LAB_LIMITS.versionsKept]);
  return rows.map(toVersion);
}

export async function saveNamedVersion(db, id, label) {
  return insertVersion(db, await loadRow(db, id), "named", String(label || "").trim() || "Saved version");
}

/** Put a saved version back. The current state is kept as a version first, so restore is undoable. */
export async function restoreVersion(db, id, versionId, revision) {
  checkId(versionId, "Version");
  return inTransaction(db, async (tx) => {
    const row = await loadRow(tx, id, { lock: true });
    if (Number(revision) !== row.revision) throw conflict(row);
    const { rows } = await tx.query("SELECT board, circuit, files FROM project_versions WHERE id = $1 AND project_id = $2", [versionId, id]);
    if (!rows[0]) throw new LabError(404, "Version not found.");
    await insertVersion(tx, row, "before-restore", "Before restoring");
    const { cols } = cleanSave(rows[0]);
    return toProject(await writeSave(tx, id, row.revision, cols));
  });
}
