import { conflict } from '../utils/httpError.js';

// The operator supplies the approved place of supply. Never infer it from a billing address.
export function indiaTax(settings, doc, party) {
  const fail = message => { throw conflict('GST review required: ' + message); };
  const profile = settings.gstProfile;
  const taxId = String(settings.taxId || '').trim().toUpperCase();
  const supply = doc.supplyState;
  const states = new Set('01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 26 27 29 30 31 32 33 34 35 36 37 38'.split(' '));
  if (!party || !states.has(supply) || doc.supplyType !== 'domestic' ||
      (doc.currency && doc.currency !== 'INR') || Number(doc.rate ?? 1) !== 1 ||
      (party.gstTreatment && !['Registered Business - Regular','Registered Business - Composition','Unregistered Business','Consumer'].includes(party.gstTreatment)))
    fail('confirm an ordinary domestic INR sale, customer and place of supply');
  const rates = doc.lines.map(l => Number(l.tax ?? 0));
  if (rates.some(r => !Number.isFinite(r) || r < 0 || r > 100)) fail('invalid line rate');
  const minor = Math.round(doc.frozen.filter(l => l.acc === '2100').reduce((n,l) => n+l.cr-l.dr,0)*100);
  const base = { profile, supply, effectiveDate: doc.date, taxMinor: minor };
  if (profile === 'unregistered') {
    if (taxId || minor || rates.some(Boolean)) fail('review the GSTIN or tax on an unregistered sale');
    return base;
  }
  if (profile !== 'regular') fail('choose a supported business registration in Settings');
  const origin = taxId.slice(0,2);
  if (!states.has(origin) || !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/.test(taxId)) fail('check the business GSTIN');
  if (!Number.isSafeInteger(minor) || minor <= 0 || rates.some(r=>r===0)) fail('zero or exempt sales require separate review');
  const result = { ...base, taxId, origin, rates };
  if (origin !== supply) return { ...result, igst: minor };
  if (minor % 2) fail('confirm rounding of the odd paisa');
  const local = ['04','26','31','35','38'].includes(origin) ? 'utgst' : 'sgst';
  return { ...result, cgst: minor/2, [local]: minor/2 };
}
