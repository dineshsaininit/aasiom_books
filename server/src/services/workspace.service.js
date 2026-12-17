import { outstanding } from '../ledger/engine-bridge.js';
import crypto from 'node:crypto';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import { COLLECTIONS, SAFE_ID, validateRecord } from '../validators/collections.js';
import { MAX_FILE_BYTES } from './file.service.js';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'CAD', 'SGD', 'JPY'];
const KINDS = ['business', 'freelance', 'personal', 'project'];
const MAX_OPS = 20000;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function cleanMeta(body, base = {}) {
  const out = { ...base };
  if (body.name !== undefined) { const n = String(body.name).trim(); if (!n || n.length > 80) throw badRequest('Workspace name is required (max 80 chars)'); out.name = n; }
  if (body.currency !== undefined) { if (!CURRENCIES.includes(body.currency)) throw badRequest('Unsupported currency'); out.currency = body.currency; }
  if (body.kind !== undefined) { if (!KINDS.includes(body.kind)) throw badRequest('Invalid workspace type'); out.kind = body.kind; }
  if (body.color !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(body.color)) throw badRequest('Invalid colour'); out.color = body.color; }
  if (body.settings !== undefined) {
    if (!isObj(body.settings) || JSON.stringify(body.settings).length > 64 * 1024) throw badRequest('Invalid settings');
    out.settings = body.settings;
  }
  if (body.timer !== undefined) {
    if (body.timer !== null && (!isObj(body.timer) || typeof body.timer.projectId !== 'string' || !Number.isFinite(body.timer.start))) throw badRequest('Invalid timer');
    out.timer = body.timer;
  }
  return out;
}

const POSTING = ['txns', 'invoices', 'bills', 'creditnotes', 'vendorcredits', 'payments', 'expenses', 'adjustments', 'journals'];
const DOCS = ['invoices', 'bills', 'creditnotes', 'vendorcredits'];
const LIVE = (status) => status !== 'draft' && status !== 'void';

/**
 * Server-side business rules applied to every write (sync and REST).
 * rec = incoming record (null for a delete); existing = stored record before the write.
 */
