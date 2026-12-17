// Posts issued documents, payments and expenses to the PostgreSQL ledger.
// Plan first, write second: nothing is posted unless every source passes every check.
// Each journal is idempotent on (workspace, kind, source id), and each gets a journal_sources row.
import { buildLedgerEntries, workspaceChart } from './engine-bridge.js';
import { postJournal, reverseJournal, LedgerError } from './post.js';

const DOC_COLS = [['invoices', 'invoice'], ['bills', 'bill'], ['creditnotes', 'creditnote'], ['vendorcredits', 'vendorcredit']];
const toMinor = (v) => Math.round(v * 100);
const key = (e) => [e.date, e.acc, e.dr, e.cr, e.ref, e.memo].join('|');

/** entries in a that are not in b (multiset difference) */
function minus(a, b) {
  const count = new Map();
  for (const e of b) count.set(key(e), (count.get(key(e)) || 0) + 1);
  const out = [];
  for (const e of a) { const c = count.get(key(e)) || 0; if (c > 0) count.set(key(e), c - 1); else out.push(e); }
  return out;
}

/** the entries one payment or expense adds to the ledger, found by building with and without it */
function entriesFor(data, field, item, base) {
  const copy = structuredClone(data);
  copy.payments = field === 'payments' ? [item] : [];
  copy.expenses = field === 'expenses' ? [item] : [];
  return minus(buildLedgerEntries(copy), base);
}

function toLines(entries, problems, source) {
  const lines = [];
  for (const e of entries) {
    if (toMinor(e.dr)) lines.push({ acc: e.acc, side: 'D', amountMinor: toMinor(e.dr) });
    if (toMinor(e.cr)) lines.push({ acc: e.acc, side: 'C', amountMinor: toMinor(e.cr) });
  }
  const d = lines.filter((l) => l.side === 'D').reduce((s, l) => s + l.amountMinor, 0);
  const c = lines.filter((l) => l.side === 'C').reduce((s, l) => s + l.amountMinor, 0);
  if (!lines.length) problems.push({ ...source, reason: 'produces no ledger entries' });
  else if (d !== c || lines.length < 2) problems.push({ ...source, reason: `does not balance (debits ${d}, credits ${c})` });
  return lines;
}

