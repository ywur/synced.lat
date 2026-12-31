// synced.lat keeper: holds your Discord login and re-sends your status every 2 minutes.
const SITE = 'https://synced.lat';
const CLIENT_ID = '1588304760107438385';
const API = 'https://discord.com/api/v10';

async function token(r, env, id) {
  if (r.access && Date.now() < r.ends) return r.access;
  const res = await fetch(API + '/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: r.refresh }) });
  const j = await res.json();
  if (!res.ok) throw Object.assign(new Error('Login expired. Log out and authorize again.'), { dead: j.error === 'invalid_grant' });
  Object.assign(r, { access: j.access_token, refresh: j.refresh_token, ends: Date.now() + (j.expires_in - 600) * 1000 });
  await env.STATUS.put(id, JSON.stringify(r)); // save at once: the old refresh token stops working
  return r.access;
}

function fill(s, tz) {
  const now = new Date(), f = o => now.toLocaleString('en-US', { timeZone: tz, ...o });
  const today = Date.parse(now.toLocaleDateString('en-CA', { timeZone: tz }));
  const parts = s.split('||');
  return parts[Math.floor(Date.now() / 120000) % parts.length].trim()
    .replace(/\{(since|until):(\d{4}-\d\d-\d\d)\}/g, (m, k, d) => String(Math.round((k === 'since' ? today - Date.parse(d) : Date.parse(d) - today) / 864e5)))
    .replace(/\{time\}/g, f({ hour: 'numeric', minute: '2-digit' }))
    .replace(/\{date\}/g, f({ dateStyle: 'short' }))
    .replace(/\{day\}/g, f({ weekday: 'long' }));
}

async function send(r, env, id) {
  const a = structuredClone(r.activity);
  for (const k of ['details', 'state']) if (a[k]) a[k] = fill(a[k], r.tz).slice(0, 128);
  for (const k of ['large_text', 'small_text']) if (a.assets?.[k]) a.assets[k] = fill(a.assets[k], r.tz).slice(0, 128);
  const access = await token(r, env, id);
  const post = session => fetch(API + '/users/@me/headless-sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' }, body: JSON.stringify({ activities: [a], token: session }) });
  let res = await post(r.session);
  if (r.session && (res.status === 400 || res.status === 404)) res = await post(undefined);
  if (!res.ok) throw new Error('Discord refused the status (' + res.status + ').');
  const session = (await res.json()).token;
  if (session !== r.session) { r.session = session; await env.STATUS.put(id, JSON.stringify(r)); }
}

async function stop(r, env, id) {
  if (!r.session) return;
  await fetch(API + '/users/@me/headless-sessions/delete', { method: 'POST', headers: { Authorization: 'Bearer ' + await token(r, env, id), 'Content-Type': 'application/json' }, body: JSON.stringify({ token: r.session }) });
  delete r.session;
}

export default {
  async fetch(req, env) {
    const head = { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
    const reply = (code, body) => new Response(JSON.stringify(body), { status: code, headers: head });
    if (req.method === 'OPTIONS') return new Response(null, { headers: head });
    if (req.method !== 'POST' || req.headers.get('Origin') !== SITE) return reply(403, { error: 'Not allowed.' });
    try {
      const b = await req.json();
      if (typeof b.key !== 'string' || b.key.length < 40) return reply(400, { error: 'Bad key.' });
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.key));
      const id = [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('');
      let r = await env.STATUS.get(id, 'json');
      if (b.refresh) r = { ...r, refresh: b.refresh, access: null };
      if (!r) return reply(401, { error: 'Log out and authorize again.' });
      if (b.refresh) await token(r, env, id); // only real logins get stored
      const path = new URL(req.url).pathname;
      if (path === '/save') {
        Object.assign(r, { activity: b.activity, tz: b.tz, on: true });
        await send(r, env, id);
      } else {
        await stop(r, env, id);
        r.on = false;
        if (path === '/forget') { await env.STATUS.delete(id); return reply(200, {}); }
      }
      await env.STATUS.put(id, JSON.stringify(r));
      return reply(200, {});
    } catch (e) { return reply(400, { error: e.message }); }
  },
  async scheduled(event, env) {
    for (const { name } of (await env.STATUS.list()).keys) {
      const r = await env.STATUS.get(name, 'json');
      if (!r?.on) continue;
      try { await send(r, env, name); }
      catch (e) { console.log(e.message); if (e.dead) await env.STATUS.delete(name); }
    }
  },
};
