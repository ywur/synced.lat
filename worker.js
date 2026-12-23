// Cloudflare Worker — Discord username check.
// Env: SITE = "https://synced.lat" (or set const below)

const SITE = "https://synced.lat";
const DISCORD = "https://discord.com/api/v9/unique-username/username-attempt-unauthed";
const NAME_RE = /^[a-z0-9_.]{2,32}$/;

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": origin === SITE ? SITE : "null",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
      "Vary": "Origin",
    };

    const okOrigin =
      origin === SITE ||
      origin === SITE.replace("://", "://www.") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1");

    if (!okOrigin) return json({ error: "forbidden", got: origin, expected: SITE }, 403, cors);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return json({ error: "method" }, 405, cors);

    const name = (new URL(request.url).searchParams.get("name") || "").toLowerCase();
    if (!NAME_RE.test(name) || name.includes("..") || name.startsWith(".") || name.endsWith(".")) {
      return json({ error: "bad name" }, 400, cors);
    }

    let r;
    try {
      r = await fetch(DISCORD, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          "Origin": "https://discord.com",
          "Referer": "https://discord.com/",
        },
        body: JSON.stringify({ username: name }),
      });
    } catch (e) {
      return json({ error: "network", detail: String(e.message || e) }, 502, cors);
    }

    if (r.status === 429) {
      let wait = 5;
      try {
        const d = await r.json();
        wait = Number(d.retry_after || r.headers.get("Retry-After") || 5);
      } catch {
        wait = Number(r.headers.get("Retry-After") || 5);
      }
      return json({ wait }, 429, cors);
    }

    let data = null;
    try { data = await r.json(); } catch {}
    if (!r.ok || !data || typeof data.taken !== "boolean") {
      return json({ error: "upstream", status: r.status }, 502, cors);
    }
    return json({ taken: data.taken }, 200, cors);
  },
};
