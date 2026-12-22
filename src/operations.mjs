import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { formatXlm, parseXlm } from './accounting.mjs';
import { verifyBundle } from './pair.mjs';
import { testnet, readHistory } from './stellar.mjs';

// The operation ordinal belongs to the signed transaction. The much longer
// operation ID is a Horizon index, not a signed field. Keep it as a string.
export function mapOperations(bundle, records) {
  if (!verifyBundle(bundle).signed) throw new Error('A signed pair is required.');
  const {plan, analysis:{report}} = bundle;
  const {buyer, task, provider} = plan.parties;
  const tx = TransactionBuilder.fromXDR(plan.close.envelope, Networks.TESTNET);
  if (!Array.isArray(records) || records.length !== tx.operations.length) throw new Error('Incomplete operation list.');
  let previous = 0n;
  return tx.operations.map((op,i) => {
    const rec = records[i];
    const fail = () => { throw new Error(`Operation ${i+1} differs from the signed close or is out of order.`); };
    if (!rec || rec.transaction_successful !== true || rec.transaction_hash !== plan.close.hash ||
        rec.source_account !== task || typeof rec.id !== 'string' || !/^[1-9]\d{0,19}$/.test(rec.id) ||
        rec.paging_token !== rec.id || BigInt(rec.id) <= previous) fail();
    previous = BigInt(rec.id);
    const entry = {operation:i+1, id:rec.id};
    if (op.type === 'accountMerge') {
      if (rec.type !== 'account_merge' || rec.account !== task || rec.into !== buyer) fail();
      return {...entry, tool:'merge'};
    }
    if (op.type !== 'payment' || rec.type !== 'payment' || rec.asset_type !== 'native' ||
        rec.from !== task || rec.to !== op.destination || typeof rec.amount !== 'string' ||
        parseXlm(rec.amount) !== parseXlm(op.amount)) fail();
    return {...entry, tool:op.destination === provider ? report.calls[i].tool : 'refund', amount:formatXlm(parseXlm(op.amount))};
  });
}

// No read until local verification has passed. This never updates the offline
// batch export, which must be reproducible without live network responses.
export async function traceOperations(bundle, net = testnet) {
  const {receipts,online,history,balanceStatus} = await readHistory(bundle,net);
  const close = bundle.plan.close.hash;
  const operations = mapOperations(bundle, await net.operations(close));
  return {online,history,balanceStatus,close,ledger:receipts.close.ledger,operations,checkedAt:new Date().toISOString()};
}
