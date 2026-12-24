import { mkdtemp, mkdir } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from '../server.mjs';
import { workspace } from '../src/workspace.mjs';
import { NetworkError } from '../src/stellar.mjs';
import { verifyBundle } from '../src/pair.mjs';

async function app(t, allowTestnet = true) {
  await mkdir('.local/tmp', { recursive: true });
  const root = await mkdtemp('.local/tmp/http-');
  const server = createServer(workspace(root, { checkNetwork() { throw new NetworkError('Offline test'); } }), {allowTestnet});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  return (path, input, headers = {}) => fetch(`${url}${path}`, input ? {
    method: 'POST', headers: { 'content-type':'application/json', 'x-orbitpact':'1', ...headers }, body: JSON.stringify(input),
  } : {});
}

test('paid audit route is a fixed offline replay with no order, query override or payment action', async t => {
  const api = await app(t, false);
  const result = await api('/api/mpp-proof');
  assert.equal(result.status, 200);
  const proof = await result.json();
  assert.equal(proof.online, false);
  assert.equal(proof.authorization, false);
  assert.equal(proof.summary.overlappingOperations, 2);
  assert.equal(proof.summary.matches, false);
  assert.equal(proof.amountXlm, '0.01');
  const sample = await (await api('/api/demo-batch/offset')).json();
  const {report} = await (await api('/api/batch', {proofs: sample.proofs, invoices: sample.invoices})).json();
  assert.equal(report.reviewId, proof.reviewId);
  assert.equal((await api('/api/mpp-proof?online=true')).status, 404);
  assert.equal((await api('/api/mpp-proof', { online: true })).status, 404);
  assert.deepEqual(await (await api('/api/runs')).json(), []);
});

test('sample -> preserve exact fingerprint at approval -> network unavailable -> no fabricated plan', async t => {
  const api = await app(t);
  assert.equal((await api('/')).status, 200);
  const { analysis: { fingerprint, report: { csv, id, cap } } } = await (await api('/api/sample')).json();
  const data = { csv, cap, sampleId: id };
  const bundle = await (await api('/api/runs',data)).json();
  assert.notEqual(bundle.analysis.fingerprint, fingerprint);
  assert.equal(bundle.gate.reportHash, fingerprint);
  assert.equal(bundle.gate.matches, true);
  assert.deepEqual(await (await api('/api/runs',data)).json(),bundle);
  assert.equal((await (await api('/api/runs')).json()).length,1);
  assert.equal((await api('/api/settle',{ id, fingerprint })).status,400);
  assert.equal((await api('/api/settle',{ id, fingerprint:bundle.analysis.fingerprint })).status,502);
  assert.deepEqual(await (await api(`/api/runs/${id}`)).json(),bundle);
  const offline = await (await api('/api/verify',{bundle})).json();
  assert.deepEqual(offline,{recomputed:true,signed:false,online:false,gate:bundle.gate});
  assert.equal((await api('/api/verify',{bundle,online:true})).status,400);
  bundle.analysis.report.refund = '0.2';
  assert.equal((await api('/api/verify',{bundle})).status,400);
});

test('load the fixed signed Testnet demo receipt without modifying local history', async t => {
  const api = await app(t);
  const before = await (await api('/api/runs')).json();
  const response = await api('/api/demo-proof');
  assert.equal(response.status, 200);
  const proof = await response.json();
  assert.deepEqual(verifyBundle(proof), { recomputed: true, signed: true, online: false });
  assert.equal(proof.analysis.report.id, 'a93b5640-e787-4059-8e83-ac6d4d483d19');
  assert.equal(proof.analysis.report.due, '0.3');
  assert.equal(proof.analysis.report.refund, '0.1');
  assert.equal(proof.plan.open.hash, '772adb03d9b7a11e1cf115d02f4662b6b6ba04380d2b2a1f39603237aad50850');
  assert.equal(proof.plan.close.hash, 'b718dccddd7812dbcde4263f252fd835b85dd3e95e2d0e3135d92cf34d883674');
  assert.deepEqual(await (await api('/api/runs')).json(), before);
  assert.deepEqual(before, []);
});

test('reject cross-origin writes, private paths and malformed input', async t => {
  const api = await app(t);
  for(const p of ['/.local/orders','/.env','/AGENTS.md','/src/stellar.mjs']) assert.equal((await api(p)).status,404);
  assert.equal((await api('/api/runs',{}, {origin:'http://example.com'})).status,403);
  assert.equal((await api('/api/runs',{}, {'x-orbitpact':'0'})).status,403);
  assert.equal((await api('/api/runs',{csv:'test',cap:'0.1'})).status,400);
  assert.equal((await api('/api/verify',{bundle:{}})).status,400);
  assert.deepEqual(await (await api('/api/runs')).json(), []);
});

