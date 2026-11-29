// Local test of cron → worker with mocked Supabase and Anthropic.
process.env.SUPABASE_URL='https://sb.test';process.env.SUPABASE_SERVICE_ROLE_KEY='k';process.env.ANTHROPIC_API_KEY='a';process.env.APP_PASSWORD='pw';process.env.CRON_SECRET='cs';
const T={};const canned={matchedName:'QWER',profile:{name:'QWER',type:'group'},shows:[{date:'2026-10-10',city:'Taipei',country:'TW',venue:'NTSU Arena',venueCapacity:11000,soldOut:true,priceMin:3880,priceMax:6580,priceCurrency:'TWD',role:'headline',sourceUrl:'https://x',grade:'B'}],fx:{TWD:{usd:0.03162,sourceUrl:'https://wise.com'}},gaps:['g'],acts:[{name:'NEWACT',scope:'북미',sourceUrl:'https://y'}]};
const workers=[];
globalThis.fetch=async(url,o={})=>{url=String(url);
 if(url.startsWith('https://api.anthropic.com'))return new Response(JSON.stringify({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(canned)}]}),{status:200});
 if(url.includes('/api/worker')){const {default:w}=await import('../api/worker.js');let code;const res={status(c){code=c;return this;},json(){},send(){}};workers.push(w({method:'POST',headers:{'x-worker-secret':o.headers['x-worker-secret']},body:JSON.parse(o.body)},res));return new Response('',{status:202});}
 const u=new URL(url);const t=u.pathname.split('/').pop();T[t]=T[t]||{};
 if((o.method||'GET')==='GET'){let rows=Object.values(T[t]);for(const[k,v]of u.searchParams)if(v.startsWith('eq.'))rows=rows.filter(r=>String(k==='id'?r.id:r[k])===v.slice(3));return new Response(JSON.stringify(rows),{status:200});}
 for(const r of JSON.parse(o.body))T[t][r.id]=r;return new Response('',{status:201});};
const {default:cron}=await import('../api/cron.js');
let out;const res={status(c){this.c=c;return this;},json(j){out=j;},send(s){out=s;}};
await cron({method:'GET',headers:{authorization:'Bearer cs',host:'h'}},res);
console.log('cron',res.c,out);
await new Promise(r=>setTimeout(r,500));
const ip=T.ips['ip-qwer'].data;console.log('qwer',ip.proposal.status,ip.proposal.conservativeKRW,ip.nResearchShows,ip.ipCapMax);
console.log('pipeline',T.config.pipeline.data.items.map(x=>x.ip_id+':'+x.status).join(' '));
console.log('logs',Object.keys(T.logs).length);
await cron({method:'GET',headers:{authorization:'Bearer cs',host:'h'}},res);console.log('2nd run',out.new,out.update.length);
console.log('pipeline2',T.config.pipeline.data.items.filter(x=>x.status==='done').length,'done of',T.config.pipeline.data.items.length);
