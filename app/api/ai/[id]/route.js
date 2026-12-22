import { readJson, route } from "../../../../lib/api";
import { deleteConnection, updateConnection } from "../../../../lib/ai/connections";

export const dynamic = "force-dynamic";

/** PATCH { name?, url?, apiKey?, models? } → { connection }. No key keeps the saved one; null removes it. */
export const PATCH = route(async (request, db, { id }) => Response.json({ ok: true, connection: await updateConnection(db, id, await readJson(request, 20_000)) }));

export const DELETE = route(async (_request, db, { id }) => {
  await deleteConnection(db, id);
  return Response.json({ ok: true });
});
