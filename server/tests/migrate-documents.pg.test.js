// Posting migration for documents, against real PostgreSQL. Run: npm run test:pg
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { migratePg } from '../src/db/pg/migrate.js';
import { migrateDocuments, rollbackBatch } from '../src/ledger/migrate-documents.js';
import { trialBalance } from '../src/ledger/post.js';
import { dummyWorkspace } from './fixtures/dummy-workspace.js';

import { testUrl as url } from './test-db.js';
const pool = new pg.Pool({ connectionString: url, max: 4 });
let co, co2;
const ACCOUNTS = [['1100', 'Receivables', 'asset'], ['1200', 'Inventory', 'asset'], ['2000', 'Payables', 'liability'],
  ['2100', 'Tax payable', 'liability'], ['1400', 'Input tax credit', 'asset'], ['3100', 'Capital', 'equity'], ['4000', 'Sales', 'income'], ['4100', 'Consulting', 'income'],
  ['4950', 'Realised exchange difference', 'income'], ['4900', 'Other income', 'income'], ['5000', 'Cost of goods sold', 'expense'], ['6990', 'Other expenses', 'expense']];

before(async () => {
  const c = await pool.connect();
  try { await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migratePg(c); } finally { c.release(); }
  await pool.query("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1','u1@example.com','U','x',0)");
  await pool.query("INSERT INTO workspaces (id, user_id, name, created_at) VALUES ('dummy','u1','Dummy',0)");
  co = (await pool.query("INSERT INTO companies (owner_id, name, currency) VALUES ('u1','Dummy Co','INR') RETURNING id")).rows[0].id;
  co2 = (await pool.query("INSERT INTO companies (owner_id, name, currency) VALUES ('u1','Empty Co','INR') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)", [co2]);
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)", [co]);
  for (const [code, name, type] of ACCOUNTS)
    await pool.query('INSERT INTO accounts (company_id, code, name, type) VALUES ($1,$2,$3,$4)', [co, code, name, type]);
  await pool.query("INSERT INTO accounts (company_id, code, name, type) VALUES ($1,'bank:bank1','Current account','asset'), ($1,'bank:bank2','Savings','asset')", [co]);
});
after(() => pool.end());

const clean = () => {
  const d = dummyWorkspace();
  d.payments = d.payments.filter((p) => p.id !== 'pay3');   // no matching document
  d.expenses = d.expenses.filter((e) => e.id !== 'exp2');   // no bank account
  d.banks[0].openDate = '2026-04-01';
  d.banks.push({ id: 'bank2', name: 'Savings', opening: 0 });
  d.txns = [{ id: 't1', type: 'transfer', bank: 'bank1', toBank: 'bank2', amount: 300, date: '2026-04-27' }];
  d.journals = [{ id: 'j1', date: '2026-04-29', memo: 'Sales correction', lines: [{ acc: '1100', debit: 50, credit: 0 }, { acc: '4000', debit: 0, credit: 50 }] }];
  d.items.push({ id: 'stock', name: 'Opening stock item', type: 'goods', cost: 10, opening: 4, openDate: '2026-04-01' });
  return d;
};

test('blocks the whole batch when a payment or expense fails a check, and writes nothing', async () => {
  const r = await migrateDocuments(pool, { companyId: co, workspaceId: 'dummy', data: dummyWorkspace(), actor: 'migration' });
  assert.equal(r.status, 'blocked');
  assert.equal(r.posted, 0);
  assert.ok(r.problems.some((p) => p.id === 'pay3'), 'payment to a missing document is named');
  assert.ok(r.problems.some((p) => p.id === 'exp2'), 'expense without a bank is named');
  const batches = Number((await pool.query("SELECT COUNT(*) FROM migration_batches WHERE workspace_id='dummy'")).rows[0].count);
  assert.equal(batches, 0);
});

test('posts every issued document, payment and expense once, balanced, with a source link', async () => {
  const r = await migrateDocuments(pool, { companyId: co, workspaceId: 'dummy', data: clean(), actor: 'migration' });
  assert.equal(r.status, 'posted');
  assert.equal(r.posted, 12, 'inv1, inv2, bill1, cn1, pay1, pay2, exp1, opening bank1, transfer t1, journal j1, adjustment adj1, opening stock');
  const links = Number((await pool.query('SELECT COUNT(*) FROM journal_sources WHERE workspace_id=$1', ['dummy'])).rows[0].count);
  assert.equal(links, 12);
  const bank = await pool.query("SELECT COALESCE(SUM(amount_minor) FILTER (WHERE side='D'),0)-COALESCE(SUM(amount_minor) FILTER (WHERE side='C'),0) AS net FROM journal_lines jl JOIN accounts a ON a.id=jl.account_id WHERE a.code='bank:bank1'");
  assert.equal(Number(bank.rows[0].net), 90000, 'bank1: 1000 opening + 500 received - 100 paid - 200 spent - 300 transferred out (paise)');
  const tb = await trialBalance(pool, co, '2100-01-01');
  assert.equal(tb.reduce((s, a) => s + a.debit, 0), tb.reduce((s, a) => s + a.credit, 0), 'ledger balances');
});

test('re-running is idempotent: nothing is posted twice', async () => {
  const r = await migrateDocuments(pool, { companyId: co, workspaceId: 'dummy', data: clean(), actor: 'migration' });
  assert.equal(r.posted, 0);
  assert.equal(r.replayed, 12);
  const n = Number((await pool.query("SELECT COUNT(*) FROM journals WHERE source_type LIKE 'migration.%'")).rows[0].count);
  assert.equal(n, 12);
});

