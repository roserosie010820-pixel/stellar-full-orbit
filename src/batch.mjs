// One namespace per verified close. CSVs never supply their own op numbers.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { signedItems, charges } from './invoice.mjs';
import { matchLines } from './match.mjs';
import { formatXlm, parseXlm } from './accounting.mjs';
import { digest } from './quotes.mjs';

const schema = 'orbitpact-batch/1';
const network = 'Stellar Testnet';
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const amount = x => x === '0' ? 0n : parseXlm(x);
const sum = values => formatXlm(values.reduce((s, v) => s + amount(v), 0n));

function collect(proofs, invoices) {
  if (!Array.isArray(proofs) || proofs.length < 1 || proofs.length > 12 ||
      !Array.isArray(invoices) || invoices.length < 1 || invoices.length > 32) {
    throw new Error('Choose 1–12 trusted proof JSONs and 1–32 invoice CSVs.');
  }
  const plans = new Map();
  for (const [i, bundle] of proofs.entries()) {
    if (Buffer.byteLength(JSON.stringify(bundle)) > 580000) throw new Error(`Proof ${i+1} is too large.`);
    let items;
    try { items = signedItems(bundle); }
    catch { throw new Error(`Proof ${i+1}: expected an intact, signed OrbitPact Testnet pair.`); }
    const { plan, analysis: { report, fingerprint } } = bundle;
    if (plans.has(plan.close.hash)) throw new Error('Include each signed settlement proof only once.');
    plans.set(plan.close.hash, {plan, report, fingerprint, items, files: []});
  }
  const copies = new Map();
  let count = 0;
  for (const [i, csv] of invoices.entries()) {
    if (typeof csv !== 'string' || Buffer.byteLength(csv) > 16384) throw new Error(`Invoice ${i+1}: use at most 16 KiB.`);
    // This first field selects a *candidate* proof. charges() checks the header,
    // every row's payee, close hash, tool identifier and exact price syntax.
    const close = csv.split(/\r?\n/, 2)[1]?.split(',', 1)[0];
    const proof = plans.get(close);
    if (!proof) throw new Error(`Invoice ${i+1}: missing signed proof or invalid settlement reference on row 2.`);
    let rows;
    try { rows = charges(csv, proof.plan); }
    catch (e) { throw new Error(`Invoice ${i+1}: ${e.message}`); }
    count += rows.length;
    if (count > 400) throw new Error('Limit the batch to 400 charge rows.');
    const sha = createHash('sha256').update(csv).digest('hex');
    const copy = 1 + (copies.get(sha) ?? 0);
    copies.set(sha, copy);
    const id = `${sha}:${copy}`;
    const single = matchLines(proof.items, rows, proof.report.calls);
    proof.files.push({id, close, billed:single.billed, standaloneMatch:single.matches, rows});
  }
  const entries = [...plans.values()].sort((a,b) => compare(a.plan.close.hash,b.plan.close.hash));
  for (const entry of entries) {
    entry.files.sort((a,b) => compare(a.id,b.id));
    for (const file of entry.files) file.identicalCopies = copies.get(file.id.split(':')[0]);
  }
  return entries;
}

// Compare verified work, not order IDs, prices or the source CSV bytes. The
// validation output covers all parsed rows; the other outputs cover the exact
// sequence of completed steps. Keep this grouping key local to this review.
function workInCommon(entries) {
  const groups = new Map();
  for (const {plan,report} of entries) {
    const steps = report.calls.filter(c => c.status === 'done');
    const key = JSON.stringify([report.version, steps.map(c => [c.tool, c.outputHash])]);
    if (!groups.has(key)) groups.set(key, {steps:steps.map(c => c.tool), plans:[]});
    groups.get(key).plans.push(plan);
  }
  const distinct = (plans, role) => new Set(plans.map(p => p.parties[role])).size;
  return [...groups.values()].filter(g => g.plans.length > 1).map(({steps,plans}) => ({
    closes:plans.map(p => p.close.hash), steps,
    buyers:distinct(plans, 'buyer'), providers:distinct(plans, 'provider'),
  }));
}

