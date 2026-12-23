import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { sampleAudit } from '../audit.mjs';
import { createMppAuditServer, TESTNET_CHARGE_XLM } from '../server.mjs';

test('paid response is a synthetic deterministic OrbitPact batch audit', async () => {
  const result = await sampleAudit();
  assert.equal(result.schema, 'orbitpact-mpp-audit/1');
  assert.equal(result.synthetic, true);
  assert.equal(result.authorization, false);
  assert.equal(result.network, 'Stellar Testnet');
  assert.equal(result.summary.billedXlm, '0.3');
  assert.equal(result.summary.excessXlm, '0.15');
  assert.equal(result.summary.shortfallXlm, '0.15');
  assert.equal(result.summary.signedXlm, '0.3');
  assert.equal(result.summary.matches, false);
  assert.ok(result.summary.overlappingOperations > 0);
});

test('unauthenticated request receives MPP 402 without invoice results', async t => {
  assert.equal(TESTNET_CHARGE_XLM, '0.01');
  const server = createMppAuditServer({
    recipient: Keypair.random().publicKey(),
    secretKey: randomBytes(32).toString('base64url'),
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/audit/7fc93a2e-d207-48dd-8e04-5060b5f1fc25`);
  assert.equal(response.status, 402);
  const body = await response.text();
  assert.doesNotMatch(body, /billedXlm|overlappingOperations|checks-again/i);
});

test('unknown paths are not charged or served', async t => {
  const server = createMppAuditServer({
    recipient: Keypair.random().publicKey(),
    secretKey: randomBytes(32).toString('base64url'),
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/other`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});