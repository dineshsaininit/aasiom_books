// Dummy workspace for migration dry runs. Synthetic values only.
export function dummyWorkspace() {
  const line = (itemId, qty, rate) => ({ itemId, qty, rate, tax: 0, disc: 0 });
  return {
    items: [{ id: 'widget', name: 'Widget', type: 'goods', cost: 60 }, { id: 'consult', name: 'Consulting', type: 'service' }],
    contacts: [{ id: 'acme', name: 'Acme', type: 'customer' }, { id: 'vend', name: 'Vendor Co', type: 'vendor' }],
    banks: [{ id: 'bank1', name: 'Current account', opening: 1000 }],
    invoices: [
      { id: 'inv1', number: 'INV-1', date: '2026-04-10', due: '2026-05-10', status: 'sent', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'acme', lines: [line('widget', 2, 100)] },
      { id: 'inv2', number: 'INV-2', date: '2026-04-15', due: '2026-05-15', status: 'paid', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'acme', lines: [line('consult', 1, 500)] },
      { id: 'inv3', number: 'INV-3', date: '2026-04-20', status: 'draft', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'acme', lines: [line('widget', 1, 100)] },
    ],
    bills: [{ id: 'bill1', number: 'BILL-1', date: '2026-04-05', status: 'sent', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'vend', lines: [line('widget', 5, 60)] }],
    creditnotes: [{ id: 'cn1', number: 'CN-1', date: '2026-04-25', status: 'sent', rate: 1, discount: 0, discType: '%', adj: 0, contactId: 'acme', lines: [line('widget', 1, 100)] }],
    vendorcredits: [],
    payments: [
      { id: 'pay1', docId: 'inv2', amount: 500, date: '2026-04-30', kind: 'in', bank: 'bank1' },
      { id: 'pay2', docId: 'bill1', amount: 100, date: '2026-04-28', kind: 'out', bank: 'bank1' },
      { id: 'pay3', docId: 'ghost', amount: 50, date: '2026-04-29', kind: 'in', bank: 'bank1' },
    ],
    expenses: [{ id: 'exp1', date: '2026-04-12', amount: 200, taxRate: 0, category: '6990', bank: 'bank1', note: 'Stationery' }, { id: 'exp2', date: '2026-04-13', amount: 75, taxRate: 0, category: '6990', bank: '', note: 'Taxi' }],
    txns: [], journals: [], adjustments: [{ id: 'adj1', date: '2026-04-18', itemId: 'widget', qty: -1, account: '5000' }], coa: [],
  };
}
