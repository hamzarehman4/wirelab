import { readJson, route } from "../../../../../lib/api";
import { LabError } from "../../../../../lib/errors";
import { listVersions, restoreVersion, saveNamedVersion } from "../../../../../lib/store";

export const dynamic = "force-dynamic";

/** GET — saved versions, newest first. */
export const GET = route(async (_request, db, { id }) => Response.json({ ok: true, versions: await listVersions(db, id) }));

/**
 * POST { op: "save", label } — keep the current state as a named version.
 * POST { op: "restore", versionId, revision } — put a version back (current state is kept first).
 */
export const POST = route(async (request, db, { id }) => {
  const body = await readJson(request, 20_000);
  if (body.op === "save") return Response.json({ ok: true, version: await saveNamedVersion(db, id, body.label) });
  if (body.op === "restore") return Response.json({ ok: true, project: await restoreVersion(db, id, body.versionId, body.revision) });
  throw new LabError(400, "Unknown op");
});
