import { indiaTax } from './india-tax.js';
import { isDeepStrictEqual } from 'node:util';
import { COLLECTIONS } from '../validators/collections.js';
import { conflict } from '../utils/httpError.js';
import { buildLedgerEntries } from './engine-bridge.js';
import { planSources, chartPlan } from './migrate-documents.js';
import { postJournal, postingHash, LedgerError } from './post.js';

const documents = ['invoices', 'bills', 'creditnotes', 'vendorcredits'];
const live = d => d && !['draft', 'void'].includes(d.status);
const sourceKey = (kind, id) => JSON.stringify([kind, id]);

// Called with the workspace row locked, before the application transaction commits.
export async function postWorkspace(client, tr, ws, before) {
  const data = Object.assign(Object.fromEntries(COLLECTIONS.map(k => [k, []])), await tr.records.loadAll(ws.id));
  const newlyIssued = [];
  for (const col of documents) {
    const old = new Map((before[col] || []).map(d => [d.id, d]));
    const numbers = new Set();
    for (const d of data[col]) {
      if (!live(d)) continue;
      const number = String(d.number || '').trim();
      if (!number || numbers.has(number)) throw conflict('Missing or repeated document number');
      numbers.add(number);
      const prior = old.get(d.id), supplied = d.frozen;
      if (live(prior)) {
        const financial = x => {
          const { frozen, gstSnapshot, status, updated, ...rest } = x;
          return rest;
        };
        if (!isDeepStrictEqual(financial(prior), financial(d))) throw conflict('Issued document changes require a linked correction');
        if (!isDeepStrictEqual(d.gstSnapshot, prior.gstSnapshot)) newlyIssued.push([col,d]);
        d.gstSnapshot = prior.gstSnapshot;
        d.frozen = prior.frozen;
      } else {
        delete d.frozen;
        delete d.gstSnapshot;
      }
      if (!d.frozen || !isDeepStrictEqual(d.frozen, supplied)) newlyIssued.push([col, d]);
    }
  }
  buildLedgerEntries(data);
  for (const [col,d] of newlyIssued) {
    if (col === 'invoices' && d.isOpening && !live(before.invoices?.find(x=>x.id===d.id)) &&
        process.env.NODE_ENV === 'production') throw conflict('Opening balances require migration review');
    if (col === 'invoices' && !d.isOpening && !live(before.invoices?.find(x=>x.id===d.id)) &&
        (process.env.NODE_ENV === 'production' || ws.settings.gstProfile)) {
      d.gstSnapshot = indiaTax(ws.settings, d, data.contacts.find(c=>c.id===d.contactId));
    }
    await tr.records.upsert(ws.id, col, d);
  }
  const plan = planSources(data);
  if (plan.problems.length) throw conflict('Posting blocked: ' + plan.problems[0].reason);
  const chart = await chartPlan(client, ws.companyId, data);
  if (chart.conflicts.length) throw conflict('Account type conflict');
  const linked = await client.query(`SELECT s.doc_type, s.doc_id, s.doc_version, s.journal_id, posted.request_hash
    FROM journal_sources s JOIN journals posted ON posted.id=s.journal_id AND posted.company_id=s.company_id WHERE s.workspace_id=$1 AND s.company_id=$2
    AND NOT EXISTS (SELECT 1 FROM journals j WHERE j.reverses_journal_id=s.journal_id)`, [ws.id, ws.companyId]);
  const prior = new Map(linked.rows.map(r => [sourceKey(r.doc_type,r.doc_id),r]));
  const keys = new Set(plan.sources.map(s => sourceKey(s.kind,s.id)));
  if (keys.size !== plan.sources.length || [...prior.keys()].some(k => !keys.has(k)))
    throw conflict('Posted sources cannot be removed or duplicated. Use a correction.');
  for (const a of chart.toAdd)
    await client.query('INSERT INTO accounts(company_id,code,name,type) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',[ws.companyId,a.code,a.name,a.type]);
  const accounts = new Map((await client.query('SELECT code,id FROM accounts WHERE company_id=$1',[ws.companyId])).rows.map(a=>[a.code,a.id]));
  for (const s of plan.sources) {
    const prev = prior.get(sourceKey(s.kind,s.id));
    const version = prev?.doc_version || 1;
    try {
      const input = {
        companyId: ws.companyId, actor: ws.userId,
        idempotencyKey: `mig:${ws.id}:${s.kind}:${s.id}:a${version}`,
        entryDate: s.date, sourceType: 'migration.' + s.kind, sourceId: s.id,
        description: `Migrated ${s.kind} ${s.id}`,
        lines: s.lines.map(l => ({ accountId: accounts.get(l.acc), side:l.side, amountMinor:l.amountMinor }))
      };
      if (prev) {
        if (postingHash(input)!==prev.request_hash) throw conflict('Posted amounts changed. Use a correction.');
        continue;
      }
      const result = await postJournal(client,input,{client});
      if (result.replayed) throw conflict('Reversed source needs an explicit new migration');
      await client.query(`INSERT INTO journal_sources(company_id,workspace_id,doc_type,doc_id,doc_version,journal_id)
        VALUES ($1,$2,$3,$4,$5,$6)`,[ws.companyId,ws.id,s.kind,s.id,version,result.journalId]);
    } catch (e) {
      if (e instanceof LedgerError) throw conflict(e.message);
      throw e;
    }
  }
}
