/**
 * Which Host names may reach WireLab. Server only.
 *
 * WireLab has no accounts and listens on this computer only, but a website open in the same
 * browser can point its own domain at 127.0.0.1 (DNS rebinding). Its requests then carry its own
 * name in Host and Origin, so the Origin check in lib/api.js can't tell them apart. Refusing any
 * Host that isn't this computer closes that door. Put extra names (a LAN name, a proxy) in
 * ALLOWED_HOSTS, separated by commas.
 */
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

/** The host name without its port, lower-cased: "LocalHost:3000" → "localhost", "[::1]:3000" → "[::1]". */
export function hostName(host) {
  const h = String(host || "").trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

/** Host names allowed besides this computer, from ALLOWED_HOSTS ("lab.local, 192.168.1.20"). */
export function extraHosts(value = process.env.ALLOWED_HOSTS) {
  return String(value || "")
    .split(",")
    .map((h) => hostName(h))
    .filter(Boolean);
}

/** Whether a request with this Host header may be served. */
export function isAllowedHost(host, extra = extraHosts()) {
  const name = hostName(host);
  if (!name) return false;
  return LOCAL.includes(name) || name.endsWith(".localhost") || extra.includes(name);
}
