import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleCases } from '../src/inspect.mjs';
import { compareClaims } from '../src/claims.mjs';
import { normalizeInvoice, invoiceTable } from '../src/intake.mjs';
import { canFinish, changedClaims, makeQuestion, readQuestion, makeReply, readReply, openQuestion,
  cancelQuestion, setRecipient, reviewReply, spendCheck, workflowState, writeWorkflow, readWorkflow, restoreWorkflow, packetLimit } from '../src/correction.mjs';

import { caseLinks, pairedInputs } from '../src/case-links.mjs';

const {repeat,separate} = await exampleCases();
function review(input = repeat, budget = '') {
  const {refs} = input;
  const pin = refs[0].payments[0].to;
  const csv = normalizeInvoice(input.csv);
  const result = compareClaims(refs,csv,pin,true);
  return {refs,pin,csv,result,policy:spendCheck(csv,budget),budget,marked:[],synthetic:true,online:false};
}
const original = review();
const ask = a => makeQuestion(a, 'INV-1043', 'reuse');
const waiting = await openQuestion(original, await ask(original));
const withdraw = JSON.stringify(await makeReply(waiting.pending,null));
const applied = reviewReply(waiting,withdraw);
const changed = { ...applied.next, closed:true };
const restore = async a => restoreWorkflow(await readWorkflow(await writeWorkflow(a)), a.refs, a.online);

test('one-invoice correction request: scopes disclosure and never sends reviewer data', async () => {
  const q = waiting.pending;
  assert.match(q.csv,/INV-1043/);
  assert.doesNotMatch(JSON.stringify(q), /INV-1042|expectedRecipient|budget|marked|result|paymentFrom/);
  assert.deepEqual(await readQuestion(JSON.stringify(q)),q);
  assert.notEqual((await ask(original)).requestId,q.requestId);
  assert.equal(q.authorization,false);
  assert.equal(q.synthetic,true);
  await assert.rejects(makeQuestion(original,'NOT-THERE','reuse'));
  await assert.rejects(makeQuestion(original,'INV-1043','unrecognized'));
  await assert.rejects(openQuestion(waiting,q));
  await assert.rejects(openQuestion({...original,synthetic:false},q));
  await assert.rejects(openQuestion({...original,csv:original.csv.replaceAll('1043','1044')},q));
  for(const edit of [{invoice:'INV-1042'},{reason:'clarify'},{authorization:true},{extra:true},
    {csv:q.csv.replace('0.05','0.09')},{synthetic:false},{network:'Mainnet'}]){
    await assert.rejects(readQuestion(JSON.stringify({...q,...edit})));
  }
});

test('three flags are not a resolution: withdrawals require a separate local decision and never pay',async()=>{
  assert.equal(workflowState(original),'new');
  assert.equal(workflowState({...original,marked:[5]}),'review');
  assert.equal(workflowState(waiting),'waiting');
  assert.equal(workflowState(applied.next),'review');
  assert.equal(workflowState(changed),'done');
  assert.equal(original.result.summary.exceptions,6);
  assert.equal(applied.removed.length,3);
  assert.equal(applied.added.length,0);
  assert.equal(applied.next.result.summary.exceptions,0);
  assert.equal(changed.result.coverage.uncovered.length,0);
  assert.equal(changed.result.authorization,false);
  assert.equal(changed.result.serviceVerified,false);
  assert.equal(canFinish(waiting),false);
  assert.equal(canFinish(changed),true);
  assert.equal(canFinish({...changed,pin:''}),false);
  assert.equal(canFinish({...changed,policy:spendCheck(changed.csv,'0.29')}),false);
  await assert.rejects(openQuestion(changed,waiting.pending));
  await assert.rejects(writeWorkflow({...original,closed:true}));
  assert.deepEqual((await restore(changed)).result,changed.result);
});

test('replay v1 and v2 portable cases without trusting an embedded finding or bypassing live consent',async()=>{
  for(const a of [original,{...waiting,marked:[5,6,7]},applied.next,changed,
    {...changed,budget:'0.30',online:true}]) {
    const text=await writeWorkflow(a);
    assert.doesNotMatch(text, /"(refs|payments|result|consent|summary|ledger)"/);
    const saved=await readWorkflow(text);
    const rebuilt=restoreWorkflow(saved,a.refs,a.online);
    assert.deepEqual(rebuilt.result,a.result);
    assert.equal(rebuilt.closed,!!a.closed);
    assert.equal(rebuilt.budget,a.budget);
    assert.deepEqual(rebuilt.marked,a.marked);
    if (a.online) assert.throws(()=>restoreWorkflow(saved,a.refs,false),/Online/);
    assert.throws(()=>restoreWorkflow(saved,[],true));
  }
  const text=await writeWorkflow(changed);
  for(const extra of [{closed:false},{steps:[]},{budget:'1'},{authorization:true},{result:{}}]) await assert.rejects(readWorkflow(JSON.stringify({...JSON.parse(text),...extra})));
  await assert.rejects(readWorkflow('x'.repeat(packetLimit+1)),/MiB/);
  const modified=structuredClone(changed.refs);
  modified[0].payments[0].amount='0.0500001';
  const checked=restoreWorkflow(await readWorkflow(text),modified,false);
  assert.equal(checked.closed,false);
  assert.equal(checked.result.needsReview,true);
});

