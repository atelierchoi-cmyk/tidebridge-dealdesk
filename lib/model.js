// Shared ids, capacity rule and proposal logic (same rules as the Deal Desk page).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const TB = require('./engine.cjs');

export const hash = t => { let h = 5381; for (const ch of String(t)) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0; return h.toString(36); };
export function ipKey(name) {
  const a = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return a ? ('ip-' + a).slice(0, 60) : 'ip-' + hash(String(name || '').trim().toLowerCase());
}
export const showKey = (ipId, x) => 'rs-' + hash([ipId, x.date || '', x.city || '', x.venue || ''].join('|').toLowerCase());
const num = v => (v == null || v === '' || !isFinite(+v) ? null : +v);
export function ipCap(x) {
  if (x.role && x.role !== 'headline') return null;
  const att = num(x.reportedAttendance); if (att != null) return att;
  if (x.soldOut && num(x.venueCapacity)) return +x.venueCapacity;
  return null;
}
export const KRW_PER_USD = 1440;

// Proposal from headline shows outside Korea with capacity + general price range + a cited FX rate.
export function proposal(shows, fx, ask) {
  const today = new Date().toISOString().slice(0, 10);
  const ok = shows.filter(x => x.role === 'headline' && x.country && x.country !== 'KR' && num(x.venueCapacity) &&
    num(x.priceMin) && num(x.priceMax) && x.priceCurrency && fx[x.priceCurrency] && num(fx[x.priceCurrency].usd));
  const byCity = new Map();
  for (const x of ok.sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    const k = String(x.city).toLowerCase(); if (!byCity.has(k)) byCity.set(k, []);
    const arr = byCity.get(k); if (!arr.length || arr[0].date === x.date || arr[0].venue === x.venue) arr.push(x);
  }
  const rows = [];
  for (const arr of byCity.values()) for (const x of arr) {
    const cap = +x.venueCapacity, att = num(x.reportedAttendance);
    const stKnown = x.soldOut ? 1 : att ? Math.min(1, att / cap) : null;
    rows.push({ src: x, city: `${x.city}${arr.length > 1 ? ' (' + x.date + ')' : ''}`, cap, atp: (+x.priceMin + +x.priceMax) / 2,
      fx: +fx[x.priceCurrency].usd * KRW_PER_USD, stKnown });
  }
  if (!rows.length) return { date: today, status: '산출 보류', conservativeKRW: null, baseKRW: null, rows: [],
    basis: '해외 단독 공연 중 공연장 수용·일반석 가격·환율이 모두 확인된 행이 없어 제안가를 만들지 않았습니다.' + (ask ? ` 판매자 요청가 ${ask}는 검증 불가.` : '') };
  const e = TB.estimate(rows.map(r => ({ city: r.city, cap: r.cap, atp: r.atp, fx: r.fx, stKnown: r.stKnown })), {});
  const curs = [...new Set(rows.map(r => r.src.priceCurrency))];
  return { date: today, status: '부분 산출', conservativeKRW: Math.round(e.tot.c.acquireKRW), baseKRW: Math.round(e.tot.b.acquireKRW),
    rows: rows.map((r, i) => ({ city: r.city, venue: r.src.venue, cap: r.cap,
      atpText: `${r.src.priceCurrency} ${Math.round(r.atp).toLocaleString()} [A]`,
      stBasis: r.src.soldOut ? '매진 실적' : r.stKnown ? '확인 관객' : '가정 60/75/90%', mgConsKRW: Math.round(e.rows[i].e.c.mgKRW) })),
    basis: `자동 산출: 해외 단독 공연 중 수용·가격·환율이 확인된 ${rows.length}회 기준. ATP는 가격 범위 중간값 [A](패키지가 포함되면 과대 가능), ` +
      `판매 가능 90%, 판매율 매진 시 보수 85%/기본 100%, 미확인 시 60/75/90% [A], 공제 15%, 비용률 50% [A], 현지 이익 10%, Tide Bridge 마진 15%. ` +
      `환율 ${curs.map(c => `${c} ${fx[c].usd} USD`).join(', ')} × ${KRW_PER_USD}.` + (ask ? ` 판매자 요청가: ${ask}.` : '') };
}

export function stats(ip, shows) {
  const caps = shows.map(ipCap).filter(v => v != null);
  ip.nOwnShows = shows.filter(x => x.origin === 'own').length;
  ip.nResearchShows = shows.length - ip.nOwnShows;
  ip.ipCapMax = caps.length ? Math.max(...caps) : null;
  return ip;
}
