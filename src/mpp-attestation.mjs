import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';

const ACCOUNT = /^G[A-Z2-7]{55}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH = /^[a-f0-9]{64}$/;
const SCHEMA = 'orbitpact-mpp-audit-attestation/1';
const NETWORK = 'Stellar Testnet';
export const TESTNET_CHARGE_XLM = '0.01';
export const isRequestId = value => typeof value === 'string' && UUID.test(value);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  }
  requireValue(value === null || Number.isFinite(value) || ['string', 'boolean'].includes(typeof value),
    'Audit result must contain only JSON values.');
  return value;
}

export function auditResultSha256(audit) {
  const json = JSON.stringify(canonicalValue(audit));
  return createHash('sha256').update(json, 'utf8').digest('hex');
}

function statement({ provider, requestId, resultSha256 }) {
  return Buffer.from([
    SCHEMA,
    NETWORK,
    provider,
    requestId,
    resultSha256,
  ].join('\n'), 'utf8');
}

export function createAuditAttestation({ providerKeypair, requestId, audit }) {
  requireValue(providerKeypair && typeof providerKeypair.publicKey === 'function' &&
    typeof providerKeypair.sign === 'function', 'A Stellar provider signing key is required.');
  const provider = providerKeypair.publicKey();
  requireValue(ACCOUNT.test(provider), 'Expected a classic Stellar provider account.');
  requireValue(isRequestId(requestId), 'Expected the UUID used for this audit request.');
  const resultSha256 = auditResultSha256(audit);
  const signature = Buffer.from(providerKeypair.sign(statement({ provider, requestId, resultSha256 }))).toString('hex');
  return {
    schema: SCHEMA,
    network: NETWORK,
    provider,
    requestId,
    resultSha256,
    signature,
  };
}

export function verifyAuditAttestation(attestation, { provider, requestId, audit } = {}) {
  requireValue(attestation && typeof attestation === 'object', 'A provider audit attestation is required.');
  requireValue(ACCOUNT.test(provider ?? '') && attestation.provider === provider,
    'The attestation provider does not match the verified payment recipient.');
  requireValue(isRequestId(requestId) && attestation.requestId === requestId,
    'The attestation is not bound to this MPP request ID.');
  requireValue(attestation.schema === SCHEMA && attestation.network === NETWORK,
    'Unsupported audit attestation schema or network.');
  const resultSha256 = auditResultSha256(audit);
  requireValue(HASH.test(attestation.resultSha256 ?? '') && attestation.resultSha256 === resultSha256,
    'The signed audit digest does not match the returned audit result.');
  requireValue(typeof attestation.signature === 'string' && /^[a-f0-9]{128}$/.test(attestation.signature),
    'The Ed25519 audit signature is malformed.');
  let valid = false;
  try {
    valid = Keypair.fromPublicKey(provider).verify(
      statement({ provider, requestId, resultSha256 }),
      Buffer.from(attestation.signature, 'hex'),
    );
  } catch {
    valid = false;
  }
  requireValue(valid, 'The audit result signature is invalid for the payment recipient.');
  return {
    schema: attestation.schema,
    network: attestation.network,
    provider,
    requestId,
    resultSha256,
    signature: attestation.signature,
    verified: true,
  };
}

// Receipt consistency only. The MPP response header is not a signature.
export function verifyMppReceipt(receipt, expected) {
  requireValue(expected && HASH.test(expected.transactionHash ?? ''), 'Expected one lowercase 64-character transaction hash.');
  requireValue(isRequestId(expected.externalId), 'Expected the UUID used for this audit request.');
  requireValue(receipt?.method === 'stellar' && receipt.status === 'success',
    'The MPP receipt is not a successful Stellar charge.');
  requireValue(receipt.reference === expected.transactionHash,
    'The MPP receipt reference does not match the transaction hash.');
  requireValue(receipt.externalId === expected.externalId,
    'The MPP receipt is not bound to this audit request ID.');
  requireValue(typeof receipt.timestamp === 'string' && Number.isFinite(Date.parse(receipt.timestamp)),
    'The MPP receipt timestamp is invalid.');
  return {
    method: receipt.method,
    status: receipt.status,
    reference: receipt.reference,
    externalId: receipt.externalId,
    timestamp: receipt.timestamp,
  };
}