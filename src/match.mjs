import { formatXlm } from './accounting.mjs';

// Each executed tool in this tariff has one billable event. Never offset errors,
// even when totals agree. Used both before approval and after a signed close.
export function matchLines(items, rows, calls) {
  const chosen = new Map();
  for (const item of items) {
    const candidates = rows.filter(r => r.tool === item.tool);
    // Without an exact price, assign the largest row to minimize unmatched value.
    // Never combine several rows into a single authorized operation.
    const largest = candidates.reduce((a, b) => !a || b.amount > a.amount ? b : a, null);
    chosen.set(item.tool, candidates.find(r => r.amount === item.amount) ?? largest);
  }
  let billed = 0n, excess = 0n, shortfall = 0n;
  const lines = [];
  function append(row, tool, amount, item, reason) {
    const allowed = item?.amount ?? 0n;
    billed += amount;
    if (amount > allowed) excess += amount - allowed;
    else shortfall += allowed - amount;
    lines.push({ row, tool, billed: formatXlm(amount), expected: formatXlm(allowed),
      operation: item?.operation ?? null, reason });
  }
  for (const row of rows) {
    const item = items.find(i => i.tool === row.tool);
    if (!item) {
      const blocked = calls.some(c => c.tool === row.tool && c.status === 'blocked');
      append(row.row, row.tool, row.amount, null, blocked ? 'blocked' : 'not_in_plan');
    } else if (chosen.get(row.tool) !== row) {
      append(row.row, row.tool, row.amount, null, 'duplicate');
    } else {
      append(row.row, row.tool, row.amount, item, row.amount === item.amount ? 'match' : 'price');
    }
  }
  for (const item of items) if (!chosen.get(item.tool)) append(null, item.tool, 0n, item, 'missing');
  return { billed: formatXlm(billed), excess: formatXlm(excess), shortfall: formatXlm(shortfall),
    matches: lines.every(line => line.reason === 'match'), lines };
}