test('a company with no accounts gets the workspace chart on the first migration', async () => {
  await pool.query("INSERT INTO workspaces (id, user_id, name, created_at) VALUES ('dummy-2','u1','Dummy 2',0)");
  const r = await migrateDocuments(pool, { companyId: co2, workspaceId: 'dummy-2', data: clean(), actor: 'migration' });
  assert.equal(r.status, 'posted', JSON.stringify(r));
  const n = Number((await pool.query('SELECT COUNT(*) FROM accounts WHERE company_id=$1', [co2])).rows[0].count);
  assert.ok(n >= 25, `the base chart plus the banks were created (${n})`);
});

test('an existing account with a different type blocks the batch and writes nothing', async () => {
  const co5 = (await pool.query("INSERT INTO companies (owner_id, name, currency) VALUES ('u1','Clash Co','INR') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)", [co5]);
  await pool.query("INSERT INTO accounts (company_id, code, name, type) VALUES ($1,'1100','Receivables','income')", [co5]);
  const r = await migrateDocuments(pool, { companyId: co5, workspaceId: 'dummy-5', data: clean(), actor: 'migration' });
  assert.equal(r.status, 'blocked');
  assert.ok(r.problems.some((p) => p.kind === 'chart' && p.id === '1100'));
  assert.equal(Number((await pool.query('SELECT COUNT(*) FROM migration_batches WHERE workspace_id=$1', ['dummy-5'])).rows[0].count), 0);
});

const bankNet = async (companyId) => Number((await pool.query(
  "SELECT COALESCE(SUM(CASE WHEN side='D' THEN amount_minor ELSE -amount_minor END),0) AS n FROM journal_lines jl JOIN accounts a ON a.id=jl.account_id JOIN journals j ON j.id=jl.journal_id WHERE a.code='bank:bank1' AND j.company_id=$1",
  [companyId])).rows[0].n);

test('a linked workspace cannot migrate or roll back under a different company', async () => {
  const result = await migrateDocuments(pool, { companyId: co2, workspaceId: 'dummy', data: clean(), actor: 'migration' });
  assert.equal(result.status, 'blocked');
  assert.equal(result.problems[0].kind, 'workspace');
  const batchId = (await pool.query("SELECT batch_id FROM journal_sources WHERE workspace_id='dummy' LIMIT 1")).rows[0].batch_id;
  await assert.rejects(rollbackBatch(pool, { companyId: co2, batchId, actor: 'migration' }), e => e.code === 'NOT_FOUND');
});

test('rollback reverses every journal of the batch; the bank nets back to zero', async () => {
  const batchId = (await pool.query("SELECT DISTINCT batch_id FROM journal_sources WHERE workspace_id='dummy'")).rows[0].batch_id;
  const r = await rollbackBatch(pool, { companyId: co, batchId, actor: 'migration' });
  assert.equal(r.status, 'rolled_back');
  assert.equal(r.reversed, 12);
  assert.equal(await bankNet(co), 0);
  const st = (await pool.query('SELECT status FROM migration_batches WHERE id=$1', [batchId])).rows[0].status;
  assert.equal(st, 'rolled_back');
  await assert.rejects(rollbackBatch(pool, { companyId: co, batchId, actor: 'migration' }), (e) => e.code === 'INVALID_STATE');
});

test('after a rollback the same data posts again as a new attempt', async () => {
  const r = await migrateDocuments(pool, { companyId: co, workspaceId: 'dummy', data: clean(), actor: 'migration' });
  assert.equal(r.status, 'posted');
  assert.equal(r.posted, 12);
  assert.equal(await bankNet(co), 90000, 'original journals and reversals net out; only the new attempt counts');
  const attempt2 = Number((await pool.query("SELECT COUNT(*) FROM journal_sources WHERE workspace_id='dummy' AND doc_version=2")).rows[0].count);
  assert.equal(attempt2, 12);
});

test('a batch that fails part-way writes nothing: its earlier journals are rolled back too', async () => {
  await pool.query("INSERT INTO workspaces (id, user_id, name, created_at) VALUES ('atomic','u1','Atomic',0)");
  const co3 = (await pool.query("INSERT INTO companies (owner_id, name, currency) VALUES ('u1','Atomic Co','INR') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)", [co3]);
  for (const [code, name, type] of [...ACCOUNTS, ['bank:bank1', 'Bank', 'asset'], ['bank:bank2', 'Savings', 'asset']])
    await pool.query('INSERT INTO accounts (company_id, code, name, type) VALUES ($1,$2,$3,$4)', [co3, code, name, type]);
  const d = clean();
  d.journals[0].date = 'not-a-date';                       // the database rejects this one, after earlier journals were written
  const r = await migrateDocuments(pool, { companyId: co3, workspaceId: 'atomic', data: d, actor: 'migration' });
  assert.equal(r.status, 'failed');
  assert.equal(Number((await pool.query('SELECT COUNT(*) FROM journals WHERE company_id=$1', [co3])).rows[0].count), 0);
  assert.equal(Number((await pool.query("SELECT COUNT(*) FROM migration_batches WHERE workspace_id='atomic' AND status='failed'")).rows[0].count), 1);
});

test('the engine reports every bank line it refuses to post, instead of dropping it silently', async () => {
  const { buildLedgerEntries } = await import('../src/ledger/engine-bridge.js');
  const { planSources } = await import('../src/ledger/migrate-documents.js');
  const L = buildLedgerEntries(structuredClone(dummyWorkspace()));
  assert.ok(L.issues.some((i) => i.memo === 'Expense' || i.memo === 'Taxi' || i.ref === 'EXP'), 'the expense without a bank is listed');
  const p = planSources(dummyWorkspace());
  assert.ok(p.problems.some((x) => x.kind === 'ledger-line'), 'the migration blocks on it');
});