export function planSources(data) {
  const sources = [], problems = [], accounts = new Set(), covered = [];
  const bankIds = new Set((data.banks || []).map((b) => b.id));
  const docIds = new Set(DOC_COLS.flatMap(([col]) => (data[col] || []).filter(d => !["draft","void"].includes(d.status)).map((d) => d.id)));
  const add = (kind, id, date, entries, src) => {
    const bad = (reason) => problems.push({ ...src, reason });
    if (!id) bad('has no id');
    if (!date) bad('has no date');
    entries.forEach((e) => accounts.add(e.acc));
    covered.push(...entries);
    sources.push({ kind, id, date, lines: toLines(entries, problems, src) });
  };

  // issued documents: entries are frozen at issue, so they are read straight from the copy
  const copy = structuredClone(data);
  buildLedgerEntries(copy);
  for (const [col, kind] of DOC_COLS) for (const doc of copy[col] || []) {
    if (doc.status === 'draft' || doc.status === 'void') continue;
    add(kind, doc.id, doc.date, doc.frozen || [], { kind, id: doc.id });
  }

  // everything else: the entries a single source adds, found by building with and without it
  const stripped = () => {
    const c = structuredClone(data);
    Object.assign(c, { payments: [], expenses: [], txns: [], journals: [], adjustments: [] });
    c.banks = data.banks.map((b) => ({ ...b, opening: 0 }));
    c.items = data.items.map((i) => ({ ...i, opening: 0 }));
    return c;
  };
  const base = buildLedgerEntries(stripped());
  const only = (mutate) => { const c = stripped(); mutate(c); return minus(buildLedgerEntries(c), base); };

  for (const p of data.payments || []) {
    const src = { kind: 'payment', id: p.id };
    if (!p.advance && !(p.advanceId && ['refund','vrefund'].includes(p.kind)) && !docIds.has(p.docId)) { problems.push({ ...src, reason: 'does not match an issued document' }); continue; }
    if (!bankIds.has(p.bank)) { problems.push({ ...src, reason: 'bank account is missing or unknown' }); continue; }
    add('payment', p.id, p.date, only((c) => { c.payments = [p]; }), src);
  }
  for (const e of data.expenses || []) {
    const src = { kind: 'expense', id: e.id };
    if (!bankIds.has(e.bank)) { problems.push({ ...src, reason: 'bank account is missing or unknown' }); continue; }
    add('expense', e.id, e.date, only((c) => { c.expenses = [e]; }), src);
  }
  for (const t of data.txns || []) {
    const src = { kind: t.type, id: t.id };
    const banks = t.type === 'transfer' ? [t.bank, t.toBank] : [t.bank];
    if (!['deposit', 'withdrawal', 'transfer'].includes(t.type)) { problems.push({ ...src, reason: `unknown transaction type ${t.type}` }); continue; }
    if (banks.some((b) => !bankIds.has(b))) { problems.push({ ...src, reason: 'bank account is missing or unknown' }); continue; }
    add(t.type, t.id, t.date, only((c) => { c.txns = [t]; }), src);
  }
  for (const j of data.journals || []) {
    add('journal', j.id, j.date, only((c) => { c.journals = [j]; }), { kind: 'journal', id: j.id });
  }
  for (const a of data.adjustments || []) {
    add('adjustment', a.id, a.date, only((c) => { c.adjustments = [a]; }), { kind: 'adjustment', id: a.id });
  }
  for (const b of data.banks || []) {
    if (!+b.opening) continue;
    add('opening.bank', `bank:${b.id}`, b.openDate, only((c) => { c.banks = data.banks.map((x) => (x.id === b.id ? { ...x } : { ...x, opening: 0 })); }), { kind: 'opening.bank', id: b.id });
  }
  for (const i of data.items || []) {
    if (i.type !== 'goods' || !+i.opening || !+i.cost) continue;
    add('opening.stock', `item:${i.id}`, i.openDate, only((c) => { c.items = data.items.map((x) => (x.id === i.id ? { ...x } : { ...x, opening: 0 })); }), { kind: 'opening.stock', id: i.id });
  }

  // coverage: every ledger line the engine produces must belong to a planned source
  const full = buildLedgerEntries(structuredClone(data));
  for (const i of full.issues || []) problems.push({ kind: 'ledger-line', id: i.ref || 'unknown', reason: `${i.memo || 'ledger line'}: ${i.reason}` });
  const uncovered = minus(full, covered).length + minus(covered, full).length;
  if (uncovered) problems.push({ kind: 'coverage', id: 'workspace', reason: `${uncovered} ledger lines are not covered by any planned source` });
  return { sources, problems, accounts: [...accounts].sort() };
}

/** how many times this source has already been reversed; each reversal allows one new posting attempt */
async function attemptFor(client, companyId, kind, id) {
  const r = await client.query(
    `SELECT COUNT(*) AS n FROM journals r JOIN journals o ON o.id = r.reverses_journal_id
      WHERE o.company_id = $1 AND o.source_type = $2 AND o.source_id = $3`, [companyId, `migration.${kind}`, id]);
  return 1 + Number(r.rows[0].n);
}

/**
 * Posts the whole batch in ONE transaction: either every journal and source link is written, or none is.
 * A repeated run replays journals that already exist, so nothing is posted twice.
 */
/** compares the workspace's chart with the company's accounts: missing codes are created, conflicting types block */
export async function chartPlan(pool, companyId, data) {
  const existing = new Map((await pool.query('SELECT code, type FROM accounts WHERE company_id = $1', [companyId]))
    .rows.map((r) => [r.code, r.type]));
  const chart = workspaceChart(data);
  const toAdd = chart.filter((a) => !existing.has(a.code));
  const conflicts = chart.filter((a) => existing.has(a.code) && existing.get(a.code) !== a.type)
    .map((a) => ({ code: a.code, expected: a.type, found: existing.get(a.code) }));
  return { existing, toAdd, conflicts };
}

