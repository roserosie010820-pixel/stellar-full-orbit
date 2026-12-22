import { createHash } from 'node:crypto';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { parseXlm, formatXlm } from './accounting.mjs';
import { matchLines } from './match.mjs';
import { verifyBundle } from './pair.mjs';
import { readHistory, verifyOnline } from './stellar.mjs';

const header = 'settlement_tx,provider,tool,amount_xlm';

// The v1 and v2 closes contain one provider payment per completed tool, in report order.
// Rebuild and verify BOTH transactions before mapping those operations to labels.
export function signedItems(bundle) {
  if (!verifyBundle(bundle).signed) throw new Error('Use a signed Testnet proof. A local quote review has no provider payments.');
  const { plan, analysis: { report } } = bundle;
  const close = TransactionBuilder.fromXDR(plan.close.envelope, Networks.TESTNET);
  return report.calls.filter(call => call.status === 'done').map((call, index) => {
    const payment = close.operations[index];
    if (payment.type !== 'payment' || payment.destination !== plan.parties.provider ||
        parseXlm(payment.amount) !== parseXlm(call.price)) throw new Error('Unexpected provider payment.');
    return { tool: call.tool, amount: parseXlm(payment.amount), operation: index + 1 };
  });
}

export function invoiceTemplate(bundle) {
  const items = signedItems(bundle);
  const { close, parties } = bundle.plan;
  return [header, ...items.map(({ tool, amount }) =>
    `${close.hash},${parties.provider},${tool},${formatXlm(amount)}`)].join('\n') + '\n';
}

// Restricted CSV: all four fields are identifiers or fixed-point amounts, never free text.
export function charges(csv, plan) {
  if (typeof csv !== 'string' || Buffer.byteLength(csv) > 16384) throw new Error('Use a UTF-8 invoice up to 16 KiB.');
  const [first, ...rows] = csv.replace(/^\uFEFF/, '').replace(/\r?\n$/, '').split(/\r?\n/);
  if (first !== header) throw new Error(`Expected invoice header: ${header}`);
  if (rows.length < 1 || rows.length > 80) throw new Error('Provide 1 to 80 charges for a single settlement.');
  return rows.map((line, i) => {
    const row = i + 2;
    const fields = line.split(',');
    const [hash, payee, tool, price] = fields;
    if (fields.length !== 4 || !/^[a-z][a-z0-9_-]{0,31}$/.test(tool)) throw new Error(`Invoice row ${row}: expected four fields and a lowercase tool ID.`);
    if (hash !== plan.close.hash) throw new Error(`Invoice row ${row}: settlement transaction does not match this proof.`);
    if (payee !== plan.parties.provider) throw new Error(`Invoice row ${row}: provider does not match the signed recipient.`);
    if (!/^(0|[1-9]\d{0,6})(\.\d{1,7})?$/.test(price)) throw new Error(`Invoice row ${row}: invalid XLM amount (up to 7 decimal places).`);
    return { row, tool, amount: parseXlm(price) };
  });
}

// This tariff permits a tool at most once. Prefer an exact row regardless of file order.
// Missing and excess charges never cancel one another out, even if the totals agree.
export async function reconcileInvoice(bundle, csv, { online = false, net, separateSnapshot = false } = {}) {
  const items = signedItems(bundle);
  const { analysis: { report, fingerprint }, plan } = bundle;
  const rows = charges(csv, plan);
  const { lines, ...totals } = matchLines(items, rows, report.calls);
  const result = {
    schema: 'orbitpact-invoice/1', network: 'Stellar Testnet', reviewId: report.id, fingerprint,
    invoiceSha256: createHash('sha256').update(csv).digest('hex'),
    provider: plan.parties.provider, open: plan.open.hash, close: plan.close.hash,
    cap: report.cap, signed: report.due, refund: report.refund,
    ...totals, lines: lines.map(({ expected, ...line }) => ({ ...line, signed: expected })), online: false,
  };
  // Never infer a payment from the presence of saved receipt fields.
  if (online === true) {
    const check = await (separateSnapshot ? readHistory : verifyOnline)(bundle, net);
    const { receipts } = check;
    result.online = check.online;
    result.history = check.history;
    result.balanceStatus = check.balanceStatus;
    result.checkedAt = new Date().toISOString();
    result.ledger = { open: receipts.open.ledger, close: receipts.close.ledger,
      fees: formatXlm(parseXlm(receipts.open.fee) + parseXlm(receipts.close.fee)),
      mergedExtra: receipts.close.mergedExtra };
  }
  return result;
}