async function guard(repos, wsId, ctx, col, rec, existing) {
  if (!rec && existing && (await repos.files.countForOwner(wsId,'',existing.id)) > 0)
    throw conflict('Remove or archive linked attachments before deleting the record');
  if (col==='payments' && existing && (existing.advance || existing.advanceId || rec?.advance || rec?.advanceId)) {
    throw conflict('Advance records cannot be edited or removed');
  }
  if (col==='contacts' && existing && (!rec || rec.type!==existing.type) &&
      (await repos.records.list(wsId,'payments')).some(p=>p.advance && p.contactId===existing.id))
    throw conflict('Contact has advance activity');
  if (col==='banks' && rec) {
    if (existing && (existing.type||'bank')!==(rec.type||'bank')) throw conflict('Account type cannot change');
    if (rec.opening && ctx.lockDate && rec.openDate<=ctx.lockDate && rec.opening!==existing?.opening)
      throw conflict('Opening balance falls in a locked period');
    const all=await repos.records.list(wsId,'banks');
    if(all.some(b=>b.id!==rec.id && b.name.trim().toLowerCase()===rec.name.trim().toLowerCase()))
      throw conflict('Payment account name already in use');
  }
  if (POSTING.includes(col)) {
    for (const r of [rec, existing]) if (ctx.lockDate && r && r.date && r.date <= ctx.lockDate) throw conflict(`Books are locked through ${ctx.lockDate}; ${col} dated ${r.date} cannot change`);
  }
  if (DOCS.includes(col)) {
    if (!rec) {
      if (existing && LIVE(existing.status)) throw conflict('Issued documents cannot be deleted. Void them, or post a correction.');
      return;
    }
    if (LIVE(rec.status)) {
      if (!(rec.lines || []).some((l) => (+l.qty || 0) * (+l.rate || 0) !== 0)) throw badRequest(`${col}: an issued document needs at least one line with a quantity and rate`);
      const same = await repos.records.list(wsId, col);
      if (same.some((x) => x.id !== rec.id && x.number === rec.number && LIVE(x.status))) throw conflict(`${col}: number ${rec.number} is already issued`);
    }
    if (rec.status === 'void' && existing && LIVE(existing.status)) {
      const pays = (await repos.records.list(wsId, 'payments')).filter((p) => p.docId === rec.id);
      if (pays.length) throw conflict('This document has payments or credits applied. Remove them, or post a correction, before voiding.');
    }
  }
  const payment = col === 'recurring' && rec?.kind === 'expense' ? rec.tpl : rec;
  if (col === 'recurring' && rec?.kind === 'expense' && rec.status !== 'paused' && !payment) throw badRequest('Missing recurring expense template');
  if (payment && (['payments','expenses'].includes(col) || col === 'recurring' && rec.kind === 'expense' && rec.status !== 'paused')) {
    const {mode,ref,bank} = payment;
    if (!Number.isFinite(payment.amount) || payment.amount<=0 || !Number.isSafeInteger(Math.round(payment.amount*100)) ||
        Math.abs(payment.amount*100-Math.round(payment.amount*100))>0.000001)
      throw badRequest('Amount must be positive with up to two decimal places');
    const type = ctx.bankIds.get(bank);
    if (!type) throw badRequest('Select a valid payment account');
    if (mode) {
      const allowed = new Map([
        ['Cash',['cash']], ['Wallet',['wallet']], ['Other',['bank','card','cash','wallet']],
        ...['UPI','Card','Autopay'].map(m=>[m,['bank','card','wallet']]),
        ...['Bank Transfer','NEFT','RTGS','IMPS','Cheque','Demand Draft'].map(m=>[m,['bank']])
      ]);
      if (!allowed.get(mode)?.includes(type)) throw badRequest('Payment method does not match account');
    }
    if (col==='payments' && rec.rate!=null && rec.rate!=='' && (!Number.isFinite(+rec.rate) || +rec.rate<=0))
      throw badRequest('Settlement rate must be positive');
    if (ref != null && (typeof ref !== 'string' || ref.length>100 || /(?:[0-9][ -]?){13,19}/.test(ref)))
      throw badRequest('Use a transaction reference without card details');
  }
  if (col === 'payments' && rec) {
    if (rec.reversesAllocation && (!rec.advanceId || rec.advance || !['in','out'].includes(rec.kind) ||
        typeof rec.reversesAllocation!=='string' || !SAFE_ID.test(rec.reversesAllocation) ||
        typeof rec.reason!=='string' || !rec.reason.trim() || rec.reason.length>250))
      throw badRequest('A reversal needs an allocation and a reason of up to 250 characters');
    if (rec.advance || rec.advanceId) {
      if (typeof rec.contactId!=='string' || !SAFE_ID.test(rec.contactId) || (rec.advanceId && (typeof rec.advanceId!=='string' || !SAFE_ID.test(rec.advanceId)))) throw badRequest('Invalid advance identifiers');
      const incoming = ['in','refund'].includes(rec.kind);
      const contact = await repos.records.get(wsId,'contacts',rec.contactId);
      if (!contact || contact.type!==(incoming?'customer':'vendor') || (contact.currency && contact.currency!=='INR') ||
          rec.rate || !rec.mode || (await repos.workspaces.byId(wsId)).currency!=='INR')
        throw badRequest('Select a matching INR contact and payment method');
      if (rec.advance) {
        if (rec.advance!==true || rec.advanceId || !['in','out'].includes(rec.kind) || rec.docId!=='')
          throw badRequest('Invalid advance');
        return;
      }
      const parent=await repos.records.get(wsId,'payments',rec.advanceId);
      if (!parent?.advance || parent.contactId!==rec.contactId || parent.date>rec.date ||
          parent.kind!==(incoming?'in':'out')) throw conflict('Invalid advance or application date');
      const activity=(await repos.records.list(wsId,'payments')).filter(p=>p.advanceId===parent.id);
      if (activity.some(p=>p.date>rec.date && (p.reversesAllocation || rec.reversesAllocation)))
        throw conflict('Use a date on or after the latest advance activity');
      if (rec.reversesAllocation) {
        const original=activity.find(p=>p.id===rec.reversesAllocation);
        if (!original || original.reversesAllocation || activity.some(p=>p.reversesAllocation===original.id) ||
            ['kind','bank','mode','contactId','docId','amount'].some(k=>original[k]!==rec[k]))
          throw conflict('Select an unreversed allocation and reverse its full amount');
        return;
      }
      const used=activity.reduce((n,p)=>n+(p.reversesAllocation?-1:1)*Math.round(p.amount*100),0);
      if (used+Math.round(rec.amount*100)>Math.round(parent.amount*100)) throw conflict('Advance balance exceeded');
      if (['refund','vrefund'].includes(rec.kind)) {
        if (rec.docId!=='') throw badRequest('Invalid advance refund');
        return;
      }
      if (rec.bank!==parent.bank || rec.mode!==parent.mode) throw badRequest('Advance source mismatch');
    }
    const source = {in:'invoices',out:'bills',refund:'creditnotes',vrefund:'vendorcredits'}[rec.kind];
    const doc = source && await repos.records.get(wsId, source, rec.docId);
    if (!doc || !LIVE(doc.status)) throw badRequest('payments: select an issued document of the correct type');
    if (rec.advanceId && (doc.contactId!==rec.contactId || doc.date>rec.date || (doc.currency && doc.currency!=='INR') || +(doc.rate || 1)!==1))
      throw conflict('Advance must match the contact, date and INR document');
    const data = await repos.records.loadAll(wsId);
    data.payments = (data.payments || []).filter(p=>p.id!==rec.id);
    if(data.payments.some(p=>p.docId===doc.id && p.reversesAllocation && p.date>rec.date))
      throw conflict('Payment predates a reversal on this document');
    const available = outstanding(data,doc,source);
    if (!Number.isFinite(available) || rec.amount > available + 0.00001)
      throw conflict('Payment exceeds the outstanding amount');
  }
  if (col === 'expenses' && rec) {
    if (!rec.bank || !ctx.bankIds.has(rec.bank)) throw badRequest('expenses: a valid bank account is required');
  }
}

