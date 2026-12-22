import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {readJson} from '../src/usage.mjs';
import {mapOperations, traceOperations} from '../src/operations.mjs';
import { compareRules } from '../scripts/compare.mjs';
import { client } from '../scripts/stdio-client.mjs';
import { auditBatch, batchCsv } from '../src/batch.mjs';
import { demoBatch, demoInvoice } from '../src/demo.mjs';
import { invoiceTemplate, reconcileInvoice } from '../src/invoice.mjs';
import { parseXlm } from '../src/accounting.mjs';
import { signPair } from '../src/pair.mjs';
import { meteredOrder } from '../src/provider.mjs';
import { sample } from '../src/quotes.mjs';
import { createBundle } from '../src/workspace.mjs';

const input = await demoBatch('reissue');
const [proof] = input.proofs;
const [csv] = input.invoices;
const path = `evidence/${proof.analysis.report.id}.json`;
const paths = [path, ...input.names.map(n => 'examples/'+n)];
const batch = auditBatch(input);
const run = (...args) => spawnSync(process.execPath, ['scripts/batch.mjs',...args], {encoding:'utf8',timeout:25000,windowsHide:true});
const check = invoices => auditBatch({proofs:[proof],invoices});

test('two independently correct files collide on three signed ops, never on refund or merge', async () => {
  for (const text of input.invoices) assert.equal((await reconcileInvoice(proof,text)).matches,true);
  assert.notEqual(batch.files[0].id.split(':')[0],batch.files[1].id.split(':')[0]);
  assert.ok(batch.files.every(f => f.standaloneMatch && f.identicalCopies === 1));
  assert.deepEqual(batch.summary,{matches:false,billed:'0.6',signed:'0.3',excess:'0.3',shortfall:'0',overlaps:3,exceptions:3});
  assert.ok(batch.operations.every((o,i) => o.operation === i+1 && o.claims.length === 2 && o.claims.every(c => c.exact)));
  assert.deepEqual(batch,check(input.invoices.toReversed()));
  assert.equal(batch.authorization,false);
  assert.equal(batch.online,false);
});

test('partial overlap and disjoint split are not grouped by transaction alone', async () => {
  const partial = auditBatch(await demoBatch('partial'));
  assert.deepEqual(partial.operations.map(o => o.issue),['match','match','overlap']);
  assert.deepEqual([partial.summary.excess, partial.summary.shortfall],['0.15','0']);
  const split = auditBatch(await demoBatch('split'));
  assert.ok(split.summary.matches && split.files.every(f => !f.standaloneMatch));
  assert.equal(split.summary.signed,'0.3');
  assert.ok(split.operations.every(o => o.claims.length === 1));
});

test('byte copies, reformatted invoices and within-file errors stay distinct', async () => {
  const copy = check([csv,csv,`\ufeff${csv.replace('0.05','0.050')}`]);
  assert.equal(copy.files.filter(f => f.identicalCopies === 2).length,2);
  assert.equal(new Set(copy.files.map(f => f.id)).size,3);
  assert.equal(copy.summary.excess,'0.6');
  assert.deepEqual(copy,check([`\ufeff${csv.replace('0.05','0.050')}`,csv,csv]));
  const one = check([(await demoInvoice('overbill')).csv]);
  assert.equal(one.operations[1].issue,'duplicate');
  assert.equal(one.extras[0].issue,'blocked');
  assert.equal(one.summary.overlaps,0);
  assert.equal(one.summary.excess,'0.35');
  const wrong = check([csv.replace('rank,0.15','other,0.15')]);
  assert.equal(wrong.operations[2].issue,'missing');
  assert.equal(wrong.extras[0].issue,'not_in_plan');
  assert.deepEqual([wrong.summary.excess,wrong.summary.shortfall],['0.15','0.15']);
});

