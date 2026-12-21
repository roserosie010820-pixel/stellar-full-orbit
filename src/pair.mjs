import { Account, Asset, Keypair, Memo, Networks, Operation as op, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { isDeepStrictEqual } from 'node:util';
import { assertPayable, inspectAnalysis } from './meter.mjs';
import { formatXlm, parseXlm } from './accounting.mjs';

const networkPassphrase = Networks.TESTNET;
const bid = '1000'; // maximum stroops per operation, paid by the buyer outside the task cap
export const hex = bytes => Buffer.from(bytes).toString('hex');
const transaction = xdrString => TransactionBuilder.fromXDR(xdrString, networkPassphrase);

// Rebuild both transaction bodies from public inputs. The funding transaction
// authorizes a single exact close hash; the close never refers to the funding hash.
export function buildPair(analysis, parties) {
  const { analysis: { report, fingerprint }, gate } = inspectAnalysis(analysis);
  assertPayable(gate, parties.provider);
  const { buyer, task, provider, sequence } = parties;
  if (new Set([buyer, task, provider]).size !== 3 || !/^\d{1,19}$/.test(sequence)
    || typeof sequence !== 'string') {
    throw new Error('Invalid buyer, task, provider, sequence or deadline.');
  }
  const builder = seq => new TransactionBuilder(new Account(buyer, seq.toString()), {
    fee: bid, networkPassphrase,
  }).addMemo(Memo.hash(Buffer.from(fingerprint, 'hex')));
  const pay = (destination, amount) => op.payment({ source: task, asset: Asset.native(), destination, amount });
  const settle = builder(BigInt(sequence) + 1n);
  for (const call of report.calls) {
    if (call.status === 'done') settle.addOperation(pay(provider, call.price));
  }
  if (report.refund !== '0') settle.addOperation(pay(buyer, report.refund));
  // Release sponsored reserves and return any unsolicited dust, separately from the stated refund.
  const close = settle.addOperation(op.accountMerge({ source: task, destination: buyer })).setTimeout(0).build();
  const open = builder(sequence)
    .addOperation(op.beginSponsoringFutureReserves({ sponsoredId: task }))
    .addOperation(op.createAccount({ destination: task, startingBalance: report.cap }))
    .addOperation(op.setOptions({ source: task, signer: { preAuthTx: close.hash(), weight: 1 } }))
    .addOperation(op.endSponsoringFutureReserves({ source: task }))
    .addOperation(op.setOptions({ source: task, masterWeight: 0, lowThreshold: 1, medThreshold: 1, highThreshold: 1 }))
    .setTimeout(0).build();
  return { open, close };
}

export function signPair(analysis, buyerKey, sequence, providerKey = analysis.meter?.provider ?? Keypair.random()) {
  const taskKey = Keypair.random();
  const provider = typeof providerKey === 'string' ? providerKey : providerKey.publicKey();
  const parties = { buyer: buyerKey.publicKey(), task: taskKey.publicKey(), provider, sequence };
  const { open, close } = buildPair(analysis, parties);
  open.sign(buyerKey, taskKey);
  close.sign(buyerKey); // The task uses preAuthTx, not a general-purpose agent key.
  const encode = tx => ({ hash: hex(tx.hash()), envelope: tx.toXDR() });
  return { network: 'Stellar Testnet', parties, feeBid: bid, open: encode(open), close: encode(close) };
}

export function verifyPair(analysis, plan) {
  if (plan?.network !== 'Stellar Testnet') throw new Error('Only Stellar Testnet plans are supported.');
  if (plan.feeBid !== bid) throw new Error('Unexpected fee bid.');
  const expected = buildPair(analysis, plan.parties);
  const { buyer, task } = plan.parties;
  for (const phase of ['open', 'close']) {
    const { envelope, hash } = plan[phase];
    const tx = transaction(envelope);
    if (tx.toXDR() !== envelope || hex(tx.hash()) !== hash || hash !== hex(expected[phase].hash())) {
      throw new Error(`Unexpected ${phase} operation, memo or transaction hash.`);
    }
    const keys = phase === 'open' ? [buyer, task] : [buyer];
    if (tx.signatures.length !== keys.length || !keys.every((key, index) => {
      const signer = Keypair.fromPublicKey(key), sig = tx.signatures[index];
      return hex(sig.hint.value) === hex(signer.signatureHint()) && signer.verify(tx.hash(), sig.signature.value);
    })) throw new Error(`Invalid ${phase} signatures.`);
  }
  return { maxFee: formatXlm(BigInt(expected.open.fee) + BigInt(expected.close.fee)) };
}

// A signed envelope alone is NOT a receipt. Check successful ledger inclusion,
// operation count, fee and merge result against fresh Horizon records.
export function receipt(plan, phase, record) {
  const planned = plan[phase];
  if (record?.successful !== true || record.hash !== planned.hash || record.envelope_xdr !== planned.envelope
    || record.source_account !== plan.parties.buyer || !Number.isSafeInteger(record.ledger) || record.ledger <= 0) {
    throw new Error(`${phase}: ledger record does not match the signed transaction.`);
  }
  const tx = transaction(record.envelope_xdr);
  const { feeCharged, result } = xdr.TransactionResult.fromXdr(record.result_xdr, 'base64');
  if (result.type !== 'txSuccess' || result.results.length !== tx.operations.length ||
      !result.results.every((op, i) => op.type === 'opInner' && op.tr.type === tx.operations[i].type
        && op.tr.value.type === op.tr.type + 'Success') || feeCharged.toString() !== String(record.fee_charged)
      || feeCharged < 0n || feeCharged > BigInt(tx.fee)) throw new Error(`${phase}: unexpected fee or result.`);
  const out = { ledger: record.ledger, at: record.created_at, fee: formatXlm(feeCharged) };
  if (phase === 'close') {
    const merged = result.results.at(-1).tr.accountMergeResult;
    if (merged?.type !== 'accountMergeSuccess') throw new Error('Task was not merged.');
    out.mergedExtra = formatXlm(merged.sourceAccountBalance);
  }
  return out;
}

export function verifyBundle(bundle) {
  if (!bundle?.analysis || !['orbitpact-bundle/1', 'orbitpact-bundle/2'].includes(bundle.schema)) {
    throw new Error('Expected an OrbitPact v1 or v2 review bundle.');
  }
  if ((bundle.schema === 'orbitpact-bundle/2') !== Object.hasOwn(bundle.analysis, 'meter')) {
    throw new Error('Proof version does not match provider evidence.');
  }
  const { analysis, plan, receipts } = bundle;
  const { gate } = inspectAnalysis(analysis);
  const check = { recomputed: true, signed: false, online: false };
  if (gate) check.gate = gate;
  if (plan) {
    verifyPair(analysis, plan);
    check.signed = true;
  } else if (receipts) throw new Error('Missing settlement plan.');
  if (receipts && (!receipts.open || !receipts.close)) throw new Error('Incomplete receipt pair.');
  return check;
}

export function matchReceipts(receipts, actual) {
  if (receipts && !isDeepStrictEqual(receipts, actual)) throw new Error('Saved receipts differ from Horizon.');
  if (actual.close.ledger < actual.open.ledger) throw new Error('Invalid ledger order.');
  const paid = parseXlm(actual.balances.providerEnd) - parseXlm(actual.balances.providerStart);
  const buyerDelta = parseXlm(actual.balances.buyerStart) - parseXlm(actual.balances.buyerEnd);
  if (paid <= 0n || buyerDelta - parseXlm(actual.open.fee) - parseXlm(actual.close.fee) !== paid
      || actual.balances.buyerSponsoringStart !== actual.balances.buyerSponsoringEnd) {
    throw new Error('Account balances do not prove the recorded provider payout and fees.');
  }
}







