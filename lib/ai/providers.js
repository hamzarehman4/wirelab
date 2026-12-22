/**
 * The AI providers WireLab knows, for the settings screen and the server. `api` is how a provider is
 * spoken to: "openai" (chat completions, which nearly everyone offers), "anthropic" (Messages) or
 * "ollama" (its own chat, see lib/ai/chat.js).
 * Models are not listed here: the provider is asked, so the list never goes stale.
 */
export const PROVIDERS = [
  { id: "openai", name: "OpenAI", about: "GPT models", api: "openai", url: "https://api.openai.com/v1", key: "required", keyPage: "https://platform.openai.com/api-keys" },
  { id: "anthropic", name: "Claude", about: "Claude models, from Anthropic", api: "anthropic", url: "https://api.anthropic.com/v1", key: "required", keyPage: "https://platform.claude.com/settings/keys" },
  { id: "gemini", name: "Gemini", about: "Gemini models, from Google", api: "openai", url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "required", keyPage: "https://aistudio.google.com/apikey" },
  { id: "openrouter", name: "OpenRouter", about: "Models from many companies with one key", api: "openai", url: "https://openrouter.ai/api/v1", key: "required", keyPage: "https://openrouter.ai/settings/keys", keyCheck: "/key" },
  { id: "groq", name: "Groq", about: "Open models that answer fast", api: "openai", url: "https://api.groq.com/openai/v1", key: "required", keyPage: "https://console.groq.com/keys" },
  { id: "ollama", name: "Ollama", about: "Models on this computer: free, private, no key", api: "ollama", url: "http://127.0.0.1:11434/v1", editable: true, key: "none" },
  { id: "custom", name: "Another provider", about: "Any OpenAI-compatible address, such as LM Studio", api: "openai", url: "", editable: true, key: "optional" }
];

export const getProvider = (id) => PROVIDERS.find((p) => p.id === id) || null;

export const AI_LIMITS = { connections: 20, models: 20, name: 60, url: 300, key: 500, model: 200 };

/** This computer or a private network: the only places a key may go without https. */
export function isPrivateHost(hostname) {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "::1" || /\.(localhost|local|internal|lan)$/.test(h)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return /^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
  return !h.includes(".") && !h.includes(":"); // a bare name on the local network
}

/**
 * The address as people paste it → the base address: "localhost:1234" → "http://localhost:1234/v1",
 * and ".../v1/chat/completions" → ".../v1". Returns "" when it isn't a web address.
 */
export function cleanBaseUrl(input) {
  let text = String(input || "").trim();
  if (!text) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.split(/[/:]/)[0];
    text = `${isPrivateHost(host) ? "http" : "https"}://${text}`;
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || !url.hostname) return "";
  const path = url.pathname.replace(/\/+$/, "").replace(/\/(chat\/completions|models)$/, "");
  return `${url.origin}${path || "/v1"}`;
}
