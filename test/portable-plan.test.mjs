import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { signPair, verifyBundle } from '../src/pair.mjs';
import { meteredOrder } from '../src/provider.mjs';
import { sample } from '../src/quotes.mjs';
import { verifySignedPlan, bindPlanToPayment } from '../src/portable-usage.mjs';
import { inspectSignedBill } from '../src/plan-review.mjs';
import { combineInvoices } from '../src/intake.mjs';
import { deskFixtures } from '../scripts/desk-page.mjs';

const {bundle,trail,samples,snapshots} = await deskFixtures();
const {buyer,task,provider} = bundle.plan.parties;
const check = b => verifySignedPlan(b,buyer,provider);
const good = await check(bundle);
const [ref] = snapshots;

test('the browser reconstructs the exact two signed envelopes and separately checks every payment',()=>{
  assert.equal(verifyBundle(bundle).signed,true);
  assert.equal(good.signed,true);
  assert.equal(good.signatureCount,3);
  assert.equal(good.open,bundle.plan.open.hash);
  assert.equal(good.close,bundle.plan.close.hash);
  assert.equal(good.approval,bundle.analysis.fingerprint);
  assert.equal(good.authorization,false);
  assert.equal(good.online,false);
  assert.deepEqual(bindPlanToPayment(good,ref).map(({to,...op})=>op),trail.operations.slice(0,-1));
  assert.throws(()=>bindPlanToPayment(good,snapshots[1]));
  for (const patch of [{from:provider},{to:buyer},{asset:'USD'},{amount:'0.0499999'},{op:3}]) {
    const altered=structuredClone(ref);
    Object.assign(altered.payments[0],patch);
    assert.throws(()=>bindPlanToPayment(good,altered));
  }
});

test('buyer pins, signer, memo, close preauthorization, plan fields, results and both signature sets are checked',async()=>{
  await assert.rejects(verifySignedPlan(bundle,task,provider));
  await assert.rejects(verifySignedPlan(bundle,buyer,task));
  for(const change of [
    b=>{b.plan.network='Mainnet'}, b=>{b.schema='orbitpact-bundle/1'}, b=>{b.plan.feeBid='2000'},
    b=>{b.plan.parties.sequence='7'}, b=>{b.plan.parties.task=provider},
    b=>{b.analysis.meter.active=0}, b=>{b.analysis.fingerprint='a'.repeat(64)},
    b=>{b.analysis.report.outputs.rank.leader='other'}, b=>{b.analysis.report.due='0.2'},
    b=>{b.plan.open.hash=b.plan.close.hash}, b=>{b.plan.close.hash=b.plan.open.hash},
  ]) {
    const changed=structuredClone(bundle);
    change(changed);
    await assert.rejects(check(changed));
  }
  for(const phase of ['open','close']) {
    const raw=Buffer.from(bundle.plan[phase].envelope,'base64');
    for(const index of [3,24,50,99,116,156,211,290,329,405,raw.length-69,raw.length-39,raw.length-1]) {
      const changed=structuredClone(bundle), data=Buffer.from(raw);
      data[index]^=1;
      changed.plan[phase].envelope=data.toString('base64');
      await assert.rejects(check(changed));
    }
    const changed=structuredClone(bundle);
    changed.plan[phase].envelope=Buffer.concat([raw,Buffer.alloc(4)]).toString('base64');
    await assert.rejects(check(changed));
  }
  // Never inherit a claimed online status, balance, or unverified receipt.
  assert.deepEqual(await check({...bundle,receipts:{online:true,paid:999}}),good);
});

test('portable verifier agrees with SDK-built pairs at every number of tools, with and without a return',async()=>{
  for (const cap of ['0.05','0.1499999','0.15','0.2999999','0.3','0.4','0.55','1']) {
    const request=await meteredOrder(sample,cap);
    const signer=request.analysis.meter.provider;
    const plan=signPair(request.analysis,Keypair.random(),'27258370721316864',signer);
    const b={...request,plan};
    assert.equal(verifyBundle(b).signed,true);
    const verified=await verifySignedPlan(b,plan.parties.buyer,signer);
    const expected=request.analysis.report.calls.filter(c=>c.status==='done');
    assert.equal(verified.payments.length,expected.length+Number(verified.refund!=='0'));
    assert.equal(verified.payments.at(-1).to, verified.refund==='0'?signer:plan.parties.buyer);
    assert.equal(verified.due,request.analysis.report.due);
    assert.equal(verified.signed,true);
    assert.equal(verified.online,false);
  }
});

test('signed plan vs independent invoice: no invented Horizon ID, no credit for refund, no reused or missing fees',async()=>{
  const run=(csv,ref)=>inspectSignedBill(bundle,buyer,provider,csv,ref);
  const clean=await run(samples[0]);
  assert.equal(clean.comparedReference,false);
  assert.equal(clean.ledger,null);
  assert.equal(clean.invoice.needsReview,false);
  assert.ok(clean.operations.every(p=>p.id===null));
  assert.deepEqual(clean.invoice.rows.map(r=>r.tool),['validate','dedupe','rank']);
  assert.equal((await run(samples[0],ref)).operations[0].id,ref.payments[0].id);
  const overlap=await run(combineInvoices(samples),ref);
  assert.equal(overlap.invoice.summary.reused,3);
  assert.equal(overlap.invoice.needsReview,true);
  const noThird=await run(samples[0].split('\n').slice(0,-1).join('\n'));
  assert.equal(noThird.invoice.coverage.uncovered.length,1);
  const wrong=await run(samples[0].replace('0.05','0.0500001'));
  assert.deepEqual(wrong.invoice.rows[0].issues,['amount']);
  const refund=await run(samples[0].replace(',1,',',4,').replace(provider,buyer).replace('0.05','0.1'));
  assert.deepEqual(refund.invoice.rows[0].issues,['unexpected_recipient','not_service_fee']);
  assert.equal(refund.invoice.needsReview,true);
  await assert.rejects(run(samples[0],snapshots[1]));
  await assert.rejects(run(samples[0].replace(good.close,good.open)));
  assert.doesNotMatch(JSON.stringify(clean),/envelope|Juniper|vendor,line|outputs|charges/);
});
