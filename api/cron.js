// Vercel Node function: daily dispatcher. Vercel Cron calls GET with Authorization: Bearer CRON_SECRET.
// The page can also call POST with x-app-password to run it now.
// Env: DAILY_NEW (default 10), DAILY_UPDATE (default 10), DAILY_DISCOVER (default 5), CRON_SECRET, APP_PASSWORD
import { sbGet, sbPut, sbList } from '../lib/sb.js';
import seed from '../data/seed.js';

export const config = { maxDuration: 60 };

async function ensureSeed() {
  if (await sbGet('config', 'pipeline')) return false;
  await sbPut('config', seed.config.find(x => x.id === 'pipeline'));
  return true;
}

export default async function handler(req, res) {
  const cronOk = process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
  const pageOk = process.env.APP_PASSWORD && req.headers['x-app-password'] === process.env.APP_PASSWORD;
  if (!cronOk && !pageOk) return res.status(401).send('unauthorized');
  if (req.method === 'POST' && req.body && req.body.op === 'status') {
    const cfg = await sbGet('config', 'pipeline'); const logs = (await sbList('logs')).slice(0, 80);
    return res.status(200).json({ pipeline: cfg, logs });
  }
  try {
    const seeded = await ensureSeed();
    const cfg = await sbGet('config', 'pipeline');
    // Status comes from the IP documents (written by workers); this function is the only writer of the queue's status fields.
    const ips = new Map((await sbList('ips')).map(x => [x.id, x]));
    const errs = new Map((await sbList('logs')).filter(l => l.ok === false && l.ip_id).map(l => [l.ip_id, l]));
    for (const x of cfg.items || []) {
      const ip = ips.get(x.ip_id); const lr = ip && ip.lastResearch && ip.lastResearch.date;
      if (lr) { x.status = 'done'; x.lastChecked = lr > (x.lastChecked || '') ? lr : x.lastChecked; }
      const er = errs.get(x.ip_id); x.lastError = er && (!lr || er.date >= lr) ? er.error : null;
    }
    await sbPut('config', cfg);
    const items = cfg.items || [];
    const nNew = Number(process.env.DAILY_NEW || 10), nUpd = Number(process.env.DAILY_UPDATE || 10);
    const order = { pipeline: 0, added: 1, discovered: 2 };
    const todo = items.filter(x => x.status === 'todo').sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3)).slice(0, nNew);
    const upd = items.filter(x => x.status === 'done').sort((a, b) => String(a.lastChecked || '').localeCompare(String(b.lastChecked || ''))).slice(0, nUpd);
    const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const jobs = [...todo.map(x => ({ mode: 'initial', ip_id: x.ip_id, name: x.name, scope: x.scope, ask: x.ask })),
      ...upd.map(x => ({ mode: 'update', ip_id: x.ip_id, name: x.name, scope: x.scope, ask: x.ask, since })),
      { mode: 'discover' }];
    const base = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
    const secret = process.env.CRON_SECRET || process.env.APP_PASSWORD;
    const sent = await Promise.allSettled(jobs.map((j, i) => new Promise(r => setTimeout(r, i * 1500)).then(() =>
      fetch(`${base}/api/worker`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-worker-secret': secret }, body: JSON.stringify(j) }))));
    const accepted = sent.filter(s => s.status === 'fulfilled' && s.value.status === 202).length;
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    await sbPut('logs', { id: `${day}-dispatch-${Date.now().toString(36)}`, date: day, at: new Date().toISOString(), mode: 'dispatch', ok: accepted === jobs.length,
      result: { seeded, new: todo.map(x => x.name), update: upd.map(x => x.name), accepted, total: jobs.length } });
    res.status(200).json({ seeded, dispatched: jobs.length, accepted, new: todo.map(x => x.name), update: upd.map(x => x.name) });
  } catch (e) {
    res.status(500).send('cron error: ' + String(e && e.message || e));
  }
}
