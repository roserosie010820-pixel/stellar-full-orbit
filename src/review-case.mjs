// A case is a portable set of inputs + reviewer marks, never a cached verdict.
// The browser and Node tests use this exact code. No addresses, amounts or
// selections are filled from a payment when constructing the invoice.
import { isPublicAccount } from './public-account.mjs';
import { parseXlm, formatXlm } from './accounting.mjs';
import { compareClaims, parseClaims } from './claims.mjs';
import { normalizeInvoice } from './intake.mjs';

export const caseLimit = 160 * 1024;
const caseSchema = 'orbitpact-review-case/1';
const caseKeys = ['schema', 'network', 'authorization', 'syntheticExample', 'lookupRequired',
  'invoiceCsv', 'expectedRecipient', 'followUp'];

function checkMarks(rows, marks, requireFlag) {
  if (!Array.isArray(marks) || marks.length > rows.length) throw Error('Invalid follow-up list.');
  let previous = 1;
  for (const line of marks) {
    if (!Number.isSafeInteger(line) || line <= previous) throw Error('Invalid follow-up line.');
    const row = rows[line - 2];
    if (!row || row.row !== line ||
        (requireFlag && !row.issues.length)) throw Error('Invalid follow-up line.');
    previous = line;
  }
}

function caseRows(csv, pin) {
  if (typeof pin !== 'string' || (pin && !isPublicAccount(pin)))
    throw Error('Invalid case recipient.');
  const rows = parseClaims(csv);
  if (new Set(rows.map(row => row.hash)).size > 4) throw Error('Too many transactions.');
  return rows;
}

// Positional flags must not survive an edit, addition, reorder or scope change.
// They are advisory: the caller still intersects them with fresh findings.
export function sameCaseInputs(saved, csv, pin) {
  return Boolean(saved && saved.invoiceCsv === csv && saved.expectedRecipient === pin);
}

// Keep the scope of transactions and recipient fixed. Removing every claim for
// a payment can expose a coverage gap. Never turn an empty set into a match.
export function previewFollowUp(review, marks) {
  const { result, csv, pin, refs } = review;
  checkMarks(result.rows, marks, true);
  const chosen = new Set(marks);
  const totals = new Map();
  for (const row of result.rows) {
    if (!totals.has(row.asset)) totals.set(row.asset, { all: 0n, held: 0n });
    const total = totals.get(row.asset);
    total.all += parseXlm(row.amount);
    if (chosen.has(row.row)) total.held += parseXlm(row.amount);
  }
  const amounts = Array.from(totals, ([asset, { all, held }]) => ({
    asset, claimed: formatXlm(all), followUp: formatXlm(held), remaining: formatXlm(all - held),
  }));
  const remaining = result.rows.length - marks.length;
  let projected = result;
  if (remaining && marks.length) {
    const subset = csv.split('\n').filter((_, i) => !chosen.has(i + 1)).join('\n');
    projected = compareClaims(refs, subset, pin, Boolean(pin));
  }
  return {
    amounts, remaining,
    flagged: remaining ? projected.summary.exceptions : 0,
    shared: remaining ? projected.summary.reused : 0,
    missing: !pin ? null : remaining ? projected.coverage.uncovered.length
      : result.payments.filter(p => p.to === pin).length,
    authorization: false,
  };
}

// Fixed order makes the checksum independent of formatting and object key order.
// This detects accidental edits. Anyone can recalculate it; it is not a signature.
async function caseDigest(data) {
  const body = JSON.stringify(caseKeys.map(key => data[key]));
  const bytes = new TextEncoder().encode(body);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function writeReviewCase(review) {
  const data = {
    schema: caseSchema, network: 'Stellar Testnet', authorization: false,
    syntheticExample: Boolean(review.synthetic), lookupRequired: Boolean(review.online),
    invoiceCsv: normalizeInvoice(review.csv), expectedRecipient: review.pin ?? '',
    followUp: [...review.marked],
  };
  const rows = caseRows(data.invoiceCsv, data.expectedRecipient);
  if (rows.length !== review.result.rows.length ||
      (review.result.expectedRecipient ?? '') !== data.expectedRecipient ||
      rows.some((row, i) => Object.keys(row).some(key => row[key] !== review.result.rows[i][key])))
    throw Error('Recheck invoice inputs before saving.');
  checkMarks(review.result.rows, data.followUp, true);
  return JSON.stringify({ ...data, checksum: await caseDigest(data) }, null, 2) + '\n';
}

export async function readReviewCase(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > caseLimit)
    throw Error('Case file exceeds 160 KiB.');
  const file = JSON.parse(text);
  if (!file || typeof file !== 'object' || Array.isArray(file) ||
      Object.keys(file).length !== caseKeys.length + 1 || !caseKeys.every(k => Object.hasOwn(file, k)) ||
      file.schema !== caseSchema || file.network !== 'Stellar Testnet' || file.authorization !== false ||
      typeof file.syntheticExample !== 'boolean' || typeof file.lookupRequired !== 'boolean' ||
      typeof file.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(file.checksum)) throw Error('Invalid case format.');
  if (normalizeInvoice(file.invoiceCsv) !== file.invoiceCsv) throw Error('Expected normalized invoice rows.');
  const rows = caseRows(file.invoiceCsv, file.expectedRecipient);
  checkMarks(rows, file.followUp, false);
  if (await caseDigest(file) !== file.checksum) throw Error('Case checksum mismatch.');
  return file;
}
