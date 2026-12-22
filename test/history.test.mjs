// Fixed responses, not live account activity or a new Stellar transaction.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readJson} from '../src/usage.mjs';
import {demoReceipt,confirmReceipt} from '../src/receipt.mjs';
import {readHistory,verifyOnline,NetworkError} from '../src/stellar.mjs';
import {invoiceTemplate,reconcileInvoice} from '../src/invoice.mjs';
import {mapOperations,traceOperations} from '../src/operations.mjs';

const archive = await demoReceipt();
const {bundle} = archive;
const {plan,receipts:{balances}} = bundle;
const txs = (await readJson('evidence/v2-results.json',20000)).records;
const ops = (await readJson('evidence/v2-operations.json',20000)).records;
function network(provider = balances.providerEnd, sponsoring = 0) {
  return {
    checkNetwork:async () => 6346587,
    lookup:async hash => {
      const phase = hash===plan.open.hash ? 'open' : 'close';
      return {...txs[phase],envelope_xdr:plan[phase].envelope};
    },
    getAccount:async k => k===plan.parties.buyer ? {balance:balances.buyerEnd,sponsoring} : {balance:provider},
    operations:async () => structuredClone(ops),
  };
}

test('history is checked independently: current provider +1 stroop, reserve change and temporary account outage',async () => {
  const same = await readHistory(bundle,network());
  assert.ok(same.history && same.online && same.balanceStatus==='matched');
  assert.deepEqual(same.receipts,bundle.receipts);
  const unavailable = {...network(),getAccount:async () => { throw new NetworkError('Accounts unavailable'); }};
  for (const [net,expected] of [[network('10000.3000001'),'different'],[network(undefined,1),'different'],[unavailable,'unavailable']]) {
    const read = await readHistory(bundle,net);
    assert.deepEqual([read.history,read.online,read.balanceStatus],[true,false,expected]);
    assert.equal(read.receipts.balances,undefined);
    assert.equal(read.receipts.close.ledger,6346586);
    await assert.rejects(verifyOnline(bundle,net),/NOT FULLY VERIFIED/);
    const trace = await confirmReceipt(archive,net);
    assert.ok(trace.history && !trace.online && trace.balanceStatus===expected);
    assert.deepEqual(trace.operations,mapOperations(bundle,ops));
    const csv = invoiceTemplate(bundle);
    const result = await reconcileInvoice(bundle,csv,{online:true,net,separateSnapshot:true});
    assert.deepEqual([result.history,result.online,result.balanceStatus],[true,false,expected]);
    await assert.rejects(reconcileInvoice(bundle,csv,{online:true,net}),/NOT FULLY VERIFIED/);
  }
});

test('a changed current snapshot cannot excuse altered receipts, wrong payment, missing ledger or wrong operation', async () => {
  const net = network('10000.3000001');
  for (const mutate of [b=>b.receipts.close.ledger++, b=>b.receipts.open.fee='0.5',
    b=>b.receipts.balances.providerEnd='10000.3000001',b=>delete b.receipts.balances,
    b=>b.plan.parties.provider=b.plan.parties.buyer]) {
    const bad = structuredClone(bundle); mutate(bad);
    await assert.rejects(traceOperations(bad,net));
  }
  await assert.rejects(readHistory(bundle,{...net,lookup:async()=>null}),/ledger/);
  await assert.rejects(readHistory(bundle,{...net,checkNetwork:async()=>{throw new NetworkError('Wrong network');}}),/network/);
  const wrong = structuredClone(ops);wrong[2].amount='0.14';
  await assert.rejects(traceOperations(bundle,{...net,operations:async()=>wrong}),/Operation 3/);
  const before = await readHistory({...bundle,receipts:undefined,plan:{...plan,baseline:undefined}},net);
  assert.deepEqual([before.history,before.online,before.balanceStatus],[true,false,'unavailable']);
});
