// Dry run for migrating one workspace to the server ledger. Read-only: it reports, it never writes.
import { buildLedgerEntries } from './engine-bridge.js';

const POSTING = ['invoices', 'bills', 'creditnotes', 'vendorcredits'];
const LIVE = (s) => s !== 'draft' && s !== 'void';
const round2 = (n) => Math.round(n * 100) / 100;

export function dryRunWorkspace(wsId, data) {
  const report = { workspace: wsId, reviewed: {}, imported: {}, skipped: [], duplicates: [], review: [], totals: {}, balanced: false };
  for (const col of Object.keys(data)) if (Array.isArray(data[col])) report.reviewed[col] = data[col].length;

  for (const col of POSTING) {
    const seen = new Map();
    for (const doc of data[col] || []) {
      if (!LIVE(doc.status)) { report.skipped.push({ collection: col, id: doc.id, reason: `status ${doc.status || 'none'} is not posted` }); continue; }
      if (!doc.lines || !doc.lines.length) report.review.push({ collection: col, id: doc.id, reason: 'issued document has no lines' });
      const k = `${doc.number}`;
      if (seen.has(k)) report.duplicates.push({ collection: col, id: doc.id, number: doc.number, firstId: seen.get(k) });
      else seen.set(k, doc.id);
      report.imported[col] = (report.imported[col] || 0) + 1;
    }
  }
  for (const p of data.payments || []) {
    const hasDoc = POSTING.some((c) => (data[c] || []).some((d) => d.id === p.docId));
    if (!hasDoc && !p.advance && !(p.advanceId && ['refund','vrefund'].includes(p.kind))) { report.review.push({ collection: 'payments', id: p.id, reason: 'payment does not match a document' }); continue; }
    if (!p.bank) { report.review.push({ collection: 'payments', id: p.id, reason: 'payment has no bank account' }); continue; }
    report.imported.payments = (report.imported.payments || 0) + 1;
  }
  for (const e of data.expenses || []) {
    if (!e.bank) report.review.push({ collection: 'expenses', id: e.id, reason: 'expense has no bank account' });
    else report.imported.expenses = (report.imported.expenses || 0) + 1;
  }

  const L = buildLedgerEntries(JSON.parse(JSON.stringify(data)));
  const dr = round2(L.reduce((t, e) => t + e.dr, 0)), cr = round2(L.reduce((t, e) => t + e.cr, 0));
  report.balanced = dr === cr;
  report.imbalance = round2(dr - cr);
  report.totals = { entries: L.length, debits: dr, credits: cr };
  report.accounts = Object.fromEntries([...new Set(L.map((e) => e.acc))].sort().map((a) => [a, round2(L.filter((e) => e.acc === a).reduce((t, e) => t + e.dr - e.cr, 0))]));
  return report;
}
