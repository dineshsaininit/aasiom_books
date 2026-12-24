'use strict';
/* ================= More Zoho modules: price lists, inventory adjustments, payments received/made,
   recurring invoices/expenses/bills, documents library, transaction locking, custom fields & tags ================= */
const AfterRender = [];

/* ---------- PRICE LISTS ---------- */
const plSummary = p => p.mode === 'peritem' ? `${Object.values(p.rates || {}).filter(v => v !== '' && v != null).length} individual rate(s)` : `${p.pct || 0}% ${p.mode === 'markdown' ? 'markdown' : 'markup'}${p.round ? ' · rounded' : ''}`;
Lists.pricelists = () => ({
  title: 'Price Lists', sub: 'Custom rates for customers and vendors', icon: 'coin', add: 'new-pl', addLabel: 'New Price List',
  emptyState: { icon: 'coin', title: 'Sell and buy at special rates', sub: 'Create price lists with a percentage markup/markdown or individual item rates and attach them to contacts.', create: 'Create Price List', benefits: ['Offer wholesale or loyalty pricing', 'Rates apply automatically in invoices and bills', 'Mix percentage rules with item-level overrides'] },
  rows: () => DB.d.pricelists, onrow: 'edit-pl', search: p => p.name + ' ' + (p.desc || ''), empty: 'No price lists',
  cols: [{ h: 'Name', sort: 'Name', v: p => p.name, f: p => `<b>${esc(p.name)}</b><div class="sm muted">${esc(p.desc || '')}</div>` }, { h: 'Type', v: p => p.type, f: p => badge(p.type === 'sales' ? 'good' : 'warn', p.type) }, { h: 'Pricing', v: plSummary, f: p => esc(plSummary(p)) }, { h: 'Used by', v: p => DB.d.contacts.filter(c => c.priceListId === p.id).length, f: p => `${DB.d.contacts.filter(c => c.priceListId === p.id).length} contact(s)` }, { h: '', f: p => rowBtns('edit-pl', 'pricelists', p.id) }],
});
Pages.pricelists = () => listPage('pricelists');
function plDrawer(p) {
  const fields = [{ k: 'name', label: 'Price list name', req: 1, span: 2 }, { k: 'type', label: 'Transaction type', type: 'select', opts: [['sales', 'Sales'], ['purchase', 'Purchase']], def: 'sales' }, { k: 'mode', label: 'Pricing scheme', type: 'select', opts: [['markup', 'Percentage markup'], ['markdown', 'Percentage markdown'], ['peritem', 'Individual rates']], def: 'markdown' }, { k: 'pct', label: 'Percentage', type: 'number', def: 10 }, { k: 'round', label: 'Round off to nearest whole number', type: 'check' }, { k: 'desc', label: 'Description', type: 'textarea', span: 2 }];
  const rates = DB.d.items.map(i => `<tr><td>${esc(i.name)}<div class="sm muted">Standard ${money(i.rate)}</div></td><td><input class="inp" type="number" step="any" data-plr="${i.id}" value="${esc((p && p.rates && p.rates[i.id]) ?? '')}" placeholder="Standard rate"></td></tr>`).join('');
  const ov = formDrawer({ title: p ? 'Edit price list' : 'New price list', fields, values: p || {}, wide: true, extra: `<h3 style="margin:22px 0 4px">Individual rates</h3><p class="muted sm">Used when the scheme is “Individual rates”. Leave blank to keep an item's standard rate.</p><table class="tbl"><tbody>${rates || '<tr><td class="muted">Add items first</td></tr>'}</tbody></table>`, onSave: v => {
    v.rates = {}; $$('[data-plr]', ov).forEach(i => { if (i.value !== '') v.rates[i.dataset.plr] = +i.value; });
    if (p) DB.update('pricelists', p.id, v); else DB.add('pricelists', v); toast('Price list saved');
  } });
}
Act['new-pl'] = () => plDrawer(); Act['edit-pl'] = el => plDrawer(DB.find('pricelists', el.dataset.id));

