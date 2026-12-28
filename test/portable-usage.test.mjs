import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Keypair } from '@stellar/stellar-sdk';
import { deskFixtures } from '../scripts/desk-page.mjs';
import { analyze, sample } from '../src/quotes.mjs';
import { auditUsage } from '../src/usage.mjs';
import { statementText } from '../src/meter.mjs';
import { publicAccountBytes } from '../src/public-account.mjs';
import { verifyUsageFiles, verifyDeskProof, verifyPortableAudit } from '../src/portable-usage.mjs';

const {trail,snapshots,paid} = await deskFixtures();
const read = async name => JSON.parse(await readFile(new URL(`../examples/${name}.json`,import.meta.url),'utf8'));
const [order, original, reply] = await Promise.all(['order','original-only','reply'].map(read));
const {provider} = original;

test('Web Crypto and SDK agree on the held dispute and signed replacement, including independent files',async()=>{
  const before = await verifyUsageFiles(order,original,provider);
  const after = await verifyUsageFiles(order,original,provider,reply);
  assert.equal(before.corrected,undefined);
  assert.deepEqual(before.dispute,auditUsage(order,original,provider).dispute);
  assert.equal(before.first.fingerprint,after.first.fingerprint);
  assert.equal(before.first.matches,false);
  const sdk = auditUsage(order,original,provider,false,reply);
  assert.equal(after.corrected.fingerprint,sdk.fingerprint);
  assert.deepEqual(after.corrected.lines,sdk.lines);
  assert.equal(after.corrected.matches,true);
  assert.equal(after.authorization,false);
  assert.equal(after.online,false);
  assert.notEqual(order.id,trail.order.id);
});

test('detached verification rejects a foreign pin, changed quotes, output, price, predecessor or signature',async()=>{
  for(const edit of [
    a=>{a[2]=trail.pin}, a=>{a[0].cap='0.39'}, a=>{a[0].csv+=' '},
    a=>{a[1].events.reverse()},a=>{a[1].events[0].outputHash='a'.repeat(64)},
    a=>{a[1].statements[0].charges[0].amount='0.07'}, a=>{a[3]=trail.response.statements[1]},
    a=>{a[3].signature='0'.repeat(86)+'=='}, a=>{a[1].extra='ignored?'},
    a=>{a[3].charges[0].eventId='invalid'},a=>{a[3].charges[0].amount='0.05000'},
    a=>{a[1].statements.push(a[3])},a=>{a[3].provider=provider},
    a=>{a[1].statements=[]},a=>{a[3].charges=[]},
  ]) {
    const args=structuredClone([order,original,provider,reply]);
    edit(args);
    await assert.rejects(verifyUsageFiles(...args));
  }
});

test('public account bytes and Web Crypto signature verification agree with the SDK across tariff boundaries',async()=>{
  for (const cap of ['0.05','0.1499999','0.15','0.2999999','0.30','0.55','10']) {
    const pair=Keypair.random(), pin=pair.publicKey();
    const request={csv:sample,id:order.id,cap};
    const {report,fingerprint} = analyze(sample,cap,request.id);
    assert.deepEqual(publicAccountBytes(pin),new Uint8Array(pair.rawPublicKey()));
    assert.throws(()=>publicAccountBytes(pin.slice(0,-1)+(pin.endsWith('A')?'B':'A')));
    const events=report.calls.filter(c=>c.status==='done').map(c=>({id:order.id+'/'+c.tool,outputHash:c.outputHash}));
    const charges=events.map((e,i)=>({eventId:e.id,amount:report.calls[i].price}));
    const message=statementText(fingerprint,pin,events,null,charges);
    const signature=Buffer.from(pair.signMessage(message)).toString('base64');
    const response={events,provider:pin,statements:[{charges,signature}]};
    const web=await verifyUsageFiles(request,response,pin);
    assert.deepEqual(web.report,report);
    assert.equal(web.first.matches,true);
    assert.equal(web.first.fingerprint,auditUsage(request,response,pin).fingerprint);
  }
});

test('archive: the correct correction, memo, task and exact Testnet operations are required', async()=>{
  const trace = await verifyDeskProof(trail,snapshots[0]);
  assert.equal(trace.corrected.fingerprint,trail.close.approval);
  assert.equal(trace.first.excess,'0.05');
  assert.equal(trace.first.shortfall,'0.05');
  for (const change of [
    (a,b)=>{b.payments[0].to=provider}, (a,b)=>{b.payments[0].amount='0.06'},
    (a,b)=>{b.skipped[0].op=4}, a=>{a.open.approval=trace.first.fingerprint},
    a=>{a.operations[1].id='1'}, a=>{a.operations.reverse()}, a=>{a.task=provider},
    a=>{a.close.hash=a.open.hash}, a=>{a.response.statements.reverse()},
  ]) {
    const args=structuredClone([trail,snapshots[0]]);
    change(...args);
    await assert.rejects(verifyDeskProof(...args));
  }
  await assert.rejects(verifyDeskProof(trail,snapshots[1]));
});

test('separate archived MPP: only the response digest and request are signed by its recipient',async()=>{
  const check=await verifyPortableAudit(paid);
  assert.equal(check.summary.matches,false);
  assert.equal(check.online,false);
  assert.equal(check.authorization,false);
  assert.notEqual(paid.transactionHash,trail.close.hash);
  for (const change of [a=>{a.audit.summary.matches=true},a=>{a.requestId=order.id},
    a=>{a.recipient=provider},a=>{a.attestation.signature='a'.repeat(128)}]) {
    const copy=structuredClone(paid);
    change(copy);
    await assert.rejects(verifyPortableAudit(copy));
  }
});
