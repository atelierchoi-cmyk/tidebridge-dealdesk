// Vercel Edge Function: IP research with Anthropic web search.
// Env: ANTHROPIC_API_KEY, APP_PASSWORD (required); MODEL_RESEARCH, RESEARCH_MAX_SEARCHES (optional)
// Web search must be enabled for the organization in the Anthropic Console.
export const config = { runtime: 'edge' };

import { PROMPT, callResearch } from '../lib/core.js';

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const pw = process.env.APP_PASSWORD;
  if (!pw || req.headers.get('x-app-password') !== pw) return new Response('unauthorized', { status: 401 });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return new Response('ANTHROPIC_API_KEY is not set', { status: 500 });
  let body;
  try { body = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const artist = String(body.artist || '').trim().slice(0, 120);
  const focus = String(body.focus || '').trim().slice(0, 200);
  if (!artist) return new Response('artist required', { status: 400 });

  const model = process.env.MODEL_RESEARCH || 'claude-opus-5-5';
  const maxUses = Number(process.env.RESEARCH_MAX_SEARCHES || (focus ? 25 : 12));
  const enc = new TextEncoder();

  // Stream: heartbeat spaces keep the connection open; the final line is the JSON result.
  const stream = new ReadableStream({
    async start(ctl) {
      const beat = setInterval(() => { try { ctl.enqueue(enc.encode(' ')); } catch {} }, 8000);
      let out;
      try { out = await callResearch({ key, model, prompt: PROMPT(artist, focus), maxUses, signal: req.signal }); }
      catch (e) { out = { text: '', searched: [], cited: [], errors: ['stream: ' + String(e && e.message || e)], model }; }
      clearInterval(beat);
      ctl.enqueue(enc.encode('\n' + JSON.stringify(out)));
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
