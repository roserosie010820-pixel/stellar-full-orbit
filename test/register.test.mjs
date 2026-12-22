import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {auditBatch} from '../src/batch.mjs';
import {demoBatch} from '../src/demo.mjs';
import {claimRegister,compareRegister,emptyRegister,replayRegister,updateRegister} from '../src/register.mjs';
import {workspace} from '../src/workspace.mjs';
import {createServer} from '../server.mjs';
import {correctedId} from '../src/receipt.mjs';

const first = await demoBatch('first');
const later = await demoBatch('later');
const split = await demoBatch('split');
const empty = emptyRegister();
const preview = (book,batch) => compareRegister(book,auditBatch(batch));
const request = (book,{proofs,invoices,excluded}) => ({action:'record',head:book.head,
  reviewId:auditBatch({proofs,invoices,excluded}).reviewId,proofs,invoices,excluded});
const record = (book,batch) => updateRegister(book,request(book,batch));
const reverse = (book,target) => updateRegister(book,{action:'reverse',head:book.head,target});
const recorded = record(empty,first);
async function temp() {
  await mkdir('.local/tmp',{recursive:true});
  return mkdtemp('.local/tmp/register-');
}

test('the next period flags the same three operations even after a reorder or amount reformat', () => {
  assert.ok(auditBatch(later).summary.matches);
  assert.equal(empty.entries.length,0);
  assert.equal(preview(recorded,first).reproduced[0],recorded.head);
  for (const csv of [later.invoices[0], first.invoices[0].replace('0.15','0.1500000')]) {
    const check = preview(recorded,{...first,invoices:[csv]});
    assert.deepEqual(check.conflicts.map(c => c.operation),[1,2,3]);
    assert.ok(check.conflicts.every(c => c.entry === recorded.head && c.reviewId === auditBatch(first).reviewId));
    assert.deepEqual(check.reproduced,[]);
    assert.ok(!check.canRecord && !check.online && !check.authorization);
  }
  assert.throws(() => record(recorded,later),/previously/);
  assert.equal(preview(recorded,split).canRecord,true);
  const unaffected = record(recorded,split);
  assert.equal(replayRegister(unaffected).active.size,6);
  assert.doesNotMatch(JSON.stringify(unaffected),/XLM|signature|envelope|Juniper|amount|vendor|rank|\.csv|Q-101|provider/i);
});

test('whole fees can arrive months apart, without automatically accepting missing work', () => {
  const [a,b] = split.invoices.map(csv => ({proofs:split.proofs,invoices:[csv]}));
  assert.equal(auditBatch(a).summary.matches,false);
  assert.equal(preview(empty,a).remaining,1);
  const start = record(empty,a);
  assert.deepEqual(preview(start,split).conflicts.map(c => c.operation),[1,2]);
  assert.equal(preview(start,b).remaining,0);
  assert.equal(preview(start,b).canRecord,true);
  const full = record(start,b);
  assert.equal(replayRegister(full).active.size,3);
  assert.equal(auditBatch(b).summary.matches,false);
  const restored = reverse(full,start.head);
  assert.equal(replayRegister(restored).active.size,1);
  assert.equal(preview(restored,a).canRecord,true);
  assert.equal(preview(restored,b).canRecord,false);
  assert.throws(() => reverse(restored,start.head),/active entry/);
  assert.equal(record(restored,a).entries.length,4);
});

test('disputed batches, price changes and reused decisions are not eligible; validated exclusions replay', async () => {
  for (const name of ['partial','repeat','offset']) {
    const input = await demoBatch(name);
    assert.throws(() => record(empty,input),/Resolve/);
  }
  const wrong = {...first,invoices:[first.invoices[0].replace('0.15','0.1500001')]};
  assert.throws(() => record(empty,wrong),/Resolve/);
  const unapproved = {...first,invoices:[first.invoices[0].replace(',rank,',',stress,')]};
  assert.throws(() => record(empty,unapproved),/Resolve/);
  const batch = await demoBatch('repeat');
  const input = {...batch,excluded:[auditBatch(batch).files[0].id]};
  const match = record(empty,input);
  assert.equal(preview(match,input).reproduced[0],match.head);
  assert.throws(() => updateRegister(empty,{...request(empty,input),excluded:[]}),/Review changed/);
  assert.throws(() => updateRegister(match,request(empty,input)),/Register changed/);
  assert.equal(preview(match,batch).conflicts.length,3);
});

test('a corrupted snapshot is not treated as fresh; reversal references and ordering are checked', () => {
  const book = reverse(recorded,recorded.head);
  for (const change of [b => b.entries.pop(), b => b.entries.reverse(), b => b.network = 'Other',
    b => b.entries[0].keys[1] = b.entries[0].keys[0], b => b.entries[0].keys[0] = 'bad',
    b => b.entries[1].target = b.head, b => b.entries[0].at = 'yesterday', b => b.entries[0].note = 'unsigned',
    b => b.head = empty.head, b => b.entries[0].reviewId = '0'.repeat(64)]) {
    const changed = structuredClone(book); change(changed);
    assert.throws(() => replayRegister(changed),/Invalid register/);
  }
});

