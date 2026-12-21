// Read-only replay of the bundled, corrected v2 example. The two archived
// responses are corroboration, not independent proof of ledger inclusion.
import { isDeepStrictEqual } from 'node:util';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { formatXlm, parseXlm } from './accounting.mjs';
import { hex, matchReceipts, receipt, verifyBundle } from './pair.mjs';
import { balanceReceipt } from './stellar.mjs';
import { mapOperations, traceOperations } from './operations.mjs';
import { readJson } from './usage.mjs';

export const correctedId = '15b679ad-09ad-4890-99c6-a74d506dddbb';
const read = name => readJson(new URL(`../evidence/${name}.json`, import.meta.url), 60000);
export const correctedProof = () => read(correctedId);

export function replayReceipt(bundle, results, page) {
  const { gate, signed } = verifyBundle(bundle);
  const { analysis, plan, receipts } = bundle;
  if (!signed || !receipts?.balances || !gate?.matches || !gate.original ||
      gate.original.matches || analysis.report.id !== correctedId ||
      gate.eventCount !== 3 || gate.original.lines.length !== 4 || gate.original.billed !== gate.expected || gate.original.fingerprint === analysis.fingerprint) {
    throw new Error('Expected the corrected, equal-total example and its receipt pair.');
  }
  if (results.network !== plan.network || page.network !== plan.network) throw new Error('Wrong archive network.');
  // Reconstruct the held state from the same report and both signed statements.
  const held = { ...analysis, fingerprint:gate.original.fingerprint, meter:{ ...analysis.meter, active:0 } };
  const earlier = verifyBundle({schema:bundle.schema, analysis:held}).gate;
  if (earlier.matches || !earlier.canCorrect) throw new Error('Original bill did not trigger a hold.');
  const pair = {};
  for (const phase of ['open','close']) {
    const record = results.records[phase];
    const tx = TransactionBuilder.fromXDR(plan[phase].envelope, Networks.TESTNET);
    if (record.memo_type !== 'hash' || record.memo !== Buffer.from(tx.memo.value).toString('base64') ||
        hex(tx.memo.value) !== gate.fingerprint) throw new Error('Archive memo does not bind the corrected bill.');
    if (phase === 'open' && hex(tx.operations[2].signer.preAuthTx) !== plan.close.hash) {
      throw new Error('Funding does not authorize this close.');
    }
    pair[phase] = receipt(plan,phase,{...record,envelope_xdr:plan[phase].envelope});
  }
  // Check arithmetic on the saved endpoints only. This is not a fresh account read.
  const b = receipts.balances;
  const balances = balanceReceipt(plan,analysis,pair.open,pair.close,[
    {balance:b.buyerEnd,sponsoring:b.buyerSponsoringEnd}, {balance:b.providerEnd},
  ]);
  matchReceipts(receipts,{...pair,balances});
  const operations = mapOperations(bundle,page.records);
  if (operations.length !== 5 || operations[3].tool !== 'refund' || operations[4].tool !== 'merge' ||
      gate.lines.some((l,i) => l.tool !== operations[i].tool || l.expected !== operations[i].amount)) {
    throw new Error('Unexpected tool-to-operation mapping.');
  }
  if (page.records.some(r => r.created_at !== pair.close.at)) throw new Error('Operation time differs from settlement.');
  const fees = formatXlm(parseXlm(pair.open.fee) + parseXlm(pair.close.fee));
  return {bundle,gate,operations,fees,capturedAt:results.capturedAt,online:false};
}

export async function demoReceipt() {
  const files = await Promise.all([correctedProof(),read('v2-results'),read('v2-operations')]);
  return replayReceipt(...files);
}

export async function confirmReceipt(replay, net) {
  const fresh = await traceOperations(replay.bundle, net);
  if (!isDeepStrictEqual(fresh.operations,replay.operations)) throw new Error('Live operation IDs differ from the archive.');
  return fresh;
}
