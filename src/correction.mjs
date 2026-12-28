// A person can request a replacement or withdrawal of ONE invoice at a time.
// These portable files are not signed and never carry a payment instruction.
// Scope, prices and policy are replayed against the buyer's own references.
import { parseXlm, formatXlm } from './accounting.mjs';
import { compareClaims, parseClaims } from './claims.mjs';
import { cleanHeader, normalizeInvoice } from './intake.mjs';
import { readReviewCase, writeReviewCase, previewFollowUp } from './review-case.mjs';

export const packetLimit = 1024 * 1024;
const fileHeader = schema => ({ schema, network: 'Stellar Testnet', authorization: false });
const packetTypes = {
  review: 'orbitpact-review-case/2',
  request: 'orbitpact-invoice-question/1',
  reply: 'orbitpact-invoice-reply/1',
};
const reasons = ['reuse', 'fields', 'missing', 'clarify'];
const hexId = /^[0-9a-f]{64}$/;
const invoiceId = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/;

function requireCase(ok, message = 'Invalid case history.') {
  if (!ok) throw Error(message);
}
function fixed(obj, keys) {
  requireCase(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    keys.length === Object.keys(obj).length && keys.every(k => Object.hasOwn(obj, k)));
}
function caseText(text) {
  requireCase(typeof text === 'string' && new TextEncoder().encode(text).length <= packetLimit,
    'Case history exceeds 1 MiB.');
  return JSON.parse(text);
}
function packetString(obj) {
  const text = JSON.stringify(obj, null, 2) + '\n';
  caseText(text);
  return text;
}
function packetFields(obj, type, keys) {
  fixed(obj, ['schema', 'network', 'authorization', ...keys]);
  requireCase(obj.schema === packetTypes[type] && obj.network === 'Stellar Testnet' &&
    obj.authorization === false);
}
async function caseHash(payload) {
  const message = new TextEncoder().encode(JSON.stringify(payload));
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', message);
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

const rowSet = (csv, id) => csv.split('\n').slice(1).filter(line => line.split(',',1)[0] === id);
function checkInvoiceTable(csv, id) {
  requireCase(typeof id === 'string' && invoiceId.test(id) && id.toUpperCase() !== 'REFERENCE');
  requireCase(csv === normalizeInvoice(csv) && parseClaims(csv).every(row => row.invoice === id),
    'Use the requested invoice ID only.');
}
const table = lines => [cleanHeader, ...lines].join('\n');

// A request ID includes a random correlation value. It is not a credential.
// It commits only to the selected invoice, not the rest of the buyer's batch.
async function questionId(q) {
  return caseHash([q.schema, q.network, q.sequence, q.invoice, q.reason, q.csv, q.synthetic]);
}

export async function makeQuestion(review, invoice, reason) {
  const sequence = globalThis.crypto.randomUUID();
  const csv = table(rowSet(review.csv, invoice));
  const q = { ...fileHeader(packetTypes.request), sequence, invoice, reason, csv,
    synthetic: !!review.synthetic };
  q.requestId = await questionId(q);
  return readQuestion(packetString(q));
}

export async function readQuestion(text) {
  const q = caseText(text);
  packetFields(q, 'request', ['sequence','invoice','reason','csv','synthetic','requestId']);
  requireCase(typeof q.sequence === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(q.sequence) &&
    reasons.includes(q.reason) && typeof q.synthetic === 'boolean');
  checkInvoiceTable(q.csv, q.invoice);
  requireCase(q.requestId === await questionId(q), 'Question checksum mismatch.');
  return q;
}

export async function makeReply(question, replacement) {
  const q = await readQuestion(packetString(question));
  const csv = replacement === null ? null : normalizeInvoice(replacement);
  const reply = { ...fileHeader(packetTypes.reply), requestId: q.requestId, invoice: q.invoice,
    action: csv === null ? 'withdraw' : 'replace', csv, synthetic: q.synthetic };
  return readReply(packetString(reply), q);
}

export function readReply(text, q) {
  const reply = caseText(text);
  packetFields(reply, 'reply', ['requestId','invoice','action','csv','synthetic']);
  requireCase(q && reply.requestId === q.requestId && reply.invoice === q.invoice &&
    reply.synthetic === q.synthetic, 'Reply does not refer to the open request.');
  if (reply.action === 'replace') {
    checkInvoiceTable(reply.csv, q.invoice);
    const hashes = new Set(parseClaims(q.csv).map(row => row.hash));
    requireCase(parseClaims(reply.csv).every(row => hashes.has(row.hash)),
      'A new transaction requires a separate review.');
    requireCase(reply.csv !== q.csv, 'Replacement is unchanged.');
  } else {
    requireCase(reply.action === 'withdraw' && reply.csv === null);
  }
  return reply;
}

// Multiset subtraction, not index-based comparison: reordering alone is not
// a correction and two identical copies must not collapse into a single row.
export function changedClaims(before, after) {
  const asRows = csv => csv ? parseClaims(csv) : [];
  const key = r => [r.invoice,r.hash,r.op,r.from,r.to,r.asset,r.amount].join(',');
  const original = asRows(before), added = asRows(after), removed = [];
  for (const row of original) {
    const index = added.findIndex(candidate => key(candidate) === key(row));
    if (index === -1) removed.push(row);
    else added.splice(index, 1);
  }
  return { removed, added };
}

export function spendCheck(csv, budget = '') {
  if (budget === '') return null;
  requireCase(typeof budget === 'string' && /^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(budget),
    'Invalid XLM budget.');
  const limit = parseXlm(budget);
  requireCase(limit <= 9223372036854775807n, 'Invalid XLM budget.');
  const rows = parseClaims(csv);
  const mixed = rows.some(row => row.asset !== 'XLM');
  const total = rows.reduce((sum,row) => row.asset === 'XLM' ? sum + parseXlm(row.amount) : sum, 0n);
  return {
    limit: formatXlm(limit), claimedXlm: formatXlm(total), mixed,
    excessXlm: formatXlm(total > limit ? total - limit : 0n),
    within: !mixed && total <= limit, authorization: false,
  };
}

export function workflowState(a) {
  if (a.closed && canFinish(a)) return 'done';
  return a.pending ? 'waiting' : a.marked.length || a.steps?.length || a.budget ? 'review' : 'new';
}

export function canFinish(a) {
  if (!a.pin || a.pin !== a.result.expectedRecipient || a.result.needsReview || a.pending ||
      a.marked.length || !a.result.coverage || !a.result.rows.length || a.policy?.within === false) return false;
  // Re-evaluate the gross cap instead of trusting a previously displayed outcome.
  return !a.budget || spendCheck(a.csv, a.budget).within;
}

function withInputs(a, csv) {
  const result = compareClaims(a.refs, csv, a.pin, !!a.pin);
  return { ...a, csv, result, policy: spendCheck(csv, a.budget), marked: [], closed: false,
    previous: [], query: '', filter: 'all', selected: Math.max(0,result.rows.findIndex(r=>r.issues.length)),
    view: result.rows.length<=8 && result.payments.length<=10 ? 'map' : 'list', demo: false, both: false };
}

function applyInvoice(csv, q, reply) {
  const lines = csv.split('\n').slice(1);
  const first = lines.findIndex(line => line.split(',',1)[0] === reply.invoice);
  const kept = lines.filter(line => line.split(',',1)[0] !== reply.invoice);
  requireCase(first !== -1 && table(rowSet(csv,reply.invoice)) === q.csv);
  kept.splice(first, 0, ...(reply.csv ? reply.csv.split('\n').slice(1) : []));
  requireCase(kept.length, 'Withdrawal leaves no lines to check.');
  return normalizeInvoice(table(kept));
}

function requirePending(a) {
  const last = a.steps?.at(-1);
  requireCase(a.pending && !a.closed && last && last.reply === null && !last.cancelled &&
    last.question.requestId === a.pending.requestId, 'No open request.');
}

// Cancelling is a local event. It cannot recall a file or edit the invoice.
export function cancelQuestion(a) {
  requirePending(a);
  const steps = [...a.steps.slice(0,-1), {question:a.pending, reply:null, cancelled:true}];
  return {...a, steps, pending:null};
}

// A separately obtained recipient can be pinned without editing the invoice.
// Preserve earlier corrections, all transaction references and the budget.
export function setRecipient(a, pin) {
  requireCase(!a.pending && !a.closed && !a.pin && !!pin, 'Start a new review to change a pinned recipient.');
  const after = withInputs({...a, pin}, a.csv);
  return {...after, marked:a.marked.filter(n=>after.result.rows[n-2]?.issues.length)};
}

export function reviewReply(a, text) {
  requirePending(a);
  const reply = readReply(text, a.pending);
  const delta = changedClaims(a.pending.csv, reply.csv);
  requireCase(delta.removed.length || delta.added.length, 'No change in the invoice lines.');
  const after = withInputs(a, applyInvoice(a.csv, a.pending, reply));
  const steps = [...a.steps.slice(0,-1), {question: a.pending, reply}];
  return { ...delta, next: { ...after, steps, pending: null } };
}

export async function openQuestion(a, question) {
  requireCase(!a.closed && !a.pending && (a.steps?.length ?? 0) < 6, 'Cannot open another request.');
  const q = await readQuestion(packetString(question));
  requireCase(q.synthetic === !!a.synthetic && table(rowSet(a.csv, q.invoice)) === q.csv &&
    !a.steps?.some(step => step.question.requestId === q.requestId));
  const steps = [...(a.steps ?? []), {question: q, reply: null}];
  // Reserve room for a full-size reply before requesting it.
  const bytes = new TextEncoder().encode(JSON.stringify(steps)).length;
  requireCase(bytes < packetLimit - 300 * 1024, 'Case history full. Save before starting a new review.');
  return { ...a, steps, pending:q, original:a.original ?? a.csv };
}

// A v1 file remains the minimal exchange for a review with flags only.
// A v2 file adds local workflow inputs, *never* a trusted result, proof or consent.
export async function writeWorkflow(a) {
  if (!a.steps?.length && !a.closed && !a.budget) return writeReviewCase(a);
  const csv = a.original ?? a.csv;
  const base = JSON.parse(await writeReviewCase(withInputs(a,csv)));
  const file = { ...fileHeader(packetTypes.review), base, steps:a.steps ?? [],
    budget:a.budget ?? '', followUp:a.marked, closed:!!a.closed };
  const text = packetString({...file, checksum: await caseHash(file)});
  const saved = await readWorkflow(text);
  const rebuilt = restoreWorkflow(saved, a.refs, a.online);
  requireCase(rebuilt.csv === a.csv && rebuilt.closed === !!a.closed &&
    rebuilt.pending?.requestId === a.pending?.requestId &&
    JSON.stringify(rebuilt.marked) === JSON.stringify(a.marked), 'Recheck before saving.');
  return text;
}

export async function readWorkflow(text) {
  const file = caseText(text);
  if (file?.schema !== packetTypes.review) return readReviewCase(text);
  const {checksum, ...data} = file;
  packetFields(file,'review',['base','steps','budget','followUp','closed','checksum']);
  requireCase(typeof checksum === 'string' && hexId.test(checksum) &&
    checksum === await caseHash(data), 'Case checksum mismatch.');
  const base = await readReviewCase(JSON.stringify(file.base));
  requireCase(!base.followUp.length && typeof file.budget === 'string' &&
    typeof file.closed === 'boolean' && Array.isArray(file.steps) && file.steps.length <= 6 &&
    Array.isArray(file.followUp) && file.followUp.length <= 200);
  spendCheck(base.invoiceCsv, file.budget);
  let csv = base.invoiceCsv;
  const seen = new Set();
  for (const [i, step] of file.steps.entries()) {
    const cancelled = step?.cancelled === true;
    fixed(step,cancelled ? ['question','reply','cancelled'] : ['question','reply']);
    const q = await readQuestion(packetString(step.question));
    requireCase(!seen.has(q.requestId) && base.syntheticExample === q.synthetic);
    seen.add(q.requestId);
    requireCase(table(rowSet(csv,q.invoice)) === q.csv);
    if (cancelled) requireCase(step.reply === null);
    else if (step.reply === null) requireCase(i === file.steps.length-1 && !file.closed);
    else {
      const reply = readReply(packetString(step.reply),q);
      const delta = changedClaims(q.csv,reply.csv);
      requireCase(delta.removed.length || delta.added.length, 'No change in the invoice lines.');
      csv = applyInvoice(csv,q,reply);
    }
  }
  checkFollowUpLines(file.followUp, parseClaims(csv).length);
  return { ...base, history:file.steps, budget:file.budget, closed:file.closed, followUp:file.followUp };
}

function checkFollowUpLines(lines, rowCount) {
  let previous = 1;
  for (const line of lines) {
    requireCase(Number.isSafeInteger(line) && line > previous && line <= rowCount + 1);
    previous = line;
  }
}

// Rebuild every version against the same freshly supplied payment scope.
// Imported "closed" is a local annotation, not evidence or an approval.
export function restoreWorkflow(saved, refs, online) {
  requireCase(!saved.lookupRequired || online === true, 'Online verification required.');
  const csv = saved.invoiceCsv;
  const wanted = new Set(parseClaims(csv).map(r=>r.hash));
  requireCase(refs.length === wanted.size && refs.every(r=>wanted.has(r.hash)));
  let a = withInputs({refs, pin:saved.expectedRecipient, online, synthetic:saved.syntheticExample,
    original:csv, budget:saved.budget ?? '', steps:[], pending:null}, csv);
  for (const step of saved.history ?? []) {
    const q = step.question;
    requireCase(table(rowSet(a.csv,q.invoice)) === q.csv);
    a.steps.push({question:q,reply:null});
    a.pending=q;
    if (step.cancelled) a = cancelQuestion(a);
    else if (step.reply) a = reviewReply(a, packetString(step.reply)).next;
  }
  checkFollowUpLines(saved.followUp, a.result.rows.length);
  a.marked = saved.followUp.filter(n=>a.result.rows[n-2].issues.length);
  previewFollowUp(a, a.marked);
  a.closed = !!saved.closed && canFinish(a);
  return a;
}
