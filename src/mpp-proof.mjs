// Narrow replay of one previously recorded Testnet charge. The archive is not
// a ledger inclusion proof. No payment client, secret or optional SDK is loaded.
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { Address, Asset, Keypair, Networks, StrKey, TransactionBuilder, hash, scValToNative, xdr } from '@stellar/stellar-sdk';
import { parseXlm } from './accounting.mjs';
import { demoBatch } from './demo.mjs';
import { auditBatch } from './batch.mjs';
import { TESTNET_CHARGE_XLM, verifyAuditAttestation, verifyMppReceipt } from './mpp-attestation.mjs';
import { auditResult } from '../mpp-agent/audit.mjs';

// Local reference values, not extra signed fields. Never accept a replacement
// charge or a different review just because its totals happen to match.
const HASH = '1e6c19bbf0579c60d28fb2b13252d5eb7d6e90fb4975ea49efe02dfd2c7029f2';
const REQUEST = 'f76c9035-3e60-42b5-9b8a-27cbf5b1f4c3';
const REVIEW = '66ad12af9beb3b22a81560bfb4896362d17128caaf59394d5df05ddf02b899ac';
const LEDGER = 6402007;
const SAC = Asset.native().contractId(Networks.TESTNET);
const STROOPS = parseXlm(TESTNET_CHARGE_XLM);
const fixture = new URL('../mpp-agent/evidence/mpp-payment-proof.json', import.meta.url);

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function checkEnvelope({ envelopeXdr, payer, recipient }) {
  const tx = TransactionBuilder.fromXDR(envelopeXdr, Networks.TESTNET);
  check(tx.toXDR() === envelopeXdr && Buffer.from(tx.hash()).toString('hex') === HASH,
    'The envelope does not reproduce the Testnet transaction hash.');
  check(tx.source === payer && tx.signatures.length === 1, 'Expected one signature from the recorded payer.');
  const key = Keypair.fromPublicKey(payer);
  const [sig] = tx.signatures;
  check(Buffer.from(sig.hint.value).equals(key.signatureHint()) && key.verify(tx.hash(), sig.signature.value),
    'The payer signature on the transfer is invalid.');

  const [op] = tx.operations;
  check(tx.operations.length === 1 && op.type === 'invokeHostFunction' && !op.source &&
    op.func.type === 'hostFunctionTypeInvokeContract', 'Expected one direct contract invocation.');
  const call = op.func.invokeContract;
  check(Address.fromScAddress(call.contractAddress).toString() === SAC && call.functionName.toString() === 'transfer' &&
    call.args.length === 3 && call.args[0].type === 'scvAddress' && call.args[1].type === 'scvAddress' &&
    call.args[2].type === 'scvI128' && isDeepStrictEqual(call.args.map(v => scValToNative(v)), [payer, recipient, STROOPS]),
    'The signed call does not match the XLM charge, payer and recipient.');
  const [auth] = op.auth;
  check(op.auth.length === 1 && auth.credentials.type === 'sorobanCredentialsSourceAccount' &&
    auth.rootInvocation.subInvocations.length === 0 &&
    auth.rootInvocation.function.contractFn?.toXDR('base64') === call.toXDR('base64'),
    'Expected source-account authorization for this transfer alone.');
}

function checkEvent({ contractEventsXdr, resultXdr, networkFeeStroops, payer, recipient }) {
  check(Array.isArray(contractEventsXdr) && contractEventsXdr.length === 1 && typeof contractEventsXdr[0] === 'string',
    'Expected one archived contract event.');
  const [encoded] = contractEventsXdr;
  const event = xdr.ContractEvent.fromXDR(encoded, 'base64');
  check(event.toXDR('base64') === encoded && event.type.name === 'contract' && event.body.type === 'v0' &&
    event.contractId && StrKey.encodeContract(event.contractId.value) === SAC, 'Expected the native Testnet asset contract.');
  const { topics, data } = event.body.v0;
  check(isDeepStrictEqual(topics.map(v => v.type), ['scvSymbol', 'scvAddress', 'scvAddress', 'scvString']) &&
    isDeepStrictEqual(topics.map(v => scValToNative(v)), ['transfer', payer, recipient, 'native']) &&
    data.type === 'scvI128' && scValToNative(data) === STROOPS, 'The archived event differs from the signed transfer.');

  // This SAC transfer returned void. Stellar's operation result covers its
  // contract events, not the fee events, MPP receipt or off-chain audit.
  const result = xdr.TransactionResult.fromXDR(resultXdr, 'base64');
  const ops = result.result.results;
  check(result.toXDR('base64') === resultXdr && result.result.type === 'txSuccess' && ops.length === 1 &&
    result.feeCharged.toString() === networkFeeStroops && networkFeeStroops === '6942',
    'Unexpected transaction result or network fee.');
  const invocation = ops[0].tr?.invokeHostFunctionResult;
  const output = new xdr.InvokeHostFunctionSuccessPreImage({ returnValue: xdr.ScVal.scvVoid(), events: [event] });
  check(invocation?.type === 'invokeHostFunctionSuccess' && Buffer.from(hash(output.toXDR())).equals(invocation.success.value),
    'The operation result does not match the transfer event.');
}

