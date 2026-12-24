import { replayMppProof } from '../src/mpp-proof.mjs';

const args = process.argv.slice(2);
const source = !args.length ? 'offline' : args[0] === '--online' ? 'rpc' : args[0] === '--horizon' ? 'horizon' : null;
try {
  if (!source || args.length > 1) throw new Error('Usage: npm run proof:mpp [-- --online | --horizon]');
  const r = await replayMppProof({ source });
  const s = r.summary;
  console.log(`MPP · ${r.network} · ${r.online ? `LIVE ${source.toUpperCase()} MATCH` : 'OFFLINE REPLAY (ledger inclusion not checked)'} · synthetic`);
  console.log(`1  Payer signature, transfer, event and operation result agree: ${r.amountXlm} Test XLM · ledger ${r.ledger}`);
  console.log(`   ${r.transactionHash} · separate network fee ${r.networkFeeStroops} stroops`);
  console.log(`2  Unsigned receipt matches hash and request ${r.requestId}.`);
  console.log(`3  Payee signature verifies the request and result digest: ${r.resultSha256}`);
  console.log(`4  Recomputed Batch / Same total: ${s.billedXlm} billed, ${s.signedXlm} signed, ${s.excessXlm} excess, ${s.shortfallXlm} shortfall.`);
  console.log(`   ${s.overlappingOperations} overlapping operations · ${s.exceptions} exceptions · needs human review.`);
  console.log('PASS · Evidence matches, not a bill approval. No new payment.');
  console.log('The payee did not sign the transaction hash, fee or input files. The audit is not on-chain.');
} catch (e) {
  console.error(`MPP REPLAY FAILED: ${e.message}. No new payment.`);
  if (source && source !== 'offline') console.error('No live confirmation. For offline checks only, use npm run proof:mpp.');
  process.exitCode = 1;
}
