/** Browser calls to /api. Errors carry the server's message, status and extra fields. */

export class LabApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body || {};
  }
}

export async function labFetch(path, { method = "GET", body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store"
    });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    throw new LabApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok || data?.ok === false) {
    throw new LabApiError(data?.error || `Request failed (${res.status}).`, res.status, data);
  }
  return data;
}
