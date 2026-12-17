// HTTP tests for the PostgreSQL ledger API. Run with: npm run test:pg
import { indiaTax } from '../src/ledger/india-tax.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { migratePg } from '../src/db/pg/migrate.js';

import { testUrl as url } from './test-db.js';
const pool = new pg.Pool({ connectionString: url, max: 4 });
let server, base, ctx, alice, bob, co, cash, sales, ar;

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const register = async (email) => (await call('POST', '/api/auth/register', { body: { email, name: 'T', password: 'supersecret1' } })).body.token;

before(async () => {
  const c = await pool.connect();
  try { await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migratePg(c); } finally { c.release(); }
  ctx = createApp({ pool });
  await new Promise((r) => { server = ctx.app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await register('alice@example.com');
  bob = await register('bob@example.com');
});
after(async () => { server.close(); await pool.end(); });

test('only the workspace owner can preview a migration and preview creates no batch', async () => {
  const path = '/api/workspaces/preview1/ledger/preview';
  await call('POST', '/api/workspaces', { token: alice, body: { id: 'preview1', name: 'Preview', currency: 'INR' } });
  const result = await call('GET', path, { token: alice });
  assert.equal(result.status, 200);
  assert.equal(result.body.workspace, 'preview1');
  assert.equal(result.body.totals.entries, 0);
  assert.equal((await call('GET', path, { token: bob })).status, 404);
  assert.equal((await pool.query('SELECT id FROM migration_batches')).rowCount, 0);
});

test('INR pilot: saved service invoice, synthetic tax and partial collection reconcile in PostgreSQL', async () => {
  const token = alice;
  const post = (path, body) => call('POST', path, { token, body });
  const id = 'pilotIN';
  const path = '/api/workspaces/' + id;
  await post('/api/workspaces', { id, name: 'India pilot', currency: 'INR' });
  const result = await post(path + '/sync', { upserts: {
    contacts: [{ id: 'customer', name: 'Example', type: 'customer' }],
    items: [{ id: 'service', name: 'Service', type: 'service', rate: 1000 }],
    banks: [{ id: 'bank1', name: 'Example bank', opening: 0 }],
    invoices: [{ id: 'inv', number: 'TEST-1', date: '2026-04-01', status: 'sent', rate: 1,
      contactId: 'customer', lines: [{ itemId: 'service', name: 'Service', qty: 1, rate: 1000, disc: 0, tax: 18 }] }],
    payments: [{ id: 'receipt', docId: 'inv', date: '2026-04-02', kind: 'in', amount: 400, bank: 'bank1' }]
  } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const get = async url => (await call('GET', url, { token })).body;
  const preview = await get(path + '/ledger/preview');
  assert.equal(preview.balanced, true);
  assert.equal(preview.accounts['1100'], 780);
  const company = (await post('/api/ledger/companies', { name: 'India pilot', currency: 'INR' })).body.id;
  const ledger = '/api/ledger/companies/' + company;
  await post(ledger + '/periods', { start: '2026-04-01', end: '2027-03-31' });
  const { migrateDocuments } = await import('../src/ledger/migrate-documents.js');
  const input = { companyId: company, workspaceId: id, actor: 'pilot', data: (await get(path)).data };
  const batch = await migrateDocuments(pool, input);
  assert.equal(batch.status, 'posted', JSON.stringify(batch));
  assert.equal((await migrateDocuments(pool, input)).posted, 0);
  const report = await get(ledger + '/balance-sheet?asOf=2026-04-02');
  assert.equal(report.A.find(a => a.code === '1100').amt, 78000);
  assert.equal(report.liab, 18000);
  assert.equal(report.earn, 100000);
  assert.equal(report.assets, report.liab + report.equity);
  const receipt = { id:'receipt2', docId:'inv', date:'2026-04-03', kind:'in', amount:780, bank:'bank1' };
  const save = p => post(path + '/sync', { upserts:{ payments:[p] } });
  const bad = await save({ ...receipt, date:'2027-04-01' });
  assert.equal(bad.status,409, JSON.stringify(bad.body));
  assert.equal((await get(path)).data.payments.length,1);
  const settled = await save(receipt);
  assert.equal(settled.status,200,JSON.stringify(settled.body));
  assert.equal((await save(receipt)).status,200);
  assert.equal((await get(ledger + '/trial-balance?asOf=2026-04-03')).totals.debit,236000);
  const paid = await get(ledger + '/balance-sheet?asOf=2026-04-03');
  assert.equal(paid.A.find(x=>x.code==='1100').amt,0);
  assert.equal((await call('DELETE',path+'/payments/receipt2',{token})).status,409);
  assert.equal((await get(path)).data.payments.length,2);
  assert.equal((await save({...receipt,amount:700})).status,409);
  assert.equal((await call('DELETE',path,{token})).status,409);
});

test('business-specific India tax splits and unsupported supply review', () => {
  const settings = { gstProfile:'regular',taxId:'27ABCDE1234F1Z5' };
  const sale = { date:'2026-04-01', supplyType:'domestic', supplyState:'27', lines:[{tax:18}], frozen:[{acc:'2100',dr:0,cr:180}] };
  const local = indiaTax(settings,sale,{});
  assert.equal(local.cgst,9000);
  assert.equal(local.sgst,9000);
  assert.equal(indiaTax(settings,{...sale,supplyState:'29'},{}).igst,18000);
  assert.throws(()=>indiaTax(settings,sale,{gstTreatment:'Special Economic Zone'}),/review required/);
  assert.throws(()=>indiaTax({gstProfile:'unregistered'},sale,{}),/review required/);
  assert.throws(()=>indiaTax(settings,{...sale,supplyState:''},{}),/review required/);
});

test('health reports the database as up', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.database, 'up');
});

test('ledger endpoints require a signed-in user', async () => {
  assert.equal((await call('GET', '/api/ledger/companies')).status, 401);
});

test('owner can create a company, periods and accounts; invalid input gets 400', async () => {
  const c = await call('POST', '/api/ledger/companies', { token: alice, body: { name: 'Acme', currency: 'INR' } });
  assert.equal(c.status, 201); co = c.body.id;
  assert.equal((await call('POST', '/api/ledger/companies', { token: alice, body: { name: 'x', currency: 'rupees' } })).status, 400);
  assert.equal((await call('POST', `/api/ledger/companies/${co}/periods`, { token: alice, body: { start: '2026-04-01', end: '2027-03-31' } })).status, 201);
  assert.deepEqual((await call('GET', `/api/ledger/companies/${co}/periods`, {token:alice})).body,
    [{start:'2026-04-01',end:'2027-03-31',locked:false}]);
  cash = (await call('POST', `/api/ledger/companies/${co}/accounts`, { token: alice, body: { code: '1000', name: 'Bank', type: 'asset' } })).body.id;
  ar = (await call('POST', `/api/ledger/companies/${co}/accounts`, { token: alice, body: { code: '1200', name: 'AR', type: 'asset' } })).body.id;
  sales = (await call('POST', `/api/ledger/companies/${co}/accounts`, { token: alice, body: { code: '4000', name: 'Sales', type: 'income' } })).body.id;
  assert.equal((await call('POST', `/api/ledger/companies/${co}/accounts`, { token: alice, body: { code: '1000', name: 'Dup', type: 'asset' } })).status, 409);
});

test('overlapping periods are rejected even when the start is earlier', async () => {
  const result = await call('POST','/api/ledger/companies/'+co+'/periods',{ token:alice,body:{start:'2026-03-31',end:'2026-04-01'} });
  assert.equal(result.status,409);
});

test('another user cannot see or post to the company (404, no leak)', async () => {
  assert.equal((await call('GET', `/api/ledger/companies/${co}/accounts`, { token: bob })).status, 404);
  const r = await call('POST', `/api/ledger/companies/${co}/journals`, { token: bob, body: { idempotencyKey: 'bob-attempt-1', entryDate: '2026-12-10', sourceType: 'invoice', sourceId: 'x', lines: [] } });
  assert.equal(r.status, 404);
});

test('balanced journal posts; replay returns the same journal; trial balance balances', async () => {
  const body = { idempotencyKey: 'inv-0001-post', entryDate: '2026-12-10', sourceType: 'invoice', sourceId: 'INV-0001',
    lines: [{ accountId: ar, side: 'D', amountMinor: 118000 }, { accountId: sales, side: 'C', amountMinor: 118000 }] };
  const first = await call('POST', `/api/ledger/companies/${co}/journals`, { token: alice, body });
  assert.equal(first.status, 201);
  const again = await call('POST', `/api/ledger/companies/${co}/journals`, { token: alice, body });
  assert.equal(again.status, 200);
  assert.equal(again.body.journalId, first.body.journalId);
  const tb = await call('GET', `/api/ledger/companies/${co}/trial-balance?asOf=2026-12-31`, { token: alice });
  assert.equal(tb.body.totals.balanced, true);
  assert.equal(tb.body.totals.debit, 118000);
});

test('reports include the posting date and exclude earlier and later periods', async () => {
  const get = (path, token = alice) => call('GET', '/api/ledger/companies/' + co + '/' + path, { token });
  const day = 'profit-loss?from=2026-12-10&to=2026-12-10';
  const sheet = 'balance-sheet?asOf=2026-12-10';
  assert.equal((await get('trial-balance?asOf=2026-12-09')).body.totals.debit, 0);
  assert.equal((await get('balance-sheet?asOf=2026-12-09')).body.assets, 0);
  assert.equal((await get(sheet)).body.assets, 118000);
  assert.equal((await get(day)).body.net, 118000);
  assert.equal((await get('profit-loss?from=2026-12-11&to=2026-12-31')).body.net, 0);
  assert.equal((await get('profit-loss?from=2026-12-01&to=2026-12-09')).body.net, 0);
  for (const path of [day, sheet]) assert.equal((await get(path, bob)).status, 404);
  for (const path of ['profit-loss?from=2026-12-02&to=2026-12-01', 'balance-sheet?asOf=2026-02-30', 'trial-balance?asOf=2026-13-01'])
    assert.equal((await get(path)).status, 400);
});

test('unbalanced journal returns 422 with code UNBALANCED', async () => {
  const r = await call('POST', `/api/ledger/companies/${co}/journals`, { token: alice, body: { idempotencyKey: 'bad-journal-1', entryDate: '2026-12-10', sourceType: 'invoice', sourceId: 'INV-BAD',
    lines: [{ accountId: ar, side: 'D', amountMinor: 100 }, { accountId: sales, side: 'C', amountMinor: 99 }] } });
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'UNBALANCED');
});

test('posting into a locked period returns 409 PERIOD_LOCKED, and locking works', async () => {
  await call('POST', `/api/ledger/companies/${co}/periods`, { token: alice, body: { start: '2025-04-01', end: '2026-03-31' } });
  assert.equal((await call('POST', `/api/ledger/companies/${co}/periods/2025-04-01/lock`, { token: alice })).status, 200);
  const r = await call('POST', `/api/ledger/companies/${co}/journals`, { token: alice, body: { idempotencyKey: 'locked-post-1', entryDate: '2025-09-01', sourceType: 'invoice', sourceId: 'L',
    lines: [{ accountId: ar, side: 'D', amountMinor: 5 }, { accountId: sales, side: 'C', amountMinor: 5 }] } });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'PERIOD_LOCKED');
});

