// Local synthetic pilot. Always uses a fresh disposable database, never DATABASE_URL.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createPgPool } from './src/db/pg/pool.js';
import { createApp } from './src/app.js';
import { migrateDocuments } from './src/ledger/migrate-documents.js';
import { balanceSheetPg } from './src/ledger/reports.js';

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', windowsHide: true }).trim();
const key = randomBytes(32).toString('hex');
process.env.JWT_SECRET = randomBytes(48).toString('hex');
const check = process.argv.includes('--check');
const id = docker('run','--rm','-d','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD='+key,'-e','POSTGRES_DB=india','postgres:17');
const exec = (...args) => docker('exec',id,...args);
let pool, restored, server;
try {
  const port = docker('port',id,'5432/tcp').split(':').at(-1);
  const open = db => createPgPool({ connectionString: `postgres://postgres:${key}@127.0.0.1:${port}/${db}` });
  for (let n=0;n<60;n++) {
    try { exec('pg_isready','-h','127.0.0.1','-U','postgres','-d','india'); break; }
    catch { await wait(500); }
  }
  pool = await open('india');
  const { app, services: { workspaces, auth, files } } = createApp({ pool });
  const email = 'pilot@example.test', password = 'BooksDemo2026';
  const { user, token } = await auth.register({ name: 'Pilot reviewer', email, password });
  // Test identity only. It receives no company access until the owner shares a code.
  await auth.register({name:'Demo accountant',email:'accountant@example.test',password:'DemoReview2026'});
  for(const name of ['sales','purchases','administrator'])
    await auth.register({name:'Demo '+name,email:name+'@example.test',password:'DemoReview2026'});
  const ws = 'indiaDemo';
  await workspaces.create(user.id,{ id: ws, name: 'India pilot · Synthetic data only', currency: 'INR' });
  const line = { itemId: 'service', name: 'Design service', qty: 1, rate: 1000, tax: 18, disc: 0 };
  await workspaces.sync(user.id,ws,{ upserts: {
    contacts: [{ id:'customer', type:'customer', name:'Example customer' },{id:'supplier', type:'vendor', name:'Example supplier'}],
    banks: [{ id:'bank1', name:'Demo bank', opening:0 }],
    items: [{ id:'service', type:'service', name:line.name, rate:1000 }],
    invoices: [{ id:'inv', number:'TEST-1', contactId:'customer', status:'sent', rate:1, date:'2026-04-01', due:'2026-04-30', lines:[line] }],
    payments: [{ id:'receipt', docId:'inv', date:'2026-04-02', kind:'in', amount:400, bank:'bank1' }]
  } });
  const evidence = Buffer.from('Synthetic receipt TEST-1 INR 400');
  const file = await files.upload(user.id,ws,{ name:'receipt.txt', mime:'text/plain', ownerType:'invoice', ownerId:'inv', data:evidence.toString('base64') });
  const companyId = (await pool.query("INSERT INTO companies(owner_id,name,currency) VALUES ($1,'April snapshot','INR') RETURNING id",[user.id])).rows[0].id;
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)",[companyId]);
  const batch = await migrateDocuments(pool,{ companyId, workspaceId:ws, actor:user.id, data:(await workspaces.get(user.id,ws)).data });
  assert.equal(batch.status,'posted',JSON.stringify(batch));
  const sheet = await balanceSheetPg(pool,companyId,'2026-04-30');
  assert.equal(sheet.A.find(x=>x.code==='1100').amt,78000);
  assert.equal(sheet.assets,118000);
  assert.equal(sheet.liab,18000);
  const start = Date.now();
  exec('pg_dump','-U','postgres','-Fc','-f','/tmp/demo.dump','india');
  exec('createdb','-U','postgres','recovered');
  exec('pg_restore','-U','postgres','--exit-on-error','-d','recovered','/tmp/demo.dump');
  restored = await open('recovered');
  assert.deepEqual(await balanceSheetPg(restored,companyId,'2026-04-30'),sheet);
  const recovered = createApp({pool:restored}).services;
  const copy = await recovered.files.get(user.id,ws,file.id);
  assert.deepEqual(Buffer.from(copy.data),evidence);
  assert.equal(copy.ownerId,'inv');
  assert.deepEqual(await recovered.workspaces.get(user.id,ws),await workspaces.get(user.id,ws));
  console.log('Verified restored balances, workspace and invoice attachment in',Date.now()-start,'ms');
  server = app.listen(check ? 0 : Number(process.env.PILOT_PORT || 3187),'127.0.0.1');
  await once(server,'listening');
  const url = 'http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(url)).status,200);
  const preview = await fetch(url+'/api/workspaces/'+ws+'/ledger/preview',{ headers:{ Authorization:'Bearer '+token } });
  assert.equal((await preview.json()).accounts['1100'],780);
  console.log('Local India demo verified.',url);
  if (!check) {
    console.log('Synthetic data only. Changes disappear on exit. Sign in with',email,password);
    console.log('Linked workspace changes post to PostgreSQL. Reports > Check saved ledger previews saved records.');
    await new Promise(done=>{ process.once('SIGINT',done); process.once('SIGTERM',done); });
  }
} finally {
  server?.close();
  await Promise.allSettled([pool?.end(),restored?.end()]);
  docker('stop','-t','1',id);
}

