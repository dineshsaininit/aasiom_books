import { reportAccess } from './report-access.js';
import { withTx } from '../db/pg/pool.js';
import { activity, profitLossPg, balanceSheetPg } from '../ledger/reports.js';
import { Router } from 'express';
import { requireAuth } from '../middleware/index.js';
import { postJournal, reverseJournal, trialBalance, LedgerError } from '../ledger/post.js';
import { badRequest, notFound, HttpError } from '../utils/httpError.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function reportDate(value) {
  need(typeof value === 'string' && DATE.test(value) && !value.startsWith('0000') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
    'Provide a valid calendar date in YYYY-MM-DD format');
  return value;
}
const ISO4217 = /^[A-Z]{3}$/;
const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];

const need = (ok, msg) => { if (!ok) throw badRequest(msg); };
const body = (req) => req.body || {};

/** Double-entry ledger API backed by PostgreSQL. Every route is scoped to a company the caller owns. */
export function createLedgerRouter({ pool, repos }) {
  const r = Router();
  r.use(requireAuth(repos));

  const owned = async (req) => {
    const c = await pool.query('SELECT id, currency FROM companies WHERE id = $1 AND owner_id = $2', [req.params.companyId, req.user.id]);
    if (!c.rowCount) throw notFound('Company not found');
    return c.rows[0];
  };

  const readable=reportAccess(r,pool,owned);
  r.post('/companies', async (req, res) => {
    const { name, currency } = body(req);
    need(typeof name === 'string' && name.trim().length >= 1 && name.length <= 200, 'name is required (max 200 characters)');
    need(typeof currency === 'string' && ISO4217.test(currency), 'currency must be a 3-letter ISO code, e.g. INR');
    const c = await pool.query('INSERT INTO companies (owner_id, name, currency) VALUES ($1,$2,$3) RETURNING id, name, currency, created_at',
      [req.user.id, name.trim(), currency]);
    res.status(201).json(c.rows[0]);
  });

  r.get('/companies', async (req, res) => {
    const c = await pool.query('SELECT id, name, currency, created_at FROM companies WHERE owner_id = $1 ORDER BY created_at', [req.user.id]);
    res.json(c.rows);
  });

  r.get('/companies/:companyId/periods', async (req,res) => {
    await owned(req);
    const {rows} = await pool.query(`SELECT to_char(period_start,'YYYY-MM-DD') AS "start",
      to_char(period_end,'YYYY-MM-DD') AS "end",locked FROM fiscal_periods
      WHERE company_id=$1 ORDER BY period_start DESC`,[req.params.companyId]);
    res.json(rows);
  });

  r.post('/companies/:companyId/periods', async (req, res) => {
    await owned(req);
    const { start, end } = body(req);
    need(reportDate(start) <= reportDate(end), 'End must be on or after start');
    await withTx(pool, async client => {
      const args = [req.params.companyId,start,end];
      await client.query('SELECT id FROM companies WHERE id=$1 FOR UPDATE',[args[0]]);
      const overlap = await client.query('SELECT 1 FROM fiscal_periods WHERE company_id=$1 AND period_start <= $3 AND period_end >= $2',args);
      if (overlap.rowCount) throw new HttpError(409,'Fiscal periods cannot overlap');
      await client.query('INSERT INTO fiscal_periods (company_id, period_start, period_end) VALUES ($1,$2,$3)',args);
    });
    res.status(201).json({ start, end, locked: false });
  });

  r.post('/companies/:companyId/periods/:start/lock', async (req, res) => {
    await owned(req);
    const u = await pool.query('UPDATE fiscal_periods SET locked = true WHERE company_id = $1 AND period_start = $2 RETURNING period_start', [req.params.companyId, req.params.start]);
    if (!u.rowCount) throw notFound('Period not found');
    res.json({ start: req.params.start, locked: true });
  });

  r.post('/companies/:companyId/accounts', async (req, res) => {
    await owned(req);
    const { code, name, type } = body(req);
    need(typeof code === 'string' && /^[A-Za-z0-9.-]{1,20}$/.test(code), 'code is required (letters, digits, . or -; max 20)');
    need(typeof name === 'string' && name.trim().length >= 1, 'name is required');
    need(ACCOUNT_TYPES.includes(type), `type must be one of ${ACCOUNT_TYPES.join(', ')}`);
    try {
      const a = await pool.query('INSERT INTO accounts (company_id, code, name, type) VALUES ($1,$2,$3,$4) RETURNING id, code, name, type',
        [req.params.companyId, code, name.trim(), type]);
      res.status(201).json(a.rows[0]);
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, 'An account with this code already exists');
      throw e;
    }
  });

  r.get('/companies/:companyId/accounts', async (req, res) => {
    await owned(req);
    const a = await pool.query('SELECT id, code, name, type FROM accounts WHERE company_id = $1 ORDER BY code', [req.params.companyId]);
    res.json(a.rows);
  });

  // Direct ledger writes cannot keep a linked workspace's source documents in sync.
  r.use('/companies/:companyId/journals', async (req,res,next) => {
    if (req.method !== 'POST') return next();
    await owned(req);
    const linked = await pool.query('SELECT 1 FROM workspaces WHERE company_id=$1',[req.params.companyId]);
    if (linked.rowCount) throw new HttpError(409,'Use the linked workspace to record transactions');
    next();
  });

  r.post('/companies/:companyId/journals', async (req, res) => {
    await owned(req);
    const b = body(req);
    need(typeof b.idempotencyKey === 'string' && b.idempotencyKey.length >= 8 && b.idempotencyKey.length <= 128, 'idempotencyKey is required (8 to 128 characters)');
    need(DATE.test(b.entryDate), 'entryDate must be YYYY-MM-DD');
    need(typeof b.sourceType === 'string' && b.sourceType.length > 0, 'sourceType is required');
    need(typeof b.sourceId === 'string' && b.sourceId.length > 0, 'sourceId is required');
    need(Array.isArray(b.lines), 'lines must be an array');
    const result = await postJournal(pool, {
      companyId: req.params.companyId, actor: req.user.id, idempotencyKey: b.idempotencyKey,
      entryDate: b.entryDate, sourceType: b.sourceType, sourceId: b.sourceId, description: b.description || '',
      lines: b.lines.map((l) => ({ accountId: l.accountId, side: l.side, amountMinor: l.amountMinor })),
    });
    res.status(result.replayed ? 200 : 201).json(result);
  });

  r.post('/companies/:companyId/journals/:journalId/reverse', async (req, res) => {
    await owned(req);
    const b = body(req);
    need(typeof b.idempotencyKey === 'string' && b.idempotencyKey.length >= 8, 'idempotencyKey is required (min 8 characters)');
    need(DATE.test(b.entryDate), 'entryDate must be YYYY-MM-DD');
    const result = await reverseJournal(pool, { companyId: req.params.companyId, actor: req.user.id, journalId: req.params.journalId,
      idempotencyKey: b.idempotencyKey, entryDate: b.entryDate });
    res.status(result.replayed ? 200 : 201).json(result);
  });

  r.get('/companies/:companyId/trial-balance', async (req, res) => {
    await readable(req,true);
    const asOf = reportDate(req.query.asOf);
    const rows = await trialBalance(pool, req.params.companyId, asOf);
    const debit = rows.reduce((s, x) => s + x.debit, 0), credit = rows.reduce((s, x) => s + x.credit, 0);
    res.json({ asOf, accounts: rows, totals: { debit, credit, balanced: debit === credit } });
  });

  r.get('/companies/:companyId/profit-loss', async (req, res) => {
    const company = await readable(req,false);
    const from = reportDate(req.query.from), to = reportDate(req.query.to);
    need(from <= to, 'from must be on or before to');
    res.json({ from, to, currency: company.currency, unit: 'minor',
      ...await profitLossPg(pool, req.params.companyId, from, to) });
  });

  r.get('/companies/:companyId/balance-sheet', async (req, res) => {
    const company = await readable(req,false);
    const asOf = reportDate(req.query.asOf);
    res.json({ asOf, currency: company.currency, unit: 'minor',
      ...await balanceSheetPg(pool, req.params.companyId, asOf) });
  });

  r.get('/companies/:companyId/reports/:kind', async (req,res) => {
    const company = await readable(req,true);
    const { kind } = req.params;
    const from = reportDate(req.query.from), to = reportDate(req.query.to);
    need(from <= to, 'Invalid report period');
    const args = [company.id,from,to];
    let rows;
    if (kind === 'tb') rows = await activity(pool,...args);
    else if (kind === 'gl') {
      rows = (await pool.query(`SELECT a.code,a.name,j.id,j.source_id,j.source_type,
        to_char(j.entry_date,'YYYY-MM-DD') AS date,j.description,l.side,l.amount_minor
        FROM journals j JOIN journal_lines l ON l.journal_id=j.id
        JOIN accounts a ON a.id=l.account_id AND a.company_id=j.company_id
        WHERE j.company_id=$1 AND j.entry_date BETWEEN $2 AND $3
        ORDER BY a.code,j.entry_date,j.posted_at,j.id,l.line_no`,args)).rows;
    } else throw notFound('Unknown report');
    res.json({from,to,currency:company.currency,unit:'minor',rows});
  });

  // Maps ledger rule violations to HTTP responses with a stable machine-readable code.
  r.use((err, _req, res, next) => {
    if (err instanceof LedgerError) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  });
  return r;
}
