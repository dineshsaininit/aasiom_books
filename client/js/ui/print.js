'use strict';
// A document is rendered once for both the on-screen sheet and the A4 print surface.
const BooksPrint = (() => {
  const text = v => esc(v ?? '');
  const line = (...values) => values.filter(Boolean).map(text).join('<br>');
  const field = (name,value) => value!==undefined && value!==null && value!=='' ?
    `<div><small>${text(name)}</small><strong>${text(value)}</strong></div>` : '';
  const block = (title,html) => html ? `<section><h4>${text(title)}</h4>${html}</section>` : '';
  const state = code => code && GST_STATES[code] ? code+' · '+GST_STATES[code] : code;
  function header(title,number,status,compact=false) {
    return `<header>${DB.S.brandMode==='plain'?'<b>'+text(DB.S.company||DB.ws.name)+'</b>':`<img class="${compact?'compact':''}" src="assets/aasiom-${compact?'compact':'horizontal'}.png" alt="AASIOM Technologies Pvt Ltd">`}
      <div><h1>${text(title)}</h1><b>${text(number)}</b>${status?`<em>${text(status)}</em>`:''}</div></header>`;
  }
  function parties(c,label,taxId=DB.S.taxId,ship=''){
    const s=DB.S,addr=addrText(c.billing)||c.address;
    return `<div class="parties">${block('Organisation',`<b>${text(s.company||DB.ws.name)}</b><p>${line(s.address,s.phone,s.email,taxId&&'GSTIN / Tax ID '+taxId,s.printPan&&'PAN '+s.printPan,s.printCin&&'CIN '+s.printCin)}</p>`)}
      ${block(label,`<b>${text(c.name||'Not recorded')}</b><p>${line(addr,c.mobile||c.phone,c.email,c.pan&&'PAN '+c.pan,(c.gstin||c.taxId)&&'GSTIN / Tax ID '+(c.gstin||c.taxId))}</p>`+ (ship?block('Ship to',text(ship)):''))}</div>`;
  }
  function footer(sign=true){
    return `<footer><div>${text(DB.S.company||DB.ws.name)}<br>${text(DB.S.printWebsite||'AASIOM Books')}</div>
      ${sign?`<div class="signature">${text(DB.S.signatory||'Authorised signatory')}</div>`:`<div>Generated ${fmtDate(today())}</div>`}</footer>`;
  }
  function fields(kind,d){
    const defs=[['printAddress','Delivery address'],['printTerms','Payment or delivery terms']];
    if(['invoice','creditnote','challan','vendorcredit','bill'].includes(kind))defs.push(['reverseCharge','Reverse charge'],['printSupply','Place of supply (state and code)']);
    if(['creditnote','vendorcredit'].includes(kind))defs.push(['originalNo','Original document number'],['originalDate','Original document date'],['creditReason','Reason for credit']);
    if(['invoice','salesorder','purchaseorder','challan'].includes(kind))defs.push(['transport','Transporter / vehicle'],['tracking','Dispatch / tracking reference'],['deliveryDate','Dispatch date']);
    if(kind==='challan')defs.push(['movement','Reason for movement'],['packages','Packages / weight']);
    if(kind==='invoice')defs.push(['irn','IRN if already issued'],['ack','Acknowledgement reference']);
    return `<details class="mt"><summary>Print details · delivery, references and terms</summary><div class="form-g mt">${defs.map(([k,label])=>`<label class="fld"><span>${label}</span>${k==='reverseCharge'?`<select data-b="reverseCharge">${opts([['','Not specified'],['Yes','Yes'],['No','No']],d[k])}</select>`:`<input data-b="${k}" type="${k.endsWith('Date')?'date':'text'}" value="${text(d[k])}">`}</label>`).join('')}</div></details>`;
  }
  function documentSheet(kind,d) {
    const K=DOC[kind],s=DB.S,party=DB.find('contacts',d.contactId)||{},credit=isCreditKind(kind);
    const currency=d.currency||DB.ws.currency,fmt=v=>money(v,currency),t=docTotals(d);
    const gst=d.gstSnapshot,from=d.from&&DOC[d.from.kind]&&DB.find(DOC[d.from.kind].col,d.from.id);
    const taxId=gst ? gst.taxId||'' : s.taxId, supply=state(gst?.supply||d.supplyState)||d.printSupply;
    const balance=credit?creditBalance(d):balanceOf(d),live=!['draft','void'].includes(d.status);
    const original=d.originalNo||from?.number,origDate=d.originalDate||from?.date;
    const taxInvoice=kind==='invoice' && gst?.profile==='regular';
    const title=d.isOpening?'Opening balance':taxInvoice?'Tax invoice':K.title;
    const metadata=field('Date',fmtDate(d.date))+field(K.hasDue?'Due date':K.d2,K.hasDue?fmtDate(d.due):K.d2&&d.expiry?fmtDate(d.expiry):'')+
      field('Currency',currency)+field('Reference',d.ref)+field(credit?'Original document':'Related document',original)+
      field('Original date',origDate&&fmtDate(origDate))+field('Place of supply',supply)+field('Origin',state(gst?.origin))+
      field('Reverse charge',d.reverseCharge)+field('Exchange rate',d.rate&&currency!==DB.ws.currency?d.rate:'')+
      field('Project',DB.find('projects',d.projectId)?.name)+field('Transport',d.transport)+field('Dispatch ref.',d.tracking)+
      field('Dispatched',d.deliveryDate&&fmtDate(d.deliveryDate))+field('Packages',d.packages)+field('Movement',d.movement)+
      field('Credit reason',d.creditReason)+field('IRN',d.irn)+field('Acknowledgement',d.ack);
    const rows=(d.lines||[]).map((l,i)=>`<tr><td>${i+1}</td><td>${text(l.name)}${l.hsn?`<small>HSN / SAC ${text(l.hsn)}</small>`:''}</td>
      <td>${text(l.qty)} ${text(l.unit)}</td><td>${fmt(+l.rate)}</td><td>${text(l.disc||0)}%</td><td>${text(l.tax||0)}%</td><td>${fmt(r2(lineNet(l)))}</td></tr>`).join('');
    const parts=['cgst','sgst','utgst','igst'].filter(k=>gst?.[k]!=null);
    const total=(name,v,style='')=>`<div class="${style}"><span>${name}</span><b>${fmt(v)}</b></div>`;
    const sums=total('Subtotal',t.sub)+(t.discount?total('Document discount',-t.discount):'')+total('Before tax',r2(t.sub-t.discount))+
      (parts.length?parts.map(k=>total(k.toUpperCase(),gst[k]/100)).join(''):total('Tax',t.tax))+
      (t.adj?total('Adjustment',t.adj):'')+total('Total · '+text(currency),t.total,'grand')+
      (live&&(credit||K.hasDue)?total(credit?'Applied / refunded':'Settled / credited',r2(t.total-balance))+total(credit?'Credit remaining':'Balance due',balance,'due'):'');
    const missing=[];
    if(!s.address)missing.push('organisation address');
    if(!party.address&&!addrText(party.billing))missing.push('contact address');
    if(taxInvoice){
      if(!supply)missing.push('place of supply');
      if(!taxId)missing.push('organisation GSTIN');
      if(party.gstTreatment?.startsWith('Registered') && !(party.gstin||party.taxId))missing.push('recipient GSTIN');
      if(!/^[a-zA-Z0-9/-]{1,16}$/.test(d.number||''))missing.push('valid document number');
      if(!d.reverseCharge)missing.push('reverse charge');
      if((d.lines||[]).some(l=>!l.hsn))missing.push('HSN/SAC');
    }
    if(kind==='invoice' && currency==='INR' && t.tax&&!parts.length)missing.push('verified GST breakdown');
    if(credit&&(!original||!origDate))missing.push('original document and date');
    if(kind==='challan'&&(d.lines||[]).some(l=>!l.hsn||!l.unit))missing.push('HSN and unit');
    if(kind==='challan'&&!d.movement)missing.push('movement reason');
    return header(title,d.number,docStatus(d,kind))+
      parties(party,K.party==='vendor'?'Vendor':kind==='challan'?'Consignee':'Bill to',taxId,d.printAddress||addrText(party.shipping))+
      `<div class="facts">${metadata}</div>
      <table class="items"><thead><tr><th>#</th><th>Item / service</th><th>Qty / unit</th><th>Rate</th><th>Disc.</th><th>Tax</th><th>Net excl. tax</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="summary"><div>${block('Terms',line(d.terms,d.printTerms))}${kind==='invoice'&&s.printPayment?block('Payment instructions',text(s.printPayment)):''}</div><div class="amounts">${sums}</div></div>
      ${block('Notes',text(d.notes))}${missing.length?`<p class="review">Review before issue · Missing ${text(missing.join(', '))}</p>`:''}
      ${kind==='challan'?'<p class="received">Received by ____________________   Date ______________</p>':''}${footer()}`;
  }
  function output(html,name,wide=false){
    document.getElementById('print-surface')?.remove();
    const root=document.createElement('div');
    root.id='print-surface';root.className='book-sheet';
    root.innerHTML=html;
    document.body.append(root);
    const title=document.title;
    document.title=name;
    const style=document.createElement('style');
    style.textContent='@page{size:A4 '+(wide?'landscape':'portrait')+';margin:14mm 13mm 16mm; @bottom-right{content:"Page " counter(page) " / " counter(pages);font:9pt Arial;color:#48607c}}';
    document.head.append(style);
    const done=()=>{root.remove();style.remove();document.title=title;window.removeEventListener('afterprint',done);};
    window.addEventListener('afterprint',done);
    Promise.all([...root.querySelectorAll('img')].map(img=>img.decode())).then(()=>window.print()).catch(()=>{done();toast('Logo could not load. Refresh and try again.','err');});
  }
  function receipt(p){
    const doc=payDoc(p),c=DB.find('contacts',doc?.contactId)||{},currency=doc?.currency||DB.ws.currency;
    const title={in:'Payment receipt',out:'Payment voucher',refund:'Customer refund',vrefund:'Vendor refund'}[p.kind];
    const items=p.advance?advanceUses(p):[];
    const rows=items.map(x=>`<tr><td>${fmtDate(x.date)}</td><td>${x.reversesAllocation?'Reversal':isAllocation(x)?'Applied':'Refund'}</td><td>${text(payDoc(x)?.number||x.ref)}</td><td>${money(appliedAmount(x),currency)}</td></tr>`).join('');
    output(header(title,p.id,'',true)+parties(c,['in','refund'].includes(p.kind)?'Customer':'Vendor')+
      `<div class="facts">${field('Payment date',fmtDate(p.date))}${field('Method',p.mode||'Unspecified')}${field('Account',DB.find('banks',p.bank)?.name)}${field('Reference',p.ref)}${field('Document',doc?.number)}${field('Currency',currency)}${field('Exchange rate',currency!==DB.ws.currency?p.rate||doc?.rate:'')}</div>
      <div class="amounts"><div class="grand"><span>Amount</span><b>${money(p.amount,currency)}</b></div></div>
      ${rows?`<table><thead><tr><th>Date</th><th>Activity</th><th>Document</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>`:''}
      ${p.advance?field('Unapplied balance',money(unusedAdvance(p),currency)):''}${footer()}`,title+' '+p.id);
  }
  function report(root,title,period,contact){
    const table=root.querySelector('table');
    if(!table)return toast('No rows to print','err');
    const clone=table.cloneNode(true);
    clone.querySelectorAll('button,svg,input').forEach(e=>e.remove());
    const wide=clone.rows[0]?.cells.length>6;
    output(header(title,period,'')+(contact?parties(contact,'Account holder'):block('Organisation',line(DB.S.company||DB.ws.name,DB.S.address,DB.S.taxId)))+
      `<p>${text(DB.ws.currency)} · Generated ${fmtDate(today())}</p>`+clone.outerHTML+footer(false),title,wide);
  }
  function expense(e){
    const vendor=DB.find('contacts',e.contactId),net=+e.amount,total=r2(expTotal(e));
    output(header('Expense voucher',e.id,'',true)+(vendor?parties(vendor,'Vendor'):block('Organisation',line(DB.S.company,DB.S.address,DB.S.taxId)))+
      `<div class="facts">${field('Date',fmtDate(e.date))}${field('Category',accName(e.category))}${field('Reference',e.ref)}${field('Payment method',e.mode)}${field('Paid from',DB.find('banks',e.bank)?.name)}${field('Project',DB.find('projects',e.projectId)?.name)}</div>
      ${block('Description',text(e.note))}
      <div class="amounts"><div>Before tax <b>${money(net)}</b></div><div>Tax · ${text(e.taxRate||0)}% <b>${money(r2(total-net))}</b></div><div class="grand">Total <b>${money(total)}</b></div></div>${footer()}`,'Expense '+e.id);
  }
  function bank(b){
    const entries=DB.ledger().filter(e=>e.acc==='bank:'+b.id).sort((a,b)=>a.date.localeCompare(b.date));
    let running=0;
    const rows=entries.map(e=>{
      running=r2(running+e.dr-e.cr);
      return `<tr><td>${fmtDate(e.date)}</td><td>${text(e.memo)}</td><td>${text(e.ref)}</td><td class="r">${e.dr?money(e.dr):'—'}</td><td class="r">${e.cr?money(e.cr):'—'}</td><td>${money(running)}</td></tr>`;
    }).join('');
    output(header('Account activity',b.name,'')+block('Organisation',line(DB.S.company,DB.S.address))+
      `<div class="facts">${field('Account',b.institution||b.type)}${field('Last four digits',String(b.number||'').slice(-4))}${field('Book balance',money(running))}</div>
      <p>All recorded entries · ${text(DB.ws.currency)} · Internal ledger</p><table><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th class="r">In</th><th class="r">Out</th><th>Balance</th></tr></thead><tbody>${rows}</tbody></table>${footer(false)}`,'Account activity '+b.name,true);
  }

  return {fields,documentSheet,output,receipt,report,expense,bank};
})();


Act['print-expense']=el=>BooksPrint.expense(DB.find('expenses',el.dataset.id));
Act['print-bank']=el=>BooksPrint.bank(DB.find('banks',el.dataset.id));