test('read-only invoice workflow: no history entry, explicit demo, wrong proof refused', async t => {
  const api = await app(t);
  const example = await (await api('/api/demo-invoice/overbill')).json();
  assert.equal((await api('/api/demo-invoice/unknown')).status,400);
  const dispute = await (await api('/api/invoice',example)).json();
  assert.equal(dispute.excess,'0.35');
  assert.equal(dispute.online,false);
  const { csv } = await (await api('/api/invoice-template',{bundle:example.bundle})).json();
  assert.equal((await (await api('/api/invoice',{...example,csv})).json()).matches,true);
  example.bundle.analysis.report.due = '0.65';
  assert.equal((await api('/api/invoice',example)).status,400);
  assert.deepEqual(await (await api('/api/runs')).json(),[]);
});

test('API validates the stored provider statement, not a browser-supplied match or correction', async t => {
  const api = await app(t);
  const { analysis:{ report:{ csv, cap } } } = await (await api('/api/sample')).json();
  assert.equal((await api('/api/runs',{csv,cap,scenario:'unknown'})).status,400);
  const held = await (await api('/api/runs',{csv,cap,scenario:'offset'})).json();
  assert.equal(held.gate.matches,false);
  const order = { id:held.analysis.report.id, fingerprint:held.analysis.fingerprint };
  const stopped = await api('/api/settle',{ ...order, gate:{ matches:true } });
  assert.equal(stopped.status,400);
  assert.match((await stopped.json()).error,/on hold/);
  const fixed = await (await api('/api/correct',order)).json();
  assert.equal(fixed.gate.matches,true);
  assert.equal(fixed.gate.original.fingerprint,order.fingerprint);
  assert.equal(fixed.analysis.meter.provider,held.analysis.meter.provider);
  assert.equal(fixed.plan,undefined);
  assert.equal((await api('/api/settle',order)).status,400);
  assert.equal((await api('/api/correct',order)).status,400);
  assert.equal((await api('/api/settle',{...order,fingerprint:fixed.analysis.fingerprint})).status,502);
});

test('detached check requires a separate signer pin and never writes to local history', async t => {
  const api = await app(t);
  const { readFile } = await import('node:fs/promises');
  const order = JSON.parse(await readFile('examples/order.json','utf8'));
  const response = JSON.parse(await readFile('examples/provider.json','utf8'));
  assert.equal((await api('/api/usage',{order,response})).status,400);
  const pins = { order,response,provider:'GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2' };
  const first = await (await api('/api/usage',pins)).json();
  const second = await (await api('/api/usage',{...pins,correction:true})).json();
  assert.equal(first.matches,false);
  assert.equal(second.matches,true);
  assert.equal(second.original.fingerprint,first.fingerprint);
  assert.equal(second.authorization,false);
  assert.deepEqual(await (await api('/api/runs')).json(),[]);
  assert.equal((await api('/api/settle',{id:order.id,fingerprint:second.fingerprint})).status,404);
});

test('local batch validates all proofs, replays offline and never creates a payable order', async t => {
  const api = await app(t);
  const {proofs,invoices} = await (await api('/api/demo-batch/reissue')).json();
  const result = await (await api('/api/batch',{proofs,invoices})).json();
  assert.equal(result.report.summary.overlaps,3);
  assert.match(result.csv,/op_1based/);
  const excluded = [result.report.files[0].id];
  const {report} = await (await api('/api/batch',{proofs,invoices,excluded})).json();
  assert.equal(report.summary.matches,true);
  assert.equal((await api('/api/batch',{proofs,invoices,replay:report})).status,200);
  for (const injected of [{online:true},{replay:{...report,authorization:true}},{invoices:[...invoices,'bad']}]) {
    assert.equal((await api('/api/batch',{proofs,invoices,...injected})).status,400);
  }
  assert.equal((await api('/api/demo-batch/other')).status,400);
  assert.deepEqual(await (await api('/api/runs')).json(),[]);
});

test('receipt demo replays both revisions without creating a local order or enabling settlement', async t => {
  const api=await app(t);
  const result=await (await api('/api/receipt')).json();
  const {bundle,gate,operations}=result;
  assert.equal(result.online,false);
  assert.equal(gate.original.billed,gate.expected);
  assert.equal(operations.length,5);
  assert.equal((await api('/api/settle',{id:bundle.analysis.report.id,fingerprint:gate.fingerprint})).status,404);
  assert.deepEqual(await (await api('/api/runs')).json(),[]);
  for (const [name,count] of [['repeat',3],['separate',0]]) {
    const {proofs,invoices}=await (await api('/api/demo-batch/'+name)).json();
    const {report}=await (await api('/api/batch',{proofs,invoices})).json();
    assert.equal(report.summary.overlaps,count);
  }
});

test('review mode is server-enforced: a matched order cannot be submitted with an input flag', async t => {
  const api=await app(t,false);
  assert.deepEqual(await (await api('/api/mode')).json(),{settlement:false});
  const {analysis:{report:{csv,cap}}}=await (await api('/api/sample')).json();
  const {analysis,gate}=await (await api('/api/runs',{csv,cap})).json();
  assert.ok(gate.matches);
  const id=analysis.report.id;
  const response=await api('/api/settle?allowTestnet=true',{id,fingerprint:analysis.fingerprint,allowTestnet:true});
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/disabled/);
  assert.equal((await (await api('/api/runs/'+id)).json()).plan,undefined);
});

