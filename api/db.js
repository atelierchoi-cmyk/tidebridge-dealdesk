// Vercel Edge Function: Deal Desk data API backed by Supabase (PostgREST).
// Env: APP_PASSWORD, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
export const config = { runtime: 'edge' };

const TABLES = {
  projects: ['name'], ips: ['name'], shows: ['ip_id', 'project_id'],
  research: ['ip_id'], results: ['ip_id', 'project_id'], docs: ['project_id'],
};
const ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const pw = process.env.APP_PASSWORD;
  if (!pw || req.headers.get('x-app-password') !== pw) return new Response('unauthorized', { status: 401 });
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return new Response('database not configured', { status: 503 });

  let b; try { b = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  if (b.op === 'ping') return json({ ok: true });
  const cols = TABLES[b.table];
  if (!cols) return new Response('unknown table', { status: 400 });
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const url = `${base}/rest/v1/${b.table}`;
  const sel = 'select=id,data,updated_at';

  try {
    if (b.op === 'list') {
      let q = `${url}?${sel}&order=updated_at.desc&limit=1000`;
      if (b.filter) {
        const [k, v] = Object.entries(b.filter)[0] || [];
        if (!cols.includes(k) || typeof v !== 'string') return new Response('bad filter', { status: 400 });
        q += `&${k}=eq.${encodeURIComponent(v)}`;
      }
      const r = await fetch(q, { headers: H });
      if (!r.ok) return new Response(await r.text(), { status: 502 });
      return json({ rows: await r.json() });
    }
    if (!ID.test(String(b.id || ''))) return new Response('bad id', { status: 400 });
    const idq = `id=eq.${encodeURIComponent(b.id)}`;
    if (b.op === 'get') {
      const r = await fetch(`${url}?${sel}&${idq}`, { headers: H });
      if (!r.ok) return new Response(await r.text(), { status: 502 });
      const a = await r.json();
      return json({ row: a[0] || null });
    }
    if (b.op === 'put') {
      if (!b.data || typeof b.data !== 'object') return new Response('bad data', { status: 400 });
      const s = JSON.stringify(b.data);
      if (s.length > 900000) return new Response('too large', { status: 413 });
      const row = { id: b.id, data: b.data, updated_at: new Date().toISOString() };
      for (const c of cols) row[c] = b.data[c] != null ? String(b.data[c]) : null;
      const r = await fetch(`${url}?on_conflict=id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([row]) });
      if (!r.ok) return new Response(await r.text(), { status: 502 });
      return json({ ok: true });
    }
    if (b.op === 'del') {
      const r = await fetch(`${url}?${idq}`, { method: 'DELETE', headers: H });
      if (!r.ok) return new Response(await r.text(), { status: 502 });
      return json({ ok: true });
    }
    return new Response('unknown op', { status: 400 });
  } catch (e) {
    return new Response('db error: ' + String(e && e.message || e), { status: 502 });
  }
}
