import { readJson, route } from "../../../lib/api";
import { listModels, testModel } from "../../../lib/ai/chat";
import { allConnections, connectionToTry, createConnection, publicConnection } from "../../../lib/ai/connections";
import { AI_LIMITS } from "../../../lib/ai/providers";
import { LabError } from "../../../lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET → { ok, connections }: the AI providers set up here. Keys stay on the server. */
export const GET = route(async (_request, db) => Response.json({ ok: true, connections: (await allConnections(db)).map(publicConnection) }));

/**
 * POST { provider, url?, name?, apiKey?, models } saves a provider → { connection }.
 * POST { op: "models", … } asks the provider for its models → { models }, and
 * POST { op: "test", …, model } asks that model for one word → { ms }: both for the form's values,
 * or with `id` for a saved provider (whose key is used when none is typed).
 */
export const POST = route(async (request, db) => {
  const body = await readJson(request, 20_000);
  if (body.op === "models") {
    const c = await connectionToTry(db, body);
    return Response.json({ ok: true, models: await listModels(c, { keyCheck: c.keyCheck }) });
  }
  if (body.op === "test") {
    const model = String(body.model || "").trim();
    if (!model || model.length > AI_LIMITS.model) throw new LabError(400, "Choose a model to test.");
    return Response.json({ ok: true, ...(await testModel({ ...(await connectionToTry(db, body)), model }, { signal: request.signal })) });
  }
  return Response.json({ ok: true, connection: await createConnection(db, body) }, { status: 201 });
});
