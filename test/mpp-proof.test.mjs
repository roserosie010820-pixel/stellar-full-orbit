import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditBatch } from '../src/batch.mjs';
import { demoBatch } from '../src/demo.mjs';
import { checkHorizonRecord, checkRpcRecord, replayMppProof, verifyMppArchive } from '../src/mpp-proof.mjs';

const archive = JSON.parse(await readFile(new URL('../mpp-agent/evidence/mpp-payment-proof.json', import.meta.url), 'utf8'));
const sample = await demoBatch('offset');
const report = auditBatch(sample);
const replay = (patch = {}) => verifyMppArchive({ ...archive, ...patch }, report);
const flipLastByte = encoded => {
  const bytes = Buffer.from(encoded, 'base64');
  bytes[bytes.length - 1] ^= 1;
  return bytes.toString('base64');
};

test('offline MPP replay verifies both signatures and recomputes the actual Same total case, not an approval', async () => {
  const result = await replayMppProof();
  assert.deepEqual(result, replay());
  assert.equal(result.authorization, false);
  assert.equal(result.online, false);
  assert.equal(result.reviewId, report.reviewId);
  assert.equal(result.resultSha256, '154370dfe877b7c35b0ec3d694178cce9db78f1ddbc14f836ef8fef7dbb17ed1');
  assert.deepEqual(result.summary, { matches: false, billedXlm: '0.3', signedXlm: '0.3', excessXlm: '0.15',
    shortfallXlm: '0.15', overlappingOperations: 2, exceptions: 3 });
});

test('MPP archive rejects a changed payer signature even though signatures are outside the transaction hash', () => {
  assert.throws(() => replay({ envelopeXdr: flipLastByte(archive.envelopeXdr) }), /payer signature/);
  assert.throws(() => replay({ recipient: archive.payer }), /signed call/);
  assert.throws(() => replay({ payer: archive.recipient }), /recorded payer/);
});

test('MPP replay rejects mismatched or ambiguous event evidence and wrong reference fields', () => {
  assert.throws(() => replay({ contractEventsXdr: archive.contractEventsXdr.map(flipLastByte) }), /event differs/);
  assert.throws(() => replay({ contractEventsXdr: [] }), /one archived/);
  assert.throws(() => replay({ contractEventsXdr: [...archive.contractEventsXdr, ...archive.contractEventsXdr] }), /one archived/);
  for (const patch of [
    { transactionHash: '0'.repeat(64) }, { ledger: 6402008 }, { status: 'FAILED' }, { synthetic: false },
    { network: 'Mainnet' }, { externalId: 'other' }, { asset: 'other' }, { contract: archive.payer },
    { amountStroops: '100001' }, { amountXlm: '0.0100001' },
  ]) assert.throws(() => replay(patch), /charge/);
});

test('a matching receipt does not substitute for the payee signature, digest or actual review', () => {
  assert.throws(() => replay({ attestation: { ...archive.attestation, signature: '0'.repeat(128) } }), /signature is invalid/);
  assert.throws(() => replay({ mppReceipt: { ...archive.mppReceipt, reference: '0'.repeat(64) } }), /reference/);
  assert.throws(() => replay({ mppReceipt: { ...archive.mppReceipt, externalId: 'other' } }), /request ID/);
  assert.throws(() => replay({ audit: { ...archive.audit, authorization: true } }), /signed audit digest/);
  assert.throws(() => replay({ auditSha256: '0'.repeat(64) }), /archived audit digest/);
  const excluded = auditBatch({ ...sample, excluded: [report.files[0].id] });
  assert.throws(() => verifyMppArchive(archive, excluded), /recorded case/);
  const duplicate = auditBatch({ ...sample, invoices: [sample.invoices[0], sample.invoices[0]] });
  assert.deepEqual(duplicate.summary, report.summary);
  assert.notEqual(duplicate.reviewId, report.reviewId);
  assert.throws(() => verifyMppArchive(archive, duplicate), /recorded case/);
  assert.throws(() => verifyMppArchive(archive, { ...report, summary: { ...report.summary, excess: '0' } }), /signed result/);
});

test('read-only RPC confirmation requires the exact successful envelope and nested event, not just a hash', () => {
  const rpc = { txHash: archive.transactionHash, status: 'SUCCESS', ledger: archive.ledger, feeBump: false,
    envelopeXdr: archive.envelopeXdr, resultXdr: archive.resultXdr, events: { contractEventsXdr: [archive.contractEventsXdr] } };
  assert.doesNotThrow(() => checkRpcRecord(rpc, archive));
  for (const patch of [{ status: 'NOT_FOUND' }, { txHash: '' }, { feeBump: true }, { ledger: 1 },
    { resultXdr: '' }, { envelopeXdr: flipLastByte(rpc.envelopeXdr) }, { events: { contractEventsXdr: [] } }]) {
    assert.throws(() => checkRpcRecord({ ...rpc, ...patch }, archive), /No live confirmation/);
  }
});

test('Horizon can confirm the archived event through the operation result without an RPC event endpoint', () => {
  const tx = { hash: archive.transactionHash, successful: true, ledger: archive.ledger, source_account: archive.payer,
    operation_count: 1, fee_charged: archive.networkFeeStroops, envelope_xdr: archive.envelopeXdr, result_xdr: archive.resultXdr };
  assert.doesNotThrow(() => checkHorizonRecord(tx, archive));
  for (const patch of [{ successful: false }, { fee_charged: '0' }, { operation_count: 2 },
    { source_account: archive.recipient }, { result_xdr: '' }, { envelope_xdr: '' }]) {
    assert.throws(() => checkHorizonRecord({ ...tx, ...patch }, archive), /No live confirmation/);
  }
  // Last four bytes are the result extension. Change the preceding operation digest only.
  const bytes = Buffer.from(archive.resultXdr, 'base64');
  bytes[bytes.length - 5] ^= 1;
  assert.throws(() => replay({ resultXdr: bytes.toString('base64') }), /operation result/);
  assert.throws(() => replay({ networkFeeStroops: '100000' }), /network fee/);
});

test('an unsupported confirmation mode cannot silently pass as offline', async () => {
  await assert.rejects(replayMppProof({ source: 'other' }), /Unknown Testnet read mode/);
});
