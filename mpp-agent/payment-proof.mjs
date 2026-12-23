import { Address, StrKey, xdr } from '@stellar/stellar-sdk';
import { XLM_SAC_TESTNET } from '@stellar/mpp';

const HASH = /^[a-f0-9]{64}$/;
const ACCOUNT = /^G[A-Z2-7]{55}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STROOPS_PER_XLM = 10_000_000n;
const MAX_I128 = (1n << 127n) - 1n;

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function parseXlm(value) {
  requireValue(typeof value === 'string' && value.length <= 40 && /^(0|[1-9]\d*)(?:\.\d{1,7})?$/.test(value),
    'Expected a plain XLM amount with at most seven decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const stroops = BigInt(whole) * STROOPS_PER_XLM + BigInt(fraction.padEnd(7, '0') || '0');
  requireValue(stroops > 0n && stroops <= MAX_I128, 'Expected a positive Stellar XLM amount.');
  return stroops;
}

function formatXlm(stroops) {
  const whole = stroops / STROOPS_PER_XLM;
  const fraction = (stroops % STROOPS_PER_XLM).toString().padStart(7, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function readTransferEvent(encoded) {
  let event;
  if (typeof encoded === 'string') {
    event = xdr.ContractEvent.fromXDR(encoded, 'base64');
  } else if (Array.isArray(encoded) && encoded.length === 1 &&
      encoded[0] && typeof encoded[0].contractId === 'function' && typeof encoded[0].body === 'function') {
    event = encoded[0];
  } else if (Array.isArray(encoded) && encoded.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
    event = xdr.ContractEvent.fromXDR(Buffer.from(encoded).toString('base64'), 'base64');
  } else if (encoded instanceof Uint8Array) {
    event = xdr.ContractEvent.fromXDR(Buffer.from(encoded).toString('base64'), 'base64');
  } else if (encoded && typeof encoded.contractId === 'function' && typeof encoded.body === 'function') {
    event = encoded;
  } else {
    throw new Error('Soroban RPC returned an unsupported contract event encoding.');
  }
  if (event.type().name !== 'contract' || StrKey.encodeContract(event.contractId()) !== XLM_SAC_TESTNET) {
    return null;
  }
  requireValue(event.body().switch() === 0, 'Unsupported XLM SAC event version.');
  const body = event.body().v0();
  const topics = body.topics();
  if (topics[0]?.switch().name !== 'scvSymbol' || topics[0].sym().toString() !== 'transfer') return null;
  requireValue(topics.length === 4, 'The XLM SAC transfer event has an unexpected topic layout.');
  requireValue(topics[3].switch().name === 'scvString' && topics[3].str().toString() === 'native',
    'The XLM SAC transfer event is not tagged as native XLM.');
  requireValue(body.data().switch().name === 'scvI128', 'The XLM SAC transfer amount is not an i128.');
  const amount = body.data().i128();
  const amountStroops = (BigInt(amount.hi().toString()) << 64n) + BigInt(amount.lo().toString());
  return {
    from: Address.fromScVal(topics[1]).toString(),
    to: Address.fromScVal(topics[2]).toString(),
    amountStroops,
  };
}

export function verifyStellarCharge(transaction, expected) {
  requireValue(expected && HASH.test(expected.transactionHash ?? ''), 'Expected one lowercase 64-character transaction hash.');
  requireValue(ACCOUNT.test(expected.payer ?? '') && ACCOUNT.test(expected.recipient ?? ''),
    'Expected classic Stellar payer and recipient public keys.');
  const expectedStroops = parseXlm(expected.amountXlm);
  requireValue(transaction?.status === 'SUCCESS' && transaction.txHash === expected.transactionHash,
    'Soroban RPC did not return this successful transaction.');
  requireValue(Number.isSafeInteger(transaction.ledger) && transaction.ledger > 0,
    'Soroban RPC returned an invalid ledger number.');
  const encodedEvents = transaction.events?.contractEventsXdr;
  requireValue(Array.isArray(encodedEvents), 'Soroban RPC response has no contract events.');
  const transfers = encodedEvents.map(readTransferEvent).filter(Boolean);
  requireValue(transfers.length === 1, `Expected exactly one XLM SAC transfer event; found ${transfers.length}.`);
  const [transfer] = transfers;
  requireValue(transfer.from === expected.payer, 'The on-chain payer does not match the MPP payer.');
  requireValue(transfer.to === expected.recipient, 'The on-chain recipient does not match the MPP recipient.');
  requireValue(transfer.amountStroops === expectedStroops,
    `The on-chain XLM amount ${formatXlm(transfer.amountStroops)} does not match the MPP charge.`);
  return {
    network: 'Stellar Testnet',
    status: transaction.status,
    ledger: transaction.ledger,
    transactionHash: transaction.txHash,
    contract: XLM_SAC_TESTNET,
    asset: 'Test XLM',
    payer: transfer.from,
    recipient: transfer.to,
    amountXlm: formatXlm(transfer.amountStroops),
    amountStroops: transfer.amountStroops.toString(),
  };
}

export function verifyMppReceipt(receipt, expected) {
  requireValue(expected && HASH.test(expected.transactionHash ?? ''), 'Expected one lowercase 64-character transaction hash.');
  requireValue(UUID.test(expected.externalId ?? ''), 'Expected the UUID used for this audit request.');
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