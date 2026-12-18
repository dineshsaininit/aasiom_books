// Run with Playwright and Chrome installed: node tests/page-performance.cjs
// Synthetic API responses isolate navigation and layout time from network latency.
const assert=require('node:assert/strict');
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage();
 const root=path.resolve(process.argv[2] || process.cwd(),'client');
 const rows=Array.from({length:1000},(_,i)=>({id:'i'+i,number:'INV'+i,status:'sent',date:'2026-04-01',due:'2026-05-01',contactId:'c'+(i%100),lines:[{name:'Service',qty:1,rate:100,tax:0}]}));
 const ws={id:'demo',name:'Test',kind:'business',currency:'INR',settings:{},data:{banks:[{id:'b',type:'bank',name:'Test'}],contacts:rows.slice(0,100).map((_,i)=>({id:'c'+i,name:'Contact '+i,type:'customer'})),invoices:rows,payments:rows.map((r,i)=>({id:'p'+i,docId:r.id,amount:50,date:'2026-04-01',bank:'b',kind:'in'}))}};
 await page.route('**/*',r=>{
 const u=new URL(r.request().url()),p=u.pathname;
 if(u.host!=='bench.test')return r.abort();
 if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/bootstrap'?{workspaces:[ws],user:{name:'Test',email:'test@example.test'}}:{}});
 const f=path.join(root,p==='/'?'index.html':p);
 return f.startsWith(root)&&fs.existsSync(f)?r.fulfill({path:f}):r.abort();
 });
 await page.addInitScript(()=>localStorage.setItem('aasiom_token','dummy'));
 await page.goto('http://bench.test/#/settings');
 await page.waitForSelector('#view .card',{timeout:6000});
 const results=await page.evaluate(async()=>{
 const metrics={};
 for(let i=0;i<4;i++)for(const key of ['invoices','customers','payments','banking','settings']){
 const start=performance.now();
 history.replaceState(null,'','#/'+key);renderView();
 const height=document.querySelector('#view').offsetHeight;
 const time=Math.round(performance.now()-start);
 const anim=Math.max(0,...document.getElementById('view').getAnimations({subtree:true}).filter(a=>['pageIn','fadeUp'].includes(a.animationName)).map(a=>a.effect.getComputedTiming().endTime));
 const item=metrics[key]??={ms:[],anim,rows:document.querySelectorAll('#view tbody tr').length};
 if(i)item.ms.push(time);
 await new Promise(requestAnimationFrame);
 }
 return {metrics,errors:window.__errors,over:document.querySelector('[data-to=invoices] .tag')?.textContent};
 });console.log(JSON.stringify(results));assert.equal(results.errors?.length||0,0);
 assert.equal(results.over,'1000');
 assert.equal(results.metrics.invoices.rows,50);
 assert.equal(results.metrics.invoices.anim,0);
 await page.evaluate(()=>{history.replaceState(null,'','#/invoices');renderView();});
 const first=await page.locator('#tbl tbody tr').first().innerText();
 await page.click('[data-page="1"]');
 assert.notEqual(await page.locator('#tbl tbody tr').first().innerText(),first);
 const search=page.locator('[data-search="invoices"]');
 await search.fill('INV999');
 assert.equal(await page.locator('#tbl tbody tr').count(),1);
 await search.fill('');
 assert.equal(await page.locator('#tbl tbody tr').first().innerText(),first);
 const file=page.waitForEvent('download');
 await page.click('[data-act="export-list"]');
 const csv=fs.readFileSync(await (await file).path(),'utf8');
 assert.equal(csv.trim().split(/\r?\n/).length,1001);
 const amounts=await page.evaluate(()=>{
   DB.d.creditnotes.push({status:'sent',applied:[{docId:'i0',amount:5}]});
   DB.d.payments.push({docId:'i0',amount:10,reversesAllocation:'test'});
   const a=withRenderTotals(()=>paidOf('i0'));
   DB.d.payments.pop();
   return [a,withRenderTotals(()=>paidOf('i0')),paidOf('i0')];
 });
 assert.deepEqual(amounts,[45,55,55]);
 console.log('Pagination, full CSV, search and totals passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
