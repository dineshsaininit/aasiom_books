// Profit and loss and balance sheet computed on the PostgreSQL ledger. Amounts are integer minor units.
// Account classes come from accounts.type; code 5000 is cost of goods sold, as on the browser screens.
// Accounts with no activity in the period are left out, the same as the browser's trial balance.

export async function activity(pool, companyId, from, to) {
  const r = await pool.query(`
    SELECT a.code, a.name, a.type,
           COALESCE(SUM(l.amount_minor) FILTER (WHERE l.side='D'),0)::bigint AS dr,
           COALESCE(SUM(l.amount_minor) FILTER (WHERE l.side='C'),0)::bigint AS cr
      FROM accounts a
      JOIN journal_lines l ON l.account_id = a.id
      JOIN journals j ON j.id = l.journal_id
           AND ($2::date IS NULL OR j.entry_date >= $2::date)
           AND ($3::date IS NULL OR j.entry_date <= $3::date)
     WHERE a.company_id = $1
     GROUP BY a.id, a.code, a.name, a.type
     ORDER BY a.code`, [companyId, from, to]);
  return r.rows.map((x) => ({ code: x.code, name: x.name, type: x.type, dr: Number(x.dr), cr: Number(x.cr) }))
    .filter((x) => x.dr !== 0 || x.cr !== 0);
}

export async function profitLossPg(pool, companyId, from, to) {
  const inc = [], cogs = [], exp = [];
  for (const a of await activity(pool, companyId, from, to)) {
    if (a.type === 'income') inc.push({ code: a.code, name: a.name, amt: a.cr - a.dr });
    else if (a.type === 'expense') (a.code === '5000' ? cogs : exp).push({ code: a.code, name: a.name, amt: a.dr - a.cr });
  }
  const sum = (xs) => xs.reduce((s, x) => s + x.amt, 0);
  const income = sum(inc), cost = sum(cogs), expense = sum(exp);
  return { inc, cogs, exp, income, cost, gross: income - cost, expense, net: income - cost - expense };
}

export async function balanceSheetPg(pool, companyId, asOf) {
  const A = [], Li = [], Eq = []; let earn = 0;
  for (const a of await activity(pool, companyId, null, asOf)) {
    if (a.type === 'asset') A.push({ code: a.code, name: a.name, amt: a.dr - a.cr });
    else if (a.type === 'liability') Li.push({ code: a.code, name: a.name, amt: a.cr - a.dr });
    else if (a.type === 'equity') Eq.push({ code: a.code, name: a.name, amt: a.cr - a.dr });
    else if (a.type === 'income') earn += a.cr - a.dr;
    else earn -= a.dr - a.cr;
  }
  const sum = (xs) => xs.reduce((s, x) => s + x.amt, 0);
  const assets = sum(A), liab = sum(Li), equity = sum(Eq) + earn;
  return { A, Li, Eq, earn, assets, liab, equity };
}
