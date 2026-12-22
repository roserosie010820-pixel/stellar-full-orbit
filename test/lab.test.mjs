import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Keypair } from '@stellar/stellar-sdk/base';
import { demoReceipt, replayReceipt } from '../src/receipt.mjs';
import { formatXlm, parseXlm } from '../src/accounting.mjs';
import { matchLines } from '../src/match.mjs';
import { statementText } from '../src/meter.mjs';
import { auditBatch } from '../src/batch.mjs';
import { invoiceTemplate } from '../src/invoice.mjs';

// The lab is deliberately one source file so a reviewer can open it offline.
// Keep its frozen inputs, public key, matching rules and CSP tied to this checkout.
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const html = (await read('receipt-lab.html')).replaceAll('\r\n','\n');
const archive = JSON.parse(html.match(/<script id="archive" type="application\/json">(.+)<\/script>/)[1]);
const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
const pins = JSON.parse(script.match(/^const pinned = (.+);$/m)[1]);
const sha = (value, format='hex') => createHash('sha256').update(value).digest(format);

test('receipt lab: same v2 archive, provider public key, approvals and operation references', async () => {
  const {bundle, gate, operations} = await demoReceipt();
  const tx = JSON.parse(await read('evidence/v2-results.json'));
  const page = JSON.parse(await read('evidence/v2-operations.json'));
  assert.deepEqual(archive,{bundle,results:tx.records,records:page.records});
  assert.equal(sha(JSON.stringify(archive)),pins.sha);
  assert.equal(pins.address,gate.provider);
  assert.equal(pins.key,Buffer.from(Keypair.fromPublicKey(gate.provider).rawPublicKey()).toString('base64'));
  assert.deepEqual([pins.held,pins.corrected],[gate.original.fingerprint,gate.fingerprint]);
  assert.deepEqual([pins.open,pins.close],[bundle.plan.open.hash,bundle.plan.close.hash]);
  assert.deepEqual(pins.ids,operations.map(op => op.id));
  assert.equal(replayReceipt(archive.bundle,tx,page).online,false);
});

test('receipt lab: inline script is pinned and uses the same exact amounts and statement encoder', () => {
  assert.ok(html.includes(`script-src 'sha256-${sha(script,'base64')}'`));
  assert.ok(html.includes("connect-src 'none'"));
  assert.equal(html.match(/<script\b/g).length,2);
  for (const fn of [formatXlm,parseXlm,matchLines,statementText]) {
    assert.ok(script.includes(fn.toString().replaceAll('\r\n','\n')),`Refresh browser copy of ${fn.name}`);
  }
});

test('receipt lab: all 7 × 7 ordered invoice pairs agree with independently counted operation claims', () => {
  const [header,...lines] = invoiceTemplate(archive.bundle).trimEnd().split('\n');
  const prices = [500000n,1000000n,1500000n]; // test XLM stroops, in close order
  const csv = mask => [header,...lines.filter((_,i)=>mask & (1<<i))].join('\n')+'\n';
  for (let a=1; a<=7; a++) for (let b=1; b<=7; b++) {
    const count = prices.map((_,i) => ((a >> i) & 1) + ((b >> i) & 1));
    const total = copies => formatXlm(prices.reduce((n,price,i)=>n+(count[i]===copies?price:0n),0n));
    const report = auditBatch({proofs:[archive.bundle],invoices:[csv(a),csv(b)]});
    assert.deepEqual(report.operations.map(op=>op.issue),count.map(n=>['missing','match','overlap'][n]));
    assert.equal(report.summary.excess,total(2));
    assert.equal(report.summary.shortfall,total(0));
    assert.equal(report.summary.matches,count.every(n=>n===1));
    assert.equal(report.authorization,false);
  }
});
