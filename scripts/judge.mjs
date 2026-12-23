// One judge path. No Friendbot, order history, wallet, submit or signing tool.
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { readFile } from 'node:fs/promises';
import { mapOperations, traceOperations } from '../src/operations.mjs';
import { demoReceipt, confirmReceipt, correctedId } from '../src/receipt.mjs';
import { emptyRegister, compareRegister, updateRegister } from '../src/register.mjs';
import { auditBatch } from '../src/batch.mjs';
import { demoProof, demoInvoice, demoBatch, examples } from '../src/demo.mjs';
import { buildPair, receipt, verifyBundle, hex } from '../src/pair.mjs';
import { reconcileInvoice } from '../src/invoice.mjs';
import { correctedAnalysis } from '../src/meter.mjs';
import { withProposal, disputeNote } from '../src/dispute.mjs';
import { beginExchange } from '../src/provider.mjs';
import { auditUsage, readJson } from '../src/usage.mjs';
import { compareRules } from './compare.mjs';
import { exampleCases, inspectLive } from '../src/inspect.mjs';
import { compareClaims } from '../src/claims.mjs';
import { client } from './stdio-client.mjs';

const args = process.argv.slice(2);
if (args.length && !(args.length === 1 && args[0] === '--online')) throw new Error('Usage: npm run judge [-- --online]');
const online = args.length === 1;
const root = name => new URL(`../${name}`, import.meta.url);
const trusted = 'GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2';

