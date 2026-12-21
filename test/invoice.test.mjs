import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { demoInvoice } from '../src/demo.mjs';
import { invoiceTemplate, reconcileInvoice } from '../src/invoice.mjs';
import { createBundle } from '../src/workspace.mjs';
import { signPair } from '../src/pair.mjs';
import { sample } from '../src/quotes.mjs';

const { bundle, csv } = await demoInvoice('corrected');
const [head, first, second, last] = csv.trim().split(/\r?\n/);

test('signed close maps to tool charges, never the refund or merge; no saved ledger claims offline', async () => {
  assert.equal(invoiceTemplate(bundle), csv.replaceAll('\r\n', '\n'));
  const result = await reconcileInvoice(bundle, ['\uFEFF' + head, last, second, first].join('\r\n'));
  assert.equal(result.matches, true);
  assert.equal(result.billed, '0.3');
  assert.equal(result.refund, '0.1');
  assert.deepEqual(result.lines.map(r => r.operation), [3,2,1]);
  assert.equal(result.online, false);
  assert.equal(result.ledger, undefined);
  assert.doesNotMatch(JSON.stringify(result), /Juniper|Q-202|envelope|vendor,line|buyerStart/);
});

test('duplicate and blocked rows are separately disputed, with exact amounts and CSV row numbers', async () => {
  const bill = await demoInvoice('overbill');
  const result = await reconcileInvoice(bill.bundle, bill.csv);
  assert.equal(result.matches, false);
  assert.deepEqual([result.billed, result.signed, result.excess, result.shortfall], ['0.65','0.3','0.35','0']);
  assert.deepEqual(result.lines.slice(-2).map(r => [r.row,r.reason,r.signed,r.operation]), [[5,'duplicate','0',null],[6,'blocked','0',null]]);
});

test('equal totals must not mask offsetting line errors', async () => {
  const bill = await demoInvoice('equal-total');
  const result = await reconcileInvoice(bill.bundle, bill.csv);
  assert.equal(result.matches, false);
  assert.equal(result.billed, result.signed);
  assert.deepEqual([result.excess, result.shortfall], ['0.05', '0.05']);
  assert.deepEqual(result.lines.map(r => r.reason), ['match','match','price','duplicate']);
});

test('one stroop, duplicate before correct, missing line and unknown service are not waived', async () => {
  const extra = second.replace('dedupe,0.1','dedupe,0.0000001');
  const result = await reconcileInvoice(bundle,[head, first, extra, second, last].join('\n'));
  assert.equal(result.excess, '0.0000001');
  assert.deepEqual(result.lines.map(r => r.reason), ['match','duplicate','match','match']);
  const partial = await reconcileInvoice(bundle,[head,first,second,last.replace(',rank,',',other,')].join('\n'));
  assert.deepEqual(partial.lines.slice(-2).map(r=>r.reason), ['not_in_plan','missing']);
  assert.equal(partial.matches, false);
  assert.equal(partial.shortfall, '0.15');
});

test('reject wrong payee, wrong transaction, mixed orders, malformed prices, and invalid files', async () => {
  await assert.rejects(reconcileInvoice(bundle,csv.replace(bundle.plan.close.hash, bundle.plan.open.hash)),/transaction/);
  await assert.rejects(reconcileInvoice(bundle,csv.replace(bundle.plan.parties.provider, bundle.plan.parties.buyer)),/provider/);
  for (const price of ['0', '1e-1', 'NaN', '0.10000001','-1','10,00',' 0.1']) {
    await assert.rejects(reconcileInvoice(bundle,[head,first,second.replace('dedupe,0.1','dedupe,'+price)].join('\n')));
  }
  for (const bad of [null,'x',head,head+'\n'+first+'\n\n',csv.replace('rank','not a tool'),csv.repeat(50),head+'\n'+(first+'\n').repeat(81)]) {
    await assert.rejects(reconcileInvoice(bundle,bad));
  }
  await assert.rejects(demoInvoice('not-an-example'));
});

test('verification precedes matching; no network access for local mode or rejected input', async () => {
  const changed = structuredClone(bundle);
  changed.analysis.report.due = '0.65';
  const net = { checkNetwork() { throw new Error('Offline'); } };
  await assert.rejects(reconcileInvoice(changed, csv, {online:true,net}), /mismatch/);
  await assert.rejects(reconcileInvoice({schema:bundle.schema,analysis:bundle.analysis},csv), /signed Testnet/);
  await assert.rejects(reconcileInvoice(bundle,'wrong', {online:true,net}), /header/);
  assert.equal((await reconcileInvoice(bundle, csv, {net})).online, false);
  await assert.rejects(reconcileInvoice(bundle,csv,{online:true,net}),/Offline/);
});

for (const cap of ['0.05','0.2999999','0.30','0.55','10']) test(`invoice agrees with fresh offline signatures at ${cap} XLM`, async () => {
  const order = createBundle(sample, cap);
  order.plan = signPair(order.analysis, Keypair.random(), '12345');
  const result = await reconcileInvoice(order,invoiceTemplate(order));
  assert.equal(result.matches,true);
  assert.equal(result.signed,order.analysis.report.due);
  assert.equal(result.lines.length,order.analysis.report.calls.filter(c=>c.status === 'done').length);
  assert.equal(result.online,false);
});

test('order of two incorrect duplicate amounts cannot change the discrepancy totals', async () => {
  const a = second.replace('dedupe,0.1','dedupe,0.06');
  const b = second.replace('dedupe,0.1','dedupe,0.04');
  for (const entries of [[a,b],[b,a]]) {
    const r = await reconcileInvoice(bundle,[head,first,...entries,last].join('\n'));
    assert.deepEqual([r.matches,r.excess,r.shortfall],[false,'0.04','0.04']);
    assert.equal(r.lines.filter(l => l.operation === 2).length,1);
  }
});
