import assert from 'node:assert/strict';
import test from 'node:test';
import { deskFixtures } from '../scripts/desk-page.mjs';
import { equalInputs, previewEqualReply } from '../src/equal-review.mjs';
import { inspectSignedBill } from '../src/plan-review.mjs';
import { compareClaims } from '../src/claims.mjs';
import { readWorkflow, restoreWorkflow, writeWorkflow } from '../src/correction.mjs';

const {bundle, samples, pin, snapshots:[ref]} = await deskFixtures();
const {csv,fixed,invoice} = equalInputs(samples);
const a = {csv, pin, synthetic:true, exerciseOnly:true, refs:[ref], steps:[], pending:null,
  result:compareClaims([ref],csv,pin,true), marked:[], budget:'0.3', closed:false, online:false};

test('equal totals are invariant while a split invoice changes from reused to exact coverage', async()=>{
  const verify = lines=>inspectSignedBill(bundle, bundle.plan.parties.buyer, pin, lines, ref);
  const bad = await verify(csv), good = await verify(fixed);
  assert.deepEqual(bad.invoice.coverage.totals,good.invoice.coverage.totals);
  assert.equal(bad.invoice.coverage.totals[0].claimed,'0.3');
  assert.equal(bad.invoice.summary.reused,2);
  assert.equal(bad.invoice.coverage.uncovered[0].op,3);
  assert.equal(good.invoice.needsReview,false);
  const {next} = await previewEqualReply(a,samples);
  assert.equal(next.steps[0].question.invoice,invoice);
  assert.equal(a.steps.length,0);
  assert.equal(next.policy.within,true);
  assert.equal(next.result.authorization,false);
  const file = await readWorkflow(await writeWorkflow(next));
  const restored = restoreWorkflow(file,[ref],false);
  assert.equal(restored.csv,fixed);
  assert.equal(restored.original,csv);
  assert.equal(restored.closed,false);
  assert.equal(restored.exerciseOnly,undefined);
});

test('practice replies never edit a user file, an active request or a previous decision',async()=>{
  for(const patch of [{synthetic:false},{exerciseOnly:false},{closed:true},{pending:{}},
    {steps:[{}]},{csv:fixed},{csv:csv.replace('0.05','0.0500001')}])
    await assert.rejects(previewEqualReply({...a,...patch},samples));
});