async function walkthrough() {
  console.log('ORBITPACT   |   No new payments   |   Testnet only');
  const order = await readJson(root('examples/order.json'), 220000);
  const answer = await readJson(root('examples/provider.json'), 32768);
  const result = auditUsage(order, answer, trusted);
  assert.ok(!result.matches && result.billed === result.expected && result.canCorrect);
  assert.throws(() => auditUsage(order, answer, Keypair.random().publicKey()), /public key/);
  const original = await readJson(root('examples/original-only.json'), 32768);
  const reply = await readJson(root('examples/reply.json'), 32768);
  assert.deepEqual(auditUsage(order,original,trusted).dispute, result.dispute);
  assert.deepEqual(auditUsage(order,original,trusted,false,reply), auditUsage(order,answer,trusted,true));
  console.log('1  Detached files: original + later reply match the pinned signer and two-version proof. Other signer rejected.');

  const worker = await beginExchange();
  const fresh = worker.bundle;
  try {
    const { gate } = verifyBundle(fresh);
    assert.deepEqual([gate.matches,gate.billed,gate.expected,gate.excess,gate.shortfall], [false,'0.3','0.3','0.05','0.05']);
    // A dry run only: no signatures on transaction envelopes, no funded accounts.
    const parties = {buyer:Keypair.random().publicKey(), task:Keypair.random().publicKey(),
      provider:gate.provider, sequence:'100'};
    assert.throws(() => buildPair(fresh.analysis,parties), /on hold/);
    const note = disputeNote(fresh.analysis);
    assert.ok(!gate.canCorrect && note.findings.length === 2 && !note.authorization);
    const proposal = withProposal(fresh.analysis, await worker.revise(note));
    assert.throws(() => buildPair(proposal,parties), /on hold/);
    const revised = correctedAnalysis(proposal);
    const next = verifyBundle({ schema:fresh.schema, analysis:revised });
    assert.ok(next.gate.matches && !next.signed && !next.online && !fresh.plan);
    assert.equal(next.gate.original.fingerprint,gate.fingerprint);
    assert.equal(next.gate.provider,gate.provider);
    const draft = buildPair(revised,parties);
    for (const tx of [draft.open,draft.close]) {
      assert.equal(tx.signatures.length,0);
      assert.equal(hex(tx.memo.value),revised.fingerprint);
    }
    assert.equal(hex(draft.open.operations[2].signer.preAuthTx),hex(draft.close.hash()));
    assert.deepEqual(draft.close.operations.slice(0,3).map(op => op.destination),Array(3).fill(gate.provider));
    console.log('2  New local tool run: 3 events, 4 lines. Both totals 0.30 XLM. HOLD: 0.05 over / 0.05 under.');
    console.log('   Disputed rows 3 + 4. Same worker returned a linked signature. Still held until explicit acceptance.');
    console.log('   Held bill rejected by transaction builder. Correction: 3 matches; both draft memos and payee checked. No payment signed.');
  } finally { worker.close(); }

  const replay = await demoReceipt();
  const v2 = replay.bundle;
  const g = replay.gate;
  assert.deepEqual([g.eventCount,g.original.excess,g.original.shortfall,g.provider], [3,'0.05','0.05',v2.plan.parties.provider]);
  const held = { ...v2.analysis, fingerprint:g.original.fingerprint, meter:{...v2.analysis.meter,active:0} };
  assert.throws(() => buildPair(held,v2.plan.parties),/on hold/);
  assert.deepEqual(correctedAnalysis(held),v2.analysis);
  const usage = client(['--usage',fileURLToPath(root(`evidence/${correctedId}.json`))]);
  try {
    await usage.init();
    assert.deepEqual((await usage.call('inspect_pinned_usage')).result.structuredContent,
      {...g,signedPlan:true,online:false,authorization:false});
  } finally { await usage.finish(); }
  for (const version of ['original','corrected']) {
    const bill = await readFile(root(`examples/v2-${version}.csv`),'utf8');
    const audit = await reconcileInvoice(v2,bill);
    assert.equal(audit.matches,version === 'corrected');
    assert.equal(audit.billed,g.expected);
  }
  console.log('3  ARCHIVE v2: held original -> signed correction -> signed Testnet pair. MCP usage agrees.');
  console.log('   Original rejected:',g.original.fingerprint);
  console.log('   Approval in both memos:',g.fingerprint);
  console.log('   Provider is recipient:',g.provider);
  for (const phase of ['open','close']) console.log(`   ${phase} ${v2.plan[phase].hash} ledger ${v2.receipts[phase].ledger}`);
  for (const op of replay.operations) console.log(`   #${op.operation} ${op.tool} ${op.amount ?? 'task -> buyer'}  ${op.id}`);
  const repeated = auditBatch(await demoBatch('repeat'));
  const distinctInputs = await demoBatch('separate');
  const separate = auditBatch(distinctInputs);
  assert.deepEqual([repeated.summary.billed,repeated.summary.overlaps,repeated.summary.signed],['0.6',3,'0.3']);
  assert.deepEqual([separate.summary.billed,separate.summary.overlaps,separate.summary.signed,separate.summary.matches],['0.6',0,'0.6',true]);
  console.log('   Two cases claiming 0.60: v2 repeated = 3 shared; v1 + v2 = 6 distinct payment operations.');

  assert.equal(repeated.repeatedWork,undefined);
  assert.deepEqual(separate.repeatedWork,[{closes:separate.plans.map(p=>p.close),steps:['validate','dedupe','rank'],buyers:2,providers:2}]);
  const batchHost = client(['--batch',
    ...distinctInputs.proofs.map(p => fileURLToPath(root(`evidence/${p.analysis.report.id}.json`))),
    ...distinctInputs.names.map(n => fileURLToPath(root(`examples/${n}`)))]);
  try {
    const info = await batchHost.init();
    assert.equal(info.serverInfo.version, (await readJson(root('package.json'), 4096)).version);
    assert.deepEqual((await batchHost.call('audit_pinned_batch')).result.structuredContent,separate);
  } finally { await batchHost.finish(); }
  console.log('   ADVISORY: 2 buyer accounts, 2 tool accounts, same 3 step outputs. Ask why the work recurred. MCP agrees.');

  const proof = await demoProof();
  const { plan, receipts, analysis } = proof;
  assert.ok(verifyBundle(proof).signed);
  const snapshot = JSON.parse(await readFile(root('evidence/horizon-results.json'), 'utf8'));
  assert.equal(snapshot.network, plan.network);
  console.log('   Separate v1 report-only Testnet example. Archived results only; not fresh confirmation.');
  for (const phase of ['open', 'close']) {
    const part = plan[phase];
    const tx = TransactionBuilder.fromXDR(part.envelope, Networks.TESTNET);
    assert.equal(hex(tx.memo.value), analysis.fingerprint);
    if (phase === 'open') assert.equal(hex(tx.operations[2].signer.preAuthTx),plan.close.hash);
    const archived = receipt(plan, phase, { ...snapshot.records[phase], envelope_xdr:part.envelope });
    assert.deepEqual(archived,receipts[phase]);
    console.log(`   ${phase.padEnd(5)} ${part.hash}   ledger ${archived.ledger}   fee ${archived.fee}`);
    if (phase === 'close') {
      tx.operations.forEach((op, i) => {
        const title = op.type === 'accountMerge' ? 'merge' : op.destination === plan.parties.buyer
          ? 'refund' : analysis.report.calls[i].tool;
        console.log(`   op ${i+1}    ${title.padEnd(10)} ${op.amount ? op.amount + ' XLM' : 'task -> buyer'}`);
      });
    }
  }
  const ops = await readJson(root('evidence/horizon-operations.json'), 20000);
  assert.equal(ops.network,plan.network);
  const archivedOps = mapOperations(proof,ops.records);
  assert.equal(archivedOps.length,5);
  console.log('   Archived Horizon IDs; operation contents checked against signed XDR:');
  for (const item of archivedOps) console.log(`   #${item.operation}    ${item.tool.padEnd(10)} ${item.id}`);
  const host = client();
  try {
    await host.init();
    for (const scenario of examples) {
      const { bundle, csv } = await demoInvoice(scenario);
      const audit = await reconcileInvoice(bundle,csv);
      const output = await host.call('audit_sample_invoice', {scenario});
      assert.deepEqual(output.result.structuredContent,audit);
      assert.equal(audit.matches,scenario === 'corrected');
      console.log(`4  ${scenario.padEnd(12)} ${audit.matches ? 'MATCH' : 'DISPUTE'}  billed ${audit.billed} / signed ${audit.signed} XLM  (MCP agrees)`);
    }
  } finally { await host.finish(); }
  const inputs = await demoBatch('reissue');
  const batch = auditBatch(inputs);
  assert.ok(batch.files.every(f => f.standaloneMatch) && batch.summary.overlaps === 3);
  assert.deepEqual([batch.summary.billed, batch.summary.signed, batch.summary.excess],['0.6','0.3','0.3']);
  const reviewed = auditBatch({...inputs, excluded:[batch.files[1].id]});
  const exported = await readJson(root('examples/review.json'),500000);
  assert.deepEqual(reviewed,exported);
  assert.ok(auditBatch({...inputs, replay:exported}).summary.matches);
  const offset = auditBatch(await demoBatch('offset'));
  assert.deepEqual([offset.summary.billed, offset.summary.signed, offset.summary.excess, offset.summary.shortfall], ['0.3','0.3','0.15','0.15']);
  const samplePath = name => fileURLToPath(root(name));
  const pin = client(['--batch', samplePath(`evidence/${analysis.report.id}.json`), ...inputs.names.map(n => samplePath(`examples/${n}`))]);
  try {
    await pin.init();
    assert.deepEqual((await pin.call('audit_pinned_batch')).result.structuredContent,batch);
  } finally { await pin.finish(); }
  assert.equal(auditBatch(await demoBatch('partial')).summary.overlaps,1);
  assert.ok(auditBatch(await demoBatch('split')).summary.matches);
  console.log('5  Two independently matching bills reference the SAME three ops. 0.60 claimed / 0.30 signed. MCP agrees.');
  console.log('   Exclusion replayed; partial overlap flagged; non-overlapping split passes. Not a second transfer.');
  const {rules,cases} = await compareRules();
  assert.equal(cases.length,28);
  assert.equal(rules.operation_overlap.missedOverlap + rules.operation_overlap.falseAlarm,0);
  console.log('   28 synthetic file pairs from three charges. Overlap only; not field accuracy.');
  console.table(rules);
  assert.deepEqual(rules.group_csv_fields,rules.operation_overlap);
  console.log('   Grouping CSV fields also gets these overlaps right. A hold on an incomplete pair is not proof of duplication.');
  const originalBatch = await demoBatch('first');
  const reviewedFirst = auditBatch(originalBatch);
  const later = auditBatch(await demoBatch('later'));
  const otherProof = structuredClone(originalBatch);
  otherProof.proofs[0].analysis.report.csv = otherProof.proofs[0].analysis.report.csv.replace('10.20','10.21');
  assert.deepEqual(otherProof.invoices,originalBatch.invoices);
  assert.throws(() => auditBatch(otherProof), /intact/);
  console.log('   Same invoice bytes, different buyer quote: the evidence no longer matches. Rejected.');
  const empty = emptyRegister();
  const book = updateRegister(empty,{...originalBatch,action:'record',head:empty.head,reviewId:reviewedFirst.reviewId});
  assert.ok(reviewedFirst.summary.matches && later.summary.matches);
  const collision = compareRegister(book,later);
  assert.deepEqual(collision.conflicts.map(c => c.operation),[1,2,3]);
  assert.ok(!collision.canRecord && !collision.authorization && !collision.online);
  const undone = updateRegister(book,{action:'reverse',head:book.head,target:book.head});
  assert.equal(compareRegister(undone,later).canRecord,true);
  console.log('   NEXT PERIOD: three earlier claims, no second record. Reversal retained. In memory only.');
  const inspections=await exampleCases();
  for (const [which,expected] of [['repeat',3],['separate',0]]) {
    const sample=inspections[which], result=compareClaims(sample.refs,sample.csv);
    assert.equal(result.summary.reused,expected);
    assert.equal(result.summary.matched,expected?0:6);
    console.log(`   INSPECT ${which}: ${result.summary.reused} reused payment references. No authorization.`);
  }
  if (online) {
    assert.deepEqual(await inspectLive(v2.plan.close.hash),inspections.repeat.refs[0]);
    console.log('   INSPECT Testnet hash without an order: live payments and envelope match the reference.');
    const freshRead = await confirmReceipt(replay);
    assert.equal(freshRead.ledger,v2.receipts.close.ledger);
    if (!freshRead.online) throw new Error(`v2 transactions and operations verified; current account check ${freshRead.balanceStatus}`);
    console.log('6  LIVE: v2 pair, corrected recipient, fees, balances, reserves and all five operation IDs confirmed.');
    const live = await traceOperations(proof);
    assert.deepEqual(live.operations,archivedOps);
    if (!live.online) throw new Error(`v1 transactions and operations verified; current account check ${live.balanceStatus}`);
    console.log('   LIVE: Horizon verified both v1 transactions, fees, sponsored reserves, balances and all five operation IDs.');
  } else console.log('6  OFFLINE: no live lookup. To check Horizon: npm run judge -- --online');
  console.log('PASS   |   Synthetic scenarios   |   No new transfer   |   No LLM');
}
try { await walkthrough(); }
catch (err) {
  console.error(`CHECK FAILED: ${err.message.replace(/[.]+$/, '')}. No full confirmation.`);
  if (online) console.error('For an existing Windows HTTP proxy, see README: Optional Windows proxy. Offline replay: npm run judge.');
  process.exitCode = 1;
}