test('wrong request, invoice, transactions, unchanged claims and unrelated packets are rejected',async()=>{
  const {pending:q}=waiting;
  assert.throws(()=>readReply(withdraw,original.pending));
  assert.throws(()=>reviewReply(original,withdraw));
  assert.throws(()=>reviewReply(changed,withdraw));
  await assert.rejects(makeReply(q,q.csv));
  await assert.rejects(makeReply(q,q.csv.replaceAll('1043','1042')));
  await assert.rejects(makeReply(q,q.csv.replace(original.refs[0].hash,'a'.repeat(64))),/transaction/);
  const [header,...lines]=q.csv.split('\n');
  const reorder = [header,...lines.reverse()].join('\n');
  const noChange = await makeReply(q,reorder);
  assert.throws(()=>reviewReply(waiting,JSON.stringify(noChange)),/No change/);
  const unrelated = await ask(original);
  for(const edit of [{invoice:'INV-1042'},{requestId:unrelated.requestId},{network:'Mainnet'},
    {authorization:true},{action:'approve'},{csv:q.csv},{synthetic:false},{result:true}]){
    assert.throws(()=>reviewReply(waiting,JSON.stringify({...JSON.parse(withdraw),...edit})));
  }
  const next = await openQuestion(applied.next,await makeQuestion(applied.next,'INV-1042','clarify'));
  assert.throws(()=>reviewReply(next,JSON.stringify({...JSON.parse(withdraw),
    invoice:next.pending.invoice,requestId:next.pending.requestId})),/no lines/);
});

test('partial reply remains open to review, retains covered scope and compares repeated rows as a multiset',async()=>{
  const {pending:q} = waiting;
  const fix = await makeReply(q,q.csv.replace('0.05','0.051'));
  const updated = reviewReply(waiting,JSON.stringify(fix));
  assert.deepEqual([updated.removed[0].amount,updated.added[0].amount],['0.05','0.051']);
  assert.equal(updated.next.result.needsReview,true);
  assert.equal(canFinish(updated.next),false);
  const follow=await openQuestion(updated.next,await ask(updated.next));
  const final=reviewReply(follow,JSON.stringify(await makeReply(follow.pending,null))).next;
  assert.equal(final.steps.length,2);
  assert.deepEqual((await restore(final)).result,final.result);
  const [h,l]=q.csv.split('\n');
  assert.equal(changedClaims([h,l,l].join('\n'),[h,l].join('\n')).removed.length,1);
  const twice=review(separate);
  const full=await openQuestion(twice,await makeQuestion(twice,'INV-1042','fields'));
  const partial=reviewReply(full,JSON.stringify(await makeReply(full.pending,null))).next;
  assert.equal(partial.refs.length,2);
  assert.equal(partial.result.coverage.uncovered.length,3);
  assert.equal(canFinish(partial),false);
  assert.deepEqual((await restore(partial)).result,partial.result);
});

test('budget uses gross XLM claims, never nets duplicates or other assets',()=>{
  assert.equal(spendCheck(original.csv),null);
  assert.deepEqual(spendCheck(original.csv,'0.5999999'),
    {limit:'0.5999999',claimedXlm:'0.6',mixed:false,excessXlm:'0.0000001',within:false,authorization:false});
  assert.equal(spendCheck(original.csv,'0.6').within,true);
  assert.equal(spendCheck(original.csv.replace('XLM','USD:'+original.pin),'0.6').within,false);
  for (const budget of ['0','0.00000001','-9','2e3',0,false,[],true,'922337203685.4775808'])
    assert.throws(()=>spendCheck(original.csv,budget));
});

test('mapping requires unique source roles and the original issuer table, not copied reference data',()=>{
  const [header,...rows] = original.csv.split('\n');
  const text=['Doc,Anchor,Idx,SourceID,DestID,asset,Cost',...rows].join('\n');
  assert.deepEqual(invoiceTable(text).indices,[-1,-1,-1,-1,-1,5,-1]);
  assert.equal(normalizeInvoice(text,false,[0,1,2,3,4,5,6]),original.csv);
  assert.throws(()=>normalizeInvoice(text,false,[0,1,2,3,3,5,6]),/distinct/);
  assert.throws(()=>normalizeInvoice(text,false,[0,1,2,3,4,6,5]),/distinct/);
  assert.throws(()=>normalizeInvoice(text,false,[0,1,2,3,4,5,10]),/distinct/);
  assert.throws(()=>normalizeInvoice(text,false,[0,1,2,-1,4,5,6]),/Missing independent/);
  assert.throws(()=>normalizeInvoice([header,...rows].join('\n'),false,[0,1,2,4,3,5,6]),/distinct/);
  assert.throws(()=>normalizeInvoice(text.replace(original.refs[0].hash,'bad'),false,[0,1,2,3,4,5,6]),/Row 2/);
});