test('reversal via the API nets the account back to its prior balance', async () => {
  const before = (await call('GET', `/api/ledger/companies/${co}/trial-balance?asOf=2026-12-31`, { token: alice })).body.accounts.find((a) => a.code === '1200');
  const orig = await call('POST', `/api/ledger/companies/${co}/journals`, { token: alice, body: { idempotencyKey: 'rev-src-001', entryDate: '2026-12-11', sourceType: 'invoice', sourceId: 'INV-R',
    lines: [{ accountId: ar, side: 'D', amountMinor: 7000 }, { accountId: sales, side: 'C', amountMinor: 7000 }] } });
  const rev = await call('POST', `/api/ledger/companies/${co}/journals/${orig.body.journalId}/reverse`, { token: alice, body: { idempotencyKey: 'rev-src-001-r', entryDate: '2026-12-12' } });
  assert.equal(rev.status, 201);
  const after = (await call('GET', `/api/ledger/companies/${co}/trial-balance?asOf=2026-12-31`, { token: alice })).body.accounts.find((a) => a.code === '1200');
  assert.equal(after.debit - after.credit, before.debit - before.credit);   // the reversal nets the 7000 back out
});

test('posted reports separate companies and apply both date boundaries',async()=>{
  const url='/api/ledger/companies/'+co+'/reports/';
  for(const k of ['gl','tb']){
    const path=url+k+'?from=2026-12-10&to=2026-12-10';
    assert.equal((await call('GET',path,{token:bob})).status,404);
    const report=await call('GET',path,{token:alice});
    assert.ok(report.body.rows.length>=2);
    const prior=await call('GET',url+k+'?from=2026-12-01&to=2026-12-09',{token:alice});
    assert.deepEqual(prior.body.rows,[]);
  }
});

