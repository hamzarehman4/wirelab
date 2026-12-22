/** Shared request handling for /api/*: the database, one error shape, JSON bodies. Server only. */
import { getDb } from "./db.js";
import { LabError } from "./errors.js";

const DB_DOWN = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "57P01", "57P03", "NO_DATABASE_URL"]);

/**
 * The Lab has no accounts and is meant for your own computer, so other websites open in the same
 * browser must not be able to change projects: a request that carries another site's Origin is refused.
 */
export function checkOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  let host = "";
  try {
    host = new URL(origin).host;
  } catch {
    /* "null" and other opaque origins */
  }
  if (host !== (request.headers.get("x-forwarded-host") || request.headers.get("host"))) throw new LabError(403, "This request came from another website.");
}

/** Wrap a route: `fn(request, db, params)` returns a Response; errors become { ok: false, error }. */
export function route(fn) {
  return async (request, ctx) => {
    try {
      checkOrigin(request);
      return await fn(request, getDb(), ctx?.params ? await ctx.params : {});
    } catch (e) {
      return failed(e);
    }
  };
}

export function failed(e) {
  if (e instanceof LabError) return Response.json({ ok: false, error: e.message, ...e.extra }, { status: e.status });
  if (e?.code === "42P01") return Response.json({ ok: false, error: "The database isn't set up yet. Run: npm run db:migrate" }, { status: 503 });
  // A refused connection to "localhost" arrives as an AggregateError with the code on each attempt.
  if (DB_DOWN.has(e?.code) || e?.errors?.some?.((x) => DB_DOWN.has(x.code)) || /connection t(erminated|imeout)|timeout exceeded when trying to connect/i.test(e?.message || "")) {
    console.warn("[db] unreachable:", e.message || e.code);
    return Response.json({ ok: false, error: "Can't reach the database. Check that Postgres is running, then try again." }, { status: 503 });
  }
  console.warn("[api] request failed:", e?.message || e);
  return Response.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
}

/** JSON body with a size cap (circuits + code stay well under it). */
export async function readJson(request, maxBytes = 1_500_000) {
  const text = await request.text();
  if (text.length > maxBytes) throw new LabError(413, "This project is too large to save.");
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new LabError(400, "Invalid request.");
  return body;
}
