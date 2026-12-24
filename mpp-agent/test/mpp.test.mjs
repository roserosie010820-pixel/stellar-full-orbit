import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { sampleAudit } from '../audit.mjs';
import { Challenge } from 'mppx';
import { Mppx } from 'mppx/client';
import { stellar } from '@stellar/mpp/charge/client';
import { createMppAuditServer } from '../server.mjs';
import { TESTNET_CHARGE_XLM } from '../../src/mpp-attestation.mjs';
import { pinCharge } from '../pin-charge.mjs';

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

test('local 402 discloses no results; only the pinned challenge can request one credential', async t => {
  assert.equal(TESTNET_CHARGE_XLM, '0.01');
  const recipient = Keypair.random();
  const server = createMppAuditServer({
    recipient: recipient.publicKey(),
    providerKeypair: recipient,
    secretKey: randomBytes(32).toString('base64url'),
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/audit/7fc93a2e-d207-48dd-8e04-5060b5f1fc25`);
  assert.equal(response.status, 402);
  const challenge = Challenge.fromResponse(response);
  const externalId = '7fc93a2e-d207-48dd-8e04-5060b5f1fc25';
  const authorize = pinCharge({ recipient: recipient.publicKey(), externalId });
  let calls = 0;
  const helpers = { createCredential() { calls++; return 'offline-test'; } };
  const { request } = challenge;
  for (const change of [
    { recipient: Keypair.random().publicKey() }, { amount: '100001' }, { currency: 'another asset' },
    { externalId: '65f3a30b-c0ff-4380-9264-160d449c731d' },
    { methodDetails: { ...request.methodDetails, network: 'stellar:pubnet' } },
    { methodDetails: { ...request.methodDetails, credentialTypes: ['transaction'] } },
  ]) {
    await assert.rejects(authorize({ ...challenge, request: { ...request, ...change } }, helpers), /before signing/);
  }
  assert.equal(calls, 0);
  assert.equal(await authorize(challenge, helpers), 'offline-test');
  await assert.rejects(authorize(challenge, helpers), /before signing/);
  assert.equal(calls, 1);
  const body = await response.text();
  assert.doesNotMatch(body, /billedXlm|overlappingOperations|checks-again/i);

  // Exercise the actual mppx hook with an inert method: never create a payment.
  const method = stellar.charge({ keypair: Keypair.random(), mode: 'push' });
  let reached = 0;
  const client = Mppx.create({
    methods: [{ ...method, async createCredential() { reached++; throw new Error('Stopped before credentials'); } }],
    polyfill: false,
    onChallenge: pinCharge({ recipient: recipient.publicKey(), externalId }),
  });
  const url = `http://127.0.0.1:${address.port}/audit/`;
  await assert.rejects(client.fetch(url + '65f3a30b-c0ff-4380-9264-160d449c731d'), /before signing/);
  assert.equal(reached, 0);
  await assert.rejects(client.fetch(url + externalId), /Stopped before credentials/);
  assert.equal(reached, 1);
});

test('unknown paths are not charged or served', async t => {
  const recipient = Keypair.random();
  const server = createMppAuditServer({
    recipient: recipient.publicKey(),
    providerKeypair: recipient,
    secretKey: randomBytes(32).toString('base64url'),
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/other`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});

test('MPP server requires the signing key for its charge recipient', () => {
  const recipient = Keypair.random();
  for (const invalid of [Keypair.random(), Keypair.fromPublicKey(recipient.publicKey())]) {
    assert.throws(() => createMppAuditServer({
      recipient: recipient.publicKey(),
      providerKeypair: invalid,
      secretKey: randomBytes(32).toString('base64url'),
    }), /same account/);
  }
});