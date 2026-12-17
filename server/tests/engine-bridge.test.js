// The server builds ledger entries with the browser's accounting code. Run: node --test server/tests/engine-bridge.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLedgerEntries } from '../src/ledger/engine-bridge.js';

const base = () => ({
  items: [{ id: 'i', name: 'Widget', type: 'goods', cost: 60 }],
  invoices: [{ id: 'v', number: 'INV-1', date: '2026-04-10', status: 'sent', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'c', lines: [{ itemId: 'i', qty: 1, rate: 100, tax: 0, disc: 0 }] }],
  bills: [], creditnotes: [], vendorcredits: [], payments: [], expenses: [], txns: [], journals: [], adjustments: [], banks: [], coa: [],
});
const sumOf = (L, acc, k) => L.filter((e) => e.acc === acc).reduce((t, e) => t + e[k], 0);

test('an issued invoice produces balanced entries for sales and cost of goods', () => {
  const L = buildLedgerEntries(base());
  assert.equal(sumOf(L, '4000', 'cr'), 100);
  assert.equal(sumOf(L, '5000', 'dr'), 60);
  const dr = L.reduce((t, e) => t + e.dr, 0), cr = L.reduce((t, e) => t + e.cr, 0);
  assert.equal(Math.round(dr * 100), Math.round(cr * 100));
});

test('a later cost change does not change the entries of an issued invoice', () => {
  const data = base();
  buildLedgerEntries(data);                       // first build freezes the invoice
  data.items[0].cost = 90;
  const L = buildLedgerEntries(data);
  assert.equal(sumOf(L, '5000', 'dr'), 60);
});

test('drafts produce no entries', () => {
  const data = base(); data.invoices[0].status = 'draft';
  assert.equal(buildLedgerEntries(data).length, 0);
});

import {readFileSync as readSource} from 'node:fs';
const pageSource = name => readSource(new URL('../../client/js/pages/'+name+'.js',import.meta.url),'utf8');
const compareStatement = new Function(pageSource('importer').split('function parseVCard')[0]+pageSource('finance').split('// Statement review operates')[1].split('\n').slice(1).join('\n').split('// End statement calculation')[0]+';return reviewStatement')();
const day='2026-12-17';
const entry={date:day,dr:0,cr:10,ref:'A'};
const checkCsv=(rows,books=[entry],last='90')=>compareStatement('Date,Reference,Debit,Credit\n'+rows,books,day,day,'100',last);
const seed={date:day,dr:100,cr:0,src:{col:'banks'}};
test('statement recognises opening and day-first date',()=>assert.ok(checkCsv('17/12/2026,A,10,',[seed,entry]).ok));
test('same amount with distinct references matches once each',()=>assert.ok(checkCsv(day+',A,10,\n'+day+',B,10,',[seed,entry,{...entry,ref:'B'}],'80').ok));
test('duplicate cannot reuse a ledger entry',()=>assert.equal(checkCsv(day+',A,10,\n'+day+',A,10,',[seed,entry,entry],'80').ok,false));
test('offsetting missing entries prevent reconciliation',()=>assert.equal(checkCsv(day+',A,10,\n'+day+',B,,10',[seed],'100').issues,2));
test('reject invalid dates, precision and simultaneous debits and credits',()=>{for(const row of ['31/02/2026,A,10,',day+',A,10.001,',day+',A,10,2']) assert.throws(()=>checkCsv(row));});
test('balance mismatch blocks save',()=>assert.equal(checkCsv(day+',A,10,',[seed,entry],'89').ok,false));

const manualCsv = (pairs,book=[seed,entry]) => compareStatement('Date,Reference,Amount\n'+day+',B,-10',book,day,day,'100','90',new Map(pairs));
test('manual reference mismatch can be resolved and undone',()=>{
  assert.ok(manualCsv([[2,1]]).ok);
  assert.equal(manualCsv([]).ok,false);
});
test('manual match cannot change amount or direction',()=>{
  for(const e of [{...entry,cr:11},{...entry,cr:0,dr:10}]) assert.throws(()=>manualCsv([[2,1]],[seed,e]));
});
test('manual match cannot reuse a book row',()=>{
  assert.throws(()=>compareStatement('Date,Reference,Amount\n'+day+',B,-10\n'+day+',C,-10',[seed,entry],day,day,'100','80',new Map([[2,1],[3,1]])));
});
