import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { canCharge, formatXlm, parseXlm } from './accounting.mjs';

export const sample = `vendor,line,units,unit_usd,freight_usd
Aster,Q-101,100,10.20,60
Juniper,Q-202,100,10.00,35
Juniper,Q-202,100,10.00,35
Marlin,Q-303,100,9.75,105`;

export const prices = [
  ['validate', 'Check quote format', '0.05'],
  ['dedupe', 'Resolve duplicate lines', '0.1'],
  ['rank', 'Compare delivered costs', '0.15'],
  ['stress', 'Test a 25% freight rise', '0.25'],
];

export const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const money = /^(0|[1-9]\d{0,6})(?:\.(\d{1,2}))?$/;
function cents(value, line) {
  const match = money.exec(value);
  if (!match) throw new Error(`Row ${line}: use a USD amount below 10 million with at most two decimals.`);
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

// Deliberately small CSV dialect: quoted fields and doubled quotes, no multiline cells.
function fields(text, line) {
  const out = [];
  let i = 0;
  while (i <= text.length) {
    let cell = '';
    if (text[i] === '"') {
      i++;
      while (i < text.length) {
        if (text[i] !== '"') cell += text[i++];
        else if (text[i + 1] === '"') { cell += '"'; i += 2; }
        else break;
      }
      if (text[i++] !== '"') throw new Error(`Row ${line}: missing closing quote.`);
    } else {
      while (i < text.length && text[i] !== ',' && text[i] !== '"') cell += text[i++];
    }
    out.push(cell.trim());
    if (out.length > 5 || (i < text.length && text[i] !== ',')) throw new Error(`Row ${line}: invalid CSV quoting or columns.`);
    i++;
  }
  if (out.length !== 5) throw new Error(`Row ${line}: expected 5 fields.`);
  return out;
}

function parse(csv) {
  if (typeof csv !== 'string' || Buffer.byteLength(csv) > 32768) throw new Error('Use a UTF-8 CSV of up to 32 KiB.');
  const lines = csv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (lines[0] !== sample.split('\n')[0]) throw new Error('Expected header: vendor,line,units,unit_usd,freight_usd');
  if (lines.length < 3 || lines.length > 201) throw new Error('Include 2 to 200 lines for one item.');
  return lines.slice(1).map((text, index) => {
    const row = index + 2;
    const [vendor, line, units, unit, freight] = fields(text, row);
    if (!vendor || vendor.length > 56 || /[\p{Cc}\p{Cf}]/u.test(vendor) || !/^[\w.-]{1,32}$/.test(line)) {
      throw new Error(`Row ${row}: check supplier name and quote ID.`);
    }
    if (!/^[1-9]\d{0,5}$/.test(units)) throw new Error(`Row ${row}: units must be 1–999999.`);
    const unitCents = cents(unit, row);
    if (!unitCents) throw new Error(`Row ${row}: unit price must be positive.`);
    return { row, vendor, line, units: Number(units), unitCents, freightCents: cents(freight, row) };
  });
}

function dedupe(rows) {
  const unique = new Map(), repeats = [];
  for (const item of rows) {
    const first = unique.get(item.line);
    if (!first) unique.set(item.line, item);
    else if (isDeepStrictEqual(first, { ...item, row: first.row })) {
      repeats.push({ line: item.line, kept: first.row, removed: item.row });
    } else throw new Error(`Rows ${first.row} and ${item.row} conflict for ${item.line}. Resolve before paying.`);
  }
  const quotes = [...unique.values()];
  if (new Set(quotes.map(q => q.vendor.toLowerCase())).size !== quotes.length || quotes.length < 2) {
    throw new Error('Use one distinct quote per supplier, from at least two suppliers.');
  }
  if (quotes.some(q => q.units !== quotes[0].units)) throw new Error('Quantities differ. Request equal quantities before comparing.');
  return { quotes, repeats };
}

function compare(quotes, freightPercent) {
  const costs = quotes.map(q => {
    // Half-up rounding per shipment, integer cents throughout.
    const shipping = Math.floor((q.freightCents * freightPercent + 50) / 100);
    const goods = q.unitCents * q.units;
    return { vendor: q.vendor, line: q.line, goods, shipping, total: goods + shipping };
  }).sort((a, b) => a.total - b.total);
  const gap = costs[1].total - costs[0].total;
  return { costs, gap, leader: gap ? costs[0].vendor : null };
}

export function analyze(csv, cap, id = randomUUID(), onComplete) {
  if (!validId(id)) throw new Error('Invalid work order ID.');
  if (typeof cap !== 'string' || cap.length > 15) throw new Error('Enter the cap as a decimal XLM string.');
  const budget = parseXlm(cap);
  if (budget > parseXlm('10') || budget < parseXlm('0.05')) throw new Error('Set a cap of 0.05–10 XLM.');
  let spent = 0n;
  const calls = [], outputs = {};
  const tasks = {
    validate: () => parse(csv),
    dedupe: () => dedupe(outputs.validate),
    rank: () => compare(outputs.dedupe.quotes, 100),
    stress: () => compare(outputs.dedupe.quotes, 125),
  };
  for (const [tool, label, amount] of prices) {
    const price = parseXlm(amount);
    const allowed = canCharge({ budget, spent, price });
    const call = { tool, label, price: amount, status: allowed ? 'done' : 'blocked' };
    if (allowed) {
      outputs[tool] = tasks[tool]();
      spent += price;
      call.outputHash = digest(outputs[tool]);
      onComplete?.(tool, amount, call.outputHash);
    }
    calls.push({ ...call, cumulative: formatXlm(spent) });
    if (!allowed) break;
  }
  const report = { version: 'orbitpact/1', id, csv, cap: formatXlm(budget), calls, outputs,
    due: formatXlm(spent), refund: formatXlm(budget - spent) };
  return { report, fingerprint: digest(report) };
}

// Only hash objects constructed here, never input-dependent JSON key order.
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function replay({ report, fingerprint }) {
  if (!validId(report?.id)) throw new Error('Missing work order ID.');
  const expected = analyze(report.csv, report.cap, report.id);
  if (expected.fingerprint !== fingerprint || !isDeepStrictEqual(report, expected.report)) {
    throw new Error('Report mismatch: source, results, budget or fees have changed.');
  }
  return expected;
}