export async function migrateDocuments(pool, { companyId, workspaceId, data, actor }) {
  const plan = planSources(data);
  const chart = await chartPlan(pool, companyId, data);
  const known = new Set([...chart.existing.keys(), ...chart.toAdd.map((a) => a.code)]);
  const missingAccounts = plan.accounts.filter((c) => !known.has(c));
  const problems = [...plan.problems, ...chart.conflicts.map((c) => ({
    kind: 'chart', id: c.code, reason: `account ${c.code} is ${c.found} here but the chart expects ${c.expected}` }))];
  if (missingAccounts.length || problems.length)
    return { status: 'blocked', missingAccounts, problems, posted: 0, replayed: 0 };

  const client = await pool.connect();
  let posted = 0, replayed = 0, batch = null;
  try {
    await client.query('BEGIN');
    // Serialize imports and bind the workspace only if this transaction commits.
    const link = await client.query(`UPDATE workspaces w SET company_id = c.id
      FROM companies c WHERE w.id = $1 AND c.id = $2 AND c.owner_id = w.user_id
      AND (w.company_id IS NULL OR w.company_id = c.id) RETURNING w.id`, [workspaceId, companyId]);
    if (!link.rowCount) {
      await client.query('ROLLBACK');
      return { status: 'blocked', posted: 0, replayed: 0, missingAccounts: [],
        problems: [{ kind: 'workspace', id: workspaceId, reason: 'Workspace and company do not match' }] };
    }
    batch = (await client.query(
      "INSERT INTO migration_batches (workspace_id, status) VALUES ($1, 'running') RETURNING id", [workspaceId])).rows[0].id;
    for (const a of chart.toAdd)
      await client.query('INSERT INTO accounts (company_id, code, name, type) VALUES ($1,$2,$3,$4) ON CONFLICT (company_id, code) DO NOTHING',
        [companyId, a.code, a.name, a.type]);
    const have = new Map((await client.query('SELECT id, code FROM accounts WHERE company_id = $1', [companyId]))
      .rows.map((r) => [r.code, r.id]));
    for (const s of plan.sources) {
      const attempt = await attemptFor(client, companyId, s.kind, s.id);
      const res = await postJournal(pool, {
        companyId, actor,
        idempotencyKey: `mig:${workspaceId}:${s.kind}:${s.id}:a${attempt}`,
        entryDate: s.date, sourceType: `migration.${s.kind}`, sourceId: s.id,
        description: `Migrated ${s.kind} ${s.id}`,
        lines: s.lines.map((l) => ({ accountId: have.get(l.acc), side: l.side, amountMinor: l.amountMinor })),
      }, { client });
      await client.query(
        `INSERT INTO journal_sources (company_id, workspace_id, doc_type, doc_id, doc_version, journal_id, batch_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (workspace_id, doc_type, doc_id, doc_version) DO NOTHING`,
        [companyId, workspaceId, s.kind, s.id, attempt, res.journalId, batch]);
      res.replayed ? replayed++ : posted++;
    }
    await client.query("UPDATE migration_batches SET status='posted', finished_at=now(), report=$2 WHERE id=$1",
      [batch, JSON.stringify({ posted, replayed, sources: plan.sources.length })]);
    await client.query('COMMIT');
    return { status: 'posted', batchId: batch, posted, replayed };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    // the failure is recorded outside the rolled-back transaction, so the attempt stays visible
    await client.query(
      "INSERT INTO migration_batches (workspace_id, status, finished_at, report) VALUES ($1,'failed',now(),$2)",
      [workspaceId, JSON.stringify({ error: e.message, attemptedSources: plan.sources.length })]);
    return { status: 'failed', error: e.message, posted: 0, replayed: 0 };
  } finally {
    client.release();
  }
}

/** Reverses every journal a posted batch wrote, in one transaction. The original journals stay in the ledger. */
export async function rollbackBatch(pool, { companyId, batchId, actor }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const b = await client.query(`SELECT b.status FROM migration_batches b
      JOIN workspaces w ON w.id=b.workspace_id
      WHERE b.id=$1 AND w.company_id=$2 FOR UPDATE OF b, w`, [batchId, companyId]);
    if (!b.rowCount) throw new LedgerError('NOT_FOUND', 'batch not found', 404);
    if (b.rows[0].status !== 'posted') throw new LedgerError('INVALID_STATE', `batch is ${b.rows[0].status}; only posted batches roll back`, 409);
    const links = await client.query(
      `SELECT js.journal_id, j.entry_date FROM journal_sources js JOIN journals j ON j.id = js.journal_id
        WHERE js.batch_id = $1 ORDER BY j.entry_date DESC, js.created_at DESC`, [batchId]);
    for (const l of links.rows) {
      await reverseJournal(pool, {
        companyId, actor, journalId: l.journal_id,
        idempotencyKey: `rb:${batchId}:${l.journal_id}`, entryDate: l.entry_date,
      }, { client });
    }
    await client.query("UPDATE migration_batches SET status='rolled_back', rolled_back_at=now() WHERE id=$1", [batchId]);
    await client.query('COMMIT');
    return { status: 'rolled_back', reversed: links.rowCount };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
