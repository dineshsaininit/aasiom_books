'use strict';
/* ================= Pages B: banking, accountant, projects, reports, planning, insights, settings ================= */

/* ---------- BANKING ---------- */
function paymentAccountDrawer(existing=null, types=null, afterSave=null) {
  const all=[['bank','Bank account'],['cash','Cash'],['card','Credit card'],['wallet','Wallet / UPI']];
  const choices=types || all;
  const account=existing || {};
  const fields=[
    {k:'name',label:'Account name',ph:'e.g. Business current account',req:1},
    {k:'type',label:'Account type',type:'select',opts:choices,def:choices[0][0]},
    {k:'institution',label:'Bank name',forTypes:['bank','card','wallet']},
    {k:'holder',label:'Account holder',forTypes:['bank','card','wallet']},
    {k:'subtype',label:'Account category',type:'select',opts:['Current','Savings','Overdraft','Other'],forTypes:['bank']},
    {k:'number',label:'Last four digits',ph:'e.g. 4821',forTypes:['bank','card']},
    {k:'branch',label:'Branch',forTypes:['bank']},
    {k:'ifsc',label:'IFSC',ph:'e.g. ABCD0123456',forTypes:['bank']},
    {k:'network',label:'Card network',type:'select',blank:true,opts:['Visa','Mastercard','RuPay','Amex','Other'],forTypes:['card']},
    {k:'location',label:'Cash location or custodian',forTypes:['cash']},
    {k:'opening',label:'Opening balance',type:'money',def:0},
    {k:'openDate',label:'Balance as of',type:'date',def:today(),req:1},
    {k:'description',label:'Notes',type:'textarea',span:2,ph:'Purpose of this account'}
  ];
  const credit=account.type==='card' && account.cardLiability;
  const values={...account,opening:credit ? -(account.opening || 0) : account.opening ?? 0};
  const ov=formDrawer({title:existing?'Edit payment account':'Add payment account',fields,values,
    extra:'<p class="sm muted mt" id="account-help"></p><p class="bad sm" role="alert" id="account-error"></p>',
    saveLabel:existing?'Save changes':'Create account',onSave:v=>{
      const fail=msg=>{ $('#account-error',ov).textContent=msg; toast(msg,'err'); return false; };
      for(const f of fields) {
        if(f.forTypes && !f.forTypes.includes(v.type)) delete v[f.k];
        else if(typeof v[f.k]==='string') v[f.k]=v[f.k].trim();
      }
      if (!v.name || DB.d.banks.some(b=>b.id!==account.id && b.name.trim().toLowerCase()===v.name.toLowerCase()))
        return fail('Use a unique account name.');
      if (v.number && !/^[0-9]{4}$/.test(v.number)) return fail('Enter only the last four digits.');
      if (v.ifsc) {
        v.ifsc=v.ifsc.toUpperCase();
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc)) return fail('Check the 11-character IFSC.');
      }
      if(fields.some(f=>f.type!=='money' && /(?:[0-9][ -]?){13,19}/.test(v[f.k]||''))) return fail('Remove full account or card numbers.');
      v.opening=Number(v.opening||0);
      if(!Number.isSafeInteger(Math.round(v.opening*100)) || Math.abs(v.opening*100-Math.round(v.opening*100))>.000001)
        return fail('Use an opening amount with up to two decimals.');
      if (v.type==='cash' && v.opening<0) return fail('Opening cash cannot be negative.');
      v.cardLiability=existing ? !!account.cardLiability : v.type==='card';
      if(v.cardLiability) v.opening=-v.opening;
      if(v.opening && isLocked(v.openDate) && !existing) return fail('Choose an open date for this balance.');
      const saved=existing?DB.update('banks',account.id,v):DB.add('banks',v);
      afterSave?.(saved.id);
      Sync.run().then(()=>toast(Sync.status==='saved'?'Account saved':'Account not synced. Check the sync message.',Sync.status==='saved'?'good':'err'));
    }});
  const input=k=>$('[name='+k+']',ov);
  input('type').disabled=!!existing;
  if(existing && account.opening && DB.ws.companyId) input('opening').disabled=input('openDate').disabled=true;
  input('number').inputMode='numeric';
  input('ifsc').style.textTransform='uppercase';
  const update=()=>{
    const type=input('type').value;
    for(const f of fields) if(f.forTypes) input(f.k).closest('label').style.display=f.forTypes.includes(type)?'':'none';
    const rename=(key,text)=>input(key).closest('label').querySelector('span').textContent=text;
    rename('institution',type==='card'?'Card issuer':type==='wallet'?'Wallet provider':'Bank name');
    rename('opening',(type==='card' && (!existing || credit)?'Amount owed':'Opening balance')+' ('+DB.ws.currency+')');
    $('#account-help',ov).textContent='Bookkeeping only. This does not connect to your bank. '+(type==='cash'?'':'Never enter full account numbers, card numbers, PINs or CVV.');
  };
  input('type').onchange=update;
  update();
  return ov;
}
const bankIcon = { bank: 'bank', cash: 'coin', card: 'wallet', wallet: 'zap' };
Pages.banking = (id) => {
  const banks = DB.d.banks, sel = id && DB.find('banks', id), L = DB.ledger().filter(e => sel ? e.acc === 'bank:' + sel.id : e.acc.startsWith('bank:'));
  const sorted = [...L].sort((a, b) => a.date.localeCompare(b.date)); let run = 0; const rows = sorted.map(e => ({ ...e, bal: run += e.dr - e.cr })).reverse().slice(0, 150);
  const tx = DB.d.txns.filter(t => !sel || t.bank === sel.id || t.toBank === sel.id).sort((a, b) => b.date.localeCompare(a.date));
  return `${pageH('Banking', 'All your accounts, cash and cards in one place', `<button class="btn" data-act="new-transfer">${ic('repeat')} Transfer</button><button class="btn" data-act="new-txn">${ic('plus')} Add transaction</button><button class="btn primary" data-act="new-bank">${ic('bank')} New account</button>`)}
  <div class="grid g3 stagger">${banks.map(b => { const bal = bankBalance(b.id); const hist = lastMonths(6).map(k => bankBalance(b.id, k + '-31')); return `<div class="card hov ws-card ${sel && sel.id === b.id ? 'cur' : ''}" data-act="go" data-to="banking/${b.id}"><div class="row"><span class="ico good" style="width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">${ic(bankIcon[b.type] || 'bank', 20)}</span><div><b>${esc(b.name)}</b><div class="sm muted" style="text-transform:capitalize">${b.type}${b.number ? ' •••• ' + esc(b.number) : ''}</div></div><div class="sp"></div><button class="btn xs ghost" data-act="edit-bank" data-id="${b.id}">${ic('edit', 14)}</button></div><div class="row mt" style="align-items:flex-end;flex-wrap:wrap"><div><div class="muted sm">Book balance</div><div class="b num" style="white-space:nowrap;font-size:clamp(17px,2vw,24px);letter-spacing:-.5px"><span data-count="${bal}" data-fmt="money">${money(bal)}</span></div></div><div class="sp"></div>${spark(hist, bal >= 0 ? 'var(--c3)' : 'var(--c5)')}</div>${b.type==='cash' && bal<0 ? '<div class="bad mt" role="alert"><b>Negative cash balance</b><br>Check missing receipts and payments recorded as cash.</div>' : ''}${b.recon ? `<div class="sm muted mt">Balance checked ${fmtDate(b.recon.date)} · ${bankBalance(b.id, b.recon.date) === b.recon.balance ? '<span class="good">matched</span>' : '<span class="warn">differs</span>'}</div>` : ''}</div>`; }).join('')}</div>
  <div class="grid g21 mt"><div class="card page-in"><h3 class="wrap">${ic('list')} ${sel ? esc(sel.name) + ' — statement' : 'Latest activity (all accounts)'} <span class="sp"></span>${sel ? `<button class="btn xs" data-act="print-bank" data-id="${esc(sel.id)}">Print / PDF</button><button class="btn xs primary" data-act="statement" data-id="${sel.id}">Import statement</button><button class="btn xs" data-act="bank-history" data-id="${sel.id}">History</button><button class="btn xs" data-act="reconcile" data-id="${sel.id}">${ic('check', 14)} Reconcile</button><button class="btn xs" data-act="go" data-to="banking">Show all</button>` : ''}</h3>${table([{ h: 'Date', f: e => fmtDate(e.date) }, { h: 'Description', f: e => `<b>${esc(e.memo)}</b><div class="sm muted">${esc(e.ref)}${sel ? '' : ' · ' + esc(accName(e.acc))}</div>` }, { h: 'In', r: 1, f: e => e.dr ? `<span class="good">${money(e.dr)}</span>` : '' }, { h: 'Out', r: 1, f: e => e.cr ? `<span class="bad">${money(e.cr)}</span>` : '' }, ...(sel ? [{ h: 'Balance', r: 1, f: e => money(e.bal) }] : [])], rows, { empty: 'No transactions yet', icon: 'bank' })}</div>
  <div class="card page-in"><h3>${ic('edit')} Manual entries</h3>${tx.length ? `<div class="list">${tx.slice(0, 12).map(t => `<div><div><div class="t">${esc(t.desc || t.type)}</div><div class="s">${fmtDate(t.date)} · ${t.type}${t.type === 'transfer' ? ' → ' + esc((DB.find('banks', t.toBank) || {}).name) : ''}</div></div><div class="sp"></div><b class="num ${t.type === 'deposit' ? 'good' : t.type === 'withdrawal' ? 'bad' : ''}">${money(t.amount)}</b><button class="btn xs ghost danger" data-act="del" data-c="txns" data-id="${t.id}">${ic('x', 14)}</button></div>`).join('')}</div>` : '<p class="muted">Deposits, withdrawals and transfers you add by hand appear here. Invoice payments and expenses post automatically.</p>'}</div></div>`;
};
Act['new-bank'] = () => paymentAccountDrawer();
Act['edit-bank'] = el => paymentAccountDrawer(DB.find('banks',el.dataset.id));
const txnFields = type => [{ k: 'type', label: 'Type', type: 'select', opts: [['deposit', 'Deposit / Money in'], ['withdrawal', 'Withdrawal / Money out']], def: type }, { k: 'date', label: 'Date', type: 'date', def: today() }, { k: 'bank', label: 'Account', type: 'select', opts: bankOpts }, { k: 'amount', label: 'Amount', type: 'money', req: 1 }, { k: 'account', label: 'Category / ledger account', type: 'select', opts: () => DB.accounts().filter(a => !a.code.startsWith('bank:') && !['1100', '2000'].includes(a.code)).map(a => [a.code, `${a.code} · ${a.name}`]), def: '4900', span: 2 }, { k: 'desc', label: 'Description', span: 2 }];
Act['new-txn'] = () => formDrawer({ title: 'Add bank transaction', fields: txnFields('deposit'), onSave: v => { DB.add('txns', v); toast('Transaction added'); } });
Act['new-transfer'] = () => formDrawer({ title: 'Transfer between accounts', fields: [{ k: 'date', label: 'Date', type: 'date', def: today() }, { k: 'amount', label: 'Amount', type: 'money', req: 1 }, { k: 'bank', label: 'From', type: 'select', opts: bankOpts }, { k: 'toBank', label: 'To', type: 'select', opts: bankOpts }, { k: 'desc', label: 'Note', span: 2 }], onSave: v => { if (v.bank === v.toBank) return toast('Choose two different accounts', 'err') && false; DB.add('txns', { ...v, type: 'transfer' }); toast('Transfer recorded'); } });
Act.reconcile = el => {
  const b = DB.find('banks', el.dataset.id);
  formDrawer({ title: `Check balance · ${esc(b.name)}`, fields: [{ k: 'date', label: 'Statement date', type: 'date', def: today() }, { k: 'balance', label: 'Statement ending balance', type: 'money', req: 1, def: bankBalance(b.id) }], saveLabel: 'Check & save', onSave: v => {
    const book = bankBalance(b.id, v.date), diff = r2(v.balance - book); DB.update('banks', b.id, { recon: { date: v.date, balance: v.balance } });
    if (Math.abs(diff) < .01) { toast('Ending balances agree. Import a statement to check individual entries.'); confetti(); } else toast(`Difference of ${money(diff)} — check missing entries`, 'err');
  } });
};

