// Compare invoices to a verified, signed instruction, not to a claimed
// receipt. Keep missing coverage, refund claims and reused operations visible.
// No network fields are invented: ledger and operation IDs are null unless
// they came from a separate, matching Review Desk reference.
import { compareClaims } from './claims.mjs';
import { normalizeInvoice } from './intake.mjs';
import { bindPlanToPayment, verifySignedPlan } from './portable-usage.mjs';

export async function inspectSignedBill(bundle, buyer, provider, csv='', reference=null) {
  const pair = await verifySignedPlan(bundle,buyer,provider);
  const expected = pair.payments.map((p,i)=>({...p,operation:i+1,id:null}));
  const operations = reference ? bindPlanToPayment(pair,reference) : expected;
  const scope = reference ?? {hash:pair.close,ledger:null,skipped:[{type:'account_merge',op:operations.length+1}],
    payments:operations.map(p=>({id:null, op:p.operation, from:pair.task, to:p.to, asset:'XLM', amount:p.amount}))};
  const out = {schema:'orbitpact-plan-comparison/1', network:'Stellar Testnet',
    signedPlan:pair, operations, ledger:scope.ledger, comparedReference:!!reference,
    authorization:false, online:false, serviceVerified:false, invoice:null};
  if (csv) {
    const report = compareClaims([scope], normalizeInvoice(csv), provider, true);
    out.invoice = {
      needsReview:report.needsReview, summary:report.summary, coverage:report.coverage,
      rows:report.rows.map(r=>{
        const item = operations.find(op=>op.operation===r.resolved);
        return {row:r.row,invoice:r.invoice,operation:r.resolved,tool:item?.tool??null,
          claimed:r.amount,asset:r.asset,expected:item?.amount??null,
          issues:item?.tool==='refund'?[...r.issues,'not_service_fee']:r.issues};
      }),
    };
  }
  return out;
}