test('INR advances, allocations and refunds post once and reject excess atomically',async()=>{
  const post=(url,body)=>call('POST',url,{token:alice,body});
  const path='/api/workspaces/advtest';
  await post('/api/workspaces',{id:'advtest',name:'Advances',currency:'INR'});
  const sync=upserts=>post(path+'/sync',{upserts});
  const date='2026-12-01';
  const doc=(id,contactId)=>({id,contactId,number:id,date,status:'sent',rate:1,lines:[{name:'Service',qty:1,rate:100,disc:0,tax:0}]});
  const advance=(id,kind,contactId)=>({id,kind,contactId,advance:true,docId:'',date,amount:250,bank:'cash',mode:'Cash'});
  const a=advance('first','in','cust'),v=advance('second','out','vend');
  const allocation=(p,id,docId,amount)=>({id,kind:p.kind,date,bank:p.bank,mode:p.mode,contactId:p.contactId,advanceId:p.id,docId,amount});
  const result=await sync({contacts:[{id:'cust',type:'customer',name:'Client'},{id:'vend',type:'vendor',name:'Supplier'}],
    banks:[{id:'cash',type:'cash',name:'Safe'}],invoices:[doc('one','cust'),doc('two','cust')],bills:[doc('three','vend')],
    payments:[a,v,allocation(a,'p1','one',100),allocation(a,'p2','two',50),allocation(v,'p3','three',80)]});
  assert.equal(result.status,200,JSON.stringify(result.body));
  const refund={...allocation(a,'back',a.docId,100),kind:'refund'};
  assert.equal((await sync({payments:[allocation(a,'p4','two',10),refund]})).status,409);
  assert.equal((await sync({payments:[refund]})).status,200);
  assert.equal((await sync({payments:[allocation(a,'p5','two',1)]})).status,409);
  assert.equal((await sync({payments:[allocation(v,'p6','three',21)]})).status,409);
  const preview=(await call('GET',path+'/ledger/preview',{token:alice})).body;
  assert.ok(preview.balanced);
  assert.equal(preview.accounts['1100'],50);
  assert.equal(preview.accounts['1350'],170);
  assert.equal(preview.accounts['bank:cash'],-100);

  const reverse={...allocation(a,'undo','one',100),reversesAllocation:'p1',reason:'Wrong invoice'};
  assert.equal((await sync({payments:[{...reverse,amount:99}]})).status,409);
  assert.equal((await sync({payments:[{...reverse,reason:''}]})).status,400);
  const reversed=await sync({payments:[reverse]});
  assert.equal(reversed.status,200,JSON.stringify(reversed.body));
  assert.equal((await sync({payments:[{...reverse,id:'again'}]})).status,409);
  const afterUndo=(await call('GET',path+'/ledger/preview',{token:alice})).body;
  assert.equal(afterUndo.accounts['1100'],150);
  assert.equal(afterUndo.accounts['bank:cash'],-100);
  assert.equal((await sync({payments:[allocation(a,'reapply','one',100)]})).status,200);
});

