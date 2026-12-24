import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { createAuditAttestation, verifyAuditAttestation } from '../../src/mpp-attestation.mjs';
import { sampleAudit } from '../audit.mjs';

test('payee account signs a canonical audit result bound to the MPP request ID', async () => {
  const providerKeypair = Keypair.random();
  const requestId = randomUUID();
  const audit = await sampleAudit();
  const attestation = createAuditAttestation({ providerKeypair, requestId, audit });
  assert.equal(attestation.provider, providerKeypair.publicKey());
  assert.equal(attestation.requestId, requestId);
  assert.equal(attestation.resultSha256.length, 64);
  assert.equal(verifyAuditAttestation(attestation, {
    provider: providerKeypair.publicKey(),
    requestId,
    audit,
  }).verified, true);
});

test('attestation verification rejects another account, request, audit and signature', async () => {
  const providerKeypair = Keypair.random();
  const requestId = randomUUID();
  const audit = await sampleAudit();
  const attestation = createAuditAttestation({ providerKeypair, requestId, audit });
  const other = Keypair.random();
  assert.throws(() => verifyAuditAttestation(attestation, {
    provider: other.publicKey(), requestId, audit,
  }), /payment recipient/);
  assert.throws(() => verifyAuditAttestation(attestation, {
    provider: providerKeypair.publicKey(), requestId: randomUUID(), audit,
  }), /request ID/);
  assert.throws(() => verifyAuditAttestation(attestation, {
    provider: providerKeypair.publicKey(), requestId, audit: { ...audit, authorization: true },
  }), /digest/);
  assert.throws(() => verifyAuditAttestation({ ...attestation, signature: '0'.repeat(128) }, {
    provider: providerKeypair.publicKey(), requestId, audit,
  }), /signature is invalid/);
});

test('canonical result hashing is stable when JSON object keys are reordered', async () => {
  const providerKeypair = Keypair.random();
  const requestId = randomUUID();
  const audit = await sampleAudit();
  const reordered = Object.fromEntries(Object.entries(audit).reverse());
  const attestation = createAuditAttestation({ providerKeypair, requestId, audit });
  assert.equal(verifyAuditAttestation(attestation, {
    provider: providerKeypair.publicKey(), requestId, audit: reordered,
  }).verified, true);
});