import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { combineInvoices, normalizeInvoice } from '../src/intake.mjs';
import { parseClaims } from '../src/claims.mjs';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const real = await read('examples/finance-export.csv');
const repeat = await read('examples/inspect-repeat.csv');
const separate = await read('examples/inspect-separate.csv');
const usage = await read('examples/checks.csv');

test('maps reordered finance columns to independent invoice fields', () => {
  assert.throws(() => normalizeInvoice(real), /Missing independent fields: from/);
  const source = parseClaims(repeat);
  const reordered = ['invoice_id,amount,merchant,service,transaction,currency,payer,operation',
    ...source.map(r => [r.invoice,r.amount,r.to,'service',r.hash,r.asset,r.from,r.op].join(','))].join('\n');
  const rows = parseClaims(normalizeInvoice(reordered));
  assert.equal(rows.length, 6);
  assert.equal(rows[0].invoice, 'INV-1042');
  assert.equal(rows[0].amount, '0.05');
  assert.equal(rows[0].from, 'GBXRXJJMKAPSZBSZAPQD3TL6Y4BGUFQ75WQ5FHWK2ZMKDVPEUVLAYJXT');
});

test('accepts Chinese headers, BOM and tab-separated rows without trusting hidden fields', () => {
  const r = parseClaims(repeat)[0];
  const text = '\uFEFF发票号\t金额\t收款人\t服务描述\t交易哈希\t币种\t付款人\t操作号\n' +
    [r.invoice,r.amount,r.to,'"validate, ranking"',r.hash,r.asset,r.from,r.op].join('\t');
  const rows = parseClaims(normalizeInvoice(text, true));
  assert.equal(rows[0].invoice, r.invoice);
  assert.equal(rows[0].to, r.to);
  assert.equal(rows[0].from, r.from);
});

test('combines independent files, preserving distinct invoices and canonical evidence', () => {
  const result = combineInvoices([repeat, separate]);
  const rows = parseClaims(result);
  assert.equal(rows.length, 12);
  assert.equal(new Set(rows.map(r => r.invoice)).size, 2);
  assert.equal(new Set(rows.map(r => r.hash)).size, 2);
});

test('requires payer and payee from invoice; never fills them from matching payment', () => {
  const broken = real.replace(',merchant,service,transaction,', ',service,transaction,');
  assert.throws(() => normalizeInvoice(broken), /Missing independent fields:.*to/);
  assert.throws(() => normalizeInvoice(repeat.replace('XLM,0.05', 'XLM,0', 1)), /Row 2/);
});

test('rejects usage exports, ambiguous aliases, malformed quoting and hidden characters', () => {
  assert.throws(() => normalizeInvoice(usage), /usage export/i);
  assert.throws(() => normalizeInvoice(real.replace('merchant,','payee,merchant,')), /distinct, unambiguous/);
  assert.throws(() => normalizeInvoice(repeat.replace('XLM,0.05', 'XLM,"unterminated', 1)), /Line 2/);
  assert.throws(() => normalizeInvoice(real + '\u202e'), /hidden characters/i);
});
