import { readJson, route } from "../../../lib/api";
import { createProject, duplicateProject, importProject, listProjects, restoreProject } from "../../../lib/store";

export const dynamic = "force-dynamic";

/** GET — projects, newest first. GET ?deleted=1 — recently deleted (restorable for 30 days). */
export const GET = route(async (request, db) => {
  const deleted = new URL(request.url).searchParams.get("deleted") === "1";
  return Response.json({ ok: true, projects: await listProjects(db, { deleted }) });
});

/**
 * POST { name?, board, starter? } — new project. POST { board, guide } — a guided project.
 * POST { op: "duplicate", id } — copy a project.
 * POST { op: "restore", id } — bring back a deleted project.
 * POST { op: "import", file } — add a project from a downloaded project file.
 */
export const POST = route(async (request, db) => {
  const body = await readJson(request);
  if (body.op === "duplicate") return Response.json({ ok: true, project: await duplicateProject(db, body.id) });
  if (body.op === "restore") return Response.json({ ok: true, project: await restoreProject(db, body.id) });
  if (body.op === "import") return Response.json({ ok: true, ...(await importProject(db, body.file)) }, { status: 201 });
  const project = await createProject(db, { name: body.name, description: body.description, board: body.board, starter: body.starter, guide: body.guide });
  return Response.json({ ok: true, project }, { status: 201 });
});
