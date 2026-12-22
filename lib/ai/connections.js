/**
 * The AI providers set up in AI settings (server only), plus the one in .env if there is one.
 * A key comes in once and is only ever sent to its own provider: what the browser gets back is
 * whether there is one and its last four characters.
 */
import { LabError } from "../errors.js";
import { AI_LIMITS, cleanBaseUrl, getProvider, isPrivateHost } from "./providers.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The id of the connection described by AI_BASE_URL, AI_MODEL and AI_API_KEY. */
export const ENV_ID = "env";

const text = (v) => (typeof v === "string" ? v.trim() : "");

const fromRow = (row) => {
  const provider = getProvider(row.provider) || getProvider("custom");
  return { id: row.id, provider: provider.id, name: row.name, api: provider.api, url: row.base_url || provider.url, apiKey: row.api_key, models: Array.isArray(row.models) ? row.models : [] };
};

function envConnection(env) {
  const url = cleanBaseUrl(env.AI_BASE_URL);
  const models = text(env.AI_MODEL).split(",").map(text).filter(Boolean);
  if (!url || !models.length) return null;
  return { id: ENV_ID, provider: "custom", name: new URL(url).hostname, api: new URL(url).port === "11434" ? "ollama" : "openai", url, apiKey: text(env.AI_API_KEY), models };
}

/** Every connection with its key. For the server's own use; see publicConnection for the browser. */
export async function allConnections(db, env = process.env) {
  const { rows } = await db.query("SELECT * FROM ai_connections ORDER BY created_at, id");
  const fixed = envConnection(env);
  return [...rows.map(fromRow), ...(fixed ? [fixed] : [])];
}

export const publicConnection = ({ apiKey, api: _api, ...c }) => ({ ...c, hasKey: Boolean(apiKey), keyEnd: apiKey.length >= 12 ? apiKey.slice(-4) : "", fromEnv: c.id === ENV_ID });

async function findConnection(db, id, env) {
  if (id !== ENV_ID && !UUID_RE.test(String(id || ""))) throw new LabError(404, "This AI provider was removed.");
  const found = (await allConnections(db, env)).find((c) => c.id === id);
  if (!found) throw new LabError(404, "This AI provider was removed.");
  return found;
}

/**
 * The connection described by a form: a new one, or `saved` with changes. An empty key keeps the
 * saved one, but only for the same server: a key is never sent somewhere it wasn't entered for.
 */
function fromForm(input, saved = null) {
  const provider = getProvider(saved?.provider || input.provider);
  if (!provider) throw new LabError(400, "Choose an AI provider.");
  let url = saved?.url || provider.url;
  if (provider.editable && (input.url !== undefined || !url)) {
    url = cleanBaseUrl(input.url);
    if (!url || url.length > AI_LIMITS.url) throw new LabError(400, "Enter the provider's address, like https://api.example.com/v1.");
  }
  const typed = text(input.apiKey);
  if (typed.length > AI_LIMITS.key || /[^\x21-\x7e]/.test(typed)) throw new LabError(400, "That doesn't look like a key. Copy it again from the provider's page.");
  const moved = Boolean(saved?.apiKey) && new URL(saved.url).origin !== new URL(url).origin;
  const removed = input.apiKey === null;
  if (moved && !typed && !removed) throw new LabError(400, "The address changed, so enter the key again.", { code: "KEY" });
  const apiKey = provider.key === "none" || removed ? "" : typed || saved?.apiKey || "";
  if (provider.key === "required" && !apiKey) throw new LabError(400, `Paste your ${provider.name} key first.`, { code: "KEY" });
  const { protocol, hostname } = new URL(url);
  if (apiKey && protocol === "http:" && !isPrivateHost(hostname)) throw new LabError(400, "Use an https:// address: this one would send your key unprotected over the internet.");
  const name = (text(input.name) || saved?.name || (provider.id === "custom" ? hostname : provider.name)).slice(0, AI_LIMITS.name);
  return { provider: provider.id, keyCheck: provider.keyCheck, name, api: provider.api, url, apiKey };
}

function cleanModels(list) {
  const models = [...new Set((Array.isArray(list) ? list : []).map(text).filter(Boolean))];
  if (!models.length) throw new LabError(400, "Choose at least one model.");
  if (models.length > AI_LIMITS.models) throw new LabError(400, `Choose up to ${AI_LIMITS.models} models.`);
  if (models.some((m) => m.length > AI_LIMITS.model)) throw new LabError(400, "That model name is too long.");
  return models;
}

const storedUrl = (c) => (getProvider(c.provider).editable ? c.url : "");

export async function createConnection(db, input) {
  const c = fromForm(input);
  const models = cleanModels(input.models);
  const { rows: count } = await db.query("SELECT count(*)::int AS n FROM ai_connections");
  if (count[0].n >= AI_LIMITS.connections) throw new LabError(409, `You can keep up to ${AI_LIMITS.connections} AI providers. Remove one to make room.`);
  const { rows } = await db.query("INSERT INTO ai_connections (provider, name, base_url, api_key, models) VALUES ($1, $2, $3, $4, $5) RETURNING *", [c.provider, c.name, storedUrl(c), c.apiKey, JSON.stringify(models)]);
  return publicConnection(fromRow(rows[0]));
}

const editable = (id) => {
  if (id === ENV_ID) throw new LabError(400, "This one is set in the .env file. Change it there.");
};

export async function updateConnection(db, id, input) {
  editable(id);
  const saved = await findConnection(db, id);
  const c = fromForm(input, saved);
  const models = input.models === undefined ? saved.models : cleanModels(input.models);
  const { rows } = await db.query("UPDATE ai_connections SET name = $2, base_url = $3, api_key = $4, models = $5, updated_at = now() WHERE id = $1 RETURNING *", [id, c.name, storedUrl(c), c.apiKey, JSON.stringify(models)]);
  if (!rows[0]) throw new LabError(404, "This AI provider was removed.");
  return publicConnection(fromRow(rows[0]));
}

export async function deleteConnection(db, id) {
  editable(id);
  if (!UUID_RE.test(String(id || ""))) throw new LabError(404, "This AI provider was removed.");
  await db.query("DELETE FROM ai_connections WHERE id = $1", [id]);
}

/** What a form describes, saved or not, ready to list its models or test one. */
export async function connectionToTry(db, input, env = process.env) {
  if (!input.id) return fromForm(input);
  const saved = await findConnection(db, input.id, env);
  return saved.id === ENV_ID ? saved : fromForm(input, saved);
}

/** The model to ask: the one picked in the chat, or the first one set up. */
export async function modelToAsk(db, pick, env = process.env) {
  const all = await allConnections(db, env);
  const none = new LabError(400, "The assistant needs an AI model. Set one up in AI settings.", { code: "NO_LLM" });
  if (!pick) {
    const first = all.find((c) => c.models.length);
    if (!first) throw none;
    return { ...first, model: first.models[0] };
  }
  const c = all.find((x) => x.id === pick.connection);
  if (!c || !c.models.includes(pick.model)) throw all.length ? new LabError(400, "That AI model was removed. Choose another one.", { code: "NO_LLM" }) : none;
  return { ...c, model: pick.model };
}