function summarize(entries, excluded) {
  const operations = [], extras = [], totals = [];
  for (const {plan, items, report, files} of entries) {
    const close = plan.close.hash;
    const rows = files.filter(f => !excluded.has(f.id)).flatMap(f =>
      f.rows.map(r => ({...r, file:f.id})));
    // Reuse single-invoice totals, never its choice of which tied line wins.
    // If two rows refer to one operation, every claimant goes to review.
    totals.push(matchLines(items, rows, report.calls));
    const ref = r => ({file:r.file, row:r.row, billed:formatXlm(r.amount)});
    for (const {tool, operation, amount} of items) {
      const hits = rows.filter(r => r.tool === tool);
      const issue = !hits.length ? 'missing' : new Set(hits.map(r => r.file)).size > 1 ? 'overlap'
        : hits.length > 1 ? 'duplicate' : hits[0].amount !== amount ? 'price' : 'match';
      operations.push({close, operation, tool, signed:formatXlm(amount), issue,
        claims:hits.map(r => ({...ref(r), exact:r.amount === amount}))});
    }
    for (const r of rows) if (!items.some(item => item.tool === r.tool)) {
      const blocked = report.calls.some(c => c.tool === r.tool && c.status === 'blocked');
      extras.push({close, tool:r.tool, ...ref(r), issue:blocked ? 'blocked' : 'not_in_plan'});
    }
  }
  const summary = {matches:totals.every(t => t.matches), billed:sum(totals.map(t => t.billed)),
    signed:sum(entries.map(e => e.report.due)), excess:sum(totals.map(t => t.excess)),
    shortfall:sum(totals.map(t => t.shortfall)), overlaps:operations.filter(o => o.issue === 'overlap').length,
    exceptions:operations.filter(o => o.issue !== 'match').length + extras.length};
  return {summary, operations, extras};
}

// The report is a replayable calculation, not a signed approval. Discard all
// uploaded conclusions; at replay even the exclusion list is checked against inputs.
export function auditBatch({proofs, invoices, excluded = [], replay} = {}) {
  const entries = collect(proofs, invoices);
  const files = entries.flatMap(e => e.files.map(({rows, ...file}) => file));
  const plans = entries.map(({plan, fingerprint}) => ({open:plan.open.hash, close:plan.close.hash, fingerprint}));
  if (!Array.isArray(excluded)) throw new Error('Use a list of file IDs for exclusions.');
  if (replay !== undefined) {
    if (excluded.length || replay?.schema !== schema) throw new Error('Replay requires one batch review JSON and no new exclusions.');
    excluded = replay.excluded;
  }
  if (!Array.isArray(excluded) || excluded.length >= files.length || excluded.length !== new Set(excluded).size ||
      excluded.some(id => !files.some(f => f.id === id))) throw new Error('Invalid exclusion. Keep at least one invoice and use each file ID once.');
  const omit = new Set(excluded);
  const original = summarize(entries, new Set());
  // Excluding an invoice cannot un-sign a plan or remove an advisory.
  const repeatedWork = workInCommon(entries);
  const review = omit.size ? summarize(entries, omit) : original;
  const batchId = digest([schema, network, plans, files.map(f => f.id)]);
  const reviewId = digest([schema, batchId, [...omit].sort()]);
  const report = {schema, network, batchId, reviewId, online:false, authorization:false, plans, files,
    ...(repeatedWork.length ? {repeatedWork} : {}),
    excluded:[...omit].sort(), original:original.summary,
    ...(omit.size ? {priorOperations:original.operations, priorExtras:original.extras} : {}), ...review};
  if (replay !== undefined && !isDeepStrictEqual(report, replay)) {
    throw new Error('Replay mismatch. Check the original proofs, invoice bytes, file count and review JSON.');
  }
  return report;
}

// Machine columns only. File names, vendor data, user notes and transaction
// envelopes never enter the extract. Include missing operations as blank rows.
export function batchCsv(report) {
  const rows = [['batch_id','network','status','close_hash','op_1based','tool','signed_op_xlm','file_id','csv_row','billed_xlm','price_exact','excluded_file_xlm','review_id']];
  const add = (issue, close, op, tool, signed, ref) => rows.push([report.batchId, 'Testnet', issue, close,
    op, tool, signed, ref?.file, ref?.row, issue === 'excluded_file' ? null : ref?.billed, ref?.exact,
    issue === 'excluded_file' ? ref.billed : null, report.reviewId]);
  for (const op of report.operations) {
    // Each authorized amount contributes exactly once, even on contested rows.
    add(op.issue,op.close,op.operation,op.tool,op.signed,null);
    for (const ref of op.claims) add('claim',op.close,op.operation,op.tool,null,ref);
  }
  for (const ref of report.extras) add(ref.issue,ref.close,null,ref.tool,null,ref);
  for (const f of report.files) if (report.excluded.includes(f.id)) add('excluded_file',f.close,null,null,null,f);
  return rows.map(row => row.join(',')).join('\r\n') + '\r\n';
}
