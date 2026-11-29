// Minimal Supabase (PostgREST) helpers for server functions. Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
export const COLS = {
  projects: ['name'], ips: ['name'], shows: ['ip_id', 'project_id'], research: ['ip_id'],
  results: ['ip_id', 'project_id'], docs: ['project_id'], config: [], logs: [],
};
function env() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('database not configured');
  return { base, H: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' } };
}
export async function sbList(table, filter) {
  const { base, H } = env();
  let q = `${base}/rest/v1/${table}?select=id,data,updated_at&order=updated_at.desc&limit=5000`;
  if (filter) for (const [k, v] of Object.entries(filter)) q += `&${k}=eq.${encodeURIComponent(v)}`;
  const r = await fetch(q, { headers: H });
  if (!r.ok) throw new Error(`list ${table}: ${r.status} ${await r.text()}`);
  return (await r.json()).map(x => Object.assign({ id: x.id }, x.data));
}
export async function sbGet(table, id) {
  const { base, H } = env();
  const r = await fetch(`${base}/rest/v1/${table}?select=id,data&id=eq.${encodeURIComponent(id)}`, { headers: H });
  if (!r.ok) throw new Error(`get ${table}: ${r.status}`);
  const a = await r.json();
  return a[0] ? Object.assign({ id: a[0].id }, a[0].data) : null;
}
export async function sbPut(table, docs) {
  const { base, H } = env();
  const rows = (Array.isArray(docs) ? docs : [docs]).map(d => {
    const row = { id: d.id, data: d, updated_at: new Date().toISOString() };
    for (const c of COLS[table] || []) row[c] = d[c] != null ? String(d[c]) : null;
    return row;
  });
  for (let i = 0; i < rows.length; i += 200) {
    const r = await fetch(`${base}/rest/v1/${table}?on_conflict=id`, { method: 'POST',
      headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 200)) });
    if (!r.ok) throw new Error(`put ${table}: ${r.status} ${await r.text()}`);
  }
}