test('same total, one stroop, multiple conflicting prices and large totals use exact integers', async () => {
  const same = check([(await demoInvoice('equal-total')).csv]);
  assert.deepEqual([same.summary.excess,same.summary.shortfall],['0.05','0.05']);
  const tiny = check([csv.replace('rank,0.15','rank,0.1499999')]);
  assert.equal(tiny.summary.shortfall,'0.0000001');
  const changed = csv.replace('rank,0.15','rank,0.12');
  const other = (await demoBatch('partial')).invoices[1].replace('0.15','0.04');
  const collision = check([changed,other]);
  assert.deepEqual(collision,check([other,changed]));
  assert.deepEqual([collision.summary.excess,collision.summary.shortfall],['0.04','0.03']);
  assert.ok(collision.operations[2].claims.every(c => !c.exact));
  const [head,row] = csv.split(/\r?\n/);
  const huge = head+'\n'+(row.replace('0.05','9999999.9999999')+'\n').repeat(80);
  assert.equal(check(Array(5).fill(huge)).summary.billed,'3999999999.99996');
  assert.throws(() => check(Array(6).fill(huge)),/400/);
});

test('equal amounts on unrelated signed plans, including a v2, are not duplicates', async () => {
  const buyer = Keypair.random();
  const second = await meteredOrder(sample,'0.4');
  second.plan = signPair(second.analysis, buyer, '4567');
  const third = createBundle(sample,'0.4');
  third.plan = signPair(third.analysis,buyer,'4569',second.plan.parties.provider);
  const proofs = [proof,second,third], invoices = proofs.map(invoiceTemplate);
  const report = auditBatch({proofs,invoices});
  assert.ok(report.summary.matches && report.summary.signed === '0.9' && !report.online);
  assert.deepEqual(report,auditBatch({proofs:proofs.toReversed(),invoices:invoices.toReversed()}));
  const removed = auditBatch({proofs,invoices,excluded:[report.files[0].id]});
  assert.ok(!removed.summary.matches && removed.summary.shortfall === '0.3');
});

test('never silently drops invalid inputs, wrong recipient, mixed close, duplicate or unsigned proofs', () => {
  const altered = structuredClone(proof);
  altered.plan.close.envelope = altered.plan.open.envelope;
  for (const proofs of [[],[proof,proof],[altered],[createBundle(sample,'0.4')],Array(13).fill(proof)]) {
    assert.throws(() => auditBatch({proofs,invoices:[csv]}));
  }
  for (const invoices of [[],Array(33).fill(csv),[csv,'invalid'],[csv.replace(proof.plan.close.hash,proof.plan.open.hash)],
      [csv.replace(proof.plan.parties.provider,proof.plan.parties.buyer)], [csv.replace('rank','=rank')], [csv.repeat(100)]]) {
    assert.throws(() => check(invoices));
  }
  const second = createBundle(sample,'0.4');
  second.plan = signPair(second.analysis,Keypair.random(),'123');
  const mixed = csv.replace(proof.plan.close.hash,second.plan.close.hash).replace(proof.plan.parties.provider,second.plan.parties.provider);
  assert.throws(() => auditBatch({proofs:[proof,second],invoices:[mixed]}),/row 3/);
});

test('explicit review keeps every original claim; replay requires exact inputs, exclusions and calculations', () => {
  const id = batch.files[0].id;
  const report = auditBatch({...input,excluded:[id]});
  assert.deepEqual(report.original,batch.summary);
  assert.deepEqual(report.priorOperations,batch.operations);
  assert.ok(report.summary.matches && !report.authorization);
  assert.equal(report.batchId,batch.batchId);
  assert.notEqual(report.reviewId,batch.reviewId);
  assert.deepEqual(report,auditBatch({...input,invoices:input.invoices.toReversed(),replay:report}));
  for (const excluded of [[id,id],['no'],batch.files.map(f => f.id),'filename']) assert.throws(() => auditBatch({...input, excluded}));
  for (const replay of [{...report,excluded:[]},{...report,online:true},{...report,priorOperations:[]},
      {...report,summary:{...report.summary,billed:'0.9'}}]) assert.throws(() => auditBatch({...input,replay}),/mismatch/);
  assert.throws(() => auditBatch({...input,replay:report,invoices:[csv,csv]}));
  assert.throws(() => auditBatch({...input,replay:report,excluded:[id]}));
});

