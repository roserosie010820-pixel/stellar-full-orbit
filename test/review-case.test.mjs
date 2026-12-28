import assert from 'node:assert/strict';
import test from 'node:test';
import { parseXlm, formatXlm } from '../src/accounting.mjs';
import { exampleCases } from '../src/inspect.mjs';
import { compareClaims } from '../src/claims.mjs';
import { normalizeInvoice } from '../src/intake.mjs';
import { caseLimit, previewFollowUp, readReviewCase, sameCaseInputs, writeReviewCase } from '../src/review-case.mjs';

const { repeat } = await exampleCases();
const { refs } = repeat;
const pin = refs[0].payments[0].to;
const csv = normalizeInvoice(repeat.csv);
const [header, ...lines] = csv.split('\n');
function review(input = csv, recipient = pin, marked = []) {
  const result = compareClaims(refs, input, recipient, Boolean(recipient));
  return { refs, csv:input, pin:recipient, marked, result, online:false, synthetic:true };
}

test('follow-up: all 64 subsets keep original findings and count operations, not repeated amounts', () => {
  const a = review();
  const original = structuredClone(a.result);
  const rows = a.result.rows;
  for (let mask=0; mask<64; mask++) {
    const marked = rows.filter((_,i) => mask & (1 << i));
    const kept = rows.filter((_,i) => !(mask & (1 << i)));
    const counts = [1,2,3].map(op => kept.filter(row => row.op === op).length);
    const held = marked.reduce((n,row) => n + parseXlm(row.amount), 0n);
    const p = previewFollowUp(a, marked.map(row => row.row));
    assert.deepEqual(p, {
      amounts:[{asset:'XLM', claimed:'0.6', followUp:formatXlm(held), remaining:formatXlm(6000000n-held)}],
      remaining:kept.length, shared:counts.filter(n => n===2).length,
      flagged:counts.filter(n => n===2).length*2, missing:counts.filter(n => !n).length,
      authorization:false,
    });
  }
  assert.deepEqual(a.result, original);
  assert.equal(a.result.coverage.totals[0].paid, '0.3');
  assert.equal(a.result.summary.exceptions,6);
});

test('follow-up: one stroop, different issuers and no recipient cannot be netted or deemed complete', () => {
  const one = 'USD:'+pin, two = 'USD:'+refs[0].payments[0].from;
  const input = [header,lines[0].replace('XLM,0.05',one+',0.0000001'),
    lines[1].replace('XLM,0.1',two+',0.0000002'),lines[2]].join('\n');
  const p = previewFollowUp(review(input,''),[2]);
  assert.deepEqual(p.amounts,[
    {asset:one,claimed:'0.0000001',followUp:'0.0000001',remaining:'0'},
    {asset:two,claimed:'0.0000002',followUp:'0',remaining:'0.0000002'},
    {asset:'XLM',claimed:'0.15',followUp:'0',remaining:'0.15'},
  ]);
  assert.equal(p.missing,null);
  assert.equal(p.flagged,1);
});

test('follow-up: no implicit winner or marking a clean row, bad ordinals and mixed types rejected', async () => {
  const good = review([header,...lines.slice(0,3)].join('\n'));
  assert.throws(() => previewFollowUp(good,[2]), /follow-up/);
  await assert.rejects(writeReviewCase({...good,marked:[2]}), /follow-up/);
  for (const invalid of [[1],[8],[3,2],[2,2],['2'],[null],[2.3],{},['A']]) {
    assert.throws(() => previewFollowUp(review(),invalid), /follow-up/);
  }
});

test('case file: canonical inputs round-trip, without a payment, cached verdict or lookup consent', async () => {
  const a = review(csv,pin,[5,6,7]);
  const text = await writeReviewCase(a);
  const file = await readReviewCase(text);
  assert.equal(file.invoiceCsv,csv);
  assert.equal(file.authorization,false);
  assert.equal(file.syntheticExample,true);
  assert.equal(file.lookupRequired,false);
  assert.equal(file.expectedRecipient,pin);
  assert.deepEqual(file.followUp,[5,6,7]);
  assert.doesNotMatch(text, /"(result|refs|payments|consent|reviewedAt|ledger|summary)"/);
  const reversed = Object.fromEntries(Object.entries(file).reverse());
  assert.deepEqual(await readReviewCase(JSON.stringify(reversed)),file);
  assert.equal((await readReviewCase(await writeReviewCase({...a,online:true}))).lookupRequired,true);
  const noPin = review(csv,'');
  assert.equal((await readReviewCase(await writeReviewCase(noPin))).expectedRecipient,'');
});

test('case file: flags never silently transfer to an altered invoice, reordered rows, additions or new recipient',async () => {
  const a=review(csv,pin,[5,6,7]);
  const file=await readReviewCase(await writeReviewCase(a));
  assert.equal(sameCaseInputs(file,csv,pin),true);
  assert.equal(sameCaseInputs(null,csv,pin),false);
  assert.equal(sameCaseInputs(file,csv,''),false);
  await assert.rejects(writeReviewCase({...a,pin:''}),/Recheck/);
  for (const other of [csv.replace('INV-1042','INV-4021'),[header,...lines.toReversed()].join('\n'),csv+'\n'+lines[0]]) {
    assert.equal(sameCaseInputs(file,other,pin),false);
    await assert.rejects(writeReviewCase({...a,csv:other}),/Recheck/);
  }
});

test('case file: fail closed on malformed input, version drift, extra fields, checksum errors or invalid marks',async () => {
  const a=review(csv,pin,[5,6,7]);
  const file=JSON.parse(await writeReviewCase(a));
  for (const delta of [ {network:'mainnet'},{authorization:true},{schema:'orbitpact-payment-review/1'},
      {result:{}},{followUp:[8]},{followUp:[6,5]},{followUp:[5,5]},{lookupRequired:'true'},
      {expectedRecipient:[]},{expectedRecipient:'not an account'},{invoiceCsv:csv+'\n'},
      {invoiceCsv:null},{checksum:'not a checksum'},{checksum:undefined} ]) {
    await assert.rejects(readReviewCase(JSON.stringify({...file,...delta})));
  }
  for (const delta of [ {followUp:[5]}, {lookupRequired:true}, {syntheticExample:false},
      {invoiceCsv:csv.replace('0.05','0.0500001')}, {expectedRecipient:''} ]) {
    await assert.rejects(readReviewCase(JSON.stringify({...file,...delta})),/checksum mismatch/);
  }
  for (const value of [null,'false','[]','null','{']) await assert.rejects(readReviewCase(value));
  await assert.rejects(readReviewCase('中'.repeat(Math.ceil(caseLimit/3))),/160 KiB/);
  const tooMany = [header,...lines.map((x,i) => x.replace(refs[0].hash,String(i).repeat(64)))].join('\n');
  await assert.rejects(readReviewCase(JSON.stringify({...file,invoiceCsv:tooMany})),/Too many transactions/);
  await assert.rejects(writeReviewCase({...a,csv:tooMany}),/Too many transactions/);
});
