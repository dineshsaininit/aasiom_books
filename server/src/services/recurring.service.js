import crypto from 'node:crypto';
import { addDays, addMonths, today } from '../utils/dates.js';

const newId = () => crypto.randomBytes(6).toString('hex');
const nextDate = (d, freq) => (freq === 'weekly' ? addDays(d, 7) : addMonths(d, freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12));

/**
 * Materialises every due recurring profile (invoices / expenses / bills) of one workspace.
 * Runs on sign-in and on a timer, so books stay current even if the app isn't open.
 * Each workspace is processed in one transaction. Returns the number of documents created.
 */
export function createRecurringService(repos) {
  async function runForWorkspace(wsId) {
    const ws0 = await repos.workspaces.byId(wsId);
    if (!ws0 || (process.env.NODE_ENV === 'production' && !ws0.companyId)) return 0;
    const profiles = await repos.records.list(wsId, 'recurring');
    const t = today();
    if (!profiles.some((r) => r.status !== 'paused' && r.next && r.next <= t)) return 0;

    return repos.workspaceTx(wsId, ws0.userId, async (tr, ws) => {
      const profiles = await tr.records.list(wsId, 'recurring');
      const settings = ws.settings;
      const lock = settings.lockDate || '';
      settings.prefix ||= { invoice: 'INV-' }; settings.seq ||= { invoice: 1 };
      let created = 0;
      const due = profiles.filter((r) => r.status !== 'paused' && r.next && r.next <= t);
      for (const r of due) {
        let guard = 0;
        while (r.next && r.next <= t && (!r.end || r.next <= r.end) && guard++ < 36) {
          if (lock && r.next <= lock) { r.next = nextDate(r.next, r.freq); continue; }   // closed period: skip, do not post
          const occurrence = newId();
          if (!await tr.claimRun(wsId,r.id,r.next,occurrence)) {
            r.next=nextDate(r.next,r.freq);
            continue;
          }
          const tpl = r.tpl || {};
          if (r.kind === 'invoice') {
            const n = settings.seq.invoice || 1;
            settings.seq.invoice = n + 1;
            await tr.records.upsert(wsId, 'invoices', {
              id: occurrence, created: Date.now(), number: `${settings.prefix.invoice || 'INV-'}${String(n).padStart(4, '0')}`,
              contactId: tpl.contactId || '', date: r.next, due: addDays(r.next, tpl.termDays ?? 15),
              lines: JSON.parse(JSON.stringify(tpl.lines || [])), discount: 0, discType: '%', adj: 0,
              notes: tpl.notes || settings.notes || '', terms: settings.terms || '', status: r.auto && process.env.NODE_ENV !== 'production' ? 'sent' : 'draft',
              rate: 1, currency: ws.currency, projectId: tpl.projectId || '', fromRecurring: r.id,
            });
          } else if (r.kind === 'bill') {
            settings.seq.bill ||= 1; settings.prefix.bill ||= 'BILL-';
            const n = settings.seq.bill; settings.seq.bill = n + 1;
            await tr.records.upsert(wsId, 'bills', {
              id: occurrence, created: Date.now(), number: `${settings.prefix.bill}${String(n).padStart(4, '0')}`,
              contactId: tpl.contactId || '', date: r.next, due: addDays(r.next, tpl.termDays ?? 15),
              lines: JSON.parse(JSON.stringify(tpl.lines || [])), discount: 0, discType: '%', adj: 0, notes: '',
              status: r.auto && process.env.NODE_ENV !== 'production' ? 'sent' : 'draft', rate: 1, currency: ws.currency, projectId: tpl.projectId || '', fromRecurring: r.id,
            });
          } else {
            await tr.records.upsert(wsId, ws.companyId ? 'expenseReviews' : 'expenses', {
              id: occurrence, created: Date.now(), date: r.next, amount: Number(tpl.amount) || 0, taxRate: tpl.taxRate || 0,
              category: tpl.category || '6990', bank: tpl.bank || '', mode: tpl.mode || '', ref: tpl.ref || '', contactId: tpl.contactId || '', note: r.name, fromRecurring: r.id,
            });
          }
          r.next = nextDate(r.next, r.freq); r.count = (r.count || 0) + 1; created++;
        }
        await tr.records.upsert(wsId, 'recurring', r);
      }
      if (created) await tr.workspaces.update({ ...ws, settings });
      return created;
    });
  }

  async function runSafely(id) {
    try { return await runForWorkspace(id); }
    catch(e) { console.error('Recurring workspace failed',id,e.code||e.status||'unclassified'); return 0; }
  }
  return {
    runForWorkspace,
    runForUser: async (userId) => {
      let n = 0;
      for (const w of await repos.workspaces.listByUser(userId)) n += await runSafely(w.id);
      return n;
    },
    runForAll: async () => {
      let n = 0;
      for (const w of await repos.workspaces.all()) n += await runSafely(w.id);
      return n;
    },
  };
}
