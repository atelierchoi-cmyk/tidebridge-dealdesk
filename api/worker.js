// Vercel Node function: research ONE IP (or discover new IPs) and write to Supabase.
// Called by api/cron.js. Returns 202 at once and keeps working via waitUntil (up to maxDuration).
// Env: ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET or APP_PASSWORD; MODEL_RESEARCH optional.
import { waitUntil } from '@vercel/functions';
import { PROMPT, FX_ADDON, UPDATE_ADDON, callResearch, parseJson } from '../lib/core.js';
import { sbGet, sbList, sbPut } from '../lib/sb.js';
import { ipKey, showKey, proposal, stats } from '../lib/model.js';

export const config = { maxDuration: 300 };
const secret = () => process.env.CRON_SECRET || process.env.APP_PASSWORD;
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST date

const DISCOVER = (known) => `You find new business leads for Tide Bridge, a Korean live-IP agency that buys overseas touring rights.
Use web search for overseas tours, concerts and fan meetings by Korean artists AND Korean actors announced in the last 30 days
(sources: Soompi K-pop tour masterlist, agency notices, Ticketmaster/Live Nation K-pop pages, Korean entertainment press).
Exclude these acts already tracked: ${known.join(', ')}.
Reply with ONLY JSON: {"acts":[{"name":string,"nameLocal":string|null,"scope":string,"sourceUrl":string}]} with up to 5 acts, most commercially relevant first.
"scope" in Korean, e.g. "북미 투어 2027 상반기".`;

// One log document per job, so parallel jobs never overwrite each other.
async function logJob(job, entry) {
  const id = `${today()}-${job.mode}-${job.ip_id || 'discover'}`;
  await sbPut('logs', Object.assign({ id, date: today(), at: new Date().toISOString(), mode: job.mode, ip_id: job.ip_id || null, name: job.name || null }, entry));
}

async function researchOne({ ip_id, name, scope, ask, mode, since }) {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.MODEL_RESEARCH || 'claude-opus-5-5';
  let prompt = PROMPT(name, scope || '') + FX_ADDON;
  if (mode === 'update') prompt += UPDATE_ADDON(since || '30 days ago');
  const out = await callResearch({ key, model, prompt, maxUses: mode === 'update' ? 8 : 15 });
  const data = parseJson(out.text);
  if (!data) throw new Error('결과 JSON을 읽지 못함' + (out.errors.length ? ': ' + out.errors.join(' / ') : ''));

  const id = ip_id || ipKey(data.matchedName || name);
  const cur = (await sbGet('ips', id)) || { id };
  const prof = Object.fromEntries(Object.entries(data.profile || {}).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));
  const ip = Object.assign({}, cur, mode === 'update' ? {} : prof, {
    id, name: cur.name || prof.name || data.matchedName || name,
    aliases: [...new Set([...(cur.aliases || []), name, data.matchedName].filter(Boolean))],
    lastResearch: { date: today(), focus: scope || '' }, pipeline: cur.pipeline || { ask: ask || null, scope: scope || null },
    updatedAt: Date.now(),
  });

  const existing = await sbList('shows', { ip_id: id });
  const byKey = new Map(existing.map(x => [`${x.date}|${String(x.city).toLowerCase()}`, x]));
  const put = [], ids = [];
  for (const x of data.shows || []) {
    if (!x || !x.city || !x.sourceUrl) continue;
    const prev = byKey.get(`${x.date}|${String(x.city).toLowerCase()}`);
    if (prev && prev.origin === 'own') continue;
    const sid = prev ? prev.id : showKey(id, x);
    const clean = Object.fromEntries(Object.entries(x).filter(([, v]) => v != null));
    const doc = Object.assign({}, prev || {}, clean, { id: sid, ip_id: id, origin: 'research', updatedAt: Date.now() });
    put.push(doc); ids.push(sid);
  }
  if (put.length) await sbPut('shows', put);

  const all = await sbList('shows', { ip_id: id });
  const fx = Object.assign({}, cur.fx || {}, data.fx || {});
  ip.fx = fx;
  ip.proposal = proposal(all, fx, ip.pipeline && ip.pipeline.ask);
  stats(ip, all);
  await sbPut('ips', ip);
  await sbPut('research', { id: `rsh-${id}-${today().replace(/-/g, '')}-${mode}`, ip_id: id, query: name, focus: scope || '', date: today(),
    model: 'daily worker · ' + model, mode, matchedName: data.matchedName || null, nameNote: data.nameNote || null,
    showIds: ids, gaps: data.gaps || [], comparables: data.comparables || [], candidateVenues: data.candidateVenues || [],
    searched: out.searched.slice(0, 40), errors: out.errors, updatedAt: Date.now() });
  return { id, newShows: put.filter(p => !existing.some(e => e.id === p.id)).length, proposal: ip.proposal.status, conservativeKRW: ip.proposal.conservativeKRW };
}

async function discover() {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.MODEL_RESEARCH || 'claude-opus-5-5';
  const cfg = (await sbGet('config', 'pipeline')) || { id: 'pipeline', items: [] };
  const known = (cfg.items || []).map(x => x.name);
  const out = await callResearch({ key, model, prompt: DISCOVER(known), maxUses: 10 });
  const data = parseJson(out.text) || { acts: [] };
  const added = [];
  for (const a of (data.acts || []).slice(0, Number(process.env.DAILY_DISCOVER || 5))) {
    const id = ipKey(a.name);
    if (!a.name || cfg.items.some(x => x.ip_id === id)) continue;
    cfg.items.push({ ip_id: id, name: a.nameLocal ? `${a.name} (${a.nameLocal})` : a.name, kind: 'discovered', ask: null,
      scope: a.scope || null, status: 'todo', lastChecked: null, sourceUrl: a.sourceUrl || null });
    added.push(a.name);
  }
  await sbPut('config', cfg);
  return { added };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  if (!secret() || req.headers['x-worker-secret'] !== secret()) return res.status(401).send('unauthorized');
  const job = req.body || {};
  const work = (async () => {
    try {
      const r = job.mode === 'discover' ? await discover() : await researchOne(job);
      await logJob(job, { ok: true, result: r });
    } catch (e) {
      const msg = String(e && e.message || e).slice(0, 400);
      try { await logJob(job, { ok: false, error: msg }); } catch {}
    }
  })();
  waitUntil(work);
  res.status(202).json({ accepted: true });
}