/* ---------- INVENTORY ADJUSTMENTS ---------- */
const ADJ_REASONS = ['Stock on fire', 'Stolen goods', 'Damaged goods', 'Stock written off', 'Stocktaking correction', 'Found / returned stock', 'Other'];
Lists.adjustments = () => ({
  title: 'Inventory Adjustments', sub: 'Correct stock for damage, loss or recounts', icon: 'box', add: 'new-adj', addLabel: 'New Adjustment',
  emptyState: { icon: 'box', title: 'Keep stock levels honest', sub: 'Record write-offs, recounts and found stock — quantities and your books update together.', create: 'New Adjustment', benefits: ['Adjust quantity with a reason', 'Value posts to the ledger automatically', 'Full audit trail per item'] },
  rows: () => [...DB.d.adjustments].sort((a, b) => b.date.localeCompare(a.date)), search: a => [a.number, a.reason, (DB.find('items', a.itemId) || {}).name].join(' '), empty: 'No adjustments',
  cols: [{ h: 'Date', v: a => a.date, f: a => fmtDate(a.date) }, { h: 'No.', v: a => a.number, f: a => `<b>${esc(a.number || '')}</b>` }, { h: 'Item', v: a => (DB.find('items', a.itemId) || {}).name, f: a => esc((DB.find('items', a.itemId) || {}).name || '—') }, { h: 'Reason', v: a => a.reason, f: a => esc(a.reason || '') }, { h: 'Qty change', r: 1, v: a => a.qty, f: a => `<b class="${a.qty >= 0 ? 'good' : 'bad'}">${a.qty > 0 ? '+' : ''}${a.qty}</b>` }, { h: 'Value', r: 1, v: a => a.qty * ((DB.find('items', a.itemId) || {}).cost || 0), f: a => money(a.qty * ((DB.find('items', a.itemId) || {}).cost || 0)) }, { h: '', f: a => `<div class="row" style="justify-content:flex-end"><button class="btn xs ghost danger" data-act="del" data-c="adjustments" data-id="${a.id}">${ic('trash', 14)}</button></div>` }],
});
Pages.adjustments = () => listPage('adjustments');
Act['new-adj'] = () => {
  const goods = DB.d.items.filter(i => i.type === 'goods'); if (!goods.length) return toast('Add an item of type “Goods” first', 'err');
  formDrawer({ title: 'New inventory adjustment', fields: [{ k: 'date', label: 'Date', type: 'date', def: today(), req: 1 }, { k: 'itemId', label: 'Item', type: 'select', opts: goods.map(i => [i.id, `${i.name} (stock ${stockOf(i)})`]) }, { k: 'qty', label: 'Quantity change (+ add / − remove)', type: 'number', req: 1 }, { k: 'reason', label: 'Reason', type: 'select', opts: ADJ_REASONS }, { k: 'account', label: 'Adjustment account', type: 'select', opts: [['5000', 'Cost of Goods Sold'], ['6990', 'Other Expenses'], ['4900', 'Other Income']], span: 2 }, { k: 'note', label: 'Notes', type: 'textarea', span: 2 }],
    onSave: v => { if (!v.qty) return toast('Quantity change cannot be zero', 'err') && false; if (isLocked(v.date)) return lockWarn() && false; v.number = DB.peekNo('adjustment'); DB.bumpNo('adjustment'); DB.add('adjustments', v); toast('Adjustment recorded'); } });
};

/* ---------- PAYMENTS RECEIVED / MADE ---------- */
const isAllocation = p => p.advanceId && ['in','out'].includes(p.kind);
const payDoc = p => p.advance || (p.advanceId && !isAllocation(p)) ? {contactId:p.contactId,number:p.advance?'Advance':'Advance refund',currency:'INR'} : DB.find('invoices', p.docId) || DB.find('bills', p.docId) || DB.find('creditnotes', p.docId) || DB.find('vendorcredits', p.docId);
const payList = group => () => {
  const recv = group === 'in', kinds = recv ? ['in', 'refund'] : ['out', 'vrefund'], mine = () => DB.d.payments.filter(p => kinds.includes(p.kind) && !isAllocation(p)), m = monthKey(today());
  return {
    actions: advanceButton(group),
    title: recv ? 'Payments Received' : 'Payments Made', sub: recv ? 'Money received from customers' : 'Money paid to vendors', icon: 'coin', add: 'rec-pay', addData: `data-k="${recv ? 'in' : 'out'}"`, addLabel: recv ? 'Record Payment' : 'Pay a Bill',
    emptyState: { icon: 'coin', title: recv ? 'No payments received yet' : 'No payments made yet', sub: recv ? 'Record payments against invoices — they reduce receivables and post to your bank.' : 'Record payments against bills to keep payables accurate.', create: recv ? 'Record Payment' : 'Pay a Bill', benefits: ['Match payments to documents', 'Partial payments supported', 'Banking balances update instantly'] },
    rows: () => [...mine()].sort((a, b) => b.date.localeCompare(a.date)), search: p => { const d = payDoc(p) || {}; return [d.number, contactName(d.contactId), p.ref, p.mode, DB.find('banks',p.bank)?.name].join(' '); }, empty: 'No payments',
    top: `<div class="grid g3 stagger" style="margin-bottom:18px">${kpi(recv ? 'Received this month' : 'Paid this month', sum(mine().filter(p => p.kind === (recv ? 'in' : 'out') && monthKey(p.date) === m), p => p.amount), { icon: recv ? 'inn' : 'out', color: recv ? 'var(--c3)' : 'var(--c5)' })}${kpi('Refunds', sum(mine().filter(p => p.kind !== (recv ? 'in' : 'out')), p => p.amount), { icon: 'repeat', color: 'var(--c4)' })}${kpi('Payments logged', mine().length, { icon: 'list', fmt: 'int' })}</div>`,
    cols: [{ h: 'Date', sort: 'Date', v: p => p.date, f: p => fmtDate(p.date) }, { h: 'Type', v: p => p.kind, f: p => badge(p.kind === 'in' ? 'good' : p.kind === 'out' ? 'warn' : 'info', p.kind === 'in' ? 'received' : p.kind === 'out' ? 'paid out' : 'refund') }, { h: recv ? 'Customer' : 'Vendor', v: p => contactName((payDoc(p) || {}).contactId), f: p => esc(contactName((payDoc(p) || {}).contactId)) },
    { h: 'Document', v: p => (payDoc(p) || {}).number, f: p => { const d = payDoc(p); if (!d) return '—'; if(p.advance || p.advanceId) return p.advance ? 'Unapplied · '+money(unusedAdvance(p)) : 'Advance refund'; const k = ['invoices', 'bills', 'creditnotes', 'vendorcredits'].find(c => DB.d[c].some(x => x.id === d.id)); return `<a href="#/${DOC[kindOfCol(k)].route}/${d.id}">${esc(d.number)}</a>`; } }, { h: 'Payment method', sort:'Method', v: p => p.mode || '', f: p => esc(p.mode || 'Unspecified') }, { h: 'Account', v: p => (DB.find('banks', p.bank) || {}).name, f: p => esc((DB.find('banks', p.bank) || {}).name || '') }, { h: 'Reference', v: p => p.ref || '', f: p => `<span class="muted">${esc(p.ref || '')}</span>` },
    { h: 'Amount', r: 1, sort: 'Amount', v: p => p.amount, f: p => { const inflow = p.kind === 'in' || p.kind === 'vrefund'; return `<b class="${inflow ? 'good' : 'bad'}">${inflow ? '+' : '−'}${money(p.amount, (payDoc(p) || {}).currency)}</b>`; } }, { h: '', f: p => `<div class="row" style="justify-content:flex-end"><button class="btn xs" data-act="payment-record" data-id="${esc(p.id)}">Details</button>${!p.advance && !p.advanceId && !DB.ws.companyId ? `<button class="btn xs ghost danger" data-act="del" data-c="payments" data-id="${esc(p.id)}">${ic('trash', 14)}</button>` : ''}</div>` }],
  };
};
Lists.payments = payList('in'); Lists.paymentsmade = payList('out');
Pages.payments = () => listPage('payments'); Pages.paymentsmade = () => listPage('paymentsmade');