test('cancelling preserves flags and inputs, refuses late replies and survives a new request and replay',async()=>{
  const a=cancelQuestion({...waiting,marked:[5],budget:'0.35'});
  assert.equal(a.csv,waiting.csv);
  assert.equal(a.steps[0].cancelled,true);
  assert.equal(a.pending,null);
  assert.deepEqual(a.marked,[5]);
  assert.throws(()=>cancelQuestion(a),/open request/);
  assert.throws(()=>reviewReply(a,withdraw));
  assert.throws(()=>reviewReply({...a,pending:waiting.pending},withdraw));
  assert.equal((await restore(a)).steps[0].cancelled,true);
  await assert.rejects(openQuestion(a,waiting.pending));
  const second=await openQuestion(a,await ask(a));
  assert.throws(()=>reviewReply(second,withdraw),/open request/);
  const corrected=reviewReply(second,JSON.stringify(await makeReply(second.pending,null))).next;
  const restored=await restore({...corrected,closed:true});
  assert.equal(restored.closed,true);
  assert.equal(restored.steps.length,2);
  assert.equal(restored.steps[0].cancelled,true);
  assert.equal(restored.steps[1].reply.action,'withdraw');
  assert.equal(restored.policy.limit,'0.35');
  let full=a;
  for (let n=1;n<6;n++) full=cancelQuestion(await openQuestion(full,await ask(full)));
  await assert.rejects(openQuestion(full,await ask(full)));
  assert.equal((await restore(full)).steps.length,6);
});

test('a newly supplied pin retains earlier corrections, transaction coverage and the gross budget',async()=>{
  const done={...applied.next,pin:'',budget:'0.29',result:compareClaims(applied.next.refs,applied.next.csv)};
  assert.equal(canFinish(done),false);
  const pinned=setRecipient(done,original.pin);
  assert.equal(pinned.steps.length,1);
  assert.equal(pinned.policy.within,false);
  assert.equal(canFinish({...pinned,policy:null}),false);
  assert.throws(()=>setRecipient(pinned,original.pin));
  assert.throws(()=>setRecipient(done,'G'.repeat(56)));
  assert.throws(()=>setRecipient({...waiting,pin:''},original.pin));
  assert.equal((await restore(pinned)).result.coverage.uncovered.length,0);
  const wrong=setRecipient(done,original.refs[0].payments[0].from);
  assert.equal(canFinish(wrong),false);
  assert.equal(wrong.result.rows.every(r=>r.issues.includes('unexpected_recipient')),true);
  const replacement=await makeReply(waiting.pending, waiting.pending.csv.replaceAll(original.pin,original.refs[0].payments[0].from));
  const next=reviewReply(waiting,JSON.stringify(replacement)).next;
  assert.equal(next.pin,original.pin);
  assert.equal(next.result.rows.filter(r=>r.issues.includes('to')).length,3);
  assert.equal(canFinish(next),false);
});

test('separate clean reviews reveal previously completed references once, not repeated work or duplicate files',()=>{
  const a=applied.next;
  const other=review({refs:a.refs,csv:waiting.pending.csv});
  const prior={...other,closed:true,online:true};
  const clone=structuredClone(a);
  const next=review({refs:a.refs,csv:waiting.pending.csv.replaceAll('1043','1047')});
  const link=caseLinks(a,[a,clone,other,prior,next,original,{...prior,synthetic:false}]);
  assert.deepEqual(link.matches.map(m=>m.index),[2,3,4]);
  assert.equal(link.count,3);
  assert.equal(link.blocked,true);
  assert.deepEqual(link.totals,[{asset:'XLM',amount:'0.3'}]);
  assert.equal(caseLinks(other,[a]).blocked,false);
  const joined=pairedInputs(a,prior);
  assert.equal(joined.lookupRequired,true);
  assert.deepEqual(Object.keys(joined).sort(),['csv','lookupRequired','pin','synthetic']);
  assert.equal(compareClaims(a.refs,joined.csv).summary.reused,3);
  const altered=structuredClone(prior);
  altered.result.rows[0].id='99';
  assert.equal(caseLinks(a,[altered]).inconsistent,true);
  assert.throws(()=>pairedInputs(a,altered));
  assert.throws(()=>pairedInputs(a,{...other,refs:separate.refs}));
  assert.throws(()=>pairedInputs(a,clone));
  assert.equal(caseLinks(a,[review(separate)]).count,0);
  const row=other.csv.split('\n');
  const subset=csv=>({...other,csv,pin:'',result:compareClaims(other.refs,csv)});
  assert.equal(caseLinks(subset(row.slice(0,2).join('\n')),[subset([row[0],...row.slice(2)].join('\n').replaceAll('1043','1049'))]).count,0);
});