test('shared reports require targeted acceptance, enforce roles and stop on revocation',async()=>{
  const root='/api/ledger/companies/'+co,access=root+'/access';
  const accept='/api/ledger/shared/accept',summary=root+'/balance-sheet?asOf=2026-12-31';
  const gl=root+'/reports/gl?from=2026-01-01&to=2026-12-31';
  const invite=role=>call('POST',access,{token:alice,body:{email:'Bob@example.com',role}});
  assert.equal((await invite('owner')).status,400);
  for(const role of ['reviewer','accountant']){
    const invitation=await invite(role);
    assert.equal(invitation.status,201,JSON.stringify(invitation.body));
    const {id,code}=invitation.body;
    assert.equal((await invite(role)).status,409);
    assert.equal((await call('POST',accept,{token:alice,body:{code}})).status,404);
    assert.equal((await call('GET',summary,{token:bob})).status,404);
    assert.equal((await call('POST',accept,{token:bob,body:{code}})).status,200);
    assert.equal((await call('POST',accept,{token:bob,body:{code}})).status,404);
    assert.equal((await call('GET','/api/ledger/shared',{token:bob})).body[0].role,role);
    assert.equal((await call('GET',summary,{token:bob})).status,200);
    assert.equal((await call('GET',gl,{token:bob})).status,role==='accountant'?200:404);
    assert.equal((await call('GET',access,{token:bob})).status,404);
    assert.equal((await call('POST',root+'/periods',{token:bob,body:{}})).status,404);
    assert.equal((await call('POST',root+'/journals',{token:bob,body:{}})).status,404);
    assert.equal((await call('DELETE',access+'/'+id,{token:bob})).status,404);
    assert.equal((await call('DELETE',access+'/'+id,{token:alice})).status,204);
    assert.equal((await call('GET',summary,{token:bob})).status,404);
    assert.equal((await call('GET',gl,{token:bob})).status,404);
  }
  const pending=await invite('accountant');
  await pool.query("UPDATE report_access SET expires_at=now()-interval '1 minute' WHERE id=$1",[pending.body.id]);
  assert.equal((await call('POST',accept,{token:bob,body:{code:pending.body.code}})).status,404);
  const history=await call('GET',access,{token:alice});
  assert.equal(history.body[0].status,'Expired');
  assert.ok(history.body.every(x=>!x.code_hash && !x.code));
});

