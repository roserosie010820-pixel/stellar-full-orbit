import {Networks, TransactionBuilder} from '@stellar/stellar-sdk';
import {checkHash, fromHorizon, compareClaims, parseClaims, fields} from './claims.mjs';
import {parseXlm} from './accounting.mjs';
import {testnet} from './stellar.mjs';
import {readJson} from './usage.mjs';
import {demoBatch} from './demo.mjs';
import {auditBatch} from './batch.mjs';

// Horizon is the source of inclusion. Bind its payment fields to the actual
// envelope and network as well, without assuming the fee payer sent the funds.
export function inspectEnvelope(hash, record, records) {
  const snapshot = fromHorizon(hash,record,records);
  const envelope = TransactionBuilder.fromXDR(record.envelope_xdr,Networks.TESTNET);
  const tx = envelope.innerTransaction ?? envelope;
  if (Buffer.from(envelope.hash()).toString('hex')!==hash || tx.operations.length!==records.length) {
    throw new Error('The envelope does not match the Testnet transaction.');
  }
  for(const [i,op] of tx.operations.entries()) {
    const p=snapshot.payments.find(p=>p.op===i+1);
    if(op.type!=='payment' && !p) continue;
    if(op.type!=='payment' || !p || (op.source??tx.source)!==p.from || op.destination!==p.to ||
       parseXlm(op.amount)!==parseXlm(p.amount) ||
       (op.asset.isNative()?'XLM':`${op.asset.getCode()}:${op.asset.getIssuer()}`)!==p.asset) {
      throw new Error(`Payment ${i+1} differs from the envelope.`);
    }
  }
  return snapshot;
}

export async function inspectLive(hash,net=testnet) {
  checkHash(hash);
  await net.checkNetwork();
  const tx=await net.lookup(hash);
  if(!tx?.successful || tx.hash!==hash) throw new Error('Successful transaction not found. Check Testnet history and the hash.');
  return inspectEnvelope(hash,tx,await net.operations(hash,100));
}

export async function inspectClaimsLive(hash,csv,expectedRecipient='',complete=false,net=testnet) {
  checkHash(hash);
  const claims=parseClaims(csv);
  if(claims.some(claim=>claim.hash!==hash)) throw new Error('Every invoice row must use the pinned transaction hash.');
  if(complete && !expectedRecipient) throw new Error('Set an expected recipient before requesting full coverage.');
  const snapshot=await inspectLive(hash,net);
  return {...compareClaims([snapshot],csv,expectedRecipient,complete),online:true,envelopeVerified:true};
}

// MCP hosts may forward tool results to a model provider or retain them in
// transcripts. Keep the live payment tool useful for triage while withholding
// the complete local CSV projection, payment parties and raw operation data.
// This is a transport boundary, not a promise that the host itself is trusted.
export function summarizeAgentReview(report) {
  if (!report || typeof report !== 'object' || !Array.isArray(report.references) || !report.summary) {
    throw new Error('Invalid payment review.');
  }
  const paymentByOperation = new Map((report.payments ?? []).map(payment =>
    [`${payment.hash}:${payment.op}`, payment]));
  const findings = (report.rows ?? [])
    .filter(row => Array.isArray(row.issues) && row.issues.length)
    .map(row => {
      const payment = row.resolved === null || row.resolved === undefined
        ? null
        : paymentByOperation.get(`${row.hash}:${row.resolved}`);
      return {
        row: row.row,
        invoice: row.invoice,
        operation: row.op,
        resolvedOperation: row.resolved,
        asset: row.asset,
        claimed: row.amount,
        paid: payment?.amount ?? null,
        issues: [...row.issues],
      };
    });
  const reference = report.references.length === 1 ? report.references[0] : null;
  const result = {
    schema: report.schema,
    network: report.network,
    online: report.online === true,
    envelopeVerified: report.envelopeVerified === true,
    authorization: report.authorization === true,
    serviceVerified: report.serviceVerified === true,
    redacted: true,
    source: 'operator-pinned-local-csv',
    hostMayForward: true,
    hash: reference?.hash ?? null,
    ledger: reference?.ledger ?? null,
    summary: Object.fromEntries(['exceptions','matched','reused','unreferenced','skipped']
      .map(key => [key, report.summary[key]])),
    findings,
  };
  if (report.coverage) {
    result.coverage = {
      uncovered: (report.coverage.uncovered ?? []).map(({hash,op,id,asset,amount}) =>
        ({hash,op,id,asset,amount})),
      totals: (report.coverage.totals ?? []).map(({asset,claimed,paid}) =>
        ({asset,claimed,paid})),
    };
  } else {
    result.coverage = null;
  }
  return result;
}

// Build the two cases from the same signed fixtures as Batch, never hard-code
// the verdict. Refund and merge stay visible but are NOT invoice items.
const read = name => readJson(new URL(`../evidence/${name}.json`,import.meta.url),60000);
export async function exampleCases() {
  const result={};
  for(const name of ['repeat','separate']) {
    const input=await demoBatch(name);
    const batch=auditBatch(input);
    const refs=[];
    for(const {plan,analysis} of input.proofs) {
      const prefix=analysis.meter?'v2':'horizon';
      const tx=(await read(`${prefix}-results`)).records.close;
      const {records}=await read(`${prefix}-operations`);
      refs.push(inspectEnvelope(plan.close.hash,{...tx,envelope_xdr:plan.close.envelope,operation_count:records.length},records));
    }
    const invoices=input.invoices.map((csv,i)=>csv.trimEnd().split(/\r?\n/).slice(1).map(line=>{
      const [hash,to,tool,amount]=line.split(',');
      const op=batch.operations.find(o=>o.close===hash && o.tool===tool).operation;
      const {from}=refs.find(r=>r.hash===hash).payments.find(p=>p.op===op);
      return [`INV-${1042+i}`,hash,op,from,to,'XLM',amount].join(',');
    }));
    const csv=[fields.join(','),...invoices.flat()].join('\n')+'\n';
    const {summary}=compareClaims(refs,csv);
    if (summary.reused!==batch.summary.overlaps || (!summary.exceptions)!==batch.summary.matches) throw new Error('Unexpected batch difference.');
    result[name]={refs,csv,billed:batch.summary.billed,signed:batch.summary.signed,steps:batch.repeatedWork?.[0]?.steps??[]};
  }
  return result;
}
