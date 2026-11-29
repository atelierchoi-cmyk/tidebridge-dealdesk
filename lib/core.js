// Shared research core: prompt + Anthropic web-search call. Used by api/research.js (Edge) and api/worker.js (Node).
export const PROMPT = (artist, focus) => `You are a live-entertainment research analyst for Tide Bridge (Korean live-IP agency).
Research the artist/IP the user typed: "${artist}".${focus ? `\nFocus markets: ${focus}.` : ''}

Step 0 — identify the act. The typed name may be misspelled or ambiguous (e.g. a Korean act vs a Thai act with a similar name).
Search the name and close spellings. Put the act you researched in "matchedName", list other acts it could mean in "otherCandidates",
and if matchedName differs from the typed name say so in "nameNote" (Korean).

Use web search. Prefer primary sources (official artist/agency sites and announcements, ticketing pages, venue pages),
then trade data (Billboard Boxscore, Pollstar, Touring Data reports quoted by reputable press), then major press.
Fan accounts/social posts are grade C signals only.

Find:
1) Basic profile: official name(s), type, agency/label, management, debut date, current members, fandom name, official sites,
   publicly listed business/booking contacts (company names and official contact pages only — never personal phone numbers or private emails).
2) The act's own concert / fan-meeting history of roughly the last 3 years: each show with date, city, country, venue,
   venue capacity, reported attendance, reported gross, tour name, whether the official ticketing page or a reliable report shows it SOLD OUT
   (soldOut true/false/null), the act's role ("headline" own show / "support" opening or guest on another act's show / "festival" multi-act event), and the face-value ticket price range (priceMin, priceMax, priceCurrency) from the official ticketing page or press.
${focus ? `3) Focus markets (${focus}) — search EACH major country of these markets separately (for South/Latin America at least
   Mexico, Brazil, Chile, Argentina, Peru, Colombia; for other regions their main touring countries), not just one search:
   a) the act's own shows there (put them in "shows");
   b) "comparables": 4-10 recent shows (last 3 years) in those countries by acts of a similar tier/genre, with venue and capacity;
   c) "candidateVenues": venues in the main cities that such acts actually played, with a sourced capacity.
   If the act has never performed in a focus market, say so in "gaps".` : ''}

Hard rules:
- Every fact must come from a page you actually found. Put that page's URL in the row. If you cannot find a value, use null.
- Never estimate attendance, capacity or gross. Never convert followers or streams into ticket buyers.
- Venue capacity counts only if a source states it; otherwise null.
- grade: "A" official/ticketing/venue primary data, "B" trade data or major press citing primary data, "C" fan/social/unsourced.
- country: ISO 3166-1 alpha-2 code. Dates: "YYYY-MM-DD" when known, else "YYYY-MM".

Reply with ONLY one JSON object, no prose before or after:
{"matchedName":string,"nameNote":string|null,"otherCandidates":[string],
"profile":{"name":string,"nameLocal":string|null,"type":"group"|"solo"|"other","agency":string|null,"management":string|null,
"debut":string|null,"members":[string],"fandomName":string|null,"officialSites":[string],
"businessContacts":[{"entity":string,"role":string,"contactPage":string|null,"sourceUrl":string}],
"profileSources":[string],"notes":string|null},
"shows":[{"tour":string|null,"date":string|null,"city":string,"country":string,"venue":string|null,"venueCapacity":number|null,
"reportedAttendance":number|null,"reportedGross":number|null,"grossCurrency":string|null,"role":"headline"|"support"|"festival","soldOut":boolean|null,"priceMin":number|null,"priceMax":number|null,"priceCurrency":string|null,"sourceUrl":string,"sourceName":string|null,"grade":"A"|"B"|"C"}],
"comparables":[{"artist":string,"date":string|null,"city":string,"country":string,"venue":string|null,"venueCapacity":number|null,
"reportedAttendance":number|null,"sourceUrl":string,"grade":"A"|"B"|"C"}],
"candidateVenues":[{"city":string,"country":string,"venue":string,"capacity":number|null,"playedBy":[string],"sourceUrl":string,"grade":"A"|"B"|"C"}],
"gaps":[string]}
"notes", "nameNote" and "gaps" in Korean. "gaps" lists what could not be verified.`;


// fxCurrencies: also ask for a cited USD rate for each ticket currency (used by the daily worker).
export const FX_ADDON = `
Also add "fx": for every currency that appears in priceCurrency, search its current mid-market rate to USD (prefer wise.com currency converter pages)
and return {"<CUR>":{"usd":number,"sourceUrl":string}}. Put "fx" as a top-level key of the same JSON object.`;

export const UPDATE_ADDON = (since) => `
This is an UPDATE run. Only report shows announced, held, sold out or reported since ${since} (new tour dates, added shows, sold-out news,
attendance/gross reports, price announcements). Keep the same JSON shape; profile may be partial.`;

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function callResearch({ key, model, prompt, maxUses, signal }) {
  const out = { text: '', searched: [], cited: [], errors: [], stop: null, model };
  const messages = [{ role: 'user', content: prompt }];
  for (let round = 0; round < 5; round++) {
    let r, tries = 0;
    for (;;) {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 16000, messages,
          tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxUses }] }),
        signal,
      });
      if ((r.status === 429 || r.status === 529 || r.status >= 500) && tries < 3) { tries++; await sleep(15000 * tries); continue; }
      break;
    }
    if (!r.ok) { out.errors.push(`api ${r.status}: ${(await r.text()).slice(0, 300)}`); break; }
    const j = await r.json();
    out.stop = j.stop_reason;
    let roundText = '';
    for (const b of j.content || []) {
      if (b.type === 'web_search_tool_result') {
        if (Array.isArray(b.content)) { for (const x of b.content) if (x.url) out.searched.push({ url: x.url, title: x.title || '' }); }
        else if (b.content && b.content.error_code) out.errors.push('search: ' + b.content.error_code);
      }
      if (b.type === 'text') {
        roundText += b.text;
        for (const c of b.citations || []) if (c.url) out.cited.push({ url: c.url, title: c.title || '' });
      }
    }
    if (roundText.trim()) out.text = roundText;
    if (j.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: j.content });
  }
  return out;
}

export function parseJson(text) {
  try { const f = String(text || '').match(/```(?:json)?\s*([\s\S]*?)```/); const s = f ? f[1] : String(text || '');
    const a = s.indexOf('{'), z = s.lastIndexOf('}'); return JSON.parse(s.slice(a, z + 1)); } catch { return null; }
}