async function bankContext(repos, wsId, upserts, lockDate) {
  const banks = new Map((await repos.records.list(wsId, 'banks')).map(b=>[b.id,b.type || 'bank']));
  for (const b of (Array.isArray(upserts.banks) ? upserts.banks : [])) if (b && b.id) banks.set(b.id,b.type || 'bank');
  return { lockDate: lockDate || '', bankIds: banks };
}

/** validates + writes a batch of upserts/deletes; throws on the first invalid record (the caller's transaction rolls back) */
async function applyOps(repos, wsId, { upserts = {}, deletes = {} }, lockDate) {
  if (!isObj(upserts) || !isObj(deletes)) throw badRequest('upserts and deletes must be objects');
  const ctx = await bankContext(repos, wsId, upserts, lockDate);
  let ops = 0;
  for (const [col, list] of Object.entries(upserts)) {
    if (!COLLECTIONS.includes(col)) throw badRequest(`Unknown collection "${col}"`);
    if (!Array.isArray(list)) throw badRequest(`upserts.${col} must be an array`);
    for (const rec of list) {
      const err = validateRecord(col, rec);
      if (err) throw badRequest(`${col}: ${err}`, { collection: col, id: rec && rec.id });
      await guard(repos, wsId, ctx, col, rec, await repos.records.get(wsId, col, rec.id));
      await repos.records.upsert(wsId, col, rec); ops++;
    }
  }
  for (const [col, ids] of Object.entries(deletes)) {
    if (!COLLECTIONS.includes(col)) throw badRequest(`Unknown collection "${col}"`);
    if (!Array.isArray(ids)) throw badRequest(`deletes.${col} must be an array`);
    for (const id of ids) {
      if (typeof id !== 'string' || !SAFE_ID.test(id)) throw badRequest('Invalid id in deletes');
      const existing = await repos.records.get(wsId, col, id);
      if (existing) await guard(repos, wsId, ctx, col, null, existing);
      await repos.records.delete(wsId, col, id); ops++;
    }
  }
  if (ops > MAX_OPS) throw badRequest('Too many operations in one request');
  return ops;
}

