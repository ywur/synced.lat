// Cloudflare Worker — one username check, cached, with proxy rotation + per-IP bucket.
//
// Env vars (Dashboard → Settings → Variables):
//   SITE     = "https://yourname.github.io"   (exact origin, no trailing slash)
//   PROXIES  = "http://user:pass@host:port,http://user:pass@host2:port"  (optional)
//   CACHE_TTL= 600  (seconds; default 600)

const DISCORD = "https://discord.com/api/v9/unique-username/username-attempt-unauthed";
const NAME_RE = /^[a-z0-9_.]{2,32}$/;

// ---- tiny in-memory cache (per isolate) ----
const cache = new Map(); // name -> {taken, at}
const CACHE_TTL_MS = () => (Number(globalThis.CACHE_TTL || 600) * 1000);

// ---- per-IP token bucket (per isolate) ----
const buckets = new Map(); // ip -> {tokens, at}
const RATE = 8;        // refill tokens/sec
const BURST = 20;      // max tokens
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

// ---- proxy list ----
function proxies(env) {
  return (env.PROXIES || "").split(",").map(s => s.trim()).filter(Boolean);
}

async function fetchVia(proxy, body) {
  if (!proxy) {
    return fetch(DISCORD, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify(body),
    });
  }
  // Cloudflare Workers support outbound proxy via the "proxied" fetch? No —
  // Workers don't support HTTP CONNECT. Use a redirector / proxy service instead,
  // e.g. a second Worker that forwards through a tunnel. For simplicity here,
  // we support proxy URLs that accept ?url= target (common pattern).
  const target = encodeURIComponent(DISCORD);
  return fetch(`${proxy}${proxy.includes("?") ? "&" : "?"}url=${target}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export default {
  async fetch(request, env) {
    const SITE = env.SITE || "";
    const cors = {
      "Access-Control-Allow-Origin": SITE || "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
    };

    // Origin check: allow exact match, www. variant, localhost for dev.
    const origin = request.headers.get("Origin") || "";
    const okOrigin =
      !SITE ||
      origin === SITE ||
      origin === SITE.replace("://", "://www.") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1");

    if (!okOrigin) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...cors, "Content-Type": "application/json" },
      });
    }
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") {
      return new Response("method", { status: 405, headers: cors });
    }

    const url = new URL(request.url);
    const name = (url.searchParams.get("name") || "").toLowerCase();
    if (!NAME_RE.test(name) || name.includes("..")) {
      return new Response(JSON.stringify({ error: "bad name" }), {
        status: 400, headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const headers = { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" };

    // cache hit
    const hit = cache.get(name);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS()) {
      return new Response(JSON.stringify({ taken: hit.taken, cached: true }), { headers });
    }

    // per-IP rate limit
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!takeToken(ip)) {
      return new Response(JSON.stringify({ wait: 1 }), { status: 429, headers });
    }

    // fan out across proxies if configured, else direct
    const list = proxies(env);
    const body = { username: name };

    let r, lastErr;
    const attempts = list.length ? list : [null];
    // try a random proxy first, then the rest
    attempts.sort(() => Math.random() - 0.5);
    for (const p of attempts) {
      try {
        r = await fetchVia(p, body);
        if (r.status === 429) {
          const data = await r.json().catch(() => ({}));
          const wait = Number(data.retry_after || r.headers.get("Retry-After") || 5);
          // Let the client back off this relay; also bubble it up.
          return new Response(JSON.stringify({ wait }), { status: 429, headers });
        }
        if (r.ok) break;
        lastErr = `upstream ${r.status}`;
      } catch (e) {
        lastErr = String(e);
      }
    }

    if (!r || !r.ok) {
      return new Response(JSON.stringify({ error: lastErr || "upstream" }), {
        status: 502, headers,
      });
    }

    const data = await r.json().catch(() => ({}));
    if (typeof data.taken !== "boolean") {
      return new Response(JSON.stringify({ error: "bad upstream json" }), {
        status: 502, headers,
      });
    }

    cache.set(name, { taken: data.taken, at: Date.now() });
    return new Response(JSON.stringify({ taken: data.taken }), { headers });
  },
};