test('spreadsheet extract separates signed ops from claims and exclusions; no raw inputs or formula cells', () => {
  const reviewed = auditBatch({...input,excluded:[batch.files[0].id]});
  for (const r of [batch,reviewed]) {
    const text = batchCsv(r);
    assert.doesNotMatch(text+JSON.stringify(r),/Juniper|envelope|Q-202|\.csv|unit_usd|vendor,line/);
    const lines = text.trim().split('\r\n').slice(1).map(line => line.split(','));
    assert.ok(lines.every(cols => cols.length === 13 && cols.every(cell => !/^[=+@-]/.test(cell))));
    const total = col => lines.reduce((s,c) => c[col] ? s + parseXlm(c[col]) : s, 0n);
    assert.equal(total(6),parseXlm(r.summary.signed));
    assert.equal(total(9),parseXlm(r.summary.billed));
    assert.equal(total(11)+total(9),parseXlm(r.original.billed));
  }
});

test('CLI separates review needed (2), match (0), replay failure (1); works without network', async () => {
  const result = run(...paths);
  assert.equal(result.status,2);
  assert.deepEqual(JSON.parse(result.stdout),batch);
  const report = run(...paths,'--exclude',batch.files[0].id);
  assert.equal(report.status,0);
  await mkdir('.local/tmp',{recursive:true});
  const file = join(await mkdtemp('.local/tmp/replay-'),'decision.json');
  await writeFile(file,report.stdout);
  const checked = run('--check',file,...paths.toReversed());
  assert.equal(checked.status,0);
  assert.match(checked.stderr,/Replay matched/);
  assert.equal(run('--check',file,path,'examples/checks.csv','examples/ranking.csv').status,1);
  assert.equal(run('--csv',...paths).stdout,batchCsv(batch));
});

test('MCP batch is operator-pinned; no path, exclusion, or online argument', async t => {
  const c = client(['--batch',...paths]);
  t.after(c.finish);
  await c.init();
  const response = (await c.call('audit_pinned_batch')).result;
  assert.deepEqual(response.structuredContent,batch);
  assert.deepEqual(JSON.parse(response.content[0].text),batch);
  for (const args of [{online:true},{excluded:[batch.files[0].id]},{path:'other.csv'}]) {
    assert.equal((await c.call('audit_pinned_batch',args)).result.isError,true);
  }
});

const archive = await readJson('evidence/horizon-operations.json',20000);

test('Horizon records map to signed operation order, including refund and merge, with lossless IDs', async () => {
  const records = archive.records;
  const trace = mapOperations(proof,records);
  assert.deepEqual(trace.map(op => op.tool),['validate','dedupe','rank','refund','merge']);
  assert.deepEqual(trace.map(op => op.id),records.map(r => r.id));
  assert.deepEqual(trace.slice(0,3).map(op => op.amount),batch.operations.map(op => op.signed));
  assert.ok(trace.every(op => typeof op.id === 'string' && BigInt(op.id)>BigInt(Number.MAX_SAFE_INTEGER)));
  let contacted = false;
  const bad = structuredClone(proof);
  bad.analysis.report.cap='1';
  await assert.rejects(traceOperations(bad,{checkNetwork(){contacted=true;}}),/mismatch/);
  assert.equal(contacted,false);
});

test('an incomplete, reordered, failed, different-asset or otherwise inconsistent operation page is rejected', () => {
  const rows = archive.records;
  assert.throws(() => mapOperations(proof,rows.slice(1)),/Incomplete/);
  assert.throws(() => mapOperations(proof,rows.toReversed()));
  for (const [i,patch] of [[0,{transaction_successful:false}],[0,{transaction_hash:proof.plan.open.hash}],
      [0,{asset_type:'credit_alphanum4'}],[0,{amount:'0.0500001'}],[0,{source_account:proof.plan.parties.buyer}],
      [1,{id:rows[0].id,paging_token:rows[0].id}],[1,{id:Number(rows[1].id)}],
      [3,{to:rows[0].to}],[4,{into:rows[0].to}]]) {
    const changed = structuredClone(rows);
    Object.assign(changed[i],patch);
    assert.throws(() => mapOperations(proof,changed),/Operation/);
  }
});

test('two different 0.15 files total 0.30, but two operations overlap and ranking is missing', async () => {
  const r = auditBatch(await demoBatch('offset'));
  assert.ok(r.files.every(f => f.identicalCopies === 1 && f.billed === '0.15'));
  assert.deepEqual(r.operations.map(o => o.issue), ['overlap','overlap','missing']);
  assert.deepEqual(r.summary,{matches:false,billed:'0.3',signed:'0.3',excess:'0.15',shortfall:'0.15',overlaps:2,exceptions:3});
});