/* ---------- CHART OF ACCOUNTS + JOURNALS ---------- */
Pages.accounts = () => {
  const bal = Object.fromEntries(trial().map(t => [t.code, t])), groups = ['asset', 'liability', 'equity', 'income', 'expense'];
  return `${pageH('Chart of Accounts', 'Every ledger account behind your books', `<button class="btn primary" data-act="new-acc">${ic('plus')} New account</button>`)}<div class="stagger">${groups.map(g => { const list = DB.accounts().filter(a => a.type === g); return `<div class="card" style="margin-bottom:18px"><h3 style="text-transform:capitalize">${g}${g === 'income' || g === 'liability' || g === 'equity' ? '' : ' / ' + (g === 'asset' ? 'holdings' : 'costs')} <span class="sp"></span><span class="badge info">${list.length}</span></h3>${table([{ h: 'Code', f: a => `<span class="muted">${esc(a.code.replace('bank:', 'bank'))}</span>` }, { h: 'Account', f: a => `<b>${esc(a.name)}</b> ${a.custom ? badge('info', 'custom') : ''}` }, { h: 'Group', f: a => esc(a.group || '') }, { h: 'Balance', r: 1, f: a => { const t = bal[a.code]; if (!t) return '<span class="muted">—</span>'; return money(g === 'asset' || g === 'expense' ? t.dr - t.cr : t.cr - t.dr); } }, { h: '', f: a => a.custom ? `<div class="row" style="justify-content:flex-end"><button class="btn xs ghost danger" data-act="del-acc" data-id="${a.id}">${ic('trash', 14)}</button></div>` : '' }], list)}</div>`; }).join('')}</div>`;
};
Act['new-acc'] = () => formDrawer({ title: 'New ledger account', fields: [{ k: 'name', label: 'Account name', req: 1, span: 2 }, { k: 'type', label: 'Type', type: 'select', opts: ['expense', 'income', 'asset', 'liability', 'equity'], def: 'expense' }, { k: 'code', label: 'Code', req: 1, def: String(7000 + DB.d.coa.length * 10) }, { k: 'group', label: 'Group', def: 'Custom' }], onSave: v => { if (DB.accounts().some(a => a.code === String(v.code))) return toast('Code already used', 'err') && false; DB.add('coa', { ...v, code: String(v.code) }); toast('Account added'); } });
Act['del-acc'] = async el => { const a = DB.find('coa', el.dataset.id); if (DB.ledger().some(e => e.acc === a.code) || DB.d.expenses.some(e => e.category === a.code)) return toast('Account is in use', 'err'); if (await confirmDlg('Delete this account?')) DB.remove('coa', a.id); };

let JE = null;
Lists.journals = () => ({
  title: 'Manual Journals', sub: 'Double-entry adjustments for your accountant', icon: 'book', add: 'new-journal', addLabel: 'New journal', rows: () => [...DB.d.journals].sort((a, b) => b.date.localeCompare(a.date)), search: j => [j.number, j.memo].join(' '), empty: 'No manual journals',
  cols: [{ h: 'Date', v: j => j.date, f: j => fmtDate(j.date) }, { h: 'No.', v: j => j.number, f: j => `<b>${j.number}</b>` }, { h: 'Memo', v: j => j.memo, f: j => esc(j.memo) }, { h: 'Lines', f: j => j.lines.map(l => esc(accName(l.acc))).slice(0, 3).join(', ') }, { h: 'Amount', r: 1, v: j => sum(j.lines, l => l.debit), f: j => `<b>${money(sum(j.lines, l => l.debit))}</b>` }, { h: '', f: j => rowBtns('edit-journal', 'journals', j.id) }],
});
Pages.journals = () => listPage('journals');
const jeAccOpts = () => DB.accounts().map(a => [a.code, `${a.code.replace('bank:', '🏦 ')} · ${a.name}`]);
function jeLines() { const dr = sum(JE.lines, l => l.debit), cr = sum(JE.lines, l => l.credit); return `<table class="lines"><thead><tr><th>Account</th><th style="width:120px">Debit</th><th style="width:120px">Credit</th><th style="width:34px"></th></tr></thead><tbody>${JE.lines.map((l, i) => `<tr><td><select data-j="${i}:acc">${opts(jeAccOpts, l.acc)}</select></td><td><input type="number" step="any" data-j="${i}:debit" value="${l.debit || ''}"></td><td><input type="number" step="any" data-j="${i}:credit" value="${l.credit || ''}"></td><td><button class="btn xs ghost danger" data-act="je-del" data-i="${i}">${ic('x', 14)}</button></td></tr>`).join('')}</tbody></table><div class="row mt"><button class="btn sm" data-act="je-add">${ic('plus', 14)} Add line</button><div class="sp"></div><b class="num">Dr ${money(dr)} · Cr ${money(cr)}</b> ${Math.abs(dr - cr) < .005 && dr ? badge('good', 'balanced') : badge('bad', 'diff ' + money(dr - cr))}</div>`; }
function openJournal(j) {
  JE = j ? JSON.parse(JSON.stringify(j)) : { date: today(), memo: '', number: DB.peekNo('journal'), lines: [{ acc: '6990', debit: '', credit: '' }, { acc: (DB.d.banks[0] ? 'bank:' + DB.d.banks[0].id : '1100'), debit: '', credit: '' }] };
  const ov = drawer(j ? 'Edit journal' : 'New manual journal', `<div class="form-g"><label class="fld"><span>Date</span><input type="date" data-j="date" value="${JE.date}"></label><label class="fld"><span>Journal #</span><input data-j="number" value="${esc(JE.number)}"></label><label class="fld s2"><span>Memo</span><input data-j="memo" value="${esc(JE.memo)}"></label></div><h3 style="margin:20px 0 6px">Lines</h3><div id="je-lines">${jeLines()}</div>`, { wide: 1, foot: `<button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="je-save">Post journal</button>` });
  ov._onclose = () => JE = null;
}
function onJournalInput(el) {
  if (!JE || !el.dataset.j) return false; const [a, b] = el.dataset.j.split(':');
  if (b === undefined) JE[a] = el.value; else { const l = JE.lines[+a]; l[b] = (b === 'acc') ? el.value : (+el.value || 0); if (b !== 'acc') { $('#je-lines').innerHTML = jeLines(); const n = $(`[data-j="${a}:${b}"]`); if (n) { n.focus(); n.setSelectionRange(99, 99); } } } return true;
}
Act['new-journal'] = () => openJournal(); Act['edit-journal'] = el => openJournal(DB.find('journals', el.dataset.id));
Act['je-add'] = () => { JE.lines.push({ acc: '6990', debit: '', credit: '' }); $('#je-lines').innerHTML = jeLines(); };
Act['je-del'] = el => { JE.lines.splice(+el.dataset.i, 1); $('#je-lines').innerHTML = jeLines(); };
Act['je-save'] = () => {
  const lines = JE.lines.filter(l => +l.debit || +l.credit), dr = sum(lines, l => l.debit), cr = sum(lines, l => l.credit);
  if (lines.length < 2 || Math.abs(dr - cr) > .005) return toast('Journal must balance (debits = credits)', 'err');
  const rec = { date: JE.date, memo: JE.memo || 'Manual journal', number: JE.number, lines: lines.map(l => ({ acc: l.acc, debit: +l.debit || 0, credit: +l.credit || 0 })) };
  if (JE.id) DB.update('journals', JE.id, rec); else { if (rec.number === DB.peekNo('journal')) DB.bumpNo('journal'); DB.add('journals', rec); }
  Overlay.close(); toast('Journal posted');
};

