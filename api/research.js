// Vercel Edge Function: IP research with Anthropic web search.
// Env: ANTHROPIC_API_KEY, APP_PASSWORD (required); MODEL_RESEARCH, RESEARCH_MAX_SEARCHES (optional)
// Web search must be enabled for the organization in the Anthropic Console.
export const config = { runtime: 'edge' };

const PROMPT = (artist, focus) => `You are a live-entertainment research analyst for Tide Bridge (Korean live-IP agency).
Research the artist/IP: "${artist}".${focus ? `\nFocus markets: ${focus}.` : ''}

Use web search. Prefer primary sources (official artist/agency sites and announcements, ticketing pages, venue pages),
then trade data (Billboard Boxscore, Pollstar, Touring Data reports quoted by reputable press), then major press.
Fan accounts/social posts are grade C signals only.

Find:
1) Basic profile: official name(s), type (group/solo), agency/label, management, debut date, current members, fandom name,
   official sites, and publicly listed business/booking contacts (company names and official contact pages only — never personal phone numbers or private emails).
2) Concert/fan-meeting history of roughly the last 3 years outside and inside Korea: each show with date, city, country, venue,
   venue capacity, reported attendance, reported gross. Include tour name.

Hard rules:
- Every fact must come from a page you actually found. Put that page's URL in the row. If you cannot find a value, use null.
- Never estimate attendance, capacity or gross. Never convert followers or streams into ticket buyers.
- Venue capacity counts only if a source states it (venue page, press, Boxscore); otherwise null.
- grade: "A" official/ticketing/venue primary data, "B" trade data or major press citing primary data, "C" fan/social/unsourced.
- country: ISO 3166-1 alpha-2 code (e.g. "US", "JP").
- Dates: "YYYY-MM-DD" when known, else "YYYY-MM".

Reply with ONLY one JSON object, no prose before or after:
{"profile":{"name":string,"nameLocal":string|null,"type":"group"|"solo"|"other","agency":string|null,"management":string|null,
"debut":string|null,"members":[string],"fandomName":string|null,"officialSites":[string],
"businessContacts":[{"entity":string,"role":string,"contactPage":string|null,"sourceUrl":string}],
"profileSources":[string],"notes":string|null},
"shows":[{"tour":string|null,"date":string|null,"city":string,"country":string,"venue":string|null,"venueCapacity":number|null,
"reportedAttendance":number|null,"reportedGross":number|null,"grossCurrency":string|null,"sourceUrl":string,"sourceName":string|null,"grade":"A"|"B"|"C"}],
"gaps":[string]}
"notes" and "gaps" in Korean. "gaps" lists what could not be verified.`;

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
  const maxUses = Number(process.env.RESEARCH_MAX_SEARCHES || 12);
  const enc = new TextEncoder();

  // Stream: heartbeat spaces keep the connection open; the final line is the JSON result.
  const stream = new ReadableStream({
    async start(ctl) {
      const beat = setInterval(() => { try { ctl.enqueue(enc.encode(' ')); } catch {} }, 8000);
      const out = { text: '', searched: [], cited: [], errors: [], stop: null, model };
      try {
        const messages = [{ role: 'user', content: PROMPT(artist, focus) }];
        for (let round = 0; round < 4; round++) {
          const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model, max_tokens: 16000, messages,
              tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxUses }] }),
            signal: req.signal,
          });
          if (!r.ok) { out.errors.push(`api ${r.status}: ${(await r.text()).slice(0, 300)}`); break; }
          const j = await r.json();
          out.stop = j.stop_reason;
          let roundText = '';
          for (const b of j.content || []) {
            if (b.type === 'web_search_tool_result') {
              if (Array.isArray(b.content)) for (const x of b.content) if (x.url) out.searched.push({ url: x.url, title: x.title || '' });
              else if (b.content && b.content.error_code) out.errors.push('search: ' + b.content.error_code);
            }
            if (b.type === 'text') {
              roundText += b.text; // cited answers arrive split across several text blocks
              for (const c of b.citations || []) if (c.url) out.cited.push({ url: c.url, title: c.title || '' });
            }
          }
          if (roundText.trim()) out.text = roundText;
          if (j.stop_reason !== 'pause_turn') break;
          messages.push({ role: 'assistant', content: j.content });
        }
      } catch (e) {
        out.errors.push('stream: ' + String(e && e.message || e));
      }
      clearInterval(beat);
      ctl.enqueue(enc.encode('\n' + JSON.stringify(out)));
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
