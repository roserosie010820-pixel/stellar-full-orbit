import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readJson } from '../src/usage.mjs';
import { demoReceipt, confirmReceipt, replayReceipt, correctedId } from '../src/receipt.mjs';
import { demoBatch, demoProof } from '../src/demo.mjs';
import { buildPair, verifyBundle } from '../src/pair.mjs';
import { correctedAnalysis } from '../src/meter.mjs';
import { invoiceTemplate, reconcileInvoice } from '../src/invoice.mjs';
import { auditBatch } from '../src/batch.mjs';

const replay = await demoReceipt();
const {bundle, gate, operations} = replay;
const args = [bundle,await readJson('evidence/v2-results.json',20000),await readJson('evidence/v2-operations.json',20000)];

test('v2 archive: same signed work, changed approval, funding and close point only to the replacement', () => {
  assert.equal(replay.online,false);
  assert.equal(bundle.analysis.report.id,correctedId);
  const held = {...bundle.analysis,fingerprint:gate.original.fingerprint,meter:{...bundle.analysis.meter,active:0}};
  assert.deepEqual(correctedAnalysis(held),bundle.analysis);
  assert.throws(()=>buildPair(held,bundle.plan.parties),/on hold/);
  assert.throws(()=>verifyBundle({...bundle,analysis:held}),/on hold/);
  assert.deepEqual([gate.original.matches,gate.original.billed,gate.original.excess,gate.original.shortfall],[false,'0.3','0.05','0.05']);
  assert.equal(gate.provider,bundle.plan.parties.provider);
  assert.equal(replay.fees,'0.0001');
  assert.deepEqual(operations.map(op=>op.id),Array.from({length:5},(_,i)=>String(27258379311255553n+BigInt(i))));
  assert.deepEqual(operations.map(op=>op.tool),['validate','dedupe','rank','refund','merge']);
  assert.deepEqual(operations.map(op=>op.amount),['0.05','0.1','0.15','0.1',undefined]);
});

test('the verified close, not the merge operation, supplies the extra balance', () => {
  assert.equal(operations.at(-1).tool, 'merge');
  assert.equal(Object.hasOwn(operations.at(-1), 'amount'), false);
  assert.equal(bundle.receipts.close.mergedExtra, '0');
  const [changed, results, page] = structuredClone(args);
  changed.receipts.close.mergedExtra = '0.1';
  assert.throws(() => replayReceipt(changed, results, page), /Saved receipts differ/);
});

test('a valid v1 report or a bill with one altered signature cannot stand in for the corrected pair',async()=>{
  const legacy = await demoProof();
  assert.throws(()=>replayReceipt(legacy,args[1],args[2]),/corrected/);
  for (const i of [0,1]) {
    const changed = structuredClone(bundle);
    changed.analysis.meter.statements[i].signature = changed.analysis.meter.statements[1-i].signature;
    assert.throws(()=>verifyBundle(changed),/provider signature/);
  }
  const changed = structuredClone(bundle);
  changed.plan.parties.provider = (await demoProof()).plan.parties.provider;
  assert.throws(()=>verifyBundle(changed),/recipient/);
});

test('reject held memo, wrong transaction result, balance, alternate recipient, time, and operation order',()=>{
  for (const phase of ['open','close']) {
    const [b,r,p] = structuredClone(args);
    r.records[phase].memo=Buffer.from(gate.original.fingerprint,'hex').toString('base64');
    assert.throws(()=>replayReceipt(b,r,p),/memo/);
  }
  for (const change of [
    ([,r])=>{r.records.close.successful='false';},
    ([,r])=>{r.records.close.fee_charged='501';},
    ([,r])=>{r.network='not testnet';},
    ([b])=>{b.receipts.balances.providerEnd='10000.3000001';},
    ([b])=>{b.receipts.balances.buyerSponsoringEnd=1;},
    ([b,,p])=>{p.records[2].to=b.plan.parties.buyer;},
    ([b,,p])=>{p.records[2].created_at=b.receipts.open.at;},
    ([,,p])=>{p.records.reverse();},
    ([,,p])=>{p.records.pop();},
  ]) {
    const changed=structuredClone(args);change(changed);
    assert.throws(()=>replayReceipt(...changed));
  }
});

test('original and replacement CSV projections independently reproduce signed charges, not a supplier claim',async()=>{
  for (const [i,label] of ['original','corrected'].entries()) {
    const csv=await readFile(`examples/v2-${label}.csv`,'utf8');
    const audit=await reconcileInvoice(bundle,csv);
    const signed=bundle.analysis.meter.statements[i].charges;
    assert.deepEqual(audit.lines.map(l=>[`${correctedId}/${l.tool}`,l.billed]),signed.map(c=>[c.eventId,c.amount]));
    assert.deepEqual([audit.matches,audit.billed,audit.online],[Boolean(i),'0.3',false]);
    if (i) assert.equal(csv,invoiceTemplate(bundle));
    await assert.rejects(reconcileInvoice(await demoProof(),csv),/settlement transaction/);
  }
});

test('two 0.60 batches: one repeats three payments, one references six different operations; replay checks both',async()=>{
  const repeat=await demoBatch('repeat'), separate=await demoBatch('separate');
  const a=auditBatch(repeat), b=auditBatch(separate);
  assert.deepEqual([a.summary.billed,a.summary.overlaps,a.summary.signed],['0.6',3,'0.3']);
  assert.deepEqual([b.summary.billed,b.summary.overlaps,b.summary.signed],['0.6',0,'0.6']);
  assert.equal(b.operations.length,6);
  const reviewer=auditBatch({...repeat,excluded:[a.files[0].id]});
  assert.ok(reviewer.summary.matches);
  assert.deepEqual(auditBatch({...repeat,invoices:repeat.invoices.toReversed(),replay:reviewer}),reviewer);
  assert.throws(()=>auditBatch({...separate,replay:reviewer}),/exclusion|Replay mismatch/);
  assert.equal(auditBatch({...separate,excluded:[b.files[0].id]}).summary.shortfall,'0.3');
});

test('archived IDs are not signed: a mismatched ID list fails independent confirmation',async()=>{
  const [,results,page]=args, {plan,receipts:{balances:b}}=bundle;
  const simulation={
    checkNetwork:async()=>6346587,
    lookup:async hash=>{
      const phase=hash===plan.open.hash?'open':'close';
      return {...results.records[phase],envelope_xdr:plan[phase].envelope};
    },
    getAccount:async key=>key===plan.parties.buyer ? {balance:b.buyerEnd,sponsoring:0} : {balance:b.providerEnd},
    operations:async()=>page.records,
  };
  const changed=structuredClone(replay);
  for (const op of changed.operations) op.id=String(BigInt(op.id)+10n);
  await assert.rejects(confirmReceipt(changed,simulation),/IDs differ/);
  await assert.rejects(confirmReceipt(replay,{checkNetwork(){throw new Error('offline');}}),/offline/);
  assert.equal(replay.online,false);
});