test('staff requests stay private and post no journals, admin decisions create a single draft',async()=>{
  const admin=await register('manager@example.com');
  const path='/api/workspaces/teamtest';
  const post=(url,token,body)=>call('POST',url,{token,body});
  const get=(url,token)=>call('GET',url,{token});
  const ws=await post('/api/workspaces',alice,{id:'teamtest',name:'Team',currency:'INR'});
  const company=(await post('/api/ledger/companies',alice,{name:'Team test',currency:'INR'})).body.id;
  await pool.query("UPDATE workspaces SET company_id=$1 WHERE id='teamtest'",[company]);
  const root='/api/ledger/companies/'+company,queue=root+'/requests';
  await post(path+'/sync',alice,{upserts:{contacts:[{id:'cust',type:'customer',name:'Client'},{id:'vend',type:'vendor',name:'Supplier'}]}});
  const grant=async(role,email,token)=>{
    const invite=await post(root+'/access',alice,{role,email});
    assert.equal(invite.status,201);
    assert.equal((await post('/api/ledger/shared/accept',token,{code:invite.body.code})).status,200);
    return invite.body.id;
  };
  await grant('administrator','manager@example.com',admin);
  const before=(await get(path,alice)).body;
  let seq=0;
  for(const [role,type,contactId] of [['sales','invoices','cust'],['purchases','bills','vend']]){
    const id=await grant(role,'bob@example.com',bob);
    const request={key:'12345678-1234-1234-1234-12345678901'+(++seq),reference:'Req 1',contactId,type,description:'Service',paise:12345,date:'2026-12-01',due:'2026-12-02'};
    assert.deepEqual((await get(queue,bob)).body.contacts.map(c=>c.id),[contactId]);
    assert.equal((await get(root+'/balance-sheet?asOf=2026-12-17',bob)).status,404);
    assert.notEqual((await get(path,bob)).status,200);
    assert.equal((await post(queue,bob,{...request,type:type==='bills'?'invoices':'bills'})).status,403);
    assert.equal((await post(queue,bob,{...request,date:'2026-02-30'})).status,400);
    const result=await post(queue,bob,request);
    assert.equal(result.status,200,JSON.stringify(result.body));
    assert.equal((await post(queue,bob,request)).status,409);
    const action=queue+'/'+result.body.id;
    assert.equal((await post(action,bob,{decision:'approved'})).status,403);
    assert.equal((await post(action,admin,{decision:'rejected'})).status,400);
    const decisions=await Promise.all([admin,alice].map(t=>post(action,t,{decision:'approved'})));
    assert.deepEqual(decisions.map(d=>d.status).sort(),[200,409],JSON.stringify(decisions));
    const docs=(await get(path,alice)).body.data[type];
    assert.equal(docs.length,1);assert.equal(docs[0].status,'draft');assert.equal(docs[0].lines[0].rate,123.45);
    const pending=await post(queue,bob,{...request,key:request.key.replace('12345678','92345678')});
    await call('DELETE',root+'/access/'+id,{token:alice});
    assert.equal((await get(queue,bob)).status,404);
    assert.equal((await post(queue+'/'+pending.body.id,admin,{decision:'approved'})).status,409);
    assert.equal((await post(queue+'/'+pending.body.id,admin,{decision:'rejected',note:'Access ended'})).status,200);
  }
  assert.equal((await get(path,alice)).body.revision,before.revision+2);
  assert.equal((await get(queue,admin)).body.requests.length,4);
  assert.equal((await get(root+'/reports/gl?from=2026-01-01&to=2026-12-31',admin)).body.rows.length,0);
  assert.equal((await post(root+'/access',admin,{role:'sales',email:'bob@example.com'})).status,404);
});
