import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, TransactionBuilder, Networks } from '@stellar/stellar-sdk';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { analyze, sample } from '../src/quotes.mjs';
import { attachMeter, correctedAnalysis, statementText } from '../src/meter.mjs';
import { meteredOrder } from '../src/provider.mjs';
import { auditUsage, readJson } from '../src/usage.mjs';
import { invoiceTemplate, reconcileInvoice } from '../src/invoice.mjs';
import { hex, signPair, verifyBundle } from '../src/pair.mjs';
import { settle } from '../src/stellar.mjs';
import { createBundle, workspace } from '../src/workspace.mjs';
import { client } from '../scripts/stdio-client.mjs';

const provider = 'GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2';
const order = await readJson('examples/order.json', 220000);
const response = await readJson('examples/provider.json', 32768);
const base = analyze(order.csv, order.cap, order.id);
const held = { schema: 'orbitpact-bundle/2', analysis: attachMeter(base, response, provider) };
const fixed = { schema: held.schema, analysis: correctedAnalysis(held.analysis) };
const sign = (analysis, address) => signPair(analysis, Keypair.random(), '400000000', address);
const temp = async () => { await mkdir('.local/tmp', { recursive:true }); return mkdtemp('.local/tmp/meter-'); };

test('separately issued signed usage: right total, wrong lines, explicit revision, no payment', () => {
  const first = auditUsage(order, response, provider);
  assert.deepEqual([first.billed, first.expected, first.excess, first.shortfall], ['0.3', '0.3', '0.05', '0.05']);
  assert.deepEqual(first.lines.map(l => l.reason), ['match', 'match', 'price', 'duplicate']);
  assert.ok(first.canCorrect && !first.matches && !first.online && !first.authorization);
  const replacement = auditUsage(order, response, provider, true);
  assert.equal(replacement.original.fingerprint, first.fingerprint);
  assert.notEqual(replacement.fingerprint, first.fingerprint);
  assert.equal(replacement.reportHash, first.reportHash);
  assert.ok(replacement.matches && !replacement.canCorrect);
  assert.throws(() => correctedAnalysis(fixed.analysis), /pending/);
  assert.doesNotMatch(JSON.stringify(replacement), /Juniper|Q-202|vendor,line|envelope|signature/);
});

test('detached provider CLI enforces buyer key pin and distinguishes invalid, disputed, corrected', () => {
  for (const [key, flags, status] of [[Keypair.random().publicKey(), [], 1], [provider, [], 2], [provider, ['--correction'], 0]]) {
    const result = spawnSync(process.execPath,['scripts/usage.mjs','examples/order.json','examples/provider.json',key,...flags],
      { encoding: 'utf8', windowsHide:true, timeout:15000 });
    assert.equal(result.status, status);
    if (status === 1) assert.match(result.stderr, /public key/);
    else assert.equal(JSON.parse(result.stdout).matches, status === 0);
  }
});

test('provider process signs actual completed event IDs, never emits secrets, never bills blocked work', async () => {
  const raw = spawnSync(process.execPath, ['scripts/provider.mjs'], { input: JSON.stringify({ ...order, cap: '0.2999999', scenario: 'clean' }),
    encoding:'utf8', windowsHide:true, timeout:15000 });
  assert.equal(raw.status, 0);
  assert.doesNotMatch(raw.stdout, /\bS[A-Z2-7]{55}\b|Juniper|unit_usd|secret|envelope|rank/);
  const r = JSON.parse(raw.stdout);
  assert.deepEqual(r.events.map(e => e.id), [`${order.id}/validate`, `${order.id}/dedupe`]);
  assert.notEqual(r.provider, provider);
  const output = auditUsage({ ...order, cap: '0.2999999' }, r, r.provider);
  assert.ok(output.matches && output.eventCount === 2 && output.billed === '0.15');
  const retry = verifyBundle(await meteredOrder(sample, '0.05', undefined, 'retry'));
  assert.equal(retry.gate.eventCount, 1);
  assert.equal(retry.gate.excess,'0.05');
  assert.equal(retry.gate.lines.at(-1).reason,'duplicate');
});

test('signature, output, event order, price, payee, request and replacement are bound', () => {
  const change = [m => m.provider = Keypair.random().publicKey(), m => m.events.reverse(),
    m => m.events[0].outputHash = 'a'.repeat(64), m => m.events.push(m.events[1]),
    m => m.statements[0].charges[0].amount = '0.0500001', m => m.statements[0].charges[0].eventId = 'other',
    m => m.statements[1].signature = m.statements[0].signature, m => m.statements.shift(),
    m => m.statements[0].charges.reverse(), m => m.statements[1].charges[0].amount = '0.050',
    m => m.statements[0].signature += ' ', m => m.active = 1, m => m.extra = true];
  for (const edit of change) {
    const changed = structuredClone(response);
    edit(changed);
    assert.throws(() => attachMeter(base, changed));
  }
  assert.throws(() => auditUsage({ ...order, cap:'0.41' }, response, provider), /signature/);
  assert.throws(() => auditUsage({ ...order, csv: order.csv+'\n' }, response, provider), /signature/);
  assert.throws(() => verifyBundle({ ...fixed, schema:'orbitpact-bundle/1' }), /version/);
  assert.throws(() => verifyBundle({ ...fixed, analysis:base }), /version/);
  assert.throws(() => verifyBundle({ ...fixed, analysis:{ ...fixed.analysis, fingerprint:held.analysis.fingerprint } }), /fingerprint/);
});

