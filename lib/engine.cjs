// Tide Bridge Deal Desk — calculation engine (skill v0.2 rules)
// All city amounts in city currency; consolidated in KRW.
const TB = (() => {
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const n = v => (isFinite(+v) ? +v : 0);

  const SCEN = {
    conservative: { label: '보수', occFactor: 0.8, priceFactor: 1, fxFactor: 0.95, overrunPct: 10 },
    base: { label: '기본', occFactor: 1, priceFactor: 1, fxFactor: 1, overrunPct: 0 },
    upside: { label: '상향', occFactor: 1.1, priceFactor: 1, fxFactor: 1, overrunPct: 0 }
  };

  function sellable(c) {
    return Math.max(0, n(c.capacity) - n(c.kills) - n(c.holds) - n(c.comps));
  }

  // Revenue at occupancy scale k (multiplies every tier occupancy; capped at 100% per tier)
  function revenue(c, k, sc) {
    const pf = n(sc.priceFactor) || 1;
    let gbor = 0, tickets = 0;
    for (const t of c.tiers || []) {
      const occ = Math.min(1, Math.max(0, n(t.occ) / 100 * k));
      const sold = n(t.seats) * occ;
      tickets += sold;
      gbor += sold * n(t.price) * pf;
    }
    const tr = n(c.taxRate) / 100;
    const tax = c.taxInclusive ? gbor * tr / (1 + tr) : 0; // exclusive: tax on top, not revenue
    const fees = gbor * (n(c.ticketFeePct) + n(c.cardFeePct)) / 100 + tickets * n(c.facilityFeePerTicket);
    const nbor = gbor - tax - fees;
    const anc = tickets * n(c.merchNetPerHead) + tickets * (n(c.vipAttachPct) / 100) * n(c.vipNetPerPkg) + n(c.sponsorship);
    return { gbor, tax, fees, nbor, anc, tickets };
  }

  function nonArtistCosts(c, tickets, sc) {
    const fixed = sum(c.costs || [], x => n(x.amount));
    const over = fixed * n(sc.overrunPct) / 100;
    const variable = tickets * n(c.varCostPerTicket);
    const contingency = (fixed + over) * n(c.contingencyPct) / 100;
    const hosp = n(c.artistHospitality); // promoter-borne artist travel/hotel/per diem
    const total = fixed + over + variable + contingency + n(c.marketing) + n(c.overhead) + n(c.insurance) + hosp;
    return { fixed, over, variable, contingency, hosp, total };
  }

  // promoter cost of a guarantee G (in city currency)
  function guaranteeCost(G, basis, wht) {
    const w = n(wht) / 100;
    return basis === 'net' ? G / (1 - w) : G;
  }

  // Artist payout incl. versus: max(G, pct*(pool - promoter allowance))
  function artistPayout(c, G, rev, cost) {
    const pool = rev.nbor + rev.anc - cost.total;
    const allowance = cost.total * n(c.promoterAllowancePct) / 100;
    const vs = n(c.versusPct) > 0 ? Math.max(0, (pool - allowance) * n(c.versusPct) / 100) : 0;
    const payout = Math.max(G, vs);
    return { payout, vs, versusHit: vs > G, cost: guaranteeCost(payout, c.dealBasis, c.whtPct) };
  }

  function cityPnL(c, G, sc, kOverride) {
    const k = kOverride != null ? kOverride : n(sc.occFactor);
    const rev = revenue(c, k, sc);
    const cost = nonArtistCosts(c, rev.tickets, sc);
    const ap = artistPayout(c, G, rev, cost);
    const profit = rev.nbor + rev.anc - cost.total - ap.cost; // pre-financing, pre-tax
    return { k, rev, cost, artist: ap, profit };
  }

  // BEP with guarantee only (versus pays only above BEP); linear in k
  function bep(c, G, sc) {
    const base = Object.assign({}, sc);
    const p = k => {
      const rev = revenue(c, k, base);
      const cost = nonArtistCosts(c, rev.tickets, base);
      return rev.nbor + rev.anc - cost.total - guaranteeCost(G, c.dealBasis, c.whtPct);
    };
    // tier caps make it piecewise; bisection on k in [0, 3]
    if (p(0) >= 0) return { occ: 0, k: 0 };
    let lo = 0, hi = 3;
    if (p(hi) < 0) return { occ: Infinity, k: Infinity, unreachable: true };
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; p(m) >= 0 ? (hi = m) : (lo = m); }
    const sel = sum(c.tiers || [], t => n(t.seats));
    const sold = sum(c.tiers || [], t => n(t.seats) * Math.min(1, n(t.occ) / 100 * hi));
    // occupancy above 100% impossible: if any tier capped and still short -> unreachable flagged by p(hi)
    return { k: hi, occ: sel ? sold / sel : 0, overallBaseOcc: sel ? sum(c.tiers, t => n(t.seats) * n(t.occ) / 100) / sel : 0 };
  }

  // Max guarantee the city supports at scenario sc after target profit
  function mgCeiling(c, sc) {
    const rev = revenue(c, n(sc.occFactor), sc);
    const cost = nonArtistCosts(c, rev.tickets, sc);
    const B = rev.nbor + rev.anc - cost.total - (n(c.targetProfitPct) / 100) * (rev.nbor + rev.anc);
    const w = n(c.whtPct) / 100;
    return { B, maxGross: B, maxNet: B * (1 - w) };
  }

  // Inbound offer: net to artist side (in city currency)
  function netToArtist(c, G, fxStressPct) {
    const w = n(c.whtPct) / 100;
    const received = c.dealBasis === 'net' ? G : G * (1 - w);
    const commission = G * n(c.agencyCommissionPct) / 100;
    const artistSideCosts = n(c.artistSideCosts);
    const net = received - commission - artistSideCosts;
    return { received, wht: c.dealBasis === 'net' ? 0 : G * w, commission, artistSideCosts, net, netStressed: net * (1 - n(fxStressPct) / 100) };
  }

  function kycScore(items) {
    const keys = Object.keys(items || {});
    const total = KYC.length;
    const ok = KYC.filter(q => items && items[q.id] === 'yes').length;
    const red = RED.filter(r => items && items[r.id] === 'yes');
    return { pct: total ? ok / total : 0, ok, total, redFlags: red.map(r => r.label) };
  }
  const KYC = [
    { id: 'entity', label: '법인 등록·실체 확인' },
    { id: 'history', label: '과거 공연 실적 1차 출처로 확인' },
    { id: 'venue', label: '공연장 홀드/대관 계약서 사본 확보' },
    { id: 'funds', label: '자금 증빙(잔고·투자확약 등)' },
    { id: 'refs', label: '업계 레퍼런스 확인' },
    { id: 'escrow', label: '에스크로·보증 수용' }
  ];
  const RED = [
    { id: 'r_noVenue', label: '공연장 확정 없음' },
    { id: 'r_onsale', label: '계약금 전 티켓 오픈' },
    { id: 'r_thirdParty', label: '제3자 계좌 송금' },
    { id: 'r_pressure', label: '서명 압박' },
    { id: 'r_lateDeposit', label: '발표 이후 계약금' }
  ];

  // Monthly cash schedule (KRW). Month index 0..T+lag
  function cashflow(p, cityResults, sc) {
    const T = Math.max(1, Math.round(n(p.timeline.showMonth)));
    const lag = Math.round(n(p.timeline.settleLagMonths));
    const M = T + lag + 1;
    const rows = Array.from({ length: M + 1 }, (_, i) => ({ m: i, items: [], net: 0 }));
    const add = (m, label, amt) => { m = Math.max(0, Math.min(M, Math.round(m))); rows[m].items.push({ label, amt }); rows[m].net += amt; };
    const tl = p.timeline;
    // artist / acquisition MG (KRW)
    const mgKRW = artistTotalKRW(p, cityResults);
    if (p.mode !== 'A') {
      add(n(tl.artistDepMonth), '아티스트/판권 계약금', -mgKRW * n(tl.artistDepPct) / 100);
      add(T - n(tl.balanceBeforeShow), '아티스트/판권 잔금', -mgKRW * (1 - n(tl.artistDepPct) / 100));
    }
    for (const r of cityResults) {
      const fx = n(r.city.fx) * n(sc.fxFactor);
      if (r.route === 'resale') {
        add(n(tl.buyerDepMonth), `${r.city.name} 바이어 계약금`, r.resale.collectKRW * n(tl.buyerDepPct) / 100);
        add(T - n(tl.balanceBeforeShow), `${r.city.name} 바이어 잔금`, r.resale.collectKRW * (1 - n(tl.buyerDepPct) / 100));
        add(T, `${r.city.name} 리세일 부대비용`, -r.resale.costsKRW);
      } else if (p.mode !== 'A') {
        const prod = r.pnl.cost.total * fx;
        add(n(tl.prodDepMonth), `${r.city.name} 제작 계약금`, -prod * n(tl.prodDepPct) / 100);
        add(T, `${r.city.name} 제작 잔금·운영비`, -prod * (1 - n(tl.prodDepPct) / 100));
        add(T + lag, `${r.city.name} 티켓 정산`, (r.pnl.rev.nbor + r.pnl.rev.anc) * fx);
        if (r.pnl.artist.versusHit) add(T + lag, `${r.city.name} 백엔드 지급`, -(r.pnl.artist.cost - guaranteeCost(r.G, r.city.dealBasis, r.city.whtPct)) * fx);
      }
    }
    let cum = 0, min = 0;
    for (const r of rows) { cum += r.net; r.cum = cum; if (cum < min) min = cum; }
    return { rows, peakFunding: Math.max(0, -min), end: cum };
  }

  function artistTotalKRW(p, cityResults) {
    if (p.mode === 'B') return guaranteeCost(n(p.acq.mg), p.acq.basis, p.acq.whtPct) * n(p.acq.fx);
    return sum(cityResults.filter(r => r.route !== 'resale'), r => guaranteeCost(r.G, r.city.dealBasis, r.city.whtPct) * r.fx);
  }

  function irrMonthly(flows) {
    const npv = r => flows.reduce((s, f, i) => s + f / Math.pow(1 + r, i), 0);
    if (!flows.some(f => f < 0) || !flows.some(f => f > 0)) return null;
    let lo = -0.99, hi = 10;
    if (npv(lo) * npv(hi) > 0) return null;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; npv(lo) * npv(m) <= 0 ? (hi = m) : (lo = m); }
    return (lo + hi) / 2;
  }

  // Investor waterfall on project cash: principal, pref, split
  function investor(p, cf) {
    const inv = p.investor || {};
    const principal = n(inv.amount) || cf.peakFunding * (1 + n(inv.bufferPct) / 100);
    const totalBack = principal + cf.end; // cash at end incl. principal
    const months = cf.rows.length - 1;
    const pref = principal * n(inv.prefPct) / 100 * (months / 12);
    let toInv = 0;
    let rem = Math.max(0, totalBack);
    const r1 = Math.min(rem, principal); toInv += r1; rem -= r1;
    const r2 = Math.min(rem, pref); toInv += r2; rem -= r2;
    const r3 = rem * n(inv.splitPct) / 100; toInv += r3; rem -= r3;
    const flows = Array(months + 1).fill(0); flows[0] = -principal; flows[months] += toInv;
    const mi = irrMonthly(flows);
    return {
      principal, pref, distributions: toInv, toCompany: rem, profitToInv: toInv - principal,
      moic: principal ? toInv / principal : null, irrAnnual: mi == null ? null : Math.pow(1 + mi, 12) - 1, months,
      shortProject: months < 12, shortfall: totalBack < principal ? principal - Math.max(0, totalBack) : 0
    };
  }

  function run(p) {
    const out = { scen: {} };
    for (const key of Object.keys(SCEN)) {
      const sc = Object.assign({}, SCEN[key], (p.scenarios || {})[key] || {});
      const cityResults = (p.cities || []).map(c => {
        const route = p.mode === 'B' ? (c.route || 'direct') : 'direct';
        let G = n(c.guarantee);
        if (p.mode === 'B' && route === 'direct') G = n(c.mgAllocLocal); // allocated acquisition MG in local currency
        const pnl = cityPnL(c, route === 'resale' ? 0 : G, sc);
        const fx = n(c.fx) * n(sc.fxFactor);
        const res = { city: c, route, G, pnl, fx, profitKRW: pnl.profit * fx, bep: bep(c, G, sc), ceiling: mgCeiling(c, sc) };
        if (route === 'resale') {
          const collect = n(c.resaleMG) * (1 - n(c.resaleWhtPct) / 100);
          const costs = n(c.resaleCosts) + n(c.resaleMG) * n(c.fxCostPct) / 100;
          res.resale = { collectKRW: collect * fx, costsKRW: costs * fx, buyerCeiling: res.ceiling };
          res.resale.buyerViable = n(c.resaleMG) <= res.ceiling.maxGross;
          res.profitKRW = (collect - costs) * fx; // acquisition MG handled at tour level
        }
        if (p.mode === 'A') res.netToArtist = netToArtist(c, G, 100 - n(sc.fxFactor) * 100);
        return res;
      });
      let tourProfit = sum(cityResults, r => r.profitKRW);
      if (p.mode === 'B') {
        const acqKRW = guaranteeCost(n(p.acq.mg), p.acq.basis, p.acq.whtPct) * n(p.acq.fx);
        // direct cities already carry allocated MG inside pnl; subtract only unallocated remainder
        const allocKRW = sum(cityResults.filter(r => r.route === 'direct'), r => guaranteeCost(r.G, r.city.dealBasis, r.city.whtPct) * r.fx);
        tourProfit -= acqKRW - allocKRW; // total artist cost = acquisition MG exactly
      }
      tourProfit -= n(p.tourSharedCostsKRW);
      const cf = cashflow(p, cityResults, sc);
      const interest = cf.peakFunding * n((p.investor || {}).debtRatePct) / 100 * ((cf.rows.length - 1) / 12);
      out.scen[key] = { sc, cities: cityResults, tourProfitPreFin: tourProfit, interest, profitPreTax: tourProfit - interest, cf, inv: investor(p, cf) };
    }
    if (p.mode === 'A') out.kyc = (p.cities || []).map(c => ({ city: c.name, ...kycScore(c.kyc) }));
    return out;
  }


  // Rights-acquisition estimate from venue capacity (no sales data → sell-through assumptions)
  // a: {sellablePct, stC, stB, stU, deductPct, costPct, buyerMarginPct, tbMarginPct, whtPct}
  // row: {city, cap, atp, fx, stKnown(optional 0-1)}
  const EST_DEFAULT = { sellablePct: 90, stC: 60, stB: 75, stU: 90, deductPct: 15, costPct: 50, buyerMarginPct: 10, tbMarginPct: 15, whtPct: 0 };
  function estimateRow(r, a) {
    const sell = n(r.cap) * n(a.sellablePct) / 100;
    const known = r.stKnown != null && isFinite(r.stKnown) && r.stKnown > 0;
    const st = known ? { c: r.stKnown * 0.85, b: r.stKnown, u: Math.min(1, r.stKnown * 1.1) } : { c: n(a.stC) / 100, b: n(a.stB) / 100, u: n(a.stU) / 100 };
    const out = { sellable: sell, stKnown: known };
    for (const k of ['c', 'b', 'u']) {
      const tickets = sell * Math.min(1, st[k]);
      const gbor = tickets * n(r.atp);
      const nbor = gbor * (1 - n(a.deductPct) / 100);
      const mgGross = Math.max(0, nbor * (1 - n(a.costPct) / 100 - n(a.buyerMarginPct) / 100));
      out[k] = { st: st[k], tickets, gbor, nbor, mgGross, mgNet: mgGross * (1 - n(a.whtPct) / 100), mgKRW: mgGross * n(r.fx) };
    }
    return out;
  }
  function estimate(rows, a) {
    a = Object.assign({}, EST_DEFAULT, a || {});
    const res = (rows || []).map(r => ({ row: r, e: estimateRow(r, a) }));
    const tot = {};
    for (const k of ['c', 'b', 'u']) {
      const collect = sum(res, x => x.e[k].mgGross * n(x.row.fx));
      tot[k] = { tickets: sum(res, x => x.e[k].tickets), collectKRW: collect, acquireKRW: collect * (1 - n(a.tbMarginPct) / 100) };
    }
    // sensitivity: acquisition (KRW) by cost ratio
    const grid = [n(a.costPct) - 10, n(a.costPct), n(a.costPct) + 10].map(cp => {
      const b = Object.assign({}, a, { costPct: cp });
      const r2 = (rows || []).map(r => ({ row: r, e: estimateRow(r, b) }));
      const o = { costPct: cp };
      for (const k of ['c', 'b', 'u']) o[k] = sum(r2, x => x.e[k].mgGross * n(x.row.fx)) * (1 - n(a.tbMarginPct) / 100);
      return o;
    });
    return { a, rows: res, tot, grid };
  }

  return { estimate, EST_DEFAULT, run, SCEN, KYC, RED, revenue, cityPnL, bep, mgCeiling, guaranteeCost, netToArtist, sellable, irrMonthly };
})();
if (typeof module !== 'undefined') module.exports = TB;