export function createWorkspaceService(repos, recurring) {
  const owned = async (userId, id) => {
    const ws = await repos.workspaces.byId(id);
    if (!ws || ws.userId !== userId) throw notFound('Workspace not found');
    return ws;
  };
  const full = (ws) => ({ ...ws, userId: undefined, data: Object.fromEntries(COLLECTIONS.map((c) => [c, []])) });
  const withData = async (ws) => { const f = full(ws); Object.assign(f.data, await repos.records.loadAll(ws.id)); return f; };
  /** attachments travel with the backup: metadata plus base64 content, keyed by the same owner ids as the records */
  const withFiles = async (wsId, w) => {
    const files = [];
    for (const meta of await repos.files.list(wsId, '')) {
      const f = await repos.files.get(wsId, meta.id);
      if (f) files.push({ name: f.name, mime: f.mime, ownerType: f.ownerType, ownerId: f.ownerId, data: Buffer.from(f.data).toString('base64') });
    }
    return { ...w, files };
  };

  return {
    assertOwned: owned,
    /** everything the client needs on start-up; also catches up due recurring profiles */
    async bootstrap(userId) {
      await recurring.runForUser(userId);
      return Promise.all((await repos.workspaces.listByUser(userId)).map(withData));
    },
    async list(userId) { return (await repos.workspaces.listByUser(userId)).map(full).map(({ data, ...w }) => w); },
    async get(userId, id) { return withData(await owned(userId, id)); },

    async create(userId, body) {
      const id = body.id === undefined ? crypto.randomBytes(6).toString('hex') : String(body.id);
      if (!SAFE_ID.test(id)) throw badRequest('Invalid workspace id');
      const existing = await repos.workspaces.byId(id);
      if (existing) { if (existing.userId !== userId) throw conflict('Workspace id already in use'); return full(existing); }
      const meta = cleanMeta({ name: body.name, currency: body.currency || 'INR', kind: body.kind || 'business', color: body.color || '#7c5cff', settings: body.settings || {}, timer: null });
      if (process.env.NODE_ENV === 'production') {
        if (meta.currency !== 'INR') throw badRequest('This release supports INR workspaces only');
        return full(await repos.createIndiaWorkspace({ id, userId, ...meta }));
      }
      return full(await repos.workspaces.create({ id, userId, ...meta }));
    },
    async update(userId, id, body) {
      return repos.workspaceTx(id, userId, async (tr, ws) =>
        full(await tr.workspaces.update({ ...cleanMeta(body, ws), id })));
    },
    async remove(userId, id) {
      await repos.workspaceTx(id, userId, async (tr, ws) => {
        if (ws.companyId) throw conflict('A linked ledger must retain its source workspace');
        if ((await tr.workspaces.listByUser(userId)).length <= 1) throw forbidden('You must keep at least one workspace');
        await tr.workspaces.delete(id);
      });
    },

    /** atomic delta sync used by the web client: metadata patch + record upserts/deletes */
    async sync(userId, id, body) {
      if (!isObj(body)) throw badRequest('Invalid body');
      if ((process.env.NODE_ENV==='production' || body.commandId!==undefined || body.expectedRevision!==undefined) &&
          (!Number.isSafeInteger(body.expectedRevision) || typeof body.commandId!=='string' || !SAFE_ID.test(body.commandId)))
        throw badRequest('Sync needs an expected revision and command ID. Refresh the application.');
      return repos.workspaceTx(id, userId, async (tr, ws) => {
        let meta = null;
        if (body.workspace !== undefined) { if (!isObj(body.workspace)) throw badRequest('workspace must be an object'); meta = await tr.workspaces.update({ ...cleanMeta(body.workspace, ws), id }); }
        const ops = await applyOps(tr, id, body, ((meta ? meta.settings : ws.settings) || {}).lockDate);
        return { ok: true, ops, workspace: meta ? { ...meta, userId: undefined } : undefined };
      }, body);
    },

    /* ---- plain REST CRUD on a single collection ---- */
    async listRecords(userId, id, col) { await owned(userId, id); if (!COLLECTIONS.includes(col)) throw notFound('Unknown collection'); return repos.records.list(id, col); },
    async getRecord(userId, id, col, rid) { await owned(userId, id); const r = COLLECTIONS.includes(col) ? await repos.records.get(id, col, rid) : null; if (!r) throw notFound('Record not found'); return r; },
    async saveRecord(userId, id, col, rec, { create }) {
      return repos.workspaceTx(id, userId, async (tr, ws) => {
        if (!COLLECTIONS.includes(col)) throw notFound('Unknown collection');
        if (create && isObj(rec) && rec.id === undefined) rec.id = crypto.randomBytes(6).toString('hex');
        if (isObj(rec) && rec.created === undefined) rec.created = Date.now();
        const err = validateRecord(col, rec);
        if (err) throw badRequest(err);
        const exists = await tr.records.get(id, col, rec.id);
        await guard(tr, id, await bankContext(tr, id, {}, ws.settings && ws.settings.lockDate), col, rec, exists);
        if (create && exists) throw conflict('A record with this id already exists');
        if (!create && !exists) throw notFound('Record not found');
        await tr.records.upsert(id, col, rec);
        return rec;
      });
    },
    async deleteRecord(userId, id, col, rid) {
      return repos.workspaceTx(id, userId, async (tr, ws) => {
        if (!COLLECTIONS.includes(col)) throw notFound('Unknown collection');
        const existing = await tr.records.get(id, col, rid);
        if (existing) await guard(tr, id, await bankContext(tr, id, {}, ws.settings && ws.settings.lockDate), col, null, existing);
        if (!(await tr.records.delete(id, col, rid))) throw notFound('Record not found');
      });
    },

    async runRecurring(userId, id) { await owned(userId, id); return { created: await recurring.runForWorkspace(id) }; },

    /* ---- backup / restore ---- */
    async exportOne(userId, id) { const w = await withData(await owned(userId, id)); return { version: 1, workspaces: [await withFiles(id, w)] }; },
    async exportAll(userId) { return { version: 1, exported: new Date().toISOString(), workspaces: await Promise.all((await repos.workspaces.listByUser(userId)).map(async (w) => withFiles(w.id, await withData(w)))) }; },
    /** restores workspaces from a backup file as NEW workspaces; invalid records are skipped and counted */
    async importBackup(userId, body) {
      if (process.env.NODE_ENV === 'production') throw forbidden('Restore backups into a staging database for reconciliation before cutover');
      if (!isObj(body) || !Array.isArray(body.workspaces) || !body.workspaces.length) throw badRequest('Not a valid backup file');
      if (body.workspaces.length > 25) throw badRequest('Too many workspaces in backup');
      return repos.transaction(async (tr) => {
        const created = []; let skipped = 0, records = 0, files = 0, filesSkipped = 0;
        for (const w of body.workspaces) {
          if (!isObj(w)) throw badRequest('Invalid workspace in backup');
          const meta = cleanMeta({ name: w.name, currency: CURRENCIES.includes(w.currency) ? w.currency : 'INR', kind: KINDS.includes(w.kind) ? w.kind : 'business', color: /^#[0-9a-fA-F]{6}$/.test(w.color) ? w.color : '#7c5cff', settings: w.settings || {}, timer: null });
          const id = crypto.randomBytes(6).toString('hex');
          await tr.workspaces.create({ id, userId, ...meta });
          for (const col of COLLECTIONS) {
            for (const rec of (isObj(w.data) && Array.isArray(w.data[col]) ? w.data[col] : [])) {
              if (validateRecord(col, rec)) { skipped++; continue; }
              await tr.records.upsert(id, col, rec); records++;
            }
          }
          for (const f of (Array.isArray(w.files) ? w.files : [])) {
            const buf = isObj(f) && typeof f.data === 'string' ? Buffer.from(f.data, 'base64') : null;
            if (!buf || !buf.length || buf.length > MAX_FILE_BYTES || typeof f.name !== 'string' || !f.name.trim() || typeof f.ownerType !== 'string') { filesSkipped++; continue; }
            await tr.files.create({ id: crypto.randomBytes(8).toString('hex'), workspaceId: id, name: f.name.slice(0, 200), mime: String(f.mime || 'application/octet-stream').slice(0, 100), size: buf.length, ownerType: f.ownerType.slice(0, 40), ownerId: String(f.ownerId || '').slice(0, 64), data: buf });
            files++;
          }
          created.push({ id, name: meta.name });
        }
        return { workspaces: created, records, skipped, files, filesSkipped };
      });
    },
  };
}
