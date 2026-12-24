import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { xdr } from '@stellar/stellar-sdk';
import { verifyStellarCharge } from '../payment-proof.mjs';
import { verifyAuditAttestation, verifyMppReceipt } from '../../src/mpp-attestation.mjs';

const evidence = JSON.parse(await readFile(new URL('../evidence/mpp-payment-proof.json', import.meta.url), 'utf8'));
const transaction = {
  status: evidence.status,
  txHash: evidence.transactionHash,
  ledger: evidence.ledger,
  events: { contractEventsXdr: evidence.contractEventsXdr },
};
const expected = {
  transactionHash: evidence.transactionHash,
  payer: evidence.payer,
  recipient: evidence.recipient,
  amountXlm: evidence.amountXlm,
};

test('read-only verifier decodes the saved Testnet XLM SAC transfer', () => {
  assert.deepEqual(verifyStellarCharge(transaction, expected), {
    network: 'Stellar Testnet',
    status: 'SUCCESS',
    ledger: evidence.ledger,
    transactionHash: evidence.transactionHash,
    contract: evidence.contract,
    asset: 'Test XLM',
    payer: evidence.payer,
    recipient: evidence.recipient,
    amountXlm: evidence.amountXlm,
    amountStroops: '100000',
  });
});

test('saved paid response is signed by the independently verified payment recipient', () => {
  const verified = verifyAuditAttestation(evidence.attestation, {
    provider: evidence.recipient,
    requestId: evidence.externalId,
    audit: evidence.audit,
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.provider, evidence.recipient);
  assert.equal(verified.resultSha256, evidence.auditSha256);
});

test('chain verifier accepts the Stellar SDK event tuple returned by Soroban RPC', () => {
  const event = xdr.ContractEvent.fromXDR(evidence.contractEventsXdr[0], 'base64');
  const sdkTransaction = { ...transaction, events: { contractEventsXdr: [[event]] } };
  assert.equal(verifyStellarCharge(sdkTransaction, expected).amountXlm, '0.01');
});

test('chain verifier rejects altered transaction, party, amount and missing evidence', () => {
  assert.throws(() => verifyStellarCharge({ ...transaction, status: 'FAILED' }, expected), /successful transaction/);
  assert.throws(() => verifyStellarCharge({ ...transaction, txHash: '0'.repeat(64) }, expected), /successful transaction/);
  assert.throws(() => verifyStellarCharge(transaction, { ...expected, payer: evidence.recipient }), /payer/);
  assert.throws(() => verifyStellarCharge(transaction, { ...expected, recipient: evidence.payer }), /recipient/);
  assert.throws(() => verifyStellarCharge(transaction, { ...expected, amountXlm: '0.02' }), /amount/);
  assert.throws(() => verifyStellarCharge(transaction, { ...expected, amountXlm: '0.00000001' }), /plain XLM amount/);
  assert.throws(() => verifyStellarCharge(transaction, { ...expected, amountXlm: '9'.repeat(10000) }), /plain XLM amount/);
  assert.throws(() => verifyStellarCharge({ ...transaction, events: { contractEventsXdr: [] } }, expected), /exactly one/);
  assert.throws(() => verifyStellarCharge({ ...transaction, events: { contractEventsXdr: [...evidence.contractEventsXdr, ...evidence.contractEventsXdr] } }, expected), /exactly one/);
});

test('MPP receipt matches the saved Stellar transaction and audit request ID', () => {
  const receipt = evidence.mppReceipt;
  assert.deepEqual(verifyMppReceipt(receipt, {
    transactionHash: evidence.transactionHash,
    externalId: evidence.externalId,
  }), receipt);
  assert.throws(() => verifyMppReceipt({ ...receipt, reference: '0'.repeat(64) }, {
    transactionHash: evidence.transactionHash,
    externalId: evidence.externalId,
  }), /reference/);
  assert.throws(() => verifyMppReceipt({ ...receipt, externalId: 'different' }, {
    transactionHash: evidence.transactionHash,
    externalId: evidence.externalId,
  }), /request ID/);
  assert.throws(() => verifyMppReceipt({ ...receipt, method: 'tempo' }, {
    transactionHash: evidence.transactionHash,
    externalId: evidence.externalId,
  }), /successful Stellar charge/);
});