/* ---------- RECURRING (invoices · expenses · bills) ---------- */
const RK = { invoice: { page: 'recurring-invoices', title: 'Recurring Invoices', word: 'invoice', party: 'customer' }, expense: { page: 'recurring-expenses', title: 'Recurring Expenses', word: 'expense', party: 'vendor' }, bill: { page: 'recurring-bills', title: 'Recurring Bills', word: 'bill', party: 'vendor' } };
const FREQ_MULT = { weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const recFields = kind => [{ k: 'name', label: 'Profile name', req: 1, span: 2 }, { k: 'freq', label: 'Repeat every', type: 'select', opts: [['weekly', 'Week'], ['monthly', 'Month'], ['quarterly', '3 Months'], ['yearly', 'Year']], def: 'monthly' }, { k: 'next', label: 'Next run date', type: 'date', def: today(), req: 1 }, { k: 'end', label: 'Ends on (optional)', type: 'date' },
  ...(kind === 'expense' || API.production ? [] : [{ k: 'auto', label: `Create as ${kind === 'invoice' ? 'sent invoice' : 'open bill'} (otherwise draft)`, type: 'check', span: 2 }]),
  { k: 'contactId', label: RK[kind].party === 'customer' ? 'Customer' : 'Vendor', type: 'select', opts: contactOpts(RK[kind].party), blank: kind === 'expense' }, { k: 'amount', label: 'Amount (before tax)', type: 'money', req: 1 }, { k: 'taxRate', label: 'Tax', type: 'select', opts: taxOpts, def: 0 },
  ...(kind === 'invoice' ? [] : [{ k: 'category', label: 'Expense category', type: 'select', opts: expOpts, def: '6400' }]), ...(kind === 'expense' ? paymentFields('Paid from', true) : [])];
const recSave = (kind, v, old) => ({ ...(old || {}), kind, name: v.name, freq: v.freq, next: v.next, end: v.end || '', auto: !!v.auto, status: (old && old.status) || 'active', amount: v.amount, taxRate: v.taxRate, category: v.category, bank: v.bank, mode:v.mode, ref:v.ref, contactId: v.contactId,
  tpl: kind === 'invoice' ? { contactId: v.contactId, termDays: 15, lines: [{ itemId: '', name: v.name, qty: 1, rate: v.amount, disc: 0, tax: v.taxRate }] } : kind === 'bill' ? { contactId: v.contactId, termDays: 15, lines: [{ itemId: '', name: v.name, qty: 1, rate: v.amount, disc: 0, tax: v.taxRate, acc: v.category }] } : { contactId: v.contactId, amount: v.amount, taxRate: v.taxRate, category: v.category, bank:v.bank, mode:v.mode, ref:v.ref } });
const recList = kind => () => {
  const R = RK[kind], mine = () => DB.d.recurring.filter(r => r.kind === kind), monthly = r => (r.amount || 0) * (1 + (r.taxRate || 0) / 100) * FREQ_MULT[r.freq];
  return {
    title: R.title, sub: `${capWord(R.word)}s that create themselves on schedule`, icon: 'repeat', add: 'new-rec', addData: `data-k="${kind}"`, addLabel: 'New',
    emptyState: { icon: 'repeat', title: `Automate your ${R.word}s`, sub: `Set up a profile once and Aasiom creates the ${R.word} on every due date — on the server, even when you're offline.`, create: 'Create Profile', benefits: ['Weekly, monthly, quarterly or yearly', 'Ends automatically on the date you choose', 'Pause or resume any time'] },
    rows: mine, search: r => r.name, empty: 'No recurring profiles',
    top: `<div class="grid g3 stagger" style="margin-bottom:18px">${kpi(kind === 'invoice' ? 'Recurring revenue / mo' : 'Monthly commitment', sum(mine().filter(r => r.status === 'active'), monthly), { icon: kind === 'invoice' ? 'inn' : 'out', color: kind === 'invoice' ? 'var(--c3)' : 'var(--c5)' })}${kpi('Yearly', sum(mine().filter(r => r.status === 'active'), monthly) * 12, { icon: 'calendar', color: 'var(--c4)' })}${kpi('Active profiles', mine().filter(r => r.status === 'active').length, { icon: 'repeat', fmt: 'int' })}</div>`,
    cols: [{ h: 'Name', v: r => r.name, f: r => `<b>${esc(r.name)}</b><div class="sm muted">${esc(contactName(r.contactId))} ${kind==='expense'?esc([r.mode,DB.find('banks',r.bank)?.name,r.ref].filter(Boolean).join(' · ')):''}</div>` }, { h: 'Frequency', v: r => r.freq, f: r => `<span style="text-transform:capitalize">${r.freq}</span>` }, { h: 'Next run', sort: 'Next', v: r => r.next, f: r => fmtDate(r.next) }, { h: 'Ends', v: r => r.end || '', f: r => r.end ? fmtDate(r.end) : '<span class="muted">Never</span>' }, { h: 'Created', v: r => r.count || 0, f: r => r.count || 0 }, { h: 'Amount', r: 1, v: r => r.amount, f: r => money((r.amount || 0) * (1 + (r.taxRate || 0) / 100)) }, { h: 'Status', v: r => r.status, f: r => badge(r.status === 'active' ? 'active' : 'onhold', r.status) },
    { h: '', f: r => `<div class="row" style="justify-content:flex-end"><button class="btn xs ghost" data-act="toggle-rec" data-id="${r.id}">${r.status === 'active' ? 'Pause' : 'Resume'}</button><button class="btn xs ghost" data-act="edit-rec" data-id="${r.id}">${ic('edit', 14)}</button><button class="btn xs ghost danger" data-act="del" data-c="recurring" data-id="${r.id}">${ic('trash', 14)}</button></div>` }],
  };
};
for (const k of Object.keys(RK)) { Lists[RK[k].page] = recList(k); Pages[RK[k].page] = () => listPage(RK[k].page); }
const recurringPage=Pages['recurring-expenses'];
Pages['recurring-expenses']=()=>{
  const queue=DB.d.expenseReviews||[];
  const panel=queue.length ? `<div class="card"><h3>Expenses awaiting review (${queue.length})</h3>
    <p class="muted">Verify the debit on your statement before posting. No transfer is initiated here.</p>
    ${queue.map(e=>`<div class="row mt"><span class="sp">${esc(e.note)} · ${fmtDate(e.date)} · ${esc(e.mode||'Unspecified')} · ${money(expTotal(e))}</span><button class="btn" data-act="review-expense" data-id="${esc(e.id)}">Review</button></div>`).join('')}</div>` : '';
  return panel+recurringPage();
};
Act['review-expense']=el=>{
  const e=DB.find('expenseReviews',el.dataset.id);
  if (!e) return;
  formDrawer({title:'Review scheduled expense',fields:expFields(),values:e,saveLabel:'Confirm and post',onSave:v=>{
    if (!DB.find('expenseReviews',e.id) || DB.find('expenses',e.id)) return false;
    DB.add('expenses',{...e,...v});
    DB.remove('expenseReviews',e.id);
  }});
};
Pages.recurring = () => { go('recurring-invoices'); return ''; };
async function serverRecurring() { try { await Sync.run(); if(Sync.pending) return; const r = await API.post(`/workspaces/${DB.ws.id}/run-recurring`); if (r.created) { await DB.reloadWorkspace(DB.ws.id); Bus.emit('change'); toast(`${r.created} document(s) created from schedule`); } } catch (e) { /* surfaced by the sync chip */ } }
Act['new-rec'] = el => { const kind = el.dataset.k || 'invoice'; formDrawer({ title: `New ${RK[kind].title.toLowerCase().replace(/s$/, '')} profile`, fields: recFields(kind), onSave: v => { DB.add('recurring', recSave(kind, v)); toast('Profile created'); serverRecurring(); } }); };
Act['edit-rec'] = el => { const r = DB.find('recurring', el.dataset.id); formDrawer({ title: 'Edit profile', fields: recFields(r.kind), values: r, onSave: v => { Object.assign(r, recSave(r.kind, v, r)); DB.changed(); toast('Saved'); } }); };
Act['toggle-rec'] = el => { const r = DB.find('recurring', el.dataset.id); DB.update('recurring', r.id, { status: r.status === 'active' ? 'paused' : 'active' }); };

/* ---------- DOCUMENTS LIBRARY ---------- */
const OWNER_LABEL = { library: 'Library', contact: 'Contact', customer: 'Customer', vendor: 'Vendor', invoice: 'Invoice', bill: 'Bill', quote: 'Quote', salesorder: 'Sales Order', purchaseorder: 'Purchase Order', creditnote: 'Credit Note', vendorcredit: 'Vendor Credit', challan: 'Challan', expense: 'Expense' };
const DL = { q: '', filter: 'all', files: [] };
Pages.documents = () => `${pageH('Documents', 'Files stored securely with your books', `<label class="btn primary">${ic('upload', 16)} Upload Files<input type="file" multiple hidden id="lib-upload"></label>`)}
  <div class="card page-in"><div class="toolbar"><div class="tabs">${[['all', 'All Files'], ['library', 'Library'], ['attached', 'Attached to records']].map(([k, l]) => `<div class="tab ${DL.filter === k ? 'on' : ''}" data-act="lib-filter" data-k="${k}">${l}</div>`).join('')}</div><div class="sp"></div><div class="searchbox">${ic('search', 16)}<input class="inp" id="lib-q" placeholder="Search files…" value="${esc(DL.q)}"></div></div>
  <div id="doclib" class="attach" style="border-style:dashed"><div class="empty">Loading…</div></div><div class="sm muted mt" id="lib-usage"></div></div>`;
async function libraryHydrate() {
  const box = $('#doclib'); if (!box) return;
  try { DL.files = await API.get(`/workspaces/${DB.ws.id}/files`); const u = await API.get(`/workspaces/${DB.ws.id}/files/usage`); const el = $('#lib-usage'); if (el) el.textContent = `${Attach.size(u.bytes)} used of ${Attach.size(u.limit)}`; } catch (e) { box.innerHTML = '<div class="empty">Could not load files</div>'; return; }
  libraryDraw();
}
function libraryDraw() {
  const box = $('#doclib'); if (!box) return; const q = DL.q.toLowerCase();
  const rows = DL.files.filter(f => (DL.filter === 'all' || (DL.filter === 'library' ? f.ownerType === 'library' : f.ownerType !== 'library')) && f.name.toLowerCase().includes(q));
  box.innerHTML = rows.length ? table([{ h: 'Name', f: f => `<div class="row"><span class="ico info" style="width:32px;height:32px;border-radius:9px;display:grid;place-items:center">${ic('file', 16)}</span><a href="#" data-act="att-dl" data-id="${f.id}" data-name="${esc(f.name)}"><b>${esc(f.name)}</b></a></div>` }, { h: 'Attached to', f: f => badge(f.ownerType === 'library' ? 'draft' : 'info', OWNER_LABEL[f.ownerType] || f.ownerType) }, { h: 'Size', r: 1, f: f => Attach.size(f.size) }, { h: 'Uploaded', f: f => fmtDate(ymd(new Date(f.created))) }, { h: '', f: f => `<div class="row" style="justify-content:flex-end"><button class="btn xs ghost" data-act="att-dl" data-id="${f.id}" data-name="${esc(f.name)}">${ic('download', 14)}</button><button class="btn xs ghost danger" data-act="lib-rm" data-id="${f.id}">${ic('trash', 14)}</button></div>` }], rows)
    : `<div class="empty"><div class="big">${ic('folder', 34)}</div><h3>${DL.files.length ? 'No files match' : 'Drop files here to upload'}</h3><p>Receipts, contracts, statements — up to 10 MB each. Files attached to invoices, bills and contacts also appear here.</p></div>`;
}
Act['lib-filter'] = el => { DL.filter = el.dataset.k; Bus.emit('rerender'); };
Act['lib-rm'] = async el => { if (await confirmDlg('Delete this file permanently?')) { await Attach.remove(el.dataset.id); DL.files = DL.files.filter(f => f.id !== el.dataset.id); libraryDraw(); toast('File deleted'); } };
document.addEventListener('input', e => { if (e.target.id === 'lib-q') { DL.q = e.target.value; libraryDraw(); } });
document.addEventListener('change', async e => { if (e.target.id === 'lib-upload') { const n = await Attach.upload('library', '', [...e.target.files]); e.target.value = ''; if (n) toast(`${n} file(s) uploaded`); libraryHydrate(); } });
document.addEventListener('drop', async e => { const z = e.target.closest && e.target.closest('#doclib'); if (z && e.dataTransfer.files.length) { e.preventDefault(); z.classList.remove('drag'); await Attach.upload('library', '', [...e.dataTransfer.files]); libraryHydrate(); } });
AfterRender.push(libraryHydrate, () => Attach.hydrate());

/* ---------- TRANSACTION LOCKING (Accountant) ---------- */
Pages.locking = () => `${pageH('Transaction Locking', 'Freeze past periods so closed books cannot change by accident')}
  <div class="card page-in" style="max-width:640px"><div class="row" style="margin-bottom:14px"><span class="ico ${DB.S.lockDate ? 'bad' : 'good'}" style="width:46px;height:46px;border-radius:13px;display:grid;place-items:center">${ic('lock', 22)}</span><div><b style="font-size:16px">${DB.S.lockDate ? `Locked through ${fmtDate(DB.S.lockDate)}` : 'No lock set'}</b><div class="muted sm">${DB.S.lockDate ? 'Invoices, bills, credit notes, payments, expenses and adjustments dated on or before this day cannot be created, edited or deleted.' : 'Every period is currently open for changes.'}</div></div></div>
  <label class="fld"><span>Lock all transactions up to and including</span><input type="date" id="lock-date" value="${DB.S.lockDate || ''}"></label><div class="row mt"><button class="btn primary" data-act="lock-save">${ic('lock', 15)} Save lock date</button>${DB.S.lockDate ? `<button class="btn" data-act="lock-clear">Remove lock</button>` : ''}</div></div>`;
Act['lock-save'] = () => { const v = $('#lock-date').value; if (!v) return toast('Pick a date', 'err'); DB.S.lockDate = v; DB.changed(); toast('Transactions locked through ' + fmtDate(v)); };
Act['lock-clear'] = () => { DB.S.lockDate = ''; DB.changed(); toast('Lock removed'); };

/* ---------- SETTINGS: custom fields & reporting tags ---------- */
function settingsExtras() {
  const S = DB.S;
  return `<div class="card"><h3>${ic('edit')} Custom fields <span class="sp"></span><span class="badge info">contacts</span></h3>${(S.customFields || []).length ? `<div class="list">${S.customFields.map((f, i) => `<div><b>${esc(f.label)}</b><div class="sp"></div><span class="muted">${f.type}</span><button class="btn xs ghost danger" data-act="del-cfield" data-i="${i}">${ic('x', 14)}</button></div>`).join('')}</div>` : '<p class="muted">Add fields like “Account manager” or “Birthday”.</p>'}<button class="btn sm mt" data-act="add-cfield">${ic('plus', 14)} Add field</button></div>
  <div class="card"><h3>${ic('target')} Reporting tags <span class="sp"></span><span class="badge info">contacts &amp; documents</span></h3>${(S.tags || []).length ? `<div class="list">${S.tags.map((t, i) => `<div><b>${esc(t.name)}</b><div class="sp"></div><span class="muted sm">${esc((t.options || []).join(', '))}</span><button class="btn xs ghost danger" data-act="del-tag" data-i="${i}">${ic('x', 14)}</button></div>`).join('')}</div>` : '<p class="muted">Tags like “Region” or “Department” let you group transactions.</p>'}<button class="btn sm mt" data-act="add-tag">${ic('plus', 14)} Add tag</button></div>`;
}
Act['add-cfield'] = () => formDrawer({ title: 'New custom field', fields: [{ k: 'label', label: 'Label', req: 1 }, { k: 'type', label: 'Type', type: 'select', opts: [['text', 'Text'], ['number', 'Number'], ['date', 'Date']] }], onSave: v => { (DB.S.customFields ||= []).push(v); DB.changed(); } });
Act['del-cfield'] = el => { DB.S.customFields.splice(+el.dataset.i, 1); DB.changed(); };
Act['add-tag'] = () => formDrawer({ title: 'New reporting tag', fields: [{ k: 'name', label: 'Tag name', req: 1 }, { k: 'options', label: 'Options (comma separated)', req: 1, ph: 'North, South, East, West' }], onSave: v => { (DB.S.tags ||= []).push({ name: v.name, options: v.options.split(',').map(x => x.trim()).filter(Boolean) }); DB.changed(); } });
Act['del-tag'] = el => { DB.S.tags.splice(+el.dataset.i, 1); DB.changed(); };

/* ---------- decorate existing lists: import buttons + empty states ---------- */
{
  const wrap = (id, extra) => { const base = Lists[id]; Lists[id] = () => ({ ...base(), ...extra(base()) }); };
  wrap('items', () => ({ actions: `<button class="btn" data-act="import-open" data-t="items">${ic('download', 16)} Import</button>`, emptyState: { icon: 'box', title: 'Add the things you sell and buy', sub: 'Create goods and services once, then reuse them on every quote, invoice and bill.', create: 'Create New Item', importer: 'items', benefits: ['Track stock levels automatically', 'Set selling price, cost and default tax', 'Low-stock alerts and reorder levels'] } }));
  wrap('expenses', () => ({ actions: `<button class="btn" data-act="import-open" data-t="expenses">${ic('download', 16)} Import</button>`, emptyState: { icon: 'wallet', title: 'Record every expense', sub: 'Categorise spending, attach receipts and see where your money goes.', create: 'Add Expense', importer: 'expenses', benefits: ['Categories feed your P&L and budgets', 'Mark expenses billable to customers', 'Import a bank or card statement CSV'] } }));
}

function advanceButton(kind) {
  return DB.ws.currency==='INR' ? `<button class="btn" data-act="allocate-payment" data-kind="${kind}">Advance or split payment</button>` : '';
}
function advanceUses(p) { return DB.d.payments.filter(x=>x.advanceId===p.id); }
function unusedAdvance(p) { return r2(p.amount-sum(advanceUses(p),appliedAmount)); }
function paymentDetails(p) {
  const d=payDoc(p), uses=p.advance?advanceUses(p):[];
  const lines=[DB.ws.name,p.kind==='in'?'Payment received':p.kind==='out'?'Payment made':'Refund',
    'Record '+p.id,fmtDate(p.date),contactName(d?.contactId),money(p.amount,d?.currency),
    p.mode || 'Unspecified method',DB.find('banks',p.bank)?.name || '', 'Reference '+(p.ref||'—')];
  if(p.advance) {
    for(const x of uses) lines.push(fmtDate(x.date)+' · '+(x.reversesAllocation?'Reversal · ':isAllocation(x)?'Applied · ':'Refund')+
      (isAllocation(x)?payDoc(x)?.number:'')+' · '+money(x.amount)+(x.reversesAllocation?' · '+x.reason:''));
    lines.push('Unapplied '+money(unusedAdvance(p)));
  } else lines.push((d?.number||'')+(p.advanceId?' · '+p.advanceId:''));
  return lines;
}
Act['payment-record']=el=>{
  const p=DB.find('payments',el.dataset.id);
  const lines=paymentDetails(p);
  const activity=p.advance?advanceUses(p):[];
  const reversible=activity.filter(x=>isAllocation(x) && !x.reversesAllocation && !activity.some(a=>a.reversesAllocation===x.id));
  const actions=reversible.map(x=>`<p class="mt"><button class="btn sm" data-reverse="${esc(x.id)}">Reverse ${esc(payDoc(x)?.number)} · ${money(x.amount)} · ${fmtDate(x.date)}</button></p>`).join('');
  const ov=drawer('Payment details',lines.map(line=>`<p>${esc(line)}</p>`).join('')+actions,{foot:`
    <button class="btn primary" id="payment-pdf">Print / PDF</button><button class="btn" id="receipt">Text</button>
    ${p.advance && unusedAdvance(p)>0 ? '<button class="btn" id="return-funds">Refund</button><button class="btn primary" id="apply-funds">Apply balance</button>':''}`});
  ov.querySelectorAll('[data-reverse]').forEach(btn=>btn.onclick=async()=>{
    btn.disabled=true;
    try {
      if(!(await API.get('/config')).allocationReversals) return toast('This server does not support reversals. Open the updated preview.','err');
    } catch { return toast('Connect to the server to reverse an allocation.','err'); }
    finally { btn.disabled=false; }
    if(Overlay.stack.at(-1)?.ov!==ov || DB.find('payments',p.id)!==p)return;
    const x=reversible.find(a=>a.id===btn.dataset.reverse);
    const form=formDrawer({title:'Reverse allocation',fields:[
      {k:'date',type:'date',label:'Reversal date',def:today(),req:1},
      {k:'reason',label:'Reason for reversal',type:'textarea',req:1,span:2}],
      extra:`<p class="mt">Restore ${money(x.amount)} to this advance and increase the balance due on ${esc(payDoc(x)?.number)} by the same amount. No bank movement.</p>`,
      saveLabel:'Confirm reversal',onSave:v=>{
        const now=advanceUses(p);
        if(!v.reason.trim() || v.reason.length>250 || isLocked(v.date) || v.date>today() || now.some(a=>a.date>v.date || a.reversesAllocation===x.id)){
          toast('Check the reason, open date and latest payment activity.','err');return false;
        }
        const {kind,bank,mode,contactId,docId,amount,advanceId}=x;
        DB.add('payments',{kind,bank,mode,contactId,docId,amount,advanceId,...v,reversesAllocation:x.id});
        Sync.run().then(()=>toast(Sync.status==='saved'?'Allocation reversed':'Reversal not synced. Check sync status.'));
        setTimeout(()=>{if(Overlay.stack.at(-1)?.ov===ov)Overlay.close();},0);
      }});
    $('[name=reason]',form).maxLength=250;
  });
  $('#payment-pdf',ov).onclick=()=>BooksPrint.receipt(p);
  $('#receipt',ov).onclick=()=>download('payment-'+p.id+'.txt',lines.join('\r\n'));
  if($('#apply-funds',ov)){
    $('#apply-funds',ov).onclick=()=>{Overlay.close();allocatePayment(p.kind,p);};
    $('#return-funds',ov).onclick=()=>{Overlay.close();allocatePayment(p.kind,p,true);};
  }
};
Act['allocate-payment']=el=>allocatePayment(el.dataset.kind);
function allocatePayment(kind,parent=null,refund=false) {
  const incoming=kind==='in', who=incoming?'customer':'vendor', col=incoming?'invoices':'bills';
  const contacts=DB.d.contacts.filter(c=>c.type===who && (!c.currency || c.currency==='INR'));
  if (!contacts.length) return toast('Create an INR '+who+' first','err');
  const available=parent?unusedAdvance(parent):0;
  const fields=[{k:'date',type:'date',label:'Date',req:1,def:today()}];
  if (!parent) fields.push({k:'contactId',label:incoming?'Customer':'Vendor',type:'select',req:1,blank:true,opts:contacts.map(c=>[c.id,c.name])});
  if (!parent || refund) fields.push({k:'amount',label:refund?'Refund amount':'Total payment',type:'money',req:1,def:refund?available:''},
    ...paymentFields(incoming!==refund?'Deposit to':'Paid from'));
  const fail=msg=>{toast(msg,'err');return false;};
  let reviewed='';
  const ov=formDrawer({title:refund?'Refund advance':parent?'Apply advance':'Advance or split payment',fields,
    extra:`${parent?`<p>${esc(contactName(parent.contactId))} · Available ${money(available)}</p>`:''}
      ${refund?'':`<p>Allocate to ${incoming?'invoices':'bills'} below. Any unused balance stays available as an advance.</p><div class="row wrap mt"><button type="button" class="btn sm" id="oldest">Oldest first</button><button type="button" class="btn sm" id="clear-split">Clear amounts</button></div><div id="splits" class="mt"></div><div class="card mt" id="remaining" role="status"></div><div role="status" id="review-split"></div>`}`,
    saveLabel:refund?'Record refund':parent?'Apply balance':'Save payment',
    onSave:v=>{
      const contactId=parent?.contactId || v.contactId;
      if(isLocked(v.date) || v.date>today() || (parent && v.date<parent.date)) return fail('Choose an unlocked date from the payment date through today.');
      const total=parent?unusedAdvance(parent):v.amount;
      if(refund && v.amount>total) return fail('Refund exceeds the unused balance.');
      const rows=[];
      let allocated=0;
      for(const input of ov.querySelectorAll('[data-split]')) {
        if(input.validity.badInput) return fail('Enter a valid amount.');
        if(!input.value || +input.value===0) continue;
        const doc=DB.find(col,input.dataset.split), amount=+input.value;
        if(!doc || doc.contactId!==contactId || doc.date>v.date || ['draft','void'].includes(doc.status) ||
           !/^\d+(?:\.\d{1,2})?$/.test(input.value) || !(amount>0) || amount>balanceOf(doc)) return fail('Check document dates and outstanding amounts.');
        allocated=r2(allocated+amount);rows.push({docId:doc.id,amount});
      }
      if(allocated>total || (parent && !refund && !allocated)) return fail('Allocate a positive amount within the available balance.');
      if(parent && advanceUses(parent).some(a=>a.reversesAllocation && a.date>v.date)) return fail('Choose a date on or after the latest reversal.');
      if(!refund && rows.length) {
        const key=JSON.stringify([v,rows,total]);
        if(reviewed!==key){
          reviewed=key;
          const panel=$('#review-split',ov);
          panel.innerHTML=`<div class="card mt"><b>Confirm · ${esc(contactName(contactId))}</b>
            ${rows.map(row=>`<p>${esc(DB.find(col,row.docId).number)} · ${money(row.amount)}</p>`).join('')}
            <p>Unused advance ${money(r2(total-allocated))}</p>
            <p>${parent?'No bank movement.':'Record one payment of '+money(total)+'.'}</p></div>`;
          panel.scrollIntoView({block:'nearest'});
          $('[data-act=save-form]',ov).textContent='Confirm allocation';
          return false;
        }
      }
      const id=uid();
      const source=parent || DB.add('payments',{...v,id,kind,advance:true,docId:''});
      if(refund) DB.add('payments',{...v,contactId,advanceId:source.id,kind:incoming?'refund':'vrefund',docId:source.docId});
      for(const row of rows) DB.add('payments',{...row,kind,contactId,advanceId:source.id,bank:source.bank,mode:source.mode,date:v.date});
      if(parent && !refund) Sync.run();
      toast('Saving payment activity…');
    }});
  if(refund) return;
  const inputs=()=>[...ov.querySelectorAll('[data-split]')];
  const limit=()=>parent?available:+$('[name=amount]',ov).value;
  const save=$('[data-act=save-form]',ov);
  const reset=()=>{
    reviewed='';
    $('#review-split',ov).replaceChildren();
    save.textContent='Review allocation';
  };
  function update(){
    reset();
    const used=r2(sum(inputs(),i=>+i.value));
    const rest=r2(limit()-used);
    for(const input of inputs()){
      const row=input.closest('[data-line]');
      $('input[type=checkbox]',row).checked=+input.value>0;
      const left=r2(+input.max-Number(input.value));
      const after=$('[data-after]',row);
      after.textContent=left<0?'Over by '+money(-left):'Due after '+money(left);
      after.className=left<0?'bad':'muted sm';
    }
    const summary=$('#remaining',ov);
    summary.textContent='Allocated '+money(used)+(rest<0?' · Over by '+money(-rest):' · Remaining '+money(rest));
    summary.classList.toggle('bad',rest<0);
    if(!parent && !used)save.textContent='Save advance';
  }
  function display(){
    const selected=parent?.contactId || $('[name=contactId]',ov).value;
    const docs=DB.d[col].filter(d=>d.contactId===selected && !['draft','void'].includes(d.status) && balanceOf(d)>0 &&
      (!d.currency || d.currency==='INR') && +(d.rate||1)===1)
      .sort((a,b)=>a.date.localeCompare(b.date)||String(a.number).localeCompare(String(b.number)));
    $('#splits',ov).innerHTML=docs.map(d=>`<div class="card mt" data-line>
      <div class="row wrap"><label class="row"><input type="checkbox" style="width:auto" aria-label="Select ${esc(d.number)}"><b>${esc(d.number)}</b></label>
      <span class="muted sm">${fmtDate(d.date)}</span><span class="sp"></span><b>Due ${money(balanceOf(d))}</b></div>
      <div class="row mt"><input aria-label="Amount for ${esc(d.number)}" style="min-width:0" type="number" min="0" step=".01" max="${balanceOf(d)}" data-split="${esc(d.id)}" placeholder="0.00">
      <button type="button" class="btn sm" data-max>Apply max</button></div><p class="mt" data-after></p></div>`).join('') ||
      (selected?'No open INR documents.':'Select a contact to see open documents.');
    for(const input of inputs()){
      const row=input.closest('[data-line]'),check=$('input[type=checkbox]',row);
      const fill=()=>{
        const free=r2(limit()-sum(inputs().filter(i=>i!==input),i=>+i.value));
        if(free<=0)toast('No remaining amount to allocate.','err');
        else input.value=Math.min(free,+input.max).toFixed(2);
        update();
      };
      $('[data-max]',row).onclick=fill;
      check.onchange=()=>{if(check.checked)fill();else{input.value='';update();}};
    }
    update();
  }
  $('#oldest',ov).onclick=()=>{
    let left=r2(limit());
    if(!(left>0))return toast('Enter a payment amount first.','err');
    for(const input of inputs()){
      const d=DB.find(col,input.dataset.split);
      const amount=d.date>$('[name=date]',ov).value?0:Math.min(+input.max,left);
      input.value=amount?amount.toFixed(2):'';
      left=r2(left-amount);
    }
    update();
  };
  $('#clear-split',ov).onclick=()=>{for(const i of inputs())i.value='';update();};
  if(!parent) $('[name=contactId]',ov).onchange=display;
  ov.addEventListener('input',e=>{if(e.target.type!=='checkbox')update();});
  ov.addEventListener('change',e=>{if(e.target.tagName==='SELECT')update();});
  display();
}
