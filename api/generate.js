// Vercel Edge Function: proxies document generation to the Anthropic API.
// Env: ANTHROPIC_API_KEY (required), APP_PASSWORD (required),
//      MODEL_COMPLEX / MODEL_DEFAULT / MODEL_QUICK, MAX_TOKENS (optional)
export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const pw = process.env.APP_PASSWORD;
  if (!pw || req.headers.get('x-app-password') !== pw) return new Response('unauthorized', { status: 401 });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return new Response('ANTHROPIC_API_KEY is not set', { status: 500 });

  let body;
  try { body = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const prompt = String(body.prompt || '').slice(0, 250000);
  if (!prompt) return new Response('empty prompt', { status: 400 });
  const tier = body.tier;
  const model = tier === 'quick' ? (process.env.MODEL_QUICK || 'claude-haiku-5-5')
    : tier === 'complex' ? (process.env.MODEL_COMPLEX || 'claude-opus-5-5')
    : (process.env.MODEL_DEFAULT || 'claude-sonnet-5-5');

  const up = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: Number(process.env.MAX_TOKENS || 16000), stream: true,
      messages: [{ role: 'user', content: prompt }] }),
    signal: req.signal,
  });
  if (up.status === 429) return new Response('rate limited', { status: 429 });
  if (!up.ok) return new Response(await up.text(), { status: 502 });

  const enc = new TextEncoder(), dec = new TextDecoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const rd = up.body.getReader();
      let buf = '', stop = '';
      try {
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const ev = buf.slice(0, i); buf = buf.slice(i + 2);
            const line = ev.split('\n').find(l => l.startsWith('data:'));
            if (!line) continue;
            let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
            if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') ctl.enqueue(enc.encode(d.delta.text));
            else if (d.type === 'message_delta' && d.delta && d.delta.stop_reason) stop = d.delta.stop_reason;
            else if (d.type === 'error') ctl.enqueue(enc.encode('\n[[TB_ERROR:' + String((d.error && d.error.message) || 'error').replace(/[\]\n]/g, ' ') + ']]'));
          }
        }
        if (stop === 'max_tokens') ctl.enqueue(enc.encode('\n[[TB_TRUNCATED]]'));
      } catch (e) {
        ctl.enqueue(enc.encode('\n[[TB_ERROR:stream interrupted]]'));
      }
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
