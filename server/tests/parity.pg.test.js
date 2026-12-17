// Parity: the server ledger (PostgreSQL, after migration) must equal the browser engine's ledger, account by account, to the paisa.
// Run: npm run test:pg
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { migratePg } from '../src/db/pg/migrate.js';
import { migrateDocuments } from '../src/ledger/migrate-documents.js';
import { trialBalance } from '../src/ledger/post.js';
import { buildLedgerEntries, engineReports } from '../src/ledger/engine-bridge.js';
import { profitLossPg, balanceSheetPg } from '../src/ledger/reports.js';
import { dummyWorkspace } from './fixtures/dummy-workspace.js';

import { testUrl as url } from './test-db.js';
const pool = new pg.Pool({ connectionString: url, max: 4 });
const ACCOUNTS = [['1100', 'asset'], ['1200', 'asset'], ['2000', 'liability'], ['2100', 'liability'], ['1400', 'asset'], ['3100', 'equity'],
  ['4000', 'income'], ['4100', 'income'], ['4900', 'income'], ['4950', 'income'], ['5000', 'expense'], ['6990', 'expense'],
  ['bank:bank1', 'asset'], ['bank:bank2', 'asset']];
let co;

const clean = () => {
  const d = dummyWorkspace();
  d.payments = d.payments.filter((p) => p.id !== 'pay3');
  d.expenses = d.expenses.filter((e) => e.id !== 'exp2');
  d.banks[0].openDate = '2026-04-01';
  d.banks.push({ id: 'bank2', name: 'Savings', opening: 0 });
  d.txns = [{ id: 't1', type: 'transfer', bank: 'bank1', toBank: 'bank2', amount: 300, date: '2026-04-27' }];
  d.journals = [{ id: 'j1', date: '2026-04-29', memo: 'Sales correction', lines: [{ acc: '1100', debit: 50, credit: 0 }, { acc: '4000', debit: 0, credit: 50 }] }];
  d.items.push({ id: 'stock', name: 'Opening stock item', type: 'goods', cost: 10, opening: 4, openDate: '2026-04-01' });
  return d;
};

before(async () => {
  const c = await pool.connect();
  try { await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migratePg(c); } finally { c.release(); }
  await pool.query("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1','u1@example.com','U','x',0)");
  await pool.query("INSERT INTO workspaces (id, user_id, name, created_at) VALUES ('parity','u1','Parity',0)");
  co = (await pool.query("INSERT INTO companies (owner_id, name, currency) VALUES ('u1','Parity Co','INR') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO fiscal_periods VALUES ($1,'2026-04-01','2027-03-31',false)", [co]);
  for (const [code, type] of ACCOUNTS)
    await pool.query('INSERT INTO accounts (company_id, code, name, type) VALUES ($1,$2,$2,$3)', [co, code, type]);
});
after(() => pool.end());

test('server ledger equals the browser engine ledger, account by account, to the paisa', async () => {
  const r = await migrateDocuments(pool, { companyId: co, workspaceId: 'parity', data: clean(), actor: 'parity' });
  assert.equal(r.status, 'posted', JSON.stringify(r));

  // browser engine: sum of debit minus credit per account, in paisa
  const engine = {};
  for (const e of buildLedgerEntries(clean())) {
    engine[e.acc] = (engine[e.acc] || 0) + Math.round(e.dr * 100) - Math.round(e.cr * 100);
  }
  // server: the same figure from PostgreSQL
  const server = {};
  for (const row of await trialBalance(pool, co, '2100-01-01')) server[row.code] = row.debit - row.credit;

  const codes = [...new Set([...Object.keys(engine), ...Object.keys(server)])].sort();
  const diffs = codes.map((c) => ({ c, engine: engine[c] || 0, server: server[c] || 0 })).filter((x) => x.engine !== x.server);
  assert.deepEqual(diffs, [], 'every account must match in paisa');

  // profit: income minus expenses, from the same two ledgers
  const profit = (m) => -Object.entries(m).filter(([c]) => /^[456]/.test(c)).reduce((s, [, v]) => s + v, 0);
  assert.equal(profit(server), profit(engine), 'profit must match in paisa');
  assert.equal(Object.values(server).reduce((s, v) => s + v, 0), 0, 'server ledger balances');
});

test('profit and loss and balance sheet match the browser screens, line by line, in paisa', async () => {
  const eng = engineReports(clean(), { from: '2026-04-01', to: '2027-03-31', asOf: '2027-03-31' });
  const pl = await profitLossPg(pool, co, '2026-04-01', '2027-03-31');
  const bs = await balanceSheetPg(pool, co, '2027-03-31');
  const paise = (x) => Math.round(x * 100);
  const lines = (xs) => xs.map((x) => `${x.code}:${x.amt}`).sort();   // server amounts are already paisa
  const engLines = (xs) => xs.map((x) => `${x.code}:${paise(x.amt)}`).sort();
  assert.equal(JSON.stringify(lines(pl.inc)), JSON.stringify(engLines(eng.pl.inc)), 'income lines');
  assert.equal(JSON.stringify(lines(pl.cogs)), JSON.stringify(engLines(eng.pl.cogs)), 'cost of goods sold lines (lines: ' + JSON.stringify(lines(pl.cogs)) + ' vs ' + JSON.stringify(engLines(eng.pl.cogs)) + ')');
  assert.equal(JSON.stringify(lines(pl.exp)), JSON.stringify(engLines(eng.pl.exp)), 'expense lines (lines: ' + JSON.stringify(lines(pl.exp)) + ' vs ' + JSON.stringify(engLines(eng.pl.exp)) + ')');
  for (const k of ['income', 'cost', 'gross', 'expense', 'net']) assert.equal(pl[k], paise(eng.pl[k]), `P&L ${k}`);
  assert.equal(JSON.stringify(lines(bs.A)), JSON.stringify(engLines(eng.bs.A)), 'asset lines (lines: ' + JSON.stringify(lines(bs.A)) + ' vs ' + JSON.stringify(engLines(eng.bs.A)) + ')');
  assert.equal(JSON.stringify(lines(bs.Li)), JSON.stringify(engLines(eng.bs.Li)), 'liability lines (lines: ' + JSON.stringify(lines(bs.Li)) + ' vs ' + JSON.stringify(engLines(eng.bs.Li)) + ')');
  assert.equal(JSON.stringify(lines(bs.Eq)), JSON.stringify(engLines(eng.bs.Eq)), 'equity lines (lines: ' + JSON.stringify(lines(bs.Eq)) + ' vs ' + JSON.stringify(engLines(eng.bs.Eq)) + ')');
  assert.equal(bs.earn, paise(eng.bs.earn), 'current earnings');
  for (const k of ['assets', 'liab', 'equity']) assert.equal(bs[k], paise(eng.bs[k]), `balance sheet ${k}`);
  assert.equal(bs.assets, bs.liab + bs.equity, 'balance sheet balances');
});
