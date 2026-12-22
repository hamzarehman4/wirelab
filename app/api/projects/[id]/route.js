import { readJson, route } from "../../../../lib/api";
import { deleteProject, getProject, saveProject } from "../../../../lib/store";

export const dynamic = "force-dynamic";

/** GET — the whole project (circuit + files). */
export const GET = route(async (_request, db, { id }) => Response.json({ ok: true, project: await getProject(db, id) }));

/**
 * PATCH { revision, name?, description?, board?, circuit?, files? } — save. The server cleans the
 * circuit and files; anything it had to drop comes back in `dropped`. 409 when another tab saved.
 */
export const PATCH = route(async (request, db, { id }) => {
  const { project, dropped } = await saveProject(db, id, await readJson(request));
  return Response.json({ ok: true, revision: project.revision, updatedAt: project.updatedAt, dropped });
});

/** DELETE — move to Recently deleted (restorable for 30 days). */
export const DELETE = route(async (_request, db, { id }) => Response.json({ ok: true, ...(await deleteProject(db, id)) }));
