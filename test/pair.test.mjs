import { Keypair, Networks, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { mkdir, mkdtemp } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, analyze } from '../src/quotes.mjs';
import { signPair, verifyPair, verifyBundle, hex } from '../src/pair.mjs';
import { verifyOnline } from '../src/stellar.mjs';
import { workspace, createBundle } from '../src/workspace.mjs';

const tx = p => TransactionBuilder.fromXDR(p.envelope, Networks.TESTNET);
const sign = a => signPair(a, Keypair.random(), '4500000000');

// In-process fixtures, never used by the application or exported as evidence.
function record(part, buyer) {
  const operations = tx(part).operations;
  const results = operations.map(({ type }) => {
    const factory = xdr[type[0].toUpperCase() + type.slice(1) + 'Result'];
    const success = factory[`${type}Success`](0n);
    return xdr.OperationResult.opInner(xdr.OperationResultTr[type](success));
  });
  const fee = BigInt(tx(part).fee);
  const result = new xdr.TransactionResult({ feeCharged: fee,
    result: xdr.TransactionResultResult.txSuccess(results), ext: xdr.TransactionResultExt.v0() });
  return { successful: true, source_account: buyer, hash: part.hash, envelope_xdr: part.envelope,
    fee_charged: fee.toString(), result_xdr: result.toXdr('base64'), ledger: 7, created_at: 'test' };
}

function fakeNetwork() {
  const records = new Map();
  let count = 0, plan, analysis;
  return { records, checkNetwork: async () => 7,
    prepare: async input => { count++; analysis = input; plan = sign(input); plan.baseline = { buyer: '10', provider: '10', buyerSponsoring: 0 }; return plan; },
    lookup: async hash => records.get(hash),
    submit: async part => { records.set(part.hash, record(part, tx(part).source)); },
    getAccount: async publicKey => {
      const closed = plan && records.has(plan.close.hash);
      if (!closed) return { balance: '10', sponsoring: 0 };
      const fees = [...records.values()].reduce((n, r) => n + BigInt(r.fee_charged), 0n);
      const due = BigInt(analysis.report.due.replace('.', '').padEnd(8, '0'));
      const units = publicKey === plan.parties.provider ? 100000000n + due : 100000000n - due - fees;
      return { balance: `${units / 10000000n}.${String(units % 10000000n).padStart(7, '0')}`, sponsoring: 0 };
    },
    count: () => count };
}

for (const cap of ['0.4','0.3','0.2999999','0.55']) test(`signed pair ${cap} binds each approved operation and sponsor`, () => {
  const analysis = analyze(sample, cap), plan = sign(analysis);
  verifyPair(analysis, plan);
  const open = tx(plan.open), close = tx(plan.close);
  assert.equal(hex(open.memo.value), analysis.fingerprint);
  assert.equal(hex(close.memo.value), analysis.fingerprint);
  assert.equal(hex(open.operations[2].signer.preAuthTx), plan.close.hash);
  assert.equal(open.operations[4].masterWeight, 0);
  assert.equal(open.operations.length, 5);
  assert.equal(open.signatures.length, 2);
  assert.equal(open.operations[1].destination, plan.parties.task);
  assert.equal(close.operations.at(-1).destination, plan.parties.buyer);
  assert.ok(close.operations.every(o => o.source === plan.parties.task));
  const payments = close.operations.filter(o => o.type === 'payment');
  assert.deepEqual(payments.filter(o => o.destination === plan.parties.provider).map(o => Number(o.amount)),
    analysis.report.calls.filter(c => c.status === 'done').map(c => Number(c.price)));
  assert.equal(Number(payments.find(o => o.destination === plan.parties.buyer)?.amount ?? '0'), Number(analysis.report.refund));
  assert.deepEqual(Object.keys(plan.parties).sort(), ['buyer','provider','sequence','task']);
  assert.equal(open.signatures.length, 2);
});

test('a recomputed replacement report cannot be attached to an existing pair; bad signatures fail', () => {
  const bundle = createBundle(sample, '0.4');
  bundle.plan = sign(bundle.analysis);
  const altered = analyze(sample.replace('10.20','10.30'), '0.4', bundle.analysis.report.id);
  assert.throws(() => verifyPair(altered, bundle.plan), /Unexpected/);
  const wrong = structuredClone(bundle.plan);
  wrong.parties.provider = Keypair.random().publicKey();
  assert.throws(() => verifyPair(bundle.analysis, wrong), /Unexpected/);
  const close = tx(bundle.plan.close);
  close.signatures[0].signature.value[0] ^= 1;
  bundle.plan.close.envelope = close.toXDR();
  assert.throws(() => verifyBundle(bundle), /signatures/);
});

test('interrupted submit, duplicate clicks and restart reuse both hashes, with no repeat settlement', async () => {
  await mkdir('.local/tmp', { recursive: true });
  const root = await mkdtemp('.local/tmp/workspace-');
  const net = fakeNetwork();
  const first = workspace(root, net);
  const { analysis: { report: { id }, fingerprint } } = await first.create(sample, '0.4');
  await assert.rejects(first.pay(id,'changed'), /changed/);
  const submit = net.submit;
  net.submit = async part => { await submit(part); throw new Error('response lost'); };
  await assert.rejects(first.pay(id, fingerprint), /response lost/);
  const pending = await first.get(id);
  assert.ok(pending.plan && !pending.receipts);
  net.submit = submit;
  const second = workspace(root, net);
  const a = second.pay(id, fingerprint), b = second.pay(id, fingerprint);
  assert.equal(a,b);
  const settled = await a;
  assert.deepEqual(await second.pay(id, fingerprint), settled);
  assert.deepEqual(pending.plan, settled.plan);
  assert.equal(net.count(), 1);
  assert.equal(net.records.size, 2);
  assert.equal((await second.list())[0].status,'Recheck receipts');
  assert.equal(verifyBundle(settled).online, false);
  assert.equal((await verifyOnline(settled, net)).online, true);
  assert.equal(settled.receipts.close.fee,'0.0005');
  assert.equal(settled.receipts.balances.providerEnd,'10.3000000');
  assert.equal(settled.receipts.balances.buyerEnd,'9.6990000');
  assert.equal(settled.receipts.balances.buyerSponsoringStart,0);
  assert.equal(settled.receipts.balances.buyerSponsoringEnd,0);
  const changed = structuredClone(settled);
  changed.receipts.close.fee = '0';
  await assert.rejects(verifyOnline(changed, net), /differ/);
  const record = net.records.get(settled.plan.close.hash);
  record.fee_charged = '1';
  await assert.rejects(verifyOnline(settled, net), /fee/);
  record.successful = false;
  await assert.rejects(second.pay(id, fingerprint), /ledger/);
  assert.equal(net.count(), 1);
  await assert.rejects(verifyOnline(settled, net), /ledger/);
  await assert.rejects(second.get('../invalid'), /Invalid/);
});









