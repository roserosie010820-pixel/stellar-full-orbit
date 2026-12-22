import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { beginExchange } from '../src/provider.mjs';
import { disputeNote, withProposal } from '../src/dispute.mjs';
import { verifyBundle, buildPair } from '../src/pair.mjs';
import { correctedAnalysis } from '../src/meter.mjs';
import { workspace } from '../src/workspace.mjs';
import { auditUsage, readJson } from '../src/usage.mjs';

async function setup(t) {
  await mkdir('.local/tmp', {recursive:true});
  const dir = await mkdtemp('.local/tmp/dispute-');
  const store = workspace(dir, { checkNetwork() { assert.fail('No network call allowed'); } });
  t.after(store.close);
  const bill = await store.startDispute();
  return { dir, store, bill, id:bill.analysis.report.id, hash:bill.analysis.fingerprint };
}

test('worker issues one bill, then rejects a dispute with invented prices', async t => {
  const worker = await beginExchange();
  t.after(worker.close);
  const { analysis } = worker.bundle;
  assert.equal(analysis.meter.statements.length, 1);
  const note = disputeNote(analysis);
  assert.equal(note.authorization, false);
  assert.deepEqual(note.findings.map(x => [x.row,x.reason]), [[3,'price'],[4,'duplicate']]);
  assert.doesNotMatch(JSON.stringify(note), /csv|Juniper|signature|envelope|Q-202|outputHash/);
  note.findings[0].expected = '0.01';
  await assert.rejects(worker.revise(note), /provider unavailable/);
});

test('one new statement must bind this exact saved original, signer, event list and tariff', async t => {
  const { bill, store, hash, id } = await setup(t);
  const other = await readJson('examples/provider.json', 32768);
  assert.throws(() => withProposal(bill.analysis, other.statements[1]), /reference|signature/);
  await assert.rejects(store.correct(id, hash), /pending/);
  const job = store.requestCorrection(id, hash);
  assert.equal(job, store.requestCorrection(id, hash));
  await assert.rejects(store.correct(id, hash), /busy/);
  const pending = await job;
  const copy = structuredClone(pending.analysis.meter.statements[1]);
  copy.charges[0].amount = '0.01';
  assert.throws(() => withProposal(bill.analysis, copy), /signature/);
  assert.deepEqual(pending.analysis.meter.statements[0], bill.analysis.meter.statements[0]);
  assert.equal(pending.analysis.meter.active, 0);
  assert.equal(pending.analysis.fingerprint, hash);
  assert.equal(verifyBundle(pending).gate.matches, false);
  assert.throws(() => buildPair(pending.analysis, {provider:pending.analysis.meter.provider}), /on hold/);
  assert.deepEqual(await store.requestCorrection(id,hash), pending);
  await assert.rejects(store.correct(id, hash, hash), /Correction changed/);
  assert.deepEqual(await store.get(id), pending);
});

test('expired provider or restart before a reply leaves the exact original on hold', async t => {
  const { dir, store, bill, id, hash } = await setup(t);
  store.close();
  const restart = workspace(dir);
  await assert.rejects(restart.requestCorrection(id, hash), /expired/);
  await assert.rejects(restart.pay(id, hash), /never settle/);
  assert.deepEqual(await restart.get(id), bill);
  assert.equal((await restart.list())[0].status,'On hold');
});


test('after a provider exits, its saved proposal survives restart and only the exact version can be accepted', async t => {
  const { dir, store, id, hash } = await setup(t);
  const saved = await store.requestCorrection(id, hash);
  const proposal = correctedAnalysis(saved.analysis).fingerprint;
  store.close();
  const reopened = workspace(dir);
  assert.deepEqual(await reopened.requestCorrection(id, hash), saved);
  const accepted = await reopened.correct(id, hash, proposal);
  assert.equal(verifyBundle(accepted).gate.original.fingerprint, hash);
  await assert.rejects(reopened.pay(id, proposal), /never settle/);
  assert.equal(accepted.plan, undefined);
});

test('detached review accepts a correction alone only against the pinned original and own order', async () => {
  const [order, original, reply, both] = await Promise.all(['order','original-only','reply','provider'].map(name => readJson(`examples/${name}.json`,32768)));
  const pin = 'GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2';
  const held = auditUsage(order, original, pin);
  assert.ok(!held.canCorrect && !held.matches && !held.dispute.authorization);
  assert.equal(held.dispute.original,held.fingerprint);
  const fixed = auditUsage(order, original, pin, false, reply);
  assert.deepEqual(fixed, auditUsage(order, both, pin, true));
  assert.ok(fixed.matches && !fixed.authorization && !fixed.signedPlan && !fixed.online);
  for (const bad of [null, both, original.statements[0], {...reply,active:1}, {...reply,charges:[...reply.charges].reverse()}]) {
    assert.throws(() => auditUsage(order,original,pin,false,bad));
  }
  assert.throws(() => auditUsage(order,original,pin,true,reply), /one source/);
  assert.throws(() => auditUsage(order,both,pin,false,reply), /without a replacement/);
});
