// Cloudflare Worker — Discord username availability relay for https://synced.lat
const DISCORD = "https://discord.com/api/v9/unique-username/username-attempt-unauthed";
const NAME_RE = /^[a-z0-9_.]{2,32}$/;

const cache = new Map();           // name -> {taken, at}
const buckets = new Map();         // ip -> {tokens, at}
const RATE = 8, BURST = 20;

function takeToken(ip) {
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b) { b = { tokens: BURST, at: now }; buckets.set(ip, b); }
  b.tokens = Math.min(BURST, b.tokens + ((now - b.at) / 1000) * RATE);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default {
  async fetch(request, env) {
    const SITE = (env.SITE || "https://synced.lat").replace(/\/+$/, "");

    // Always send CORS headers, on every response including errors.
    const cors = {
      "Access-Control-Allow-Origin": SITE,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
      "Vary": "Origin",
    };

    const origin = request.headers.get("Origin") || "";
    const okOrigin =
      origin === SITE ||
      origin === SITE.replace("://", "://www.") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1");

    if (!okOrigin) {
      return json({ error: "forbidden", got: origin, expected: SITE }, 403, cors);
    }
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return json({ error: "method" }, 405, cors);

    const name = (new URL(request.url).searchParams.get("name") || "").toLowerCase();
    if (!NAME_RE.test(name) || name.includes("..")) {
      return json({ error: "bad name" }, 400, cors);
    }

    const ttl = Number(env.CACHE_TTL || 600) * 1000;
    const hit = cache.get(name);
    if (hit && Date.now() - hit.at < ttl) {
      return json({ taken: hit.taken, cached: true }, 200, cors);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!takeToken(ip)) return json({ wait: 1 }, 429, cors);

    let r;
    try {
      r = await fetch(DISCORD, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          "Accept": "*/*",
          "Origin": "https://discord.com",
          "Referer": "https://discord.com/",
        },
        body: JSON.stringify({ username: name }),
      });
    } catch (e) {
      return json({ error: "network", detail: String(e) }, 502, cors);
    }

    if (r.status === 429) {
      const d = await r.json().catch(() => ({}));
      const wait = Number(d.retry_after || r.headers.get("Retry-After") || 5);
      return json({ wait }, 429, cors);
    }

    const data = await r.json().catch(() => null);
    if (!r.ok || !data || typeof data.taken !== "boolean") {
      return json({ error: "upstream", status: r.status }, 502, cors);
    }

    cache.set(name, { taken: data.taken, at: Date.now() });
    return json({ taken: data.taken }, 200, cors);
  },
};
