import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAgentReview } from '../src/inspect.mjs';

test('agent payment summary keeps triage fields while removing local payment rows and parties', () => {
  const report = {
    schema: 'orbitpact-payment-review/1', network: 'Stellar Testnet', online: true, envelopeVerified: true,
    authorization: false, serviceVerified: false,
    references: [{hash: 'a'.repeat(64), ledger: 123, skipped: [{op: 2, type: 'manage_data'}]}],
    summary: {exceptions: 1, matched: 0, reused: 1, unreferenced: 0, skipped: 1, internalSecret: 'must-not-leak'},
    rows: [{row: 2, invoice: 'INV-1', hash: 'a'.repeat(64), op: 1, from: 'G'.repeat(56), to: 'G'.repeat(56), asset: 'XLM', amount: '0.10', resolved: 1, issues: ['reused']}],
    payments: [{hash: 'a'.repeat(64), op: 1, id: '999', from: 'G'.repeat(56), to: 'G'.repeat(56), asset: 'XLM', amount: '0.10', rows: [2]}],
    coverage: {uncovered: [{hash: 'a'.repeat(64), op: 3, id: '1000', asset: 'XLM', amount: '0.20'}], totals: [{asset: 'XLM', claimed: '0.10', paid: '0.30'}]},
  };
  const result = summarizeAgentReview(report);
  assert.deepEqual(result, {
    schema: 'orbitpact-payment-review/1', network: 'Stellar Testnet', online: true, envelopeVerified: true,
    authorization: false, serviceVerified: false, redacted: true, source: 'operator-pinned-local-csv', hostMayForward: true,
    hash: 'a'.repeat(64), ledger: 123,
    summary: {exceptions: 1, matched: 0, reused: 1, unreferenced: 0, skipped: 1},
    findings: [{row: 2, invoice: 'INV-1', operation: 1, resolvedOperation: 1, asset: 'XLM', claimed: '0.10', paid: '0.10', issues: ['reused']}],
    coverage: {uncovered: [{hash: 'a'.repeat(64), op: 3, id: '1000', asset: 'XLM', amount: '0.20'}], totals: [{asset: 'XLM', claimed: '0.10', paid: '0.30'}]},
  });
  for (const key of ['rows', 'payments', 'from', 'to', 'envelope', 'csv', 'expectedRecipient']) {
    assert.equal(Object.hasOwn(result, key), false);
    assert.equal(JSON.stringify(result).includes(`"${key}"`), false);
  }
});

test('agent payment summary handles no coverage without exposing full report', () => {
  const result = summarizeAgentReview({
    schema: 'orbitpact-payment-review/1', network: 'Stellar Testnet', online: true, envelopeVerified: true,
    authorization: false, serviceVerified: false, references: [{hash: 'b'.repeat(64), ledger: 5, skipped: []}],
    summary: {exceptions: 0, matched: 1, reused: 0, unreferenced: 0, skipped: 0}, rows: [], payments: [], coverage: null,
  });
  assert.equal(result.coverage, null);
  assert.deepEqual(result.findings, []);
  assert.equal(result.redacted, true);
  assert.equal(JSON.stringify(result).includes('internalSecret'), false);
});
