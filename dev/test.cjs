const TB=require('./engine.cjs');const assert=require('assert');
const city={name:'LA',capacity:10000,kills:500,holds:200,comps:300,tiers:[{name:'VIP',seats:1000,price:300,occ:90},{name:'R',seats:4000,price:150,occ:80},{name:'S',seats:4000,price:100,occ:70}],
taxInclusive:true,taxRate:10,ticketFeePct:5,cardFeePct:2,facilityFeePerTicket:2,merchNetPerHead:5,vipAttachPct:0,vipNetPerPkg:0,sponsorship:0,
costs:[{label:'venue',amount:200000},{label:'prod',amount:300000}],varCostPerTicket:3,contingencyPct:10,marketing:100000,overhead:20000,insurance:10000,artistHospitality:50000,
guarantee:400000,dealBasis:'net',whtPct:30,versusPct:0,promoterAllowancePct:15,targetProfitPct:10,fx:1440,agencyCommissionPct:10,artistSideCosts:20000};
const sc={occFactor:1,priceFactor:1,fxFactor:1,overrunPct:0};
const r=TB.revenue(city,1,sc);
// hand calc
const sold=900+3200+2800, gbor=900*300+3200*150+2800*100; // 270000+480000+280000=1,030,000
assert.equal(r.tickets,sold);assert.equal(r.gbor,gbor);
const tax=gbor*0.1/1.1, fees=gbor*0.07+sold*2;
assert(Math.abs(r.nbor-(gbor-tax-fees))<1e-6);
const p=TB.cityPnL(city,400000,sc);
const costs=500000+sold*3+50000+100000+20000+10000+50000;
const gc=400000/0.7;
assert(Math.abs(p.profit-(r.nbor+sold*5-costs-gc))<1e-6);
console.log('NBOR',r.nbor.toFixed(0),'profit',p.profit.toFixed(0));
const b=TB.bep(city,150000,sc);
const pb=TB.cityPnL(city,150000,sc,b.k);console.log('BEP occ',(b.occ*100).toFixed(1)+'%','profit@BEP',pb.profit.toFixed(2));
assert(Math.abs(pb.profit)<1);
const m=TB.mgCeiling(city,sc);
// at max net MG, profit should equal target profit
const pm=TB.cityPnL(city,m.maxNet,sc);const target=0.1*(r.nbor+r.anc);
console.log('maxNet',m.maxNet.toFixed(0),'profit',pm.profit.toFixed(0),'target',target.toFixed(0));
assert(Math.abs(pm.profit-target)<1e-6);
// gross deal check
const g2=Object.assign({},city,{dealBasis:'gross'});const pm2=TB.cityPnL(g2,TB.mgCeiling(g2,sc).maxGross,sc);assert(Math.abs(pm2.profit-target)<1e-6);
// versus
const v=Object.assign({},city,{versusPct:85});const pv=TB.cityPnL(v,100000,sc);console.log('versus',pv.artist.vs.toFixed(0),pv.artist.versusHit);
// net to artist gross deal
const nt=TB.netToArtist(g2,400000,5);assert.equal(nt.received,280000);assert.equal(nt.net,280000-40000-20000);
// IRR: -100 then +110 after 12 months => monthly ~0.797%
const f=Array(13).fill(0);f[0]=-100;f[12]=110;const mi=TB.irrMonthly(f);assert(Math.abs(Math.pow(1+mi,12)-1.1)<1e-6);
// full project mode C
const proj={mode:'C',cities:[city],timeline:{showMonth:6,settleLagMonths:1,artistDepPct:50,artistDepMonth:0,balanceBeforeShow:1,prodDepPct:30,prodDepMonth:2,buyerDepPct:30,buyerDepMonth:1},investor:{bufferPct:10,prefPct:0,splitPct:50,debtRatePct:0},tourSharedCostsKRW:0};
const out=TB.run(proj);
for(const k in out.scen){const s=out.scen[k];console.log(k,'profitKRW',Math.round(s.profitPreTax).toLocaleString(),'peak',Math.round(s.cf.peakFunding).toLocaleString(),'end',Math.round(s.cf.end).toLocaleString(),'MOIC',s.inv.moic&&s.inv.moic.toFixed(2));
 // reconciliation: cash end equals project profit (mode C, no interest)
 assert(Math.abs(s.cf.end-s.tourProfitPreFin)<1,'cash recon '+k);}
// Mode B
const pb2=JSON.parse(JSON.stringify(proj));pb2.mode='B';pb2.acq={mg:800000,basis:'gross',whtPct:0,fx:1440};
const c1=Object.assign({},city,{route:'direct',mgAllocLocal:400000,dealBasis:'gross'});
const c2=Object.assign({},city,{name:'NY',route:'resale',resaleMG:450000,resaleWhtPct:0,resaleCosts:10000,fxCostPct:1});
pb2.cities=[c1,c2];const ob=TB.run(pb2);const s=ob.scen.base;
console.log('B profit',Math.round(s.profitPreTax).toLocaleString(),'end',Math.round(s.cf.end).toLocaleString(),'buyerViable',s.cities[1].resale.buyerViable);
assert(Math.abs(s.cf.end-s.tourProfitPreFin)<1,'B recon');
console.log('ALL TESTS PASS');
