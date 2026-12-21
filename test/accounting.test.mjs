import test from 'node:test';
import assert from 'node:assert/strict';
import { canCharge, formatXlm, parseXlm, remainingBudget } from '../src/accounting.mjs';

test('parses XLM at seven decimal places without floating point', () => {
  assert.equal(parseXlm('1.0000001'), 10_000_001n);
  assert.equal(formatXlm(parseXlm('0.10')), '0.1');
});

test('rejects malformed, over-precision, zero, and negative amounts', () => {
  for (const value of ['0', '-1', '1.00000001', '1e-7', '01.0', '']) assert.throws(() => parseXlm(value));
});

test('allows a call exactly at the task budget and blocks one stroop above it', () => {
  const budget = parseXlm('1');
  assert.equal(canCharge({ budget, spent: parseXlm('0.9'), price: parseXlm('0.1') }), true);
  assert.equal(canCharge({ budget, spent: parseXlm('0.9'), price: parseXlm('0.1000001') }), false);
});

test('remaining task budget never becomes negative', () => {
  assert.equal(remainingBudget({ budget: 1n, spent: 2n }), 0n);
});
