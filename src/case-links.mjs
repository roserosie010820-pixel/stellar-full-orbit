// Session-only advisory. One claim per matched operation, not per pair of
// screenshots or imported files. Never write another case into this export.
import { parseXlm, formatXlm } from './accounting.mjs';
import { combineInvoices } from './intake.mjs';

function eligible(a) {
  return a.result.network === 'Stellar Testnet' && !a.result.needsReview &&
    a.result.rows.length && a.result.rows.every(row => row.resolved && !row.issues.length);
}

// Within-batch problems are handled separately. Reopening the same invoice
// must not be misreported as a new claim with a different invoice ID.
export function caseLinks(a, cases) {
  const matches = [], unique = new Map(), totals = new Map();
  if (eligible(a)) {
    const keys = new Map(a.result.rows.map(r => [r.hash+':'+r.resolved, r]));
    for (const [index, other] of cases.entries()) {
      if (a === other || !!a.synthetic !== !!other.synthetic || !eligible(other)) continue;
      const pairs = [];
      for (const row of other.result.rows) {
        const key = row.hash+':'+row.resolved;
        const current = keys.get(key);
        if (!current || row.invoice === current.invoice) continue;
        const consistent = ['from','to','asset','amount','id'].every(k => current[k] === row[k]);
        pairs.push({current:current.row, other:row.row, consistent});
        if (!unique.has(key)) unique.set(key, current);
        if (!consistent) unique.set(key, null);
      }
      if (pairs.length) matches.push({index, closed:!!other.closed, pairs});
    }
  }
  for (const row of unique.values()) if (row)
    totals.set(row.asset, (totals.get(row.asset) ?? 0n) + parseXlm(row.amount));
  return {matches, count:unique.size, blocked:matches.some(m=>m.closed),
    inconsistent:[...unique.values()].includes(null),
    totals:[...totals].map(([asset,n])=>({asset, amount:formatXlm(n)}))};
}

// Combining creates NEW inputs. No approval, budget, flags, consent, replies
// or paid results are inherited. Do not drop a withdrawn transaction's scope.
export function pairedInputs(a, other) {
  const link = caseLinks(a,[other]);
  if (!link.count || link.inconsistent || a.pin && other.pin && a.pin !== other.pin)
    throw Error('Different evidence or scope.');
  const csv = combineInvoices([a.csv,other.csv]);
  const scope = new Set([...a.refs,...other.refs].map(r=>r.hash));
  const current = new Set([...a.result.rows,...other.result.rows].map(r=>r.hash));
  if (scope.size > 4 || scope.size !== current.size || [...scope].some(k=>!current.has(k)))
    throw Error('Keep the original scope.');
  return {csv, pin:a.pin || other.pin, synthetic:!!a.synthetic, lookupRequired:!!(a.online || other.online)};
}
