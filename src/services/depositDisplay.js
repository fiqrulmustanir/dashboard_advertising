const excludedIds = new Set(['acc-8dpj4', 'adv.aptana']);
const normalize = value => String(value ?? '').trim().toLowerCase();

export function prepareDepositRows(rows) {
  return rows
    .filter(row => !excludedIds.has(normalize(row.mid)) && !excludedIds.has(normalize(row.accountId)))
    .slice()
    .sort((a, b) => b.amount - a.amount || String(a.brand).localeCompare(String(b.brand)));
}