export function verifyMppArchive(proof, report) {
  check(proof?.schema === 'orbitpact-mpp-paid-audit-proof/2' && proof.synthetic === true &&
    proof.network === 'Stellar Testnet' && proof.transactionHash === HASH && proof.ledger === LEDGER &&
    proof.status === 'SUCCESS' && proof.externalId === REQUEST, 'Not the recorded Testnet charge and request.');
  check(proof.contract === SAC && proof.asset === 'Test XLM' && proof.amountXlm === TESTNET_CHARGE_XLM &&
    proof.amountStroops === STROOPS.toString(), 'Unexpected audit charge or asset.');
  checkEnvelope(proof);
  checkEvent(proof);
  verifyMppReceipt(proof.mppReceipt, { transactionHash: HASH, externalId: REQUEST });
  const signed = verifyAuditAttestation(proof.attestation, {
    provider: proof.recipient, requestId: REQUEST, audit: proof.audit,
  });
  check(proof.auditSha256 === signed.resultSha256, 'The archived audit digest differs from the signed digest.');
  check(report.reviewId === REVIEW && !report.excluded.length && isDeepStrictEqual(auditResult(report), proof.audit),
    'The bundled invoice review does not reproduce the recorded case and signed result.');
  return {
    network: proof.network, synthetic: true, online: false, authorization: false,
    transactionHash: HASH, ledger: LEDGER, amountXlm: TESTNET_CHARGE_XLM,
    payer: proof.payer, recipient: proof.recipient, requestId: REQUEST, networkFeeStroops: proof.networkFeeStroops,
    resultSha256: signed.resultSha256, reviewId: REVIEW, summary: proof.audit.summary,
  };
}

export function checkRpcRecord(record, proof) {
  check(record?.txHash === HASH && record.status === 'SUCCESS' && record.ledger === LEDGER && record.feeBump === false &&
    record.envelopeXdr === proof.envelopeXdr && record.resultXdr === proof.resultXdr &&
    isDeepStrictEqual(record.events?.contractEventsXdr, [proof.contractEventsXdr]),
    'Testnet RPC did not return the matching successful transaction, envelope and event. No live confirmation.');
}

export function checkHorizonRecord(record, proof) {
  check(record?.hash === HASH && record.successful === true && record.ledger === LEDGER && record.operation_count === 1 &&
    record.source_account === proof.payer && record.fee_charged === proof.networkFeeStroops &&
    record.envelope_xdr === proof.envelopeXdr && record.result_xdr === proof.resultXdr,
    'Horizon did not return the matching transaction envelope and result. No live confirmation.');
}

export async function replayMppProof({ source = 'offline' } = {}) {
  const proof = JSON.parse(await readFile(fixture, 'utf8'));
  const replay = verifyMppArchive(proof, auditBatch(await demoBatch('offset')));
  if (source === 'offline') return replay;
  if (source === 'horizon') {
    const response = await fetch(`https://horizon-testnet.stellar.org/transactions/${HASH}`, {
      redirect: 'error', signal: AbortSignal.timeout(22000), headers: { 'cache-control': 'no-cache' },
    });
    check(response.ok, `Horizon returned HTTP ${response.status}.`);
    checkHorizonRecord(await response.json(), proof);
    return { ...replay, online: true };
  }
  check(source === 'rpc', 'Unknown Testnet read mode.');
  // Both live modes use a fixed endpoint and hash. No invoices, keys or audit data are sent.
  const response = await fetch('https://soroban-testnet.stellar.org', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(22000),
    headers: { 'content-type': 'application/json', 'cache-control': 'no-cache' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: { hash: HASH } }),
  });
  check(response.ok, `Testnet RPC returned HTTP ${response.status}.`);
  const data = await response.json();
  check(data.id === 1 && data.jsonrpc === '2.0' && !data.error, 'Unexpected Testnet RPC response.');
  checkRpcRecord(data.result, proof);
  return { ...replay, online: true };
}