test('guided dispute: separate signed proposal, explicit acceptance, no payment even on a write-enabled server', async t => {
  const api = await app(t, true);
  const held = await (await api('/api/disputes', {})).json();
  const order = { id:held.analysis.report.id, fingerprint:held.analysis.fingerprint };
  assert.equal(held.analysis.meter.statements.length, 1);
  assert.equal(held.gate.canCorrect, false);
  assert.equal(held.dispute.original, order.fingerprint);
  assert.equal(held.proposal, undefined);
  assert.equal((await api('/api/correct', order)).status, 400);
  const pending = await (await api('/api/request-correction', order)).json();
  assert.equal(pending.gate.matches, false);
  assert.equal(pending.gate.canCorrect, true);
  assert.equal(pending.proposal.matches, true);
  assert.deepEqual(pending.dispute, held.dispute);
  assert.deepEqual(await (await api('/api/runs/'+order.id)).json(),pending);
  assert.equal((await api('/api/correct', order)).status, 400);
  const approval = { ...order, proposal:pending.proposal.fingerprint };
  const fixed = await (await api('/api/correct', approval)).json();
  assert.equal(fixed.gate.original.fingerprint, order.fingerprint);
  assert.equal(fixed.analysis.fingerprint, approval.proposal);
  assert.deepEqual(fixed.analysis.report, held.analysis.report);
  assert.deepEqual(fixed.analysis.meter.events, held.analysis.meter.events);
  assert.equal(fixed.analysis.meter.provider, held.analysis.meter.provider);
  assert.equal((await api('/api/request-correction', order)).status,400);
  const blocked = await api('/api/settle', { id:order.id, fingerprint:approval.proposal });
  assert.equal(blocked.status, 400);
  assert.match((await blocked.json()).error, /never settle/);
  assert.equal(fixed.plan,undefined);
  assert.equal((await (await api('/api/runs')).json()).length,1);
});

test('custom quotes use a fresh two-turn dispute at the requested cap and stay unpaid', async t => {
  const api = await app(t,true);
  const csv = 'vendor,line,units,unit_usd,freight_usd\nAster,D-1,23,12.50,0\nMarlin,D-2,23,11.70,32';
  for (const bad of [{csv},{cap:'0.55'}, {csv,cap:'0.1499999'}, {csv,cap:'0.55',scenario:'clean'}, {csv:null,cap:'0.55'},[]]) {
    assert.equal((await api('/api/disputes',bad)).status,400);
  }
  for (const [cap,count] of [['0.15',2],['0.55',4]]) {
    const original = await (await api('/api/disputes',{csv,cap})).json();
    assert.equal(original.analysis.report.csv,csv);
    assert.equal(original.gate.eventCount,count);
    assert.equal(original.gate.expected,cap);
    assert.equal(original.gate.billed,cap);
    assert.ok(!original.gate.matches && !original.gate.canCorrect);
    assert.ok(!JSON.stringify(original.dispute).includes('Aster'));
    const ref = {id:original.analysis.report.id,fingerprint:original.analysis.fingerprint};
    const proposal = await (await api('/api/request-correction',ref)).json();
    assert.ok(!proposal.gate.matches && proposal.proposal.matches);
    const fixed = await (await api('/api/correct',{...ref,proposal:proposal.proposal.fingerprint})).json();
    assert.ok(fixed.gate.matches && !fixed.plan && !fixed.receipts);
    assert.equal(fixed.analysis.meter.provider,original.analysis.meter.provider);
    assert.equal((await api('/api/settle',{id:ref.id,fingerprint:fixed.analysis.fingerprint})).status,400);
  }
});

test('inspector: only a hash, no order persistence, isolated script policy, no payment permissions',async t=>{
  const api=await app(t,false);
  const page=await api('/inspector');
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-security-policy'),/script-src 'sha256-/);
  assert.match(await page.text(),/Payment Inspector/);
  for(const body of [{hash:'bad'},{hash:'f'.repeat(64),csv:'local'}, {hash:['f'.repeat(64)]}]) {
    assert.equal((await api('/api/inspect',body)).status,400);
  }
  assert.deepEqual(await (await api('/api/runs')).json(),[]);
  assert.equal((await api('/api/settle',{})).status,403);
});

test('review desk is the default with a safe, separate path to the full local workspace', async t => {
  const api = await app(t, false);
  const home = await api('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /connect-src 'self'/);
  const page = await home.text();
  assert.match(page, /id="drop"/);
  assert.match(page, /data-workspace/);
  const script = page.match(/<script>([\s\S]+?)<\/script>/)[1];
  assert.equal(home.headers.get('content-security-policy').match(/sha256-([A-Za-z0-9+/=]+)/)[1],
    (await import('node:crypto')).createHash('sha256').update(script).digest('base64'));
  assert.match(await (await api('/workspace#receipt')).text(), /id="receipt-view"/);
  assert.equal((await api('/inspector')).status, 200);
  assert.match(await (await api('/receipt-lab.html')).text(), /id="archive"/);
  assert.equal((await api('/missing')).status, 404);
});