/* ---------- PROJECTS ---------- */
function projStats(p) {
  const live = x => x.status !== 'draft' && x.status !== 'void', inv = DB.d.invoices.filter(i => i.projectId === p.id && live(i)), bl = DB.d.bills.filter(b => b.projectId === p.id && live(b)), ex = DB.d.expenses.filter(e => e.projectId === p.id), te = DB.d.time.filter(t => t.projectId === p.id);
  const revenue = sum(inv, i => docTotals(i).sub * (i.rate || 1)), cost = sum(ex, e => e.amount) + sum(bl, b => docTotals(b).sub * (b.rate || 1)), hours = sum(te, t => t.hours), unb = te.filter(t => t.billable && !t.invoiceId);
  const used = cost + (p.billing === 'hourly' ? hours * (p.rate || 0) : 0);
  return { inv, bl, ex, te, revenue, cost, hours, unbHours: sum(unb, t => t.hours), unbilled: sum(unb, t => t.hours) * (p.rate || 0), profit: revenue - cost, budgetPct: p.budget ? used / p.budget * 100 : 0, unbEntries: unb };
}
const projFields = [{ k: 'name', label: 'Project name', req: 1, span: 2 }, { k: 'customerId', label: 'Customer', type: 'select', opts: contactOpts('customer'), blank: 1 }, { k: 'status', label: 'Status', type: 'select', opts: [['active', 'Active'], ['onhold', 'On hold'], ['completed', 'Completed']], def: 'active' }, { k: 'billing', label: 'Billing method', type: 'select', opts: [['hourly', 'Hourly rate'], ['fixed', 'Fixed price'], ['none', 'Non-billable / internal']], def: 'hourly' }, { k: 'rate', label: 'Hourly rate', type: 'money', def: 0 }, { k: 'budget', label: 'Budget', type: 'money', def: 0 }, { k: 'start', label: 'Start date', type: 'date', def: today() }, { k: 'end', label: 'Deadline', type: 'date' }, { k: 'desc', label: 'Description', type: 'textarea', span: 2 }];
Pages.projects = (id) => id ? projectDetail(id) : `${pageH('Projects', 'Track time, costs and profit per project', `<button class="btn" data-act="go" data-to="timesheet">${ic('clock')} Timesheet</button><button class="btn primary" data-act="new-project">${ic('plus')} New project</button>`)}
  ${DB.d.projects.length ? `<div class="grid g3 stagger">${DB.d.projects.map(p => { const s = projStats(p); return `<div class="card hov" style="cursor:pointer" data-act="go" data-to="projects/${p.id}"><div class="row"><b style="font-size:16px">${esc(p.name)}</b><div class="sp"></div>${badge(p.status)}</div><div class="muted sm">${esc(contactName(p.customerId))} · ${p.billing === 'hourly' ? money(p.rate) + '/hr' : p.billing === 'fixed' ? 'Fixed price' : 'Internal'}</div><div class="grid g3 mt" style="gap:8px"><div><div class="sm muted">Revenue</div><b class="num">${compact(s.revenue)}</b></div><div><div class="sm muted">Cost</div><b class="num">${compact(s.cost)}</b></div><div><div class="sm muted">Profit</div><b class="num ${s.profit >= 0 ? 'good' : 'bad'}">${compact(s.profit)}</b></div></div>${p.budget ? `<div class="row sm mt"><span class="muted">Budget used</span><span class="sp"></span><b>${pct(s.budgetPct, 0)}</b></div><div class="progress ${s.budgetPct > 90 ? 'bad' : ''}" style="margin-top:6px"><i style="width:${Math.min(100, s.budgetPct)}%"></i></div>` : ''}<div class="row sm mt muted">${ic('clock', 14)} ${s.hours.toFixed(1)}h logged${s.unbilled ? ` · <span class="warn">${money(s.unbilled)} unbilled</span>` : ''}</div></div>`; }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">${ic('briefcase', 34)}</div><h3>No projects yet</h3><p>Create a project to track hours, expenses and profitability.</p></div></div>`}`;
Act['new-project'] = () => formDrawer({ title: 'New project', fields: projFields, onSave: v => { const p = DB.add('projects', v); toast('Project created'); go('projects/' + p.id); } });
Act['edit-project'] = el => { const p = DB.find('projects', el.dataset.id); formDrawer({ title: 'Edit project', fields: projFields, values: p, onSave: v => { DB.update('projects', p.id, v); toast('Saved'); } }); };
Act['del-project'] = async el => { if (await confirmDlg('Delete this project? Linked documents keep their data.')) { DB.remove('projects', el.dataset.id); go('projects'); } };
function projectDetail(id) {
  const p = DB.find('projects', id); if (!p) return pageH('Not found', '');
  const s = projStats(p), running = DB.ws.timer && DB.ws.timer.projectId === id;
  return `${pageH(esc(p.name) + ' ' + badge(p.status), `${esc(contactName(p.customerId))} · ${fmtDate(p.start)}${p.end ? ' → ' + fmtDate(p.end) : ''}`, `<button class="btn" data-act="go" data-to="projects">← Back</button>${running ? `<button class="btn danger" data-act="timer-stop">${ic('stop')} Stop timer</button>` : `<button class="btn" data-act="timer-start" data-id="${id}">${ic('play')} Start timer</button>`}<button class="btn" data-act="log-time" data-id="${id}">${ic('clock')} Log time</button>${s.unbEntries.length && p.customerId ? `<button class="btn primary" data-act="invoice-time" data-id="${id}">${ic('receipt')} Invoice ${s.unbHours.toFixed(1)}h</button>` : ''}<button class="btn" data-act="edit-project" data-id="${id}">${ic('edit')}</button><button class="btn danger" data-act="del-project" data-id="${id}">${ic('trash')}</button>`)}
  <div class="grid g4 stagger">${kpi('Revenue (invoiced)', s.revenue, { icon: 'inn', color: 'var(--c3)' })}${kpi('Costs', s.cost, { icon: 'out', color: 'var(--c5)', sub: 'expenses + bills' })}${kpi('Profit', s.profit, { icon: 'up', color: s.profit >= 0 ? 'var(--c1)' : 'var(--c5)', sub: s.revenue ? pct(s.profit / s.revenue * 100, 0) + ' margin' : '' })}${kpi('Hours', s.hours.toFixed(1), { icon: 'clock', color: 'var(--c2)', fmt: 'text', sub: s.unbilled ? `${money(s.unbilled)} unbilled` : 'all billed' })}</div>
  ${p.budget ? `<div class="card mt page-in"><div class="row"><b>Budget</b><div class="sp"></div><span class="num">${money(p.budget)} · ${pct(s.budgetPct, 0)} used</span></div><div class="progress ${s.budgetPct > 90 ? 'bad' : ''}" style="margin-top:10px"><i style="width:${Math.min(100, s.budgetPct)}%"></i></div></div>` : ''}
  <div class="grid g2 mt"><div class="card page-in"><h3>${ic('clock')} Time entries</h3>${table([{ h: 'Date', f: t => fmtDate(t.date) }, { h: 'Note', f: t => esc(t.note || '—') }, { h: 'Hours', r: 1, f: t => t.hours.toFixed(2) }, { h: 'Status', f: t => t.invoiceId ? badge('paid', 'invoiced') : t.billable ? badge('warn', 'unbilled') : badge('draft', 'non-billable') }, { h: '', f: t => `<button class="btn xs ghost danger" data-act="del" data-c="time" data-id="${t.id}">${ic('trash', 14)}</button>` }], [...s.te].sort((a, b) => b.date.localeCompare(a.date)), { empty: 'No time logged', icon: 'clock' })}</div>
  <div class="card page-in"><h3>${ic('wallet')} Costs & invoices</h3>${table([{ h: 'Date', f: x => fmtDate(x.date) }, { h: 'Item', f: x => x.number ? `<a href="#/${x.lines && x.number.startsWith(DB.S.prefix.bill) ? 'bills' : 'invoices'}/${x.id}">${x.number}</a>` : esc(accName(x.category) + (x.note ? ' · ' + x.note : '')) }, { h: 'Type', f: x => x.number ? (x.number.startsWith(DB.S.prefix.bill) ? badge('warn', 'bill') : badge('good', 'invoice')) : badge('bad', 'expense') }, { h: 'Amount', r: 1, f: x => money(x.number ? docTotals(x).total : expTotal(x), x.currency) }], [...s.inv, ...s.bl, ...s.ex].sort((a, b) => b.date.localeCompare(a.date)), { empty: 'Link invoices, bills or expenses to this project', icon: 'receipt' })}</div></div>`;
}
const timeFields = [{ k: 'projectId', label: 'Project', type: 'select', opts: projectOpts }, { k: 'date', label: 'Date', type: 'date', def: today() }, { k: 'hours', label: 'Hours', type: 'number', step: '0.25', req: 1 }, { k: 'billable', label: 'Billable', type: 'check', def: true }, { k: 'note', label: 'What did you work on?', span: 2 }];
Act['log-time'] = el => formDrawer({ title: 'Log time', fields: timeFields, values: { projectId: el && el.dataset.id, billable: true }, onSave: v => { DB.add('time', v); toast('Time logged'); } });
Act['timer-start'] = el => { if (DB.ws.timer) return toast('A timer is already running', 'err'); DB.ws.timer = { projectId: el.dataset.id, start: Date.now() }; DB.changed(); toast('Timer started'); };
Act['timer-stop'] = () => { const t = DB.ws.timer; if (!t) return; const hrs = Math.max(.01, r2((Date.now() - t.start) / 36e5)), p = DB.find('projects', t.projectId); DB.ws.timer = null; DB.add('time', { projectId: t.projectId, date: today(), hours: hrs, billable: !p || p.billing !== 'none', note: 'Timer' }); toast(`Logged ${hrs.toFixed(2)}h`); };
Act['invoice-time'] = el => {
  const p = DB.find('projects', el.dataset.id), s = projStats(p), inv = { number: DB.peekNo('invoice'), contactId: p.customerId, date: today(), due: addDays(today(), 15), projectId: p.id, status: 'draft', rate: 1, currency: DB.ws.currency, discount: 0, discType: '%', adj: 0, notes: DB.S.notes, terms: DB.S.terms, lines: s.unbEntries.map(t => ({ itemId: '', name: `${fmtDate(t.date)} — ${t.note || p.name}`, qty: t.hours, rate: p.rate || 0, disc: 0, tax: 0 })) };
  DB.bumpNo('invoice'); const o = DB.add('invoices', inv); s.unbEntries.forEach(t => t.invoiceId = o.id); DB.changed(); toast('Draft invoice created from time'); go('invoices/' + o.id + '/edit');
};
Lists.timesheet = () => ({
  title: 'Timesheet', sub: 'All logged hours across projects', icon: 'clock', add: 'log-time', addLabel: 'Log time', rows: () => [...DB.d.time].sort((a, b) => b.date.localeCompare(a.date)), search: t => [t.note, (DB.find('projects', t.projectId) || {}).name].join(' '), empty: 'No time logged yet',
  tabs: [['all', 'All'], ['unb', 'Unbilled', t => t.billable && !t.invoiceId], ['inv', 'Invoiced', t => t.invoiceId]],
  cols: [{ h: 'Date', sort: 'Date', v: t => t.date, f: t => fmtDate(t.date) }, { h: 'Project', v: t => (DB.find('projects', t.projectId) || {}).name, f: t => `<b>${esc((DB.find('projects', t.projectId) || {}).name || '—')}</b>` }, { h: 'Note', v: t => t.note, f: t => esc(t.note || '') }, { h: 'Hours', r: 1, sort: 'Hours', v: t => t.hours, f: t => t.hours.toFixed(2) }, { h: 'Value', r: 1, v: t => t.hours * ((DB.find('projects', t.projectId) || {}).rate || 0), f: t => money(t.hours * ((DB.find('projects', t.projectId) || {}).rate || 0)) }, { h: 'Status', f: t => t.invoiceId ? badge('paid', 'invoiced') : t.billable ? badge('warn', 'unbilled') : badge('draft', 'internal') }, { h: '', f: t => `<button class="btn xs ghost danger" data-act="del" data-c="time" data-id="${t.id}">${ic('trash', 14)}</button>` }],
  foot: rows => `<tr><td colspan="3">Total</td><td class="r num">${sum(rows, t => t.hours).toFixed(2)}h</td><td colspan="3"></td></tr>`,
});
Pages.timesheet = () => listPage('timesheet');

/* ---------- REPORTS ---------- */
const RP = { from: null, to: today(), preset: 'fy' };
const fyStart = () => { const m = DB.S.fyStart || 4, t = new Date(); let y = t.getFullYear(); if (t.getMonth() + 1 < m) y--; return `${y}-${pad(m)}-01`; };
function presetRange(p) {
  const t = new Date(), y = t.getFullYear(), mo = t.getMonth();
  return { month: [ymd(new Date(y, mo, 1)), ymd(new Date(y, mo + 1, 0))], lastmonth: [ymd(new Date(y, mo - 1, 1)), ymd(new Date(y, mo, 0))], quarter: [ymd(new Date(y, Math.floor(mo / 3) * 3, 1)), ymd(new Date(y, Math.floor(mo / 3) * 3 + 3, 0))], fy: [fyStart(), today()], lastfy: [addMonths(fyStart(), -12), addDays(fyStart(), -1)], '12m': [addMonths(today(), -12), today()], all: ['2000-01-01', today()] }[p];
}
const R = {
  tbl(head, rows, left = [0]) { return { head, rows, left }; },
};
const pctOf = (a, b) => b ? pct(a / b * 100, 1) : '—';
const RPT = {
  methods: { title:'Payments by method', icon:'wallet', desc:'Receipts, payments, refunds and expenses by account', run(f,t) {
    const groups = new Map();
    function add(r,amount,incoming) {
      if (r.date < f || r.date > t) return;
      const mode=r.mode || 'Unspecified', key=JSON.stringify([mode,r.bank]);
      if (!groups.has(key)) groups.set(key,{mode,account:DB.find('banks',r.bank)?.name || 'Unknown account',count:0,received:0,paid:0});
      const g=groups.get(key);
      g.count++;
      g[incoming?'received':'paid']+=Math.round(amount*100);
    }
    for (const e of DB.d.expenses) add(e,expTotal(e),false);
    for (const p of DB.d.payments) {
      if (p.advanceId && ['in','out'].includes(p.kind)) continue;
      const rate=payDoc(p)?.rate || 1;
      add(p,p.amount * (['refund','vrefund'].includes(p.kind) ? rate : +p.rate || rate),['in','vrefund'].includes(p.kind));
    }
    const rows=[...groups.values()].sort((a,b)=>a.mode.localeCompare(b.mode)).map(g=>({
      c:[g.mode,g.account,String(g.count),g.received/100,g.paid/100,(g.received-g.paid)/100]
    }));
    rows.push({tot:1,c:['Total','',String(sum(rows,r=>+r.c[2])),...[3,4,5].map(k=>r2(sum(rows,r=>r.c[k])))]});
    return R.tbl(['Method','Account','Entries','Received','Paid','Net'],rows,[0,1,2]);
  }},
  pl: { title: 'Profit & Loss', icon: 'chart', desc: 'Income, costs and net profit for a period', run(f, t, saved) { const p = saved || profitLoss(f, t), I = p.income; const rows = [{ sec: 'Income' }, ...p.inc.map(x => ({ ind: 1, c: [x.name, x.amt, pctOf(x.amt, I)] })), { tot: 1, c: ['Total income', p.income, '100%'] }, { sec: 'Cost of goods sold' }, ...p.cogs.map(x => ({ ind: 1, c: [x.name, x.amt, pctOf(x.amt, I)] })), { tot: 1, c: ['Gross profit', p.gross, pctOf(p.gross, I)] }, { sec: 'Operating expenses' }, ...p.exp.filter(x => x.amt).map(x => ({ ind: 1, c: [x.name, x.amt, pctOf(x.amt, I)] })), { tot: 1, c: ['Total expenses', p.expense, pctOf(p.expense, I)] }, { tot: 1, c: ['NET PROFIT', p.net, pctOf(p.net, I)] }]; return R.tbl(['Account', 'Amount', '% of income'], rows); } },
  bs: { title: 'Balance Sheet', icon: 'bank', desc: 'Assets, liabilities and equity as of a date', run(f, t, saved) { const b = saved || balanceSheet(t); const rows = [{ sec: 'Assets' }, ...b.A.map(x => ({ ind: 1, c: [x.name, x.amt] })), { tot: 1, c: ['Total assets', b.assets] }, { sec: 'Liabilities' }, ...b.Li.map(x => ({ ind: 1, c: [x.name, x.amt] })), { tot: 1, c: ['Total liabilities', b.liab] }, { sec: 'Equity' }, ...b.Eq.map(x => ({ ind: 1, c: [x.name, x.amt] })), { ind: 1, c: ['Retained earnings (current)', b.earn] }, { tot: 1, c: ['Total equity', b.equity] }, { tot: 1, c: ['Liabilities + Equity', b.liab + b.equity] }]; return R.tbl([`As of ${fmtDate(t)}`, 'Amount'], rows); } },
  cf: { title: 'Cash Flow', icon: 'wallet', desc: 'Where cash came from and where it went', run(f, t) {
    const L = DB.ledger().filter(e => e.acc.startsWith('bank:')), open = sum(L.filter(e => e.date < f), e => e.dr - e.cr), tags = {};
    for (const e of L) if (e.date >= f && e.date <= t) { const k = e.tag || 'Other'; if (k === 'Transfers') continue; tags[k] = (tags[k] || 0) + e.dr - e.cr; }
    const inn = Object.entries(tags).filter(([, v]) => v > 0), out = Object.entries(tags).filter(([, v]) => v < 0), ti = sum(inn, x => x[1]), to = sum(out, x => x[1]);
    return R.tbl(['Activity', 'Amount'], [{ sec: 'Opening' }, { ind: 1, c: ['Cash at start of period', open] }, { sec: 'Cash inflows' }, ...inn.map(([k, v]) => ({ ind: 1, c: [k, v] })), { tot: 1, c: ['Total inflows', ti] }, { sec: 'Cash outflows' }, ...out.map(([k, v]) => ({ ind: 1, c: [k, v] })), { tot: 1, c: ['Total outflows', to] }, { tot: 1, c: ['Net change in cash', ti + to] }, { tot: 1, c: ['Cash at end of period', open + ti + to] }]); } },
  tb: { title: 'Trial Balance', icon: 'list', desc: 'Debit and credit totals per account', run(f, t, saved) { const x = saved || trial(f, t), rows = x.map(a => ({ c: [`${a.code.replace('bank:', '')} · ${a.name}`, a.dr, a.cr] })); rows.push({ tot: 1, c: ['Total', sum(x, a => a.dr), sum(x, a => a.cr)] }); return R.tbl(['Account', 'Debit', 'Credit'], rows); } },
  gl: { title: 'General Ledger', icon: 'book', desc: 'Every posting, account by account', run(f, t, saved) { const L = saved || DB.ledger().filter(e => e.date >= f && e.date <= t).sort((a, b) => a.acc.localeCompare(b.acc) || a.date.localeCompare(b.date)), rows = []; let cur = ''; for (const e of L) { if (e.acc !== cur) { cur = e.acc; rows.push({ sec: e.name || accName(cur) }); } rows.push({ c: [fmtDate(e.date), e.ref, e.memo, e.dr, e.cr] }); } return R.tbl(['Date', 'Ref', 'Memo', 'Debit', 'Credit'], rows, [0, 1, 2]); } },
  arag: { title: 'Receivables Aging', icon: 'inn', desc: 'Who owes you and for how long', run(f, t) { return agingRpt('invoice', t); } },
  apag: { title: 'Payables Aging', icon: 'out', desc: 'What you owe vendors, by age', run(f, t) { return agingRpt('bill', t); } },
  sbc: { title: 'Sales by Customer', icon: 'users', desc: 'Gross billed including tax, with settlements and credits through the cutoff', run(f, t) { const m = {}; for (const i of DB.d.invoices) if (i.status !== 'draft' && i.status !== 'void' && i.date >= f && i.date <= t) { const x = m[i.contactId] = m[i.contactId] || [0, 0, 0]; x[0]++; x[1] += docTotals(i).total * (i.rate || 1); x[2] += paidAsOf(i.id, t) * (i.rate || 1); } const rows = Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).map(([id, x]) => ({ c: [contactName(id), String(x[0]), x[1], x[2], x[1] - x[2]] })); rows.push({ tot: 1, c: ['Total', String(sum(rows, r => +r.c[1])), sum(rows, r => r.c[2]), sum(rows, r => r.c[3]), sum(rows, r => r.c[4])] }); return R.tbl(['Customer', 'Invoices', 'Gross billed', 'Settled', 'Outstanding'], rows); } },
  sbi: { title: 'Sales by Item', icon: 'box', desc: 'Excludes tax and applies invoice discounts and credit notes', run(f, t) { const m = Object.create(null);
    for (const [docs,sign] of [[DB.d.invoices,1],[DB.d.creditnotes,-1]]) for (const i of docs) {
      if (i.isOpening || ['draft','void'].includes(i.status) || i.date<f || i.date>t) continue;
      const totals=docTotals(i), factor=totals.sub ? 1-totals.discount/totals.sub : 1;
      const amounts=allocPaise(i.lines.map(l=>lineNet(l)*factor*(i.rate||1)));
      i.lines.forEach((l,n)=>{
        const k=l.name||'Item', x=m[k] ||= [0,0];
        x[0]+=sign*Number(l.qty||0); x[1]=r2(x[1]+sign*amounts[n]);
      });
    } const rows = Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).map(([k, x]) => ({ c: [k, String(+x[0].toFixed(2)), x[1]] })); return R.tbl(['Item', 'Net quantity', 'Net sales'], rows); } },
  ebc: { title: 'Expenses by Category', icon: 'wallet', desc: 'Spending broken down by category', run(f, t) { const p = profitLoss(f, t), rows = [...p.cogs, ...p.exp].filter(x => x.amt).sort((a, b) => b.amt - a.amt).map(x => ({ c: [x.name, x.amt, pctOf(x.amt, p.cost + p.expense)] })); rows.push({ tot: 1, c: ['Total', p.cost + p.expense, '100%'] }); return R.tbl(['Category', 'Amount', 'Share'], rows); } },
  tax: { title: 'Tax Summary', icon: 'shield', desc: 'GST/VAT collected vs paid, by month', run(f, t) { const m = {}; const add = (k, out, inp) => { const x = m[k] = m[k] || [0, 0]; x[0] += out; x[1] += inp; }; for (const e of DB.ledger()) { if (e.date < f || e.date > t) continue; if (e.acc === '2100') add(monthKey(e.date), e.cr - e.dr, 0); else if (e.acc === '1400') add(monthKey(e.date), 0, e.dr - e.cr); } const rows = Object.keys(m).sort().map(k => ({ c: [monthLong(k), m[k][0], m[k][1], m[k][0] - m[k][1]] })); rows.push({ tot: 1, c: ['Total', sum(rows, r => r.c[1]), sum(rows, r => r.c[2]), sum(rows, r => r.c[3])] }); return R.tbl(['Month', 'Tax collected (output)', 'Tax paid (input credit)', 'Net payable'], rows); } },
  inv: { title: 'Inventory Valuation', icon: 'box', desc: 'Quantity at the cutoff, valued using current item costs and prices. Not a historical cost ledger.', run(f, t) { const rows = DB.d.items.filter(i => i.type === 'goods').map(i => { const s = stockAsOf(i, t); return { c: [i.name, String(s), i.cost || 0, s * (i.cost || 0), s * (i.rate || 0)] }; }); rows.push({ tot: 1, c: ['Total', '', '', sum(rows, r => r.c[3]), sum(rows, r => r.c[4])] }); return R.tbl(['Item', 'In stock', 'Current cost', 'Estimated value', 'Current retail value'], rows); } },
  proj: { title: 'Project Profitability', icon: 'briefcase', desc: 'Revenue, cost and margin per project', run() { const rows = DB.d.projects.map(p => { const s = projStats(p); return { c: [p.name, s.hours.toFixed(1), s.revenue, s.cost, s.profit, pctOf(s.profit, s.revenue)] }; }); rows.push({ tot: 1, c: ['Total', '', sum(rows, r => r.c[2]), sum(rows, r => r.c[3]), sum(rows, r => r.c[4]), ''] }); return R.tbl(['Project', 'Hours', 'Revenue', 'Cost', 'Profit', 'Margin'], rows); } },
};
function agingRpt(kind, asOf) { const a = aging(kind, asOf), m = {}; for (const r of a.rows) { const x = m[r.doc.contactId] = m[r.doc.contactId] || [0, 0, 0, 0, 0]; const od = r.od, k = od <= 0 ? 0 : od <= 15 ? 1 : od <= 30 ? 2 : od <= 45 ? 3 : 4; x[k] += r.bal; } const rows = Object.entries(m).map(([id, x]) => ({ c: [contactName(id), ...x, sum(x)] })); rows.push({ tot: 1, c: ['Total', a.B.current, a.B.d1, a.B.d2, a.B.d3, a.B.d4, a.total] }); return R.tbl(['Customer / Vendor', 'Current', '1–15', '16–30', '31–45', '45+', 'Total'], rows); }
function rptHTML(r) {
  return `<div class="tbl-wrap"><table class="tbl report-t"><thead><tr>${r.head.map((h, i) => `<th class="${r.left.includes(i) ? '' : 'r'}">${h}</th>`).join('')}</tr></thead><tbody>${r.rows.length ? r.rows.map(x => x.sec ? `<tr class="sec"><td colspan="${r.head.length}">${esc(x.sec)}</td></tr>` : `<tr class="${x.tot ? 'tot' : ''} ${x.ind ? 'ind' : ''}">${x.c.map((v, i) => `<td class="${r.left.includes(i) ? '' : 'r num'}">${typeof v === 'number' ? (v < 0 ? `<span class="bad">${money(v)}</span>` : money(v)) : esc(v)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${r.head.length}"><div class="empty">No data for this period</div></td></tr>`}</tbody></table></div>`;
}
let reportSeq = 0, visibleReport;
async function postedReport(key,company,from,to,seq) {
  const el = document.getElementById('posted-result');
  if (!el || seq!==reportSeq) return;
  try {
    await Sync.run();
    if (Sync.status!=='saved') throw new Error('Resolve unsaved changes before viewing the ledger.');
    const path = key==='pl' ? 'profit-loss' : key==='bs' ? 'balance-sheet' : 'reports/'+key;
    const r = await API.get('/ledger/companies/'+company+'/'+path+'?'+new URLSearchParams({from,to,asOf:to}));
    if (!el.isConnected || seq!==reportSeq || DB.ws.companyId!==company) return;
    function major(v) {
      if (!Number.isSafeInteger(Number(v))) throw new Error('Amount is outside the supported range.');
      return Number(v)/100;
    }
    let data;
    if (key==='tb') data = r.rows.map(a=>({...a,dr:major(a.dr),cr:major(a.cr)}));
    else if (key==='gl') data = r.rows.map(a=>({acc:a.code,name:a.name,date:a.date,ref:a.source_id,
      memo:a.description,dr:a.side==='D'?major(a.amount_minor):0,cr:a.side==='C'?major(a.amount_minor):0}));
    else {
      data = {};
      for (const [k,v] of Object.entries(r)) {
        if (typeof v==='number') data[k]=major(v);
        if (Array.isArray(v)) data[k]=v.map(a=>({...a,amt:major(a.amt)}));
      }
    }
    visibleReport=RPT[key].run(from,to,data);
    el.innerHTML='<p class="sm muted">Posted ledger · '+esc(r.currency)+'</p>'+rptHTML(visibleReport);
  } catch(e) {
    if (el.isConnected && seq===reportSeq) el.textContent='Report unavailable. '+e.message;
  }
}
Pages.reports = (key) => {
  const seq=++reportSeq;
  visibleReport=null;
  if (!RP.from) RP.from = fyStart();
  if (!key) return `${pageH('Reports', 'Accounting reports that update in real time', '<button class="btn" data-act="ledger-preview">Check saved ledger</button>')}<div class="grid g3 stagger">${Object.entries(RPT).map(([k, r]) => `<div class="card hov" role="button" tabindex="0" style="cursor:pointer" data-act="go" data-to="reports/${k}"><div class="row"><span class="ico" style="width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">${ic(r.icon, 20)}</span><div><b>${r.title}</b><div class="sm muted">${r.desc}</div></div></div></div>`).join('')}</div>`;
  const R0 = RPT[key]; if (!R0) return pageH('Unknown report', '');
  const company=DB.ws.companyId, {from,to}=RP;
  const posted=company && ['pl','bs','tb','gl'].includes(key);
  if (posted) queueMicrotask(()=>postedReport(key,company,from,to,seq));
  else visibleReport=R0.run(from,to);
  const asOf = ['bs', 'arag', 'apag', 'inv', 'proj'].includes(key), pre = [['month', 'This month'], ['lastmonth', 'Last month'], ['quarter', 'This quarter'], ['fy', 'This FY'], ['lastfy', 'Last FY'], ['12m', 'Last 12 months'], ['all', 'All time']];
  return `${pageH(R0.title, R0.desc, `<button class="btn" data-act="go" data-to="reports">← All reports</button><button class="btn" data-act="rpt-csv" data-k="${key}">${ic('download')} CSV</button><button class="btn" data-act="print-report">${ic('printer')} Print / PDF</button>`)}
  <div class="card page-in"><div class="toolbar"><div class="tabs">${pre.map(([k, l]) => `<div class="tab ${RP.preset === k ? 'on' : ''}" data-act="rp-preset" data-k="${k}">${l}</div>`).join('')}</div><div class="sp"></div>${`${asOf ? '' : `<input type="date" class="inp" style="width:auto" data-rp="from" value="${RP.from}"><span class="muted">to</span>`}<input type="date" class="inp" style="width:auto" data-rp="to" value="${RP.to}">`}</div>
  <div id="rpt"><h3 style="margin:6px 0 2px">${esc(DB.S.company)} — ${R0.title}</h3><div class="muted sm" style="margin-bottom:12px">${asOf ? 'As of ' + fmtDate(RP.to) : `${fmtDate(RP.from)} – ${fmtDate(RP.to)}`}</div>${posted ? '<div id="posted-result" role="status">Loading posted ledger…</div>' : rptHTML(visibleReport)}</div></div>`;
};
Act['rp-preset'] = el => { [RP.from, RP.to] = presetRange(el.dataset.k); RP.preset = el.dataset.k; Bus.emit('rerender'); };
Act['ledger-preview'] = async el => {
  const ws = DB.ws;
  el.disabled = true;
  try {
    const r = await API.get(`/workspaces/${ws.id}/ledger/preview`);
    if (DB.ws.id !== ws.id) return;
    const issues = [...r.review, ...r.duplicates.map(x => ({ ...x, reason: 'Duplicate document number' }))];
    modal(`<h2>Saved ledger check</h2><p>${esc(ws.name)} · All dates · Last server save</p>
      <div class="list mt">
        <div>Debits <b>${money(r.totals.debits, ws.currency)}</b></div>
        <div>Credits <b>${money(r.totals.credits, ws.currency)}</b></div>
        <div>Difference <b>${money(r.imbalance, ws.currency)}</b></div>
      </div>
      <p>${r.totals.entries} lines · ${r.skipped.length} skipped documents · ${issues.length} items to review</p>
      <ul>${issues.slice(0, 30).map(x => `<li>${esc(x.collection)} / ${esc(x.id)} — ${esc(x.reason)}</li>`).join('')}</ul>
      <p>${issues.length > 30 ? 'Showing the first 30 items. ' : ''}This preview does not post entries or verify tax treatment.</p>`);
  } catch {
    if (DB.ws.id === ws.id) modal('<h2>Ledger check unavailable</h2><p>Check your connection and try again.</p>');
  } finally { el.disabled = false; }
};
Act['rpt-csv'] = el => { const out=visibleReport; if(!out) return toast('Wait for a completed report','err'); download(`${el.dataset.k}-${today()}.csv`, toCSV([out.head, ...out.rows.map(r => r.sec ? [r.sec] : r.c)]), 'text/csv'); toast('CSV exported'); };
Act['print-report'] = () => {
  if(!visibleReport)return toast('Wait for a completed report','err');
  const r=$('#rpt');
  BooksPrint.report(r,RPT[curRoute.args[0]]?.title || $('h3',r).textContent,r.children[1].textContent);
};

/* ---------- BUDGETS ---------- */
const spentThisMonth = code => { const k = monthKey(today()); return sum(DB.ledger().filter(e => e.acc === code && monthKey(e.date) === k), e => e.dr - e.cr); };
Pages.budgets = () => {
  const B = DB.d.budgets, tot = sum(B, b => b.amount), spent = sum(B, b => spentThisMonth(b.category));
  return `${pageH('Budgets', `Monthly spending limits — ${monthLong(monthKey(today()))}`, `<button class="btn primary" data-act="new-budget">${ic('plus')} New budget</button>`)}
  <div class="grid g3 stagger">${kpi('Total budget', tot, { icon: 'target' })}${kpi('Spent so far', spent, { icon: 'wallet', color: 'var(--c5)' })}${kpi('Remaining', tot - spent, { icon: 'shield', color: tot - spent >= 0 ? 'var(--c3)' : 'var(--c5)', sub: tot ? pct(spent / tot * 100, 0) + ' used' : '' })}</div>
  <div class="grid g2 mt stagger">${B.length ? B.map(b => { const sp = spentThisMonth(b.category), p = b.amount ? sp / b.amount * 100 : 0; return `<div class="card hov"><div class="row"><b>${esc(accName(b.category))}</b><div class="sp"></div>${p > 100 ? badge('overdue', 'over budget') : p > 80 ? badge('partial', 'almost') : badge('paid', 'on track')}<button class="btn xs ghost" data-act="edit-budget" data-id="${b.id}">${ic('edit', 14)}</button><button class="btn xs ghost danger" data-act="del" data-c="budgets" data-id="${b.id}">${ic('trash', 14)}</button></div><div class="row mt"><b class="num" style="font-size:22px">${money(sp)}</b><span class="muted">of ${money(b.amount)}</span></div><div class="progress ${p > 80 ? 'bad' : ''}" style="margin-top:10px"><i style="width:${Math.min(100, p)}%"></i></div><div class="sm muted mt">${b.amount - sp >= 0 ? money(b.amount - sp) + ' left' : money(sp - b.amount) + ' over'}</div></div>`; }).join('') : `<div class="card"><div class="empty"><div class="big">${ic('target', 34)}</div><h3>No budgets set</h3><p>Set limits for categories like Rent, Marketing or Travel.</p></div></div>`}</div>`;
};
const budFields = [{ k: 'category', label: 'Expense category', type: 'select', opts: expOpts }, { k: 'amount', label: 'Monthly limit', type: 'money', req: 1 }];
Act['new-budget'] = () => formDrawer({ title: 'New budget', fields: budFields, onSave: v => { DB.add('budgets', v); toast('Budget saved'); } });
Act['edit-budget'] = el => { const b = DB.find('budgets', el.dataset.id); formDrawer({ title: 'Edit budget', fields: budFields, values: b, onSave: v => { DB.update('budgets', b.id, v); } }); };

/* ---------- GOALS ---------- */
const goalFields = [{ k: 'name', label: 'Goal', req: 1, span: 2 }, { k: 'target', label: 'Target amount', type: 'money', req: 1 }, { k: 'saved', label: 'Saved so far', type: 'money', def: 0 }, { k: 'deadline', label: 'Target date', type: 'date' }];
Pages.goals = () => `${pageH('Goals', 'Savings targets and milestones', `<button class="btn primary" data-act="new-goal">${ic('plus')} New goal</button>`)}${DB.d.goals.length ? `<div class="grid g3 stagger">${DB.d.goals.map(g => { const p = Math.min(100, g.saved / g.target * 100), left = g.deadline ? daysBetween(today(), g.deadline) : null, need = left > 0 ? (g.target - g.saved) / Math.max(left / 30, .5) : 0; return `<div class="card hov"><div class="row"><b style="font-size:16px">${esc(g.name)}</b><div class="sp"></div><button class="btn xs ghost" data-act="edit-goal" data-id="${g.id}">${ic('edit', 14)}</button><button class="btn xs ghost danger" data-act="del" data-c="goals" data-id="${g.id}">${ic('trash', 14)}</button></div><div style="display:grid;place-items:center;margin:14px 0"><svg viewBox="0 0 36 36" width="130" class="donut"><circle cx="18" cy="18" r="15.9155" fill="none" stroke="var(--card2)" stroke-width="3.6"/><circle class="seg" cx="18" cy="18" r="15.9155" stroke="url(#gg${g.id})" style="stroke-width:3.6;stroke-linecap:round" stroke-dasharray="${p} ${100 - p}"/><defs><linearGradient id="gg${g.id}"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent2)"/></linearGradient></defs><text x="18" y="20" text-anchor="middle" style="fill:var(--text);font-size:7px;font-weight:800">${p.toFixed(0)}%</text></svg></div><div class="row"><b class="num">${money(g.saved)}</b><span class="muted">of ${money(g.target)}</span></div>${left !== null ? `<div class="sm muted mt">${left > 0 ? `${left} days left · save ~${money(need)}/month` : '<span class="bad">Deadline passed</span>'}</div>` : ''}<button class="btn sm mt" style="width:100%" data-act="fund-goal" data-id="${g.id}">${ic('plus', 14)} Add funds</button></div>`; }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">${ic('flag', 34)}</div><h3>No goals yet</h3><p>Plan for a new laptop, an emergency fund or tax payment.</p></div></div>`}`;
Act['new-goal'] = () => formDrawer({ title: 'New goal', fields: goalFields, onSave: v => { DB.add('goals', v); toast('Goal created'); } });
Act['edit-goal'] = el => { const g = DB.find('goals', el.dataset.id); formDrawer({ title: 'Edit goal', fields: goalFields, values: g, onSave: v => { DB.update('goals', g.id, v); } }); };
Act['fund-goal'] = async el => { const g = DB.find('goals', el.dataset.id), v = await promptDlg('Add funds', 'Amount to add'); if (v === null || !+v) return; DB.update('goals', g.id, { saved: g.saved + +v }); if (g.saved + +v >= g.target) { confetti(); toast('🎉 Goal reached!'); } else toast('Funds added'); };

/* ---------- INSIGHTS (beyond Zoho) ---------- */
function healthScore() {
  const m = monthly(6), last3 = m.slice(3), prev3 = m.slice(0, 3), inc = sum(last3, x => x.income), exp = sum(last3, x => x.expense), net = inc - exp, margin = inc ? net / inc * 100 : 0, cash = cashBalance(), burn = exp / 3;
  const ar = aging('invoice'), ap = aging('bill'), od = sum(ar.rows.filter(r => r.od > 0), r => r.bal), runway = burn ? cash / burn : 12, pi = sum(prev3, x => x.income), g = pi ? (inc - pi) / pi * 100 : 0;
  const parts = [['Profitability', Math.min(30, Math.max(0, margin / 20 * 30)), 30], ['Cash runway', Math.min(25, Math.max(0, runway / 6 * 25)), 25], ['Collections', ar.total ? 20 * (1 - od / ar.total) : 20, 20], ['Liquidity vs bills', ap.total ? Math.min(15, Math.max(0, cash / ap.total * 15)) : 15, 15], ['Growth', !pi ? 5 : g >= 10 ? 10 : g >= 0 ? 7 : g >= -10 ? 4 : 1, 10]];
  const score = Math.round(sum(parts, p => p[1])); return { score, parts, margin, runway, burn, od, cash, net, g };
}
const cashSeries = keys => { const L = DB.ledger().filter(e => e.acc.startsWith('bank:')); return keys.map(k => r2(sum(L.filter(e => e.date <= k + '-31'), e => e.dr - e.cr))); };
function insightList(h) {
  const out = [], ar = aging('invoice'), ap = aging('bill'), od = ar.rows.filter(r => r.od > 0);
  if (od.length) out.push(['bad', 'alert', `${od.length} overdue invoice${od.length > 1 ? 's' : ''} worth ${money(sum(od, r => r.bal))}`, 'Send reminders or call — the oldest is ' + Math.max(...od.map(r => r.od)) + ' days late.']);
  if (h.runway < 3 && h.burn) out.push(['bad', 'alert', `Cash runway is only ${h.runway.toFixed(1)} months`, `You burn ~${money(h.burn)} a month. Collect receivables or trim costs.`]);
  else if (h.burn) out.push(['good', 'shield', `${h.runway.toFixed(1)} months of runway`, `Cash covers expenses of ~${money(h.burn)}/month.`]);
  if (h.margin < 10 && h.margin !== 0) out.push(['warn', 'down', `Profit margin is ${h.margin.toFixed(1)}%`, 'Review pricing or your biggest expense categories.']); else if (h.margin >= 25) out.push(['good', 'up', `Strong ${h.margin.toFixed(0)}% profit margin`, 'Consider moving surplus into your savings goals.']);
  const lm = presetRange('lastmonth'), now = profitLoss(lm[0], lm[1]), prv = profitLoss(addMonths(lm[0], -1), addDays(lm[0], -1)), pm = Object.fromEntries(prv.exp.map(x => [x.code, x.amt])); let best = null;
  for (const x of now.exp) { const p = pm[x.code] || 0; if (x.amt > 500 && p && x.amt > p * 1.3 && (!best || x.amt - p > best.d)) best = { ...x, d: x.amt - p, p }; }
  if (best) out.push(['warn', 'up', `${best.name} jumped ${((best.amt / best.p - 1) * 100).toFixed(0)}%`, `${money(best.amt)} last month vs ${money(best.p)} the month before.`]);
  const soon = ap.rows.filter(r => r.od > -7); if (soon.length) out.push(['info', 'calendar', `${soon.length} bill${soon.length > 1 ? 's' : ''} due within a week`, `Total ${money(sum(soon, r => r.bal))} — keep cash ready.`]);
  const unb = sum(DB.d.projects, p => projStats(p).unbilled); if (unb > 0) out.push(['info', 'clock', `${money(unb)} of tracked time isn't invoiced`, 'Open a project and click “Invoice hours”.']);
  const low = DB.d.items.filter(i => i.type === 'goods' && stockOf(i) <= (i.reorder || 0)); if (low.length) out.push(['warn', 'box', `${low.length} item${low.length > 1 ? 's' : ''} low on stock`, low.slice(0, 3).map(i => i.name).join(', ')]);
  const over = DB.d.budgets.filter(b => spentThisMonth(b.category) > b.amount); if (over.length) out.push(['bad', 'target', `${over.length} budget${over.length > 1 ? 's' : ''} exceeded`, over.map(b => accName(b.category)).join(', ')]);
  const subs = DB.d.recurring.filter(r => r.kind === 'expense' && r.status === 'active'); if (subs.length) out.push(['info', 'repeat', `${subs.length} recurring expense${subs.length > 1 ? 's' : ''} auto-running`, 'Review them under Recurring to cancel what you no longer use.']);
  if (!out.length) out.push(['good', 'sparkles', 'All clear', 'Add more transactions and Aasiom will start spotting trends for you.']); return out;
}
Pages.insights = () => {
  const h = healthScore(), col = h.score >= 75 ? 'var(--good)' : h.score >= 50 ? 'var(--warn)' : 'var(--bad)', label = h.score >= 75 ? 'Excellent' : h.score >= 55 ? 'Healthy' : h.score >= 35 ? 'Needs attention' : 'Critical';
  const past = lastMonths(6), fut = [1, 2, 3].map(n => { const d = new Date(); d.setMonth(d.getMonth() + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }), hist = cashSeries(past), avgNet = sum(monthly(3), x => x.net) / 3;
  let c = hist[hist.length - 1]; const fc = past.map((_, i) => i === past.length - 1 ? c : null).concat(fut.map(() => (c += avgNet))), actual = hist.concat(fut.map(() => null)), labels = [...past, ...fut].map(monthLabel);
  const nwKeys = lastMonths(12), nw = nwKeys.map(k => { const b = balanceSheet(k + '-31'); return r2(b.assets - b.liab); });
  const subs = DB.d.recurring.filter(r => r.kind === 'expense' && r.status === 'active'), mult = { weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
  const ytd = profitLoss(fyStart(), today()), reserve = Math.max(0, ytd.net) * (DB.S.taxReserve || 0) / 100;
  return `${pageH('Smart Insights', 'Aasiom analyses your books and tells you what matters', `<span class="badge info">${ic('sparkles', 12)} Exclusive to Aasiom</span>`)}
  <div class="grid g3 stagger"><div class="card" style="text-align:center"><h3>${ic('shield')} Financial health</h3><div style="display:grid;place-items:center">${gauge(h.score, col)}</div><div class="b" style="color:${col};font-size:18px">${label}</div><div class="mt" style="text-align:left">${h.parts.map(p => `<div style="margin-bottom:9px"><div class="row sm"><span>${p[0]}</span><span class="sp"></span><span class="muted">${p[1].toFixed(0)}/${p[2]}</span></div><div class="progress" style="height:5px"><i style="width:${p[1] / p[2] * 100}%"></i></div></div>`).join('')}</div></div>
  <div class="card" style="grid-column:span 2"><h3>${ic('trend' in ICONS ? 'trend' : 'up')} Cash forecast <span class="sp"></span><span class="badge info">next 3 months</span></h3>${lineChart(labels, [{ name: 'Cash balance', color: 'var(--c2)', data: actual, fc }], { h: 230 })}<p class="sm muted">Dashed line projects cash using your trailing 3-month average net profit (${money(avgNet)}/month).</p></div></div>
  <div class="grid g2 mt stagger"><div class="card"><h3>${ic('sparkles')} What to act on</h3>${insightList(h).map(([t, i, a, b]) => `<div class="insight"><div class="ico ${t}">${ic(i, 18)}</div><div><b>${esc(a)}</b><div class="muted sm">${esc(b)}</div></div></div>`).join('')}</div>
  <div class="card"><h3>${ic('coin')} Net worth <span class="sp"></span><b class="num">${money(nw[nw.length - 1])}</b></h3>${lineChart(nwKeys.map(monthLabel), [{ name: 'Net worth', color: 'var(--c1)', data: nw }], { h: 210 })}</div></div>
  <div class="grid g3 mt stagger"><div class="card"><h3>${ic('repeat')} Subscriptions burn</h3>${subs.length ? `<div class="list">${[...subs].sort((a, b) => b.amount - a.amount).map(s => `<div><div class="t">${esc(s.name)}</div><div class="sp"></div><b class="num">${money(s.amount * (1 + (s.taxRate || 0) / 100) * mult[s.freq])}<span class="muted sm">/mo</span></b></div>`).join('')}</div><div class="row mt"><b>Total yearly</b><div class="sp"></div><b class="num bad">${money(sum(subs, s => s.amount * (1 + (s.taxRate || 0) / 100) * mult[s.freq]) * 12)}</b></div>` : '<p class="muted">Add recurring expenses to see your subscription burn.</p>'}</div>
  <div class="card"><h3>${ic('shield')} Tax planner</h3><div class="sum-box"><div class="r"><span>Profit this FY</span><b>${money(ytd.net)}</b></div><div class="r"><span>Reserve rate</span><b>${DB.S.taxReserve}%</b></div><div class="r t"><span>Set aside</span><span class="num">${money(reserve)}</span></div></div><p class="sm muted mt">Adjust the reserve rate in Settings. Park this amount in a separate account so tax season never hurts.</p></div>
  <div class="card"><h3>${ic('clock')} Key ratios</h3><div class="list"><div><span class="muted">Net margin (3 mo)</span><div class="sp"></div><b>${pct(h.margin)}</b></div><div><span class="muted">Monthly burn</span><div class="sp"></div><b>${money(h.burn)}</b></div><div><span class="muted">Runway</span><div class="sp"></div><b>${h.runway.toFixed(1)} mo</b></div><div><span class="muted">Income growth</span><div class="sp"></div><b class="${h.g >= 0 ? 'good' : 'bad'}">${h.g.toFixed(0)}%</b></div><div><span class="muted">Overdue receivables</span><div class="sp"></div><b class="${h.od ? 'bad' : ''}">${money(h.od)}</b></div></div></div></div>`;
};

/* ---------- WORKSPACES ---------- */
const wsFields = [{ k: 'name', label: 'Workspace / project name', req: 1, span: 2 }, { k: 'kind', label: 'Type', type: 'select', opts: [['business', 'Business'], ['freelance', 'Freelance'], ['personal', 'Personal finance'], ['project', 'Side project']], def: 'business' }, { k: 'currency', label: 'Currency', type: 'select', opts: Object.keys(CURRENCIES), def: DB.state && DB.state.workspaces.length ? DB.ws.currency : 'INR' }, { k: 'demo', label: 'Fill with sample data', type: 'check', span: 2 }];
Pages.workspaces = () => `${pageH('Workspaces', 'Separate books for each business or project — switch instantly', `<button class="btn primary" data-act="new-ws">${ic('plus')} New workspace</button>`)}
  <div class="grid g3 stagger">${DB.state.workspaces.map(w => { const cur = w.id === DB.state.current; return `<div class="card hov ws-card ${cur ? 'cur' : ''}" data-act="switch-ws" data-id="${w.id}"><div class="row"><div class="ws-dot" style="background:${w.color};width:44px;height:44px;border-radius:13px;font-size:17px">${esc(initials(w.name))}</div><div><b style="font-size:16px">${esc(w.name)}</b><div class="sm muted" style="text-transform:capitalize">${w.kind} · ${w.currency}</div></div><div class="sp"></div>${cur ? badge('active', 'current') : ''}</div><div class="grid g3 mt" style="gap:6px"><div><div class="sm muted">Invoices</div><b>${w.data.invoices.length}</b></div><div><div class="sm muted">Contacts</div><b>${w.data.contacts.length}</b></div><div><div class="sm muted">Projects</div><b>${w.data.projects.length}</b></div></div><div class="row mt"><button class="btn xs" data-act="rename-ws" data-id="${w.id}">${ic('edit', 13)} Rename</button>${DB.state.workspaces.length > 1 ? `<button class="btn xs danger" data-act="del-ws" data-id="${w.id}">${ic('trash', 13)}</button>` : ''}</div></div>`; }).join('')}</div>`;
Act['new-ws'] = () => formDrawer({ title: 'New workspace', fields: wsFields, saveLabel: 'Create', onSave: v => { const w = DB.addWorkspace({ name: v.name, currency: v.currency, kind: v.kind, color: WS_COLORS[DB.state.workspaces.length % WS_COLORS.length] }); if (v.demo) seedDemo(w); DB.changed(); toast(`Switched to ${v.name}`); go('dashboard'); } });
Act['switch-ws'] = el => { DB.switchTo(el.dataset.id); Overlay.closeAll(); Bus.emit('shell'); go('dashboard'); Bus.emit('rerender'); toast('Switched to ' + DB.ws.name); };
Act['rename-ws'] = async el => { const w = DB.state.workspaces.find(x => x.id === el.dataset.id), v = await promptDlg('Rename workspace', 'Name', w.name); if (v) { w.name = v; w.settings.company = w.settings.company === w.name ? v : w.settings.company; DB.changed(); Bus.emit('shell'); } };
Act['del-ws'] = async el => { if (await confirmDlg('Delete this workspace and ALL of its data? This cannot be undone.')) { const s = DB.state; s.workspaces = s.workspaces.filter(w => w.id !== el.dataset.id); if (s.current === el.dataset.id) s.current = s.workspaces[0].id; DB._led = null; DB._acc = null; DB.changed(); Bus.emit('shell'); } };
Act['ws-menu'] = () => { const ov = modal(`<h2>Switch workspace</h2><div class="list mt">${DB.state.workspaces.map(w => `<div style="cursor:pointer" data-act="switch-ws" data-id="${w.id}"><div class="ws-dot" style="background:${w.color}">${esc(initials(w.name))}</div><div><div class="t">${esc(w.name)}</div><div class="s">${w.kind} · ${w.currency}</div></div><div class="sp"></div>${w.id === DB.state.current ? badge('active', 'current') : ''}</div>`).join('')}</div><div class="row end"><button class="btn" data-act="close-go" data-to="workspaces">Manage</button><button class="btn primary" data-act="close-new-ws">${ic('plus')} New</button></div>`); };
Act['close-go'] = el => { Overlay.close(); go(el.dataset.to); }; Act['close-new-ws'] = () => { Overlay.close(); Act['new-ws'](); };

/* ---------- SETTINGS ---------- */
Pages.settings = () => {
  const S = DB.S, P = DB.prefs, f = (k, l, v, o = '') => `<label class="fld ${o}"><span>${l}</span><input data-set="${k}" value="${esc(v ?? '')}"></label>`;
  return `${pageH('Settings', `Configure ${esc(DB.ws.name)}`)}
  <div class="card"><h3>Team &amp; report access</h3>
  <p class="muted">Invite staff, review document requests and share posted financial reports.</p>
  <div class="row wrap mt">${DB.ws.companyId?'<button class="btn primary" data-act="manage-reports">Manage team access</button><button class="btn" data-act="team-queue">Approvals &amp; history</button>':'<span class="muted">Sharing requires a linked company.</span>'}
  <button class="btn" data-act="shared-books">Shared companies &amp; invitations</button></div></div>
  <div class="grid g2 stagger mt">
  <div class="card"><h3>${ic('store')} Organization profile</h3><div class="form-g">${f('company', 'Company / display name', S.company, 's2')}${f('email', 'Email', S.email)}${f('phone', 'Phone', S.phone)}${f('taxId', 'GSTIN / Tax ID', S.taxId, 's2')}${DB.ws.currency === 'INR' ? `<label class="fld s2"><span>Business GST registration</span><select data-set="gstProfile">${opts([['','Select before issuing sales'],['regular','Regular'],['unregistered','Unregistered'],['review','Other treatment — review required']], S.gstProfile)}</select></label>` : ''}<label class="fld s2"><span>Address</span><textarea data-set="address">${esc(S.address)}</textarea></label></div><button class="btn primary mt" data-act="save-set">Save profile</button></div>
  <div class="card"><h3>${ic('receipt')} Documents &amp; planning</h3><div class="form-g">${f('p.invoice', 'Invoice prefix', S.prefix.invoice)}${f('p.quote', 'Quote prefix', S.prefix.quote)}${f('p.bill', 'Bill prefix', S.prefix.bill)}${f('terms', 'Default terms', S.terms)}<label class="fld s2"><span>Default invoice notes</span><textarea data-set="notes">${esc(S.notes)}</textarea></label>${f('taxReserve', 'Tax reserve % of profit', S.taxReserve)}<label class="fld"><span>Financial year starts</span><select data-set="fyStart">${opts(Array.from({ length: 12 }, (_, i) => [i + 1, new Date(2000, i, 1).toLocaleString('en', { month: 'long' })]), S.fyStart || 4)}</select></label></div><button class="btn primary mt" data-act="save-set">Save</button></div>
  <div class="card"><h3>${ic('percent' in ICONS ? 'percent' : 'coin')} Tax rates</h3><div class="list">${S.taxes.map((t, i) => `<div><b>${esc(t.name)}</b><div class="sp"></div><span class="muted">${t.rate}%</span>${t.rate ? `<button class="btn xs ghost danger" data-act="del-tax" data-i="${i}">${ic('x', 14)}</button>` : ''}</div>`).join('')}</div><button class="btn sm mt" data-act="add-tax">${ic('plus', 14)} Add tax rate</button></div>
  <div class="card"><h3>Printed documents</h3><div class="form-g">
  <label class="fld s2"><span>Document branding</span><select data-set="brandMode">${opts([['aasiom','AASIOM Technologies'],['plain','Organisation name only']],S.brandMode)}</select></label>
  ${f('printPan','Organisation PAN',S.printPan)}${f('printCin','CIN',S.printCin)}
  ${f('printWebsite','Website',S.printWebsite)}${f('signatory','Authorised signatory',S.signatory)}
  <label class="fld s2"><span>Invoice payment instructions · visible to customers</span><textarea data-set="printPayment">${esc(S.printPayment||'')}</textarea></label></div></div>
  <div id="install-card" style="display:contents">${AppInstall.card()}</div>
  ${settingsExtras()}
  <div class="card"><h3>${ic('sun')} Appearance &amp; security</h3><div class="row wrap"><div class="tabs"><div class="tab ${P.theme === 'dark' ? 'on' : ''}" data-act="theme" data-t="dark">${ic('moon', 14)} Dark</div><div class="tab ${P.theme === 'light' ? 'on' : ''}" data-act="theme" data-t="light">${ic('sun', 14)} Light</div></div></div><p class="muted sm mt">Accent colour</p><div class="swatches">${[['teal', '#08766c'], ['violet', '#7c5cff'], ['blue', '#3b82f6'], ['emerald', '#10b981'], ['rose', '#f43f5e'], ['amber', '#f59e0b']].map(([k, c]) => `<div class="sw ${P.accent === k ? 'on' : ''}" style="background:${c}" data-act="accent" data-a="${k}"></div>`).join('')}</div><p class="muted sm mt">App lock</p><div class="row"><button class="btn sm" data-act="set-pin">${ic('lock', 14)} ${P.pin ? 'Change' : 'Set'} PIN</button>${P.pin ? `<button class="btn sm danger" data-act="rm-pin">Remove PIN</button>` : ''}</div></div>
  <div class="card"><h3>${ic('users')} My account</h3><div class="form-g"><label class="fld s2"><span>Name</span><input data-acc="name" value="${esc(DB.state.user.name)}"></label><label class="fld s2"><span>Email</span><input value="${esc(DB.state.user.email)}" disabled></label><label class="fld"><span>Current password</span><input type="password" data-acc="cur" autocomplete="current-password"></label><label class="fld"><span>New password (min 8)</span><input type="password" data-acc="new" autocomplete="new-password"></label></div><div class="row mt"><button class="btn primary" data-act="save-account">Save account</button><button class="btn" data-act="logout">${ic('out', 15)} Sign out</button></div></div>
  <div class="card" style="grid-column:1/-1"><h3>${ic('download')} Data &amp; backup</h3><p class="muted">Your books are stored in the server database. Download a JSON backup any time (it includes every workspace) and restore it as new workspaces.</p><div class="row wrap mt"><button class="btn" data-act="backup">${ic('download')} Download backup (JSON)</button><button class="btn" data-act="restore">${ic('upload')} Restore backup</button><button class="btn" data-act="load-demo">${ic('sparkles')} Load sample data into this workspace</button><button class="btn danger" data-act="reset-ws">${ic('trash')} Erase this workspace's data</button></div><input type="file" id="restore-file" accept=".json" hidden></div></div>`;
};
Act['save-set'] = () => { const S = DB.S; $$('[data-set]').forEach(el => { const k = el.dataset.set; if (k.startsWith('p.')) S.prefix[k.slice(2)] = el.value; else S[k] = ['taxReserve', 'fyStart'].includes(k) ? +el.value || 0 : el.value; }); RP.from = null; DB.changed(true); toast('Settings saved'); Bus.emit('shell'); };
Act['add-tax'] = () => formDrawer({ title: 'Add tax rate', fields: [{ k: 'name', label: 'Name', req: 1 }, { k: 'rate', label: 'Rate %', type: 'number', req: 1 }], onSave: v => { DB.S.taxes.push(v); DB.changed(); } });
Act['del-tax'] = el => { DB.S.taxes.splice(+el.dataset.i, 1); DB.changed(); };
Act.theme = el => { DB.prefs.theme = el.dataset.t; DB.save(); applyPrefs(); Bus.emit('rerender'); };
Act.accent = el => { DB.prefs.accent = el.dataset.a; DB.save(); applyPrefs(); Bus.emit('rerender'); };
Act['set-pin'] = async () => { const v = await promptDlg('Set app PIN', '4-digit PIN'); if (v && /^\d{4}$/.test(v)) { DB.prefs.pin = v; DB.save(); toast('PIN set — app locks on reload'); Bus.emit('rerender'); } else if (v !== null) toast('Use exactly 4 digits', 'err'); };
Act['rm-pin'] = () => { DB.prefs.pin = ''; DB.save(); toast('PIN removed'); Bus.emit('rerender'); };
Act.backup = () => { download(`aasiom-books-backup-${today()}.json`, JSON.stringify({ version: 1, exported: new Date().toISOString(), workspaces: DB.state.workspaces }, null, 1), 'application/json'); toast('Backup downloaded'); };
Act.restore = () => {
  const f = $('#restore-file');
  f.onchange = () => { const r = new FileReader(); r.onload = async () => { try { const res = await API.post('/import', JSON.parse(r.result)); toast(`Restored ${res.workspaces.length} workspace(s), ${res.records} records`); setTimeout(() => location.reload(), 900); } catch (e) { toast(e.message || 'Not a valid backup file', 'err'); } }; r.readAsText(f.files[0]); };
  f.click();
};
Act['save-account'] = async () => {
  const name = $('[data-acc=name]').value.trim(), cur = $('[data-acc=cur]').value, nw = $('[data-acc=new]').value, body = { name };
  if (nw) { body.currentPassword = cur; body.newPassword = nw; }
  try { DB.state.user = { ...DB.state.user, ...(await API.patch('/auth/account', body)) }; toast(nw ? 'Password changed' : 'Account updated'); Bus.emit('shell'); Bus.emit('rerender'); } catch (e) { toast(e.message, 'err'); }
};
Act['load-demo'] = async () => { if (await confirmDlg('Add sample customers, invoices, expenses and projects to this workspace?', 'Add sample data')) { seedDemo(DB.ws); DB.changed(); toast('Sample data loaded'); } };
Act['reset-ws'] = async () => { if (await confirmDlg('Erase ALL data in this workspace?', 'Erase')) { const w = makeWorkspace({ name: DB.ws.name, currency: DB.ws.currency, color: DB.ws.color, kind: DB.ws.kind }); w.id = DB.ws.id; Object.assign(DB.ws, { data: w.data, settings: { ...w.settings, company: DB.S.company }, timer: null }); DB.changed(); toast('Workspace erased'); } };

// Statement review operates on a snapshot. It never creates financial entries.
function reviewStatement(text, entries, start, end, opening, closing, pairs = new Map()) {
  const fail = message => { throw new Error(message); };
  function cents(raw) {
    const s = String(raw).trim();
    if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(s)) fail('Use amounts with at most two decimal places.');
    const n = Math.round(Number(s.replaceAll(',', '')) * 100);
    if (!Number.isSafeInteger(n)) fail('Amount out of range.');
    return n;
  }
  function date(s) {
    const iso = s.trim().replace(/^(\d{2})[/-](\d{2})[/-](\d{4})$/, '$3-$2-$1');
    if (!/^\d{4}-\d\d-\d\d$/.test(iso) || !Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0,10) !== iso) fail('Use valid dates in YYYY-MM-DD or DD/MM/YYYY format.');
    return iso;
  }
  if (date(start) > date(end)) fail('Check the statement period.');
  const first = cents(opening), last = cents(closing);
  if ((text.match(/"/g) || []).length % 2) fail('Unclosed CSV quotation.');
  const [head, ...lines] = parseCSV(text);
  if (!head || lines.length > 2000) fail('Provide a header and up to 2,000 rows.');
  const keys = head.map(x => x.toLowerCase().replace(/[^a-z]/g,''));
  function column(names) {
    const hits = keys.flatMap((x,i) => names.includes(x) ? [i] : []);
    if (hits.length > 1) fail('Duplicate columns. Use the template.');
    return hits[0];
  }
  const d = column(['date','transactiondate','txndate']), r = column(['reference','ref','utr','referenceno']);
  const a = column(['amount']), dr = column(['debit','withdrawal','withdrawalamt']), cr = column(['credit','deposit','depositamt']);
  if (d == null || (a == null ? dr == null || cr == null : dr != null || cr != null)) fail('Use Date and either Amount or Debit and Credit.');
  const groups = new Map(), result = [];
  let bookStart = 0, bookEnd = 0, total = first;
  const add = (x,y) => Number.isSafeInteger(x+y) ? x+y : fail('Total out of range.');
  function group(day,n) {
    const key = day + '/' + n;
    if (!groups.has(key)) groups.set(key,{bank:[],book:[]});
    return groups.get(key);
  }
  for (const [index,e] of entries.entries()) {
    if (e.date > end) continue;
    const n = cents(e.dr) - cents(e.cr);
    bookEnd = add(bookEnd,n);
    if (e.date < start || (e.date === start && e.src?.col === 'banks')) bookStart = add(bookStart,n);
    else group(e.date,n).book.push({id:index,day:e.date,n,ref:e.ref || '',memo:e.memo});
  }
  lines.forEach((line,i) => {
    try {
      if (line.length !== head.length) fail('Column count differs from header.');
      const day = date(line[d]);
      if (day < start || day > end) fail('Outside statement period.');
      const debit = cents(line[dr]?.trim() || 0), credit = cents(line[cr]?.trim() || 0);
      if (debit < 0 || credit < 0 || (debit && credit)) fail('Use one positive debit or credit.');
      const n = a == null ? credit-debit : cents(line[a]);
      if (!n) fail('Missing or zero amount.');
      total = add(total,n);
      group(day,n).bank.push({line:i+2,day,n,ref:line[r]?.trim() || ''});
    } catch (err) { fail('Row ' + (i+2) + ' · ' + err.message); }
  });
  for (const {bank,book} of groups.values()) {
    for (const row of bank) {
      const candidates = book.filter(x => row.ref ? row.ref === x.ref : true);
      const match = candidates[0];
      if (match && !match.used && candidates.length === 1 && (row.ref ? bank.filter(x => x.ref === row.ref).length === 1 : bank.length === 1)) {
        match.used = true;
        result.push({...row,status:'Matched',memo:match.memo});
      } else result.push({...row,status:bank.filter(x => x.ref === row.ref).length > 1 ? 'Possible duplicate' : book.length ? 'Review reference or multiple matches' : 'Only on statement'});
    }
    for (const row of book) if (!row.used) result.push({...row,status:'Only in books'});
  }
  const available = result.filter(x=>x.status==='Only in books');
  for (const [line,id] of pairs) {
    const row = result.find(x=>x.line===line && x.status!=='Matched');
    const book = available.find(x=>x.id===id && !x.used);
    if (!row || !book || row.n!==book.n) fail('Invalid or reused match. Compare again.');
    book.used=true;
    Object.assign(row,{status:'Matched',manual:true,book});
  }
  const visible=result.filter(x=>!x.used);
  const issues = visible.filter(x => x.status !== 'Matched').length;
  return {result:visible,issues,bookStart,bookEnd,total,ok:!issues && first === bookStart && total === last && last === bookEnd};
}
// End statement calculation
Act.statement = el => {
  const b = DB.find('banks',el.dataset.id);
  const root = drawer('Import statement · ' + esc(b.name), `
    <p>Compare a CSV with this account. Positive amounts are deposits. Use negative amounts for withdrawals. Dates must be YYYY-MM-DD or DD/MM/YYYY. Include any opening entry dated on the first day in the opening balance.</p>
    <button class="btn xs" id="sample">Download CSV template</button>
    <form class="mt" id="compare">
      <label>Statement CSV (up to 2 MB)<input required type="file" accept=".csv,text/csv" name="csv"></label>
      <div class="grid g2 mt"><label>From<input required type="date" name="start" value="${today().slice(0,8)}01"></label><label>Through<input required type="date" name="end" value="${today()}"></label>
      <label>Opening balance<input required name="opening" type="number" step=".01"></label><label>Ending balance<input required name="closing" type="number" step=".01"></label></div>
      <button class="btn primary mt">Compare entries</button>
    </form><p class="sm muted">The file stays in your browser. Only totals, dates and match counts are saved in history. Manual matches require the same signed amount within this period. No transactions are added.</p>
    <div id="summary" role="status"></div>`, {wide:true});
  const form = root.querySelector('#compare'), out = root.querySelector('#summary');
  root.querySelector('#sample').onclick = () => download('statement.csv','Date,Reference,Debit,Credit\r\n','text/csv');
  let version = 0;
  form.oninput = () => { version++; out.replaceChildren(); };
  form.onsubmit = async event => {
    event.preventDefault();
    const ticket = ++version, {csv,start,end,opening,closing} = form.elements;
    out.replaceChildren();
    try {
      if (csv.files[0].size > 2097152) throw Error('File exceeds 2 MB.');
      const text = await csv.files[0].text();
      if (ticket !== version) return;
      const pairs = new Map();
      const entries = () => DB.ledger().filter(e=>e.acc==='bank:'+b.id).map(e=>({...e,
        ref:(e.src?.col && DB.d[e.src.col]?.find?.(v=>v.id===e.src.id)?.ref) || e.ref}));
      const snapshot = entries();
      const draw = () => {
        const x = reviewStatement(text,snapshot,start.value,end.value,opening.value,closing.value,pairs);
        const candidates = x.result.filter(r=>r.status==='Only in books');
        const label = r => esc([r.day,r.ref,r.memo,'#'+(r.id+1)].filter(Boolean).join(' · '));
        function action(r) {
          if (r.manual) return `Manual · ${label(r.book)} <button class="btn xs" data-undo="${r.line}">Undo</button>`;
          if (!r.line || r.status==='Matched') return esc(r.status);
          const options = candidates.filter(v=>v.n===r.n);
          return esc(r.status)+(options.length ? `<button class="btn xs" data-pick="${r.line}">Match manually</button>` : '');
        }
        out.innerHTML = `<h3 class="mt">${x.ok ? 'All entries and balances agree' : 'Review required'}</h3>
          <p>Book opening ${money(x.bookStart/100)} · Book ending ${money(x.bookEnd/100)} · Calculated statement ending ${money(x.total/100)}</p>
          <p>${x.result.length-x.issues} matched · ${pairs.size} manual · ${x.issues} rows to review</p>
          ${x.ok ? '<button class="btn primary" id="record">Save reconciliation</button>' : ''}
          ${table([{h:'Date',f:e=>fmtDate(e.day)},{h:'Reference',f:e=>esc(e.ref)+(e.line?' · row '+e.line:' · '+esc(e.memo||''))},{h:'Amount',f:e=>money(e.n/100)},{h:'Result',f:action}],x.result)}`;
        out.querySelectorAll('[data-undo]').forEach(btn=>btn.onclick=()=>{pairs.delete(+btn.dataset.undo);draw();});
        out.querySelectorAll('[data-pick]').forEach(btn=>btn.onclick=()=>{
          const row=x.result.find(r=>r.line===+btn.dataset.pick);
          const panel=drawer('Choose a book entry',`<p>Statement row ${row.line} · ${row.day} · ${esc(row.ref)} · ${money(row.n/100)}</p>
            <p>Confirm the date and reference before matching.</p>
            ${candidates.filter(v=>v.n===row.n).map(v=>`<p><button class="btn" data-link="${v.id}">${label(v)}</button></p>`).join('')}`);
          panel.querySelectorAll('[data-link]').forEach(option=>option.onclick=()=>{
            pairs.set(row.line,+option.dataset.link);Overlay.close();draw();
          });
        });
        if (x.ok) out.querySelector('#record').onclick = async event => {
          if (DB.find('banks',b.id)!==b || JSON.stringify(entries())!==JSON.stringify(snapshot)) {
            out.textContent='Books changed. Compare again.';return;
          }
          const history=Array.isArray(b.statementChecks)?b.statementChecks:[];
          const check={start:start.value,end:end.value,opening:x.bookStart/100,closing:x.bookEnd/100,
            count:x.result.length,manual:pairs.size,saved:new Date().toISOString()};
          if(history.some(h=>h.start===check.start && h.end===check.end && h.opening===check.opening &&
            h.closing===check.closing && h.count===check.count && h.manual===check.manual)) {
            toast('This period already has an identical summary. See History.');return;
          }
          event.currentTarget.disabled=true;
          DB.update('banks',b.id,{recon:{date:check.end,balance:check.closing},statementChecks:[check,...history]});
          Overlay.close();renderView(true);
          await Sync.run();
          toast(Sync.status==='saved'?'Reconciliation saved':'Reconciliation not synced. Check sync status.');
        };
      };
      draw();
    } catch (err) { out.textContent = err.message; }
  };
};
Act['bank-history'] = el => {
  const b=DB.find('banks',el.dataset.id);
  const rows=Array.isArray(b.statementChecks)?b.statementChecks:[];
  drawer('Reconciliation history · '+esc(b.name),`
    <p>Saved statement summaries, newest first. The current check compares only the ending balance. Reimport the CSV to verify individual entries.</p>
    ${table([{h:'Period',f:r=>esc(r.start)+' – '+esc(r.end)+'<br><small>Saved '+esc(new Date(r.saved).toLocaleString())+'</small>'},
      {h:'Opening',f:r=>money(r.opening)},{h:'Closing',f:r=>money(r.closing)},
      {h:'Matched',f:r=>esc(String(r.count))+' · '+esc(String(r.manual))+' manual'},
      {h:'Current ending',f:r=>bankBalance(b.id,r.end)===r.closing?'Agrees':'<span class="bad">Changed</span>'}],rows,{empty:'No statement comparisons saved yet'})}`,{wide:true});
};

Act['manage-reports']=()=>{
  const company=DB.ws.companyId, path='/ledger/companies/'+company+'/access';
  const ov=drawer('Team access · '+esc(DB.ws.name),`
    <p>Only the owner can invite or revoke access. Report access is read-only. Staff can submit requests without posting transactions.</p>
    <p class="mt"><b>Reviewer</b> · Profit &amp; Loss and Balance Sheet</p>
    <p><b>Accountant</b> · Also Trial Balance and General Ledger, including transaction descriptions</p>
    <p class="mt"><b>Sales / Purchases</b> · Submit invoice / bill requests respectively. Only matching contact names and own requests are visible.</p>
    <p><b>Administrator</b> · Accountant reports and approval of team requests. No posting or invitation rights.</p>
    <form class="form-g mt"><label class="fld"><span>Recipient email</span><input name="recipient" type="email" required maxlength="254"></label>
    <label class="fld"><span>Team role</span><select name="role"><option value="reviewer">Reviewer</option><option value="accountant">Accountant</option><option value="sales">Sales staff</option><option value="purchases">Purchase staff</option><option value="administrator">Administrator</option></select></label>
    <button class="btn primary">Create invitation</button></form>
    <div class="mt" role="status" id="access-status"></div>
    <div id="invite-result"></div><h3 class="mt">Members &amp; invitations</h3><div id="members"></div>`);
  const form=$('form',ov),status=$('#access-status',ov),result=$('#invite-result',ov),list=$('#members',ov);
  const showError=e=>status.textContent=e.message;
  async function refresh(){
    const members=await API.get(path);
    list.innerHTML=members.map(m=>`<div class="card mt"><b>${esc(m.email)}</b><p>${esc(m.role)} · ${esc(m.status)}</p>
      <p class="sm muted">Invited ${new Date(m.invited_at).toLocaleString()}
      ${m.accepted_at?' · Accepted '+new Date(m.accepted_at).toLocaleString():''}
      ${m.revoked_at?' · Revoked '+new Date(m.revoked_at).toLocaleString():''}</p>
      ${['Pending','Active'].includes(m.status)?`<button class="btn sm mt" data-revoke="${m.id}">Revoke</button>`:''}</div>`).join('') || '<p class="muted">No report access granted.</p>';
    list.querySelectorAll('[data-revoke]').forEach(btn=>btn.onclick=async()=>{
      const m=members.find(x=>x.id===btn.dataset.revoke);
      if(!await confirmDlg('Revoke report access for '+m.email+'?','Revoke'))return;
      try{
        await API.del(path+'/'+m.id);
        if(result.dataset.invite===m.id)result.replaceChildren();
        status.textContent='Access revoked. Previously viewed reports may still be visible.';
        await refresh();
      }catch(e){showError(e);}
    });
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const btn=$('button',form);
    btn.disabled=true;status.textContent='';
    try{
      const m=await API.post(path,{email:form.elements.recipient.value,role:form.elements.role.value});
      result.dataset.invite=m.id;
      result.innerHTML=`<div class="card mt"><b>One-time code for ${esc(m.email)}</b>
        <p class="sm">Share privately with this recipient. No email has been sent. Copy before closing. Expires ${new Date(m.expires_at).toLocaleString()}.</p>
        <input class="mt" aria-label="Invitation code" readonly value="${esc(m.code)}"><button class="btn mt">Copy code</button></div>`;
      $('button',result).onclick=async()=>{
        const input=$('input',result);input.select();
        try{await navigator.clipboard.writeText(input.value);status.textContent='Code copied.';}
        catch{status.textContent='Press Ctrl+C to copy the selected code.';}
      };
      form.reset();await refresh();
    }catch(err){showError(err);}finally{btn.disabled=false;}
  };
  refresh().catch(showError);
};

function sharedReportTable(key,data,currency){
  const value=n=>{
    if(!Number.isSafeInteger(Number(n)))throw Error('Unsupported amount');
    return esc((Number(n)/100).toLocaleString('en-IN',{style:'currency',currency}));
  };
  if(key==='gl'||key==='tb'){
    const ledger=key==='gl';
    const cols=[{h:'Account',f:x=>esc(x.name)+' · '+esc(x.code)}];
    if(ledger)cols.push({h:'Date / description',f:x=>esc(x.date)+' · '+esc(x.description||'')});
    const amount=(x,side)=>ledger?(x.side===side?Number(x.amount_minor):0):Number(side==='D'?x.dr:x.cr);
    for(const side of ['D','C'])cols.push({h:side==='D'?'Debit':'Credit',r:1,f:x=>value(amount(x,side))});
    return table(cols,data.rows,{empty:'No activity in this period'})+`<p class="mt">Debit ${value(sum(data.rows,x=>amount(x,'D')))} · Credit ${value(sum(data.rows,x=>amount(x,'C')))}</p>`;
  }
  const rows=[];
  function group(label,items,total){
    for(const a of items)rows.push({label:a.name,value:a.amt});
    rows.push({label,value:total,bold:true});
  }
  if(key==='pl'){
    group('Income',data.inc,data.income);group('Cost of goods sold',data.cogs,data.cost);
    group('Gross profit',[],data.gross);group('Expenses',data.exp,data.expense);group('Net profit',[],data.net);
  }else{
    group('Assets',data.A,data.assets);group('Liabilities',data.Li,data.liab);
    group('Equity',[...data.Eq,{name:'Earnings',amt:data.earn}],data.equity);
  }
  return table([{h:'Account',f:x=>x.bold?'<b>'+esc(x.label)+'</b>':esc(x.label)},{h:'Amount',r:1,f:x=>value(x.value)}],rows);
}
Act['shared-books']=()=>{
  const ov=drawer('Shared companies',`
    <form id="accept-code"><label class="fld"><span>One-time invitation code</span><input type="password" autocomplete="off" name="code" required maxlength="48"></label>
      <button class="btn mt">Accept invitation</button></form>
    <p class="mt" role="status" id="share-status"></p>
    <div id="shared-picker"></div><div id="shared-output" class="mt"></div>`,{wide:true});
  ov.style.zIndex=160;
  const picker=$('#shared-picker',ov),out=$('#shared-output',ov),form=$('#accept-code',ov),status=$('#share-status',ov);
  let version=0;
  const clear=()=>{version++;out.replaceChildren();};
  async function refresh(){
    clear();picker.replaceChildren();
    const companies=await API.get('/ledger/shared');
    if(!companies.length){picker.textContent='No shared companies yet. Sign in with the invited email to accept a code.';return;}
    picker.innerHTML=`<form class="form-g mt"><label class="fld"><span>Company and role</span><select name="company">${opts(companies.map(c=>[c.id,c.name+' · '+c.role]))}</select></label>
      <label class="fld"><span>Report</span><select name="report"></select></label>
      <label class="fld"><span>From</span><input name="from" type="date" value="${today().slice(0,4)}-01-01" required></label>
      <label class="fld"><span>Through</span><input name="to" type="date" value="${today()}" required></label>
      <button class="btn primary">View report</button></form>`;
    const panel=$('form',picker),f=panel.elements;
    const team=document.createElement('div');picker.append(team);
    const current=()=>companies.find(c=>c.id===f.company.value);
    f.company.onchange=()=>{
      const {role,id}=current(),detail=['accountant','administrator'].includes(role);
      const staff=['sales','purchases'].includes(role);
      for(const el of panel.querySelectorAll('label:not(:first-child),button'))el.style.display=staff?'none':'';
      team.replaceChildren();
      if(staff||role==='administrator'){
        const area=document.createElement('div');team.append(area);showRequests(area,id);
      }
      f.report.innerHTML=opts([['pl','Profit & Loss'],['bs','Balance Sheet'],...(detail?[['tb','Trial Balance'],['gl','General Ledger']]:[])]);
      f.from.disabled=false;
    };
    f.report.onchange=()=>{f.from.disabled=f.report.value==='bs';};
    f.company.onchange();panel.oninput=clear;panel.onchange=clear;
    panel.onsubmit=async e=>{
      e.preventDefault();if(['sales','purchases'].includes(current().role))return;clear();
      const ticket=version,c=current(),key=f.report.value;
      const path=key==='pl'?'profit-loss':key==='bs'?'balance-sheet':'reports/'+key;
      out.textContent='Loading report…';
      try{
        const result=await API.get('/ledger/companies/'+c.id+'/'+path+'?'+new URLSearchParams({from:f.from.value,to:f.to.value,asOf:f.to.value}));
        if(version===ticket)out.innerHTML=sharedReportTable(key,result,c.currency);
      }catch(err){if(version===ticket)out.textContent='Report unavailable. '+err.message;}
    };
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=$('button',form);button.disabled=true;
    try{await API.post('/ledger/shared/accept',{code:form.elements.code.value.trim()});form.reset();status.textContent='Invitation accepted.';await refresh();}
    catch(err){status.textContent=err.message;}finally{button.disabled=false;}
  };
  refresh().catch(e=>status.textContent=e.message);
};

Act['team-queue']=()=>{
  const company=DB.ws.companyId;
  const ov=drawer('Approvals &amp; history · '+esc(DB.ws.name),'<div id="team-list"></div>',{wide:true});
  showRequests($('#team-list',ov),company);
};

async function showRequests(area,company,message=''){
  const path='/ledger/companies/'+company+'/requests';
  area.textContent='Loading requests…';
  try{
    const {role,requests,contacts}=await API.get(path);
    if(!area.isConnected)return;
    const manager=role==='administrator'||role==='owner';
    const sales=role==='sales',type=sales?'invoices':'bills';
    const format=n=>(n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
    const stamp=date=>esc(new Date(date).toLocaleString('en-IN'));
    const pending=requests.filter(t=>t.status==='pending').length;
    area.innerHTML=`<div class="row wrap mt"><h3>${manager?'Approvals':sales?'Invoice requests':'Bill requests'}</h3>
      <span class="sp"></span><button class="btn sm" data-refresh-team>Refresh</button></div>
      <p class="mt muted">Approval creates an unposted draft. The owner reviews the final document number, tax and lines before issuing.</p>
      ${role==='owner'?'<p class="mt">After approval, refresh the workspace before editing. <button class="btn sm" data-refresh-books>Reload workspace</button></p>':''}
      ${manager?'':!contacts.length?'<p class="mt">Ask the owner to add an active INR contact.</p>':`<form class="form-g mt" data-request-form>
        <label class="fld"><span>${sales?'Customer':'Vendor'}</span><select required name="party"><option value="">Select contact</option>${opts(contacts.map(c=>[c.id,c.name]))}</select></label>
        <label class="fld"><span>Reference</span><input required name="reference" maxlength="60"></label>
        <label class="fld"><span>Document date</span><input required name="date" type="date" value="${today()}"></label>
        <label class="fld"><span>Due date</span><input required name="due" type="date" value="${today()}"></label>
        <label class="fld"><span>Service description</span><input required name="description" maxlength="180"></label>
        <label class="fld"><span>Before tax · INR</span><input required name="amount" type="number" min=".01" max="999999999.99" step=".01"></label>
        <button class="btn primary">Submit for approval</button></form>`}
      <p class="mt" role="status" data-team-status>${esc(message)}</p>
      <h3 class="mt">Request history · ${pending} pending</h3>
      ${requests.map(t=>{
        const b=t.payload;
        return `<div class="card mt" data-team-id="${t.id}">
          <div class="row wrap"><b>${t.document_type==='invoices'?'Invoice':'Bill'} · ${esc(b.reference)}</b><span class="sp"></span>${badge(t.status==='approved'?'good':'info',t.status)}</div>
          <p class="mt">${esc(b.name)} · ${format(b.paise)} before tax</p><p>${esc(b.description)}</p>
          <p class="sm muted">Dated ${esc(b.date)} · Due ${esc(b.due)}</p>
          <p class="sm muted">Submitted by ${esc(t.author)} · ${stamp(t.submitted_at)}</p>
          ${t.decided_at?`<p class="sm muted">Reviewed by ${esc(t.approver)} · ${stamp(t.decided_at)}</p><p>${esc(t.decision_note||'')}</p>`:''}
          ${manager && t.status==='pending'?`<label class="fld mt"><span>Review note (required for rejection)</span><input maxlength="250"></label>
            <div class="row wrap mt"><button class="btn primary" data-decision="approved">Approve as draft</button>
            <button class="btn" data-decision="rejected">Reject</button></div><p role="status"></p>`:''}</div>`;
      }).join('')||'<p class="muted">No requests yet.</p>'}`;
    const status=$('[data-team-status]',area);
    $('[data-refresh-team]',area).onclick=()=>showRequests(area,company);
    const reload=$('[data-refresh-books]',area);
    if(reload)reload.onclick=async()=>{
      await Sync.run();
      if(Sync.status==='saved'&&!Sync.pending)location.reload();
      else status.textContent='Resolve unsaved changes first.';
    };
    const form=$('[data-request-form]',area);
    if(form){
      const key=crypto.randomUUID();
      form.onsubmit=async event=>{
        event.preventDefault();
        const f=form.elements,button=$('button',form);
        if(!/^\d+(?:\.\d{1,2})?$/.test(f.amount.value)){status.textContent='Enter up to two decimal places.';return;}
        button.disabled=true;
        try{
          await API.post(path,{key,type,contactId:f.party.value,date:f.date.value,due:f.due.value,
            reference:f.reference.value,description:f.description.value,paise:Math.round(Number(f.amount.value)*100)});
          await showRequests(area,company,'Submitted for review.');
        }catch(e){status.textContent=e.message;button.disabled=false;}
      };
    }
    area.querySelectorAll('[data-decision]').forEach(button=>button.onclick=async()=>{
      const card=button.closest('[data-team-id]'),note=$('input',card).value.trim(),decision=button.dataset.decision;
      const result=$('[role=status]',card);
      if(decision==='rejected'&&!note){result.textContent='Enter a reason before rejecting.';return;}
      card.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        await API.post(path+'/'+card.dataset.teamId,{decision,note});
        await showRequests(area,company,decision==='approved'?'Approved as a draft. The owner must reload the workspace.':'Request rejected.');
      }catch(e){result.textContent=e.message;card.querySelectorAll('button').forEach(b=>b.disabled=false);}
    });
  }catch(e){area.textContent=e.message;}
}