test('two writers using the same preview cannot both commit, persisted state survives a new instance', async () => {
  const dir = await temp();
  const a = claimRegister(dir), b = claimRegister(dir);
  const both = await Promise.allSettled([a.change(request(empty,first)),b.change(request(empty,later))]);
  assert.equal(both.filter(result => result.status==='fulfilled').length,1);
  const current = await claimRegister(dir).read();
  assert.equal(current.entries.length,1);
  assert.equal(preview(current,later).conflicts.length,3);
  await writeFile(join(dir,'claims.json'),'{"entries":[]}');
  await assert.rejects(a.read(),/Invalid register/);
  await assert.rejects(a.change(request(empty,first)),/Invalid register/);
  assert.equal(await readFile(join(dir,'claims.json'),'utf8'),'{"entries":[]}');
});

test('register CLI replays a snapshot from source inputs, returning 2 on conflicts and 1 on invalid data', async () => {
  const dir = await temp();
  const path = join(dir,'snapshot.json');
  const run = () => spawnSync(process.execPath,['scripts/register.mjs',path,`evidence/${correctedId}.json`,'examples/v2-corrected.csv'],{encoding:'utf8',windowsHide:true,timeout:15000});
  await writeFile(path,JSON.stringify(empty));
  assert.equal(run().status,0);
  await writeFile(path,JSON.stringify(recorded));
  const replay = run();
  assert.equal(replay.status,2);
  assert.deepEqual(JSON.parse(replay.stdout).reproduced,[recorded.head]);
  await writeFile(path,JSON.stringify({...recorded,head:empty.head}));
  assert.equal(run().status,1);
});

test('HTTP: inspection is read-only, registering recomputes the proof, and reversal never creates a payment', async t => {
  const store = workspace(await temp());
  const server = createServer(store);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(() => server.close());
  const api = (path,input) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`,input ?
    {method:'POST',headers:{'content-type':'application/json','x-orbitpact':'1'},body:JSON.stringify(input)} : {});
  const {names,...data} = first;
  const start = await (await api('batch',data)).json();
  assert.equal(start.register.head,empty.head);
  const req = request(empty,data);
  const wrong = structuredClone(req); wrong.proofs[0].analysis.report.due = '0.4';
  for (const body of [{...req,authorization:true},{...req,canRecord:true},wrong,{...req,head:'changed'},
      {...req,reviewId:empty.head},{action:'reverse',head:empty.head,target:empty.head}]) {
    assert.equal((await api('register',body)).status,400);
  }
  assert.deepEqual(await (await api('register')).json(),empty);
  const write = await (await api('register',req)).json();
  assert.equal(write.authorization,false);
  assert.equal((await api('register',req)).status,400);
  const after = await (await api('batch',{...data,invoices:later.invoices})).json();
  assert.equal(after.register.conflicts.length,3);
  const original = await (await api('batch',{...data,replay:start.report})).json();
  assert.deepEqual(original.report,start.report);
  assert.equal(original.register.reproduced[0],write.head);
  assert.equal((await api('register',{action:'reverse',target:write.head,head:write.head})).status,200);
  const history = await (await api('register')).json();
  assert.equal(history.entries.length,2);
  assert.equal(preview(history,later).canRecord,true);
  assert.deepEqual(await store.list(),[]);
  assert.equal((await api('settle',{})).status,403);
});


test('value in common counts each signed operation once, even with duplicate or inflated current claims', async () => {
  const inflated = later.invoices[0].replace('0.15','0.45');
  const result = preview(recorded,{...later,invoices:[inflated,...later.invoices]});
  assert.equal(result.sharedSignedXlm,'0.3');
  assert.equal(result.conflicts.length,3);
  const rank = result.conflicts.find(c=>c.tool==='rank');
  assert.deepEqual(rank.claims.map(c=>c.billed).sort(),['0.15','0.45']);
  assert.ok(rank.claims.every(c=>c.file && c.row===2));
  assert.equal(rank.signed,'0.15');
  assert.equal(preview(recorded,split).sharedSignedXlm,'0');
  assert.equal(preview(recorded,await demoBatch('separate')).sharedSignedXlm,'0.3');
  assert.equal(preview(reverse(recorded,recorded.head),later).sharedSignedXlm,'0');
});

test('pinned claims MCP exposes only overlapping references; snapshot never changes', async () => {
  const {client} = await import('../scripts/stdio-client.mjs');
  const path = join(await temp(),'snapshot.json');
  const full = record(recorded,split);
  const bytes = JSON.stringify(full);
  await writeFile(path,bytes);
  const host = client(['--register',path,`evidence/${correctedId}.json`,'examples/v2-reissued.csv']);
  try {
    await host.init();
    const name = 'check_pinned_claims';
    const tools = (await host.request('tools/list')).result.tools;
    assert.equal(tools.length,5);
    assert.ok(tools.find(t=>t.name===name).annotations.readOnlyHint);
    const {result} = await host.call(name);
    assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent);
    const data = result.structuredContent;
    assert.deepEqual(data.conflicts,preview(full,later).conflicts);
    assert.equal(data.sharedSignedXlm,'0.3');
    assert.equal(data.head,full.head);
    assert.equal(data.authorization,false);
    assert.equal(data.online,false);
    assert.ok(!data.canRecord && !data.entries && !data.records);
    assert.ok(!JSON.stringify(data).includes(split.proofs[0].plan.close.hash));
    assert.doesNotMatch(JSON.stringify(data),/Juniper|v2-reissued|\.csv|envelope|signature/);
    for (const args of [{online:true},{action:'reverse'},{file:'other.json'}]) assert.ok((await host.call(name,args)).result.isError);
    assert.ok((await host.call('record_claims')).error);
  } finally { await host.finish(); }
  assert.equal(await readFile(path,'utf8'),bytes);
});