test('controlled comparison covers every unordered non-empty subset pair including repeated subsets', async () => {
  const {rules,cases} = await compareRules();
  assert.equal(new Set(cases.map(c => `${c.a}:${c.b}`)).size,28);
  assert.equal(cases.filter(c => c.expected).length,22);
  assert.equal(rules.identical_bytes.missedOverlap,15);
  assert.equal(rules.same_close.falseAlarm,6);
  assert.equal(rules.total_above_signed.missedOverlap,7);
  assert.ok(cases.every(c => c.expected === c.operation_overlap));
});

test('same work, distinct signed payments: flag intent, not overlap', async () => {
  const both = await demoBatch('separate');
  const report = auditBatch(both);
  assert.equal(report.summary.matches, true);
  assert.equal(report.summary.overlaps, 0);
  assert.deepEqual(report.repeatedWork, [{
    closes: both.proofs.map(p => p.plan.close.hash).sort(),
    steps: ['validate','dedupe','rank'], buyers: 2, providers: 2,
  }]);
  assert.equal(report.authorization, false);
  assert.doesNotMatch(JSON.stringify(report), /Juniper|5e093ecb|line,units|unit_usd|envelope/);
  const removed = auditBatch({...both,excluded:[report.files[0].id]});
  assert.deepEqual(removed.repeatedWork,report.repeatedWork);
  const {repeatedWork, ...suppressed} = report;
  assert.throws(() => auditBatch({...both,replay:suppressed}), /Replay mismatch/);
  assert.deepEqual(auditBatch({...both,proofs:both.proofs.toReversed(),invoices:both.invoices.toReversed(),replay:report}),report);
  assert.equal(batch.repeatedWork, undefined); // two claims on one plan: a different question
});

test('work comparison uses every completed step, not the price, winning quote or provider alone', () => {
  const buyer = Keypair.random();
  const signed = (text,cap,sequence) => {
    const p = createBundle(text,cap);
    p.plan = signPair(p.analysis,buyer,sequence,proof.plan.parties.provider);
    return p;
  };
  const first = signed(sample,'0.4','1');
  const changed = signed(sample.replace('10.20','10.21'),'0.4','3');
  const partial = signed(sample,'0.15','5');
  const repeat = signed(sample.replaceAll('\n','\r\n'),'0.35','7');
  const check = proofs => auditBatch({proofs,invoices:proofs.map(invoiceTemplate)});
  assert.equal(check([first,changed,partial]).repeatedWork,undefined);
  const r = check([first,changed,partial,repeat]);
  assert.deepEqual(r.repeatedWork,[{closes:[first.plan.close.hash,repeat.plan.close.hash].sort(),
    steps:['validate','dedupe','rank'],buyers:1,providers:1}]);
  assert.ok(r.summary.matches && !r.online && !r.authorization);
  const corrupted = structuredClone(repeat);
  corrupted.analysis.report.calls[0].outputHash = changed.analysis.report.calls[0].outputHash;
  assert.throws(() => auditBatch({proofs:[first,corrupted],invoices:[invoiceTemplate(first)]}),/intact/);
});

test('stronger CSV grouping ties overlap detection, not proof verification, on the same 28 pairs', async () => {
  const {rules,cases} = await compareRules();
  assert.deepEqual(rules.group_csv_fields,{flaggedOverlap:22,missedOverlap:0,falseAlarm:0,correctlyClear:6});
  assert.deepEqual(rules.total_differs,{flaggedOverlap:20,missedOverlap:2,falseAlarm:3,correctlyClear:3});
  assert.ok(cases.every(c => c.expected === c.group_csv_fields && c.operation_overlap === c.group_csv_fields));
  const reissue = await demoBatch('later');
  const good = auditBatch(reissue);
  const other = structuredClone(reissue);
  other.proofs[0].analysis.report.csv = other.proofs[0].analysis.report.csv.replace('10.20','10.21');
  assert.deepEqual(other.invoices,reissue.invoices);
  assert.ok(good.summary.matches);
  assert.throws(() => auditBatch(other),/intact/);
});
