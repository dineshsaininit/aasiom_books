import { isDate } from '../utils/dates.js';

/** Whitelisted record collections — mirrors the client data model. */
export const COLLECTIONS = [
  'contacts', 'items', 'quotes', 'invoices', 'bills', 'expenses', 'payments', 'banks',
  'txns', 'journals', 'projects', 'time', 'budgets', 'recurring', 'goals', 'coa',
  'salesorders', 'challans', 'creditnotes', 'purchaseorders', 'vendorcredits', 'pricelists', 'adjustments', 'expenseReviews',
];
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_RECORD_BYTES = 256 * 1024;

const isStr = (v) => typeof v === 'string';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

const docRule = (r) =>
  !isStr(r.number) || !r.number ? 'number is required'
    : !isStr(r.contactId) ? 'contactId is required'
      : !isDate(r.date) ? 'date must be YYYY-MM-DD'
        : !Array.isArray(r.lines) || r.lines.length > 500 ? 'lines must be an array'
          : r.lines.some((l) => !isObj(l)) ? 'invalid line item' : null;

const rules = {
  contacts: (r) => (!isStr(r.name) || !r.name.trim() ? 'name is required' : !['customer', 'vendor'].includes(r.type) ? 'type must be customer or vendor' : null),
  items: (r) => (!isStr(r.name) || !r.name.trim() ? 'name is required' : null),
  quotes: docRule,
  invoices: docRule,
  bills: docRule,
  salesorders: docRule,
  challans: docRule,
  creditnotes: docRule,
  purchaseorders: docRule,
  vendorcredits: docRule,
  pricelists: (r) => (!isStr(r.name) || !r.name.trim() ? 'name is required' : !['sales', 'purchase'].includes(r.type) ? 'type must be sales or purchase' : null),
  adjustments: (r) => (!isDate(r.date) ? 'date must be YYYY-MM-DD' : !isStr(r.itemId) ? 'itemId is required' : !isNum(r.qty) ? 'qty must be a number' : null),
  expenseReviews: () => 'scheduled reviews are created by the server',
  expenses: (r) => (!isDate(r.date) ? 'date must be YYYY-MM-DD' : !isNum(r.amount) ? 'amount must be a number' : null),
  payments: (r) => (!isStr(r.docId) ? 'docId is required' : !isNum(r.amount) || r.amount <= 0 ? 'amount must be > 0' : !isDate(r.date) ? 'date must be YYYY-MM-DD' : !['in', 'out', 'refund', 'vrefund'].includes(r.kind) ? 'invalid payment kind' : null),
  banks: r => {
    if (!isStr(r.name) || !r.name.trim()) return 'Account name required';
    if (r.type && !['bank','cash','card','wallet'].includes(r.type)) return 'Invalid account type';
    if (r.number && !/^[0-9]{4}$/.test(r.number)) return 'Use only the last four digits';
    if (r.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(r.ifsc)) return 'Invalid IFSC format';
    if (r.opening && (!isNum(r.opening) || !isDate(r.openDate) || !Number.isSafeInteger(Math.round(r.opening*100)) ||
      Math.abs(r.opening*100-Math.round(r.opening*100))>.000001 || r.type==='cash' && r.opening<0)) return 'Invalid opening balance or date';
    if (['name','holder','branch','institution','location','description'].some(k=>r[k] &&
      (typeof r[k]!=='string' || /(?:[0-9][ -]?){13,19}/.test(r[k])))) return 'Use nicknames and omit complete card or account numbers';
    return null;
  },
  txns: (r) => (!isDate(r.date) ? 'date must be YYYY-MM-DD' : !isNum(r.amount) ? 'amount must be a number' : !['deposit', 'withdrawal', 'transfer'].includes(r.type) ? 'invalid type' : null),
  journals: (r) => (!isDate(r.date) ? 'date must be YYYY-MM-DD' : !Array.isArray(r.lines) || r.lines.length < 2 ? 'journal needs at least 2 lines' : balanced(r.lines) ? null : 'journal is not balanced'),
  projects: (r) => (!isStr(r.name) || !r.name.trim() ? 'name is required' : null),
  time: (r) => (!isStr(r.projectId) ? 'projectId is required' : !isNum(r.hours) ? 'hours must be a number' : !isDate(r.date) ? 'date must be YYYY-MM-DD' : null),
  budgets: (r) => (!isStr(r.category) ? 'category is required' : !isNum(r.amount) ? 'amount must be a number' : null),
  recurring: (r) => (!['invoice', 'expense', 'bill'].includes(r.kind) ? 'kind must be invoice, expense or bill' : !['weekly', 'monthly', 'quarterly', 'yearly'].includes(r.freq) ? 'invalid frequency' : !isDate(r.next) ? 'next must be YYYY-MM-DD' : null),
  goals: (r) => (!isStr(r.name) || !r.name.trim() ? 'name is required' : !isNum(r.target) ? 'target must be a number' : null),
  coa: (r) => (!isStr(r.code) || !isStr(r.name) || !['asset', 'liability', 'equity', 'income', 'expense'].includes(r.type) ? 'code, name and valid type required' : null),
};

function balanced(lines) {
  let dr = 0, cr = 0;
  for (const l of lines) {
    const d = Number(l.debit) || 0, c = Number(l.credit) || 0;
    if (d < 0 || c < 0 || (d > 0) === (c > 0)) return false;   // each line: exactly one positive side
    dr += d; cr += c;
  }
  return Math.abs(dr - cr) < 0.005;
}

/** Returns an error message, or null when the record is acceptable. */
export function validateRecord(collection, rec) {
  if (!COLLECTIONS.includes(collection)) return `unknown collection "${collection}"`;
  if (!isObj(rec)) return 'record must be an object';
  if (!isStr(rec.id) || !SAFE_ID.test(rec.id)) return 'record id must be 1-64 chars [A-Za-z0-9_-]';
  if (JSON.stringify(rec).length > MAX_RECORD_BYTES) return 'record too large';
  return rules[collection](rec);
}
