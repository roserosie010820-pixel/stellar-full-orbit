import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {readColumns,projectInvoice} from '../public/columns.js';
import {demoBatch} from '../src/demo.mjs';
import {auditBatch} from '../src/batch.mjs';

const {proofs,invoices:[csv]} = await demoBatch('first');
const source = await readFile('examples/finance-export.csv','utf8');
const project = raw => projectInvoice(readColumns(raw),[4,2,3,1]);

test('plain finance export: extra invoice ID + remapped columns produce three verified whole fees', () => {
  assert.equal(readColumns(csv),null);
  assert.equal(project('\ufeff'+source.replaceAll('\n','\r\n')),csv);
  const classify = raw => auditBatch({proofs,invoices:[project(raw)]});
  assert.ok(classify(source).summary.matches);
  assert.equal(classify(source.replace('0.15','0.1500001')).summary.excess,'0.0000001');
  assert.throws(() => classify(source.replace(proofs[0].plan.parties.provider,proofs[0].plan.parties.buyer)),/recipient/);
  assert.throws(() => classify(source.replace(proofs[0].plan.close.hash,'')),/settlement/);
});

test('no guesswork: reject incomplete rows, aliases used twice, ambiguous headings or another currency', () => {
  const data = readColumns(source);
  for (const indexes of [[0,2,2,1],[-1,2,3,1],[4,2,3],[20,2,3,1]]) assert.throws(() => projectInvoice(data,indexes),/different/);
  for (const bad of [source+'wrong\n',source.replace('invoice_id','AMOUNT'),source.replace('XLM','USD'),source.replace('rank','"rank"')]) {
    assert.throws(() => readColumns(bad));
  }
});