test('even a valid signature cannot justify a blocked or unrecognized fee, or a missing event', () => {
  const key = Keypair.random();
  const { events } = response;
  const charges = ['stress','unquoted'].map(tool => ({ eventId:`${order.id}/${tool}`, amount:'0.0000001' }));
  const text = statementText(base.fingerprint,key.publicKey(),events,null,charges);
  const signature = Buffer.from(key.signMessage(text)).toString('base64');
  const analysis = attachMeter(base, { provider:key.publicKey(), events, statements:[{charges,signature}] });
  const { gate } = verifyBundle({ schema:held.schema, analysis });
  assert.deepEqual(gate.lines.map(l => l.reason), ['blocked','not_in_plan','missing','missing','missing']);
  assert.equal(gate.excess, '0.0000002');
  assert.ok(!gate.matches && !gate.canCorrect);
  assert.throws(() => sign(analysis), /on hold/);
});

test('held or unsigned legacy order cannot contact network, prepare a plan or write anything', async () => {
  let invoked = false;
  const touch = () => { invoked = true; };
  for (const b of [held, createBundle(sample, '0.4')]) {
    await assert.rejects(settle(b, touch, { checkNetwork: touch, prepare: touch }), /on hold|read-only/);
  }
  assert.equal(invoked,false);
  assert.throws(() => sign(held.analysis), /on hold/);
});

test('corrected approval binds both memos and only the tool signer can be paid; old invoice flow still works', async () => {
  assert.throws(() => sign(fixed.analysis,Keypair.random()), /recipient/);
  const plan = sign(fixed.analysis);
  assert.equal(plan.parties.provider, provider);
  const b = { ...fixed, plan };
  assert.ok(verifyBundle(b).signed);
  for (const part of [plan.open,plan.close]) {
    const tx = TransactionBuilder.fromXDR(part.envelope, Networks.TESTNET);
    assert.equal(hex(tx.memo.value), fixed.analysis.fingerprint);
  }
  assert.throws(() => verifyBundle({ ...held, plan }), /on hold/);
  assert.throws(() => verifyBundle({ ...b, schema:'orbitpact-bundle/1', analysis:base }), /Unexpected/);
  const audit = await reconcileInvoice(b,invoiceTemplate(b));
  assert.ok(audit.matches && !audit.online && audit.provider === provider);
});

test('correcting a hold is single-flight, retained across restart and invalidates stale approvals', async () => {
  const dir = await temp();
  let network = 0;
  const store = workspace(dir, { checkNetwork() { network++; throw new Error('Offline fixture'); } });
  const bundle = await store.create(sample, '0.4', undefined, 'offset');
  const { report:{ id }, fingerprint, meter } = bundle.analysis;
  assert.equal((await store.list())[0].status,'On hold');
  await assert.rejects(store.pay(id, fingerprint), /on hold/);
  const job = store.correct(id, fingerprint);
  assert.equal(job,store.correct(id, fingerprint));
  await assert.rejects(store.pay(id, fingerprint), /busy/);
  const updated = await job;
  assert.deepEqual(updated.analysis.meter.events,meter.events);
  assert.equal(updated.analysis.meter.provider,meter.provider);
  assert.deepEqual(await workspace(dir).get(id),updated);
  assert.equal((await store.list()).length,1);
  await assert.rejects(store.pay(id, fingerprint), /changed/);
  await assert.rejects(store.correct(id, fingerprint), /changed/);
  assert.equal(network,0);
  await assert.rejects(store.pay(id, updated.analysis.fingerprint), /Offline fixture/);
  assert.equal(network,1);
});

test('operator-pinned MCP shows the hold, not input quotes, paths or payment authority', async t => {
  const path = join(await temp(), 'proof.json');
  await writeFile(path, JSON.stringify(held));
  const c = client(['--usage',path]);
  t.after(c.finish);
  await c.init();
  const name = 'inspect_pinned_usage';
  const result = (await c.call(name)).result;
  assert.equal(result.structuredContent.matches,false);
  assert.equal(result.structuredContent.authorization,false);
  assert.equal(result.structuredContent.signedPlan,false);
  assert.doesNotMatch(JSON.stringify(result),/Juniper|Q-202|unit_usd|envelope|\.local/);
  assert.equal((await c.call(name,{ online:true })).result.isError,true);
  assert.equal((await c.call('audit_pinned_invoice')).error.code,-32602);
});

test('real SDK preparation with a local HTTP fixture: on hold makes zero requests, retry reuses the funded signer', async t => {
  const { testnet } = await import('../src/stellar.mjs');
  // No real fetch or Testnet credentials. Exercise the production preparation path
  // all the way through SDK signatures, including the provider-not-found branch.
  const accounts = new Set(), calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = new URL(url);
    calls.push(target.host);
    assert.equal(options.method, 'GET');
    if (target.host === 'friendbot.stellar.org') {
      const key = target.searchParams.get('addr');
      assert.ok(!accounts.has(key));
      accounts.add(key);
      return Response.json({funded:true});
    }
    assert.equal(target.host,'horizon-testnet.stellar.org');
    const id = target.pathname.split('/').at(-1);
    if (!accounts.has(id)) return Response.json({error:'missing'},{status:404});
    return Response.json({id, sequence:'42000000',num_sponsoring:0,balances:[{asset_type:'native',balance:'10000'}]});
  });
  await assert.rejects(testnet.prepare(held.analysis), /on hold/);
  assert.equal(calls.length,0);
  for (const count of [2,3]) {
    const plan = await testnet.prepare(fixed.analysis);
    assert.equal(plan.parties.provider,provider);
    assert.equal(accounts.size,count);
    assert.ok(accounts.has(provider) && accounts.has(plan.parties.buyer));
    assert.ok(verifyBundle({ ...fixed,plan }).signed);
  }
});
