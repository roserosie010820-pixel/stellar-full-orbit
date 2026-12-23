import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { client } from '../scripts/stdio-client.mjs';
import { sample } from '../src/quotes.mjs';
import { signPair } from '../src/pair.mjs';
import { createBundle } from '../src/workspace.mjs';
import { invoiceTemplate } from '../src/invoice.mjs';

const names = ['list_invoice_examples','audit_sample_invoice','get_expected_sample_invoice','inspect_sample_settlement'];

test('MCP requires initialization, negotiates its supported revision and declares exactly four public tools', async t => {
  const m = client();
  t.after(m.finish);
  assert.equal((await m.request('tools/list')).error.code, -32002);
  assert.equal((await m.request('initialize', {})).error.code, -32602);
  await m.init('other-revision');
  assert.deepEqual((await m.request('ping')).result, {});
  const { tools } = (await m.request('tools/list')).result;
  assert.deepEqual(tools.map(x => x.name), names);
  assert.ok(tools.every(x => x.annotations.readOnlyHint && !x.annotations.destructiveHint));
  assert.equal((await m.request('tools/call', { name:names[0], arguments:null })).error.code,-32602);
  assert.equal((await m.call('audit_pinned_invoice')).error.code,-32602);
  assert.equal((await m.call('settle')).error.code,-32602);
});

test('MCP actual public inputs, validation, offline verification and item-level outcomes', async t => {
  const m = client();
  t.after(m.finish);
  await m.init();
  const listed = await m.call(names[0]);
  assert.equal(listed.result.structuredContent.examples.length,3);
  for (const [scenario, match, excess, shortfall] of [['overbill',false,'0.35','0'],['equal-total',false,'0.05','0.05'],['corrected',true,'0','0']]) {
    const { result } = await m.call(names[1], { scenario });
    const r = result.structuredContent;
    assert.deepEqual([r.matches,r.excess,r.shortfall,r.online],[match,excess,shortfall,false]);
    assert.deepEqual(r,JSON.parse(result.content[0].text));
  }
  const sampleInfo = (await m.call(names[3])).result.structuredContent;
  assert.deepEqual([sampleInfo.signed,sampleInfo.online,sampleInfo.due],[true,false,'0.3']);
  assert.equal((await m.call(names[1], {scenario:'unlisted'})).result.isError,true);
  assert.equal((await m.call(names[3], {online:'yes'})).result.isError,true);
  assert.equal((await m.call(names[0], {path:'test'})).result.isError,true);
});

test('operator-pinned MCP uses a fresh offline signature, snapshots inputs once and never returns the quote CSV',async t => {
  await mkdir('.local/tmp',{recursive:true});
  const dir = await mkdtemp('.local/tmp/pin-');
  const proof = join(dir,'proof.json'), bill = join(dir,'charges.csv');
  const b = createBundle(sample.replaceAll('Juniper','PrivateExample'),'0.55');
  b.plan = signPair(b.analysis, Keypair.random(), '123456');
  const csv = invoiceTemplate(b);
  await writeFile(proof,JSON.stringify(b));
  await writeFile(bill,csv.replace('stress,0.25','stress,0.2500001'));
  const m = client(['--pin',proof,bill]);
  t.after(m.finish);
  await m.init();
  assert.deepEqual((await m.request('tools/list')).result.tools.map(x=>x.name),[...names,'audit_pinned_invoice']);
  await writeFile(bill,csv);
  const pin = (await m.call('audit_pinned_invoice')).result;
  assert.deepEqual([pin.structuredContent.online, pin.structuredContent.excess, pin.structuredContent.signed],[false,'0.0000001','0.55']);
  assert.doesNotMatch(JSON.stringify(pin),/PrivateExample|envelope|vendor,line|unit_usd|Q-202/);
  for (const arg of [{online:true},{file:bill},{scenario:'corrected'}]) {
    assert.equal((await m.call('audit_pinned_invoice',arg)).result.isError,true);
  }
});

test('MCP pins a live payment review to one transaction and one launch-selected invoice',async t=>{
  const csv=await readFile(new URL('../examples/inspect-repeat.csv',import.meta.url),'utf8');
  const hash=csv.trimEnd().split('\n')[1].split(',')[1];
  const recipient='GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325';
  const m=client(['--payment-review',hash,'examples/inspect-repeat.csv',`--recipient=${recipient}`,'--complete']);
  t.after(m.finish);
  await m.init();
  const {tools}=await m.request('tools/list').then(r=>r.result);
  const tool=tools.at(-1);
  assert.equal(tool.name,'review_pinned_payment');
  assert.deepEqual(tool.inputSchema,{type:'object',properties:{},required:[],additionalProperties:false});
  assert.deepEqual(tool.annotations,{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true});
  assert.equal((await m.call(tool.name,{hash})).result.isError,true);
});

test('invalid pinned input stops the MCP server without a fallback sample or file contents', () => {
  const child = spawnSync(process.execPath,['scripts/demo-agent.mjs','--pin','examples/overbill.csv','examples/corrected.csv'],
    { encoding:'utf8', timeout:15000, windowsHide:true });
  assert.equal(child.status,1);
  assert.equal(child.stdout,'');
  assert.doesNotMatch(child.stderr,/settlement_tx|overbill|corrected/);
});

test('MCP rejects a payment invoice containing a different transaction before exposing a tool',()=>{
  const child=spawnSync(process.execPath,['scripts/demo-agent.mjs','--payment-review','0'.repeat(64),'examples/inspect-repeat.csv'],
    {encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(child.status,1);
  assert.equal(child.stdout,'');
  assert.doesNotMatch(child.stderr,/4bcff705|inspect-repeat|settlement_tx/);
});
