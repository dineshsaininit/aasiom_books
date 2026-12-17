// Builds ledger entries with the SAME accounting code the browser uses (client/js/core/engine.js),
// so server-side migration and reporting cannot drift from what the screens show.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_PATH = path.resolve(here, '../../../client/js/core/engine.js');
let compiled = null;

function load() {
  if (compiled) return compiled;
  const src = fs.readFileSync(ENGINE_PATH, 'utf8');
  compiled = { src };
  return compiled;
}

/**
 * Returns the ledger entries for one workspace's data, exactly as the browser computes them.
 * Issued posting documents are frozen first (same as the browser does when it loads a workspace).
 * `data` is the workspace's data object: { invoices, bills, items, banks, payments, ... }.
 */
export function buildLedgerEntries(data) {
  const { src } = load();
  const ctx = { console, Date, Math, Object, JSON, Array, Number, String, Set, Map };
  vm.createContext(ctx);
  ctx.DB = {
    d: data,
    find(col, id) { return (this.d[col] || []).find((x) => x.id === id) || null; },
    ledger() { return ctx.__exp.buildLedger(); },
  };
  vm.runInContext(`${src}\n;this.__exp = { buildLedger, freezeIssued, ledgerIssues: () => ledgerIssues };`, ctx);
  ctx.__exp.freezeIssued(data);
  const entries = ctx.__exp.buildLedger();
  entries.issues = ctx.__exp.ledgerIssues();
  return entries;
}

/** base chart of accounts as the engine defines it (read from the engine source, not copied) */
export function outstanding(data,doc,source) {
  const ctx = {DB:{d:{creditnotes:[],vendorcredits:[],...data}},doc};
  const fn = ['creditnotes','vendorcredits'].includes(source) ? 'creditBalance' : 'balanceOf';
  return vm.runInNewContext(`${load().src}\n;${fn}(doc)`,ctx,{timeout:2000});
}

function BASE_CHART() {
  return vm.runInNewContext(`${load().src}\n;BASE_COA`, {}, { timeout: 5000 });
}

/** The browser's own profit-and-loss and balance-sheet functions, run on the same data (for parity tests). */
export function engineReports(data, { from, to, asOf }) {
  const { src } = load();
  const ctx = { console, Date, Math, Object, JSON, Array, Number, String, Set, Map };
  vm.createContext(ctx);
  // same chart of accounts as client/js/core/store.js: base chart + custom accounts + one account per bank
  ctx.DB = {
    d: data,
    find(col, id) { return (this.d[col] || []).find((x) => x.id === id) || null; },
    ledger() { return ctx.__exp.buildLedger(); },
    accounts() {
      return BASE_CHART().concat((data.coa || []).map((a) => ({ ...a, custom: true })),
        (data.banks || []).map((b) => ({ code: 'bank:' + b.id, name: b.name, type: b.type === 'card' && b.cardLiability ? 'liability' : 'asset', group: 'Cash & Bank' })));
    },
  };
  vm.runInContext(`${src}
;const accOf = (code) => DB.accounts().find((a) => a.code === code);
const accName = (code) => (accOf(code) || { name: code }).name;
this.__exp = { buildLedger, freezeIssued, profitLoss, balanceSheet };`, ctx);
  ctx.__exp.freezeIssued(data);
  return { pl: ctx.__exp.profitLoss(from, to), bs: ctx.__exp.balanceSheet(asOf) };
}

/** The workspace's chart of accounts exactly as the browser builds it: base chart + custom accounts + one per bank. */
export function workspaceChart(data) {
  return BASE_CHART().concat(
    (data.coa || []).map((a) => ({ code: a.code, name: a.name, type: a.type })),
    (data.banks || []).map((b) => ({ code: 'bank:' + b.id, name: b.name, type: b.type === 'card' && b.cardLiability ? 'liability' : 'asset' })));
}
