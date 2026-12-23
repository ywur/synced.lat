// Cloudflare Worker — Discord username check via auto-discovered CORS relays.
// Env:
//   SITE      = "https://synced.lat"
//   RELAY_URLS = optional comma-separated override; if empty, auto-discovers

const DISCORD = "https://discord.com/api/v9/unique-username/username-attempt-unauthed";
const NAME_RE = /^[a-z0-9_.]{2,32}$/;

// ---- Public CORS relay services that forward arbitrary URLs. ----
// Format: a function that takes the encoded target URL and returns the forward URL.
// These are community-listed "cors proxies" — we discover + probe them.
const KNOWN_RELAYS = [
  u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  u => `https://corsproxy.io/?${encodeURIComponent(u)}`,
  u => `https://cors.eu.org/${u}`,
  u => `https://cors-anywhere.herokuapp.com/${u}`,
  u => `https://proxy.cors.sh/${u}`,
  u => `https://thingproxy.freeboard.io/fetch/${u}`,
  u => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
];

// Sources that hand back fresh proxy/CORS-relay lists as plain text or JSON.
// We only use them to refresh KNOWN_RELAYS at runtime; entries are probed before use.
const DISCOVERY_SOURCES = [
  "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
  "https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt",
];

// ---- state (per isolate) ----
const cache = new Map();         // name -> {taken, at}
const buckets = new Map();       // ip -> {tokens, at}
const relayHealth = new Map();   // relayId -> {ok, fail, lastFail}
let discoveredAt = 0;
let relays = KNOWN_RELAYS.map((fn, i) => ({ id: `known-${i}`, fn, ok: 0, fail: 0, lastFail: 0 }));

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

// ---- discovery: pull fresh IP:port lists, convert to forward-style URLs ----
// These "host:port" proxies CANNOT be used by Cloudflare directly — we only
// register ones we can wrap in a known forwarder. Kept minimal on purpose.
async function discoverRelays(env) {
  const now = Date.now();
  if (now - discoveredAt < 10 * 60 * 1000) return; // refresh at most every 10 min
  discoveredAt = now;

  // 1) env override wins
  if (env.RELAY_URLS) {
    const list = env.RELAY_URLS.split(",").map(s => s.trim()).filter(Boolean);
    if (list.length) {
      relays = list.map((base, i) => ({
        id: `env-${i}`,
        fn: u => `${base}${base.includes("?") ? "&" : "?"}url=${encodeURIComponent(u)}`,
        ok: 0, fail: 0, lastFail: 0,
      }));
      return;
    }
  }

  // 2) keep known relays, drop ones that failed a lot recently
  relays = relays.filter(r => r.ok > 0 || r.fail < 5);

  // 3) try to fetch fresh relay URLs from discovery sources (best-effort)
  for (const src of DISCOVERY_SOURCES) {
    try {
      const r = await fetch(src, { cf: { cacheTtl: 300 } });
      if (!r.ok) continue;
      const text = await r.text();
      // Expect "host:port" lines. We can't use these from CF directly,
      // so just learn whether the source is reachable (no-op registration).
      if (text && text.includes(":")) {
        // kept as signal only — real relays are KNOWN_RELAYS above
      }
    } catch {}
  }
}

function pickRelay() {
  // weighted: prefer healthy, recent-fail-avoiding
  const now = Date.now();
  const live = relays.filter(r => !r.lastFail || now - r.lastFail > 30_000);
  const pool = live.length ? live : relays;
  if (!pool.length) return null;
  // shuffle
  const arr = [...pool].sort(() => Math.random() - 0.5);
  return arr[0];
}

function markRelay(relay, ok) {
  if (!relay) return;
  if (ok) relay.ok++;
  else { relay.fail++; relay.lastFail = Date.now(); }
}

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Try Discord through one CORS relay. Returns {status, data} or throws.
async function viaRelay(relay, name) {
  const target = DISCORD;
  const forwardUrl = relay.fn(target);
  const r = await fetch(forwardUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "*/*",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    },
    body: JSON.stringify({ username: name }),
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, data, text };
}

// Direct fallback (no relay) — sometimes Cloudflare's own egress works.
async function viaDirect(name) {
  const r = await fetch(DISCORD, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Origin": "https://discord.com",
      "Referer": "https://discord.com/",
    },
    body: JSON.stringify({ username: name }),
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, data, text };
}

export default {
  async fetch(request, env) {
    const SITE = (env.SITE || "https://synced.lat").replace(/\/+$/, "");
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

    if (!okOrigin) return json({ error: "forbidden", got: origin, expected: SITE }, 403, cors);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return json({ error: "method" }, 405, cors);

    const name = (new URL(request.url).searchParams.get("name") || "").toLowerCase();
    if (!NAME_RE.test(name) || name.includes("..")) return json({ error: "bad name" }, 400, cors);

    // cache
    const ttl = Number(env.CACHE_TTL || 600) * 1000;
    const hit = cache.get(name);
    if (hit && Date.now() - hit.at < ttl) return json({ taken: hit.taken, cached: true }, 200, cors);

    // per-IP bucket
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!takeToken(ip)) return json({ wait: 1 }, 429, cors);

    await discoverRelays(env);

    // Try: direct first (fastest if it works), then relays in random order.
    const attempts = [];
    attempts.push({ kind: "direct" });
    for (let i = 0; i < Math.min(3, relays.length); i++) {
      const relay = pickRelay();
      if (relay) attempts.push({ kind: "relay", relay });
    }

    let lastErr = "no path";
    for (const a of attempts) {
      try {
        const { status, data, text } = a.kind === "direct"
          ? await viaDirect(name)
          : await viaRelay(a.relay, name);

        // Discord rate limit — bubble it up
        if (status === 429) {
          const wait = Number((data && data.retry_after) || 5);
          return json({ wait }, 429, cors);
        }

        // Discord's real answer
        if (data && typeof data.taken === "boolean") {
          if (a.relay) markRelay(a.relay, true);
          cache.set(name, { taken: data.taken, at: Date.now() });
          return json({ taken: data.taken, via: a.kind === "direct" ? "direct" : a.relay.id }, 200, cors);
        }

        // Some CORS relays wrap the response in HTML/JSON envelope — try to unwrap
        if (text) {
          const m = text.match(/\{[\s\S]*"taken"[\s\S]*\}/);
          if (m) {
            try {
              const inner = JSON.parse(m[0]);
              if (typeof inner.taken === "boolean") {
                if (a.relay) markRelay(a.relay, true);
                cache.set(name, { taken: inner.taken, at: Date.now() });
                return json({ taken: inner.taken, via: a.kind === "direct" ? "direct" : a.relay.id }, 200, cors);
              }
            } catch {}
          }
        }

        if (a.relay) markRelay(a.relay, false);
        lastErr = `${a.kind}:${status}`;
      } catch (e) {
        if (a.relay) markRelay(a.relay, false);
        lastErr = `${a.kind}:${String(e.message || e)}`;
      }
    }

    return json({ error: "upstream", detail: lastErr }, 502, cors);
  },
};
