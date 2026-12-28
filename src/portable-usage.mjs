// Read-only counterpart to auditUsage. Web Crypto verifies Ed25519; this
// module has no signer, payment client, secret input or network dependency.
import { verifyTaskPlan } from './portable-plan.mjs';
import { publicAccountBytes } from './public-account.mjs';
import { parseXlm, formatXlm } from './accounting.mjs';
import { calculateWork } from './tariff.mjs';
import { matchLines } from './match.mjs';
import { statementText } from './meter.mjs';
import { formatDispute } from './dispute.mjs';

function proofCheck(ok, reason = 'Invalid signed evidence.') {
  if (!ok) throw Error(reason);
}
function exactProofFields(obj, keys) {
  proofCheck(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    keys.length === Object.keys(obj).length && keys.every(k => Object.hasOwn(obj,k)));
}
function proofBytes(str) {
  return Uint8Array.from(atob(str), b => b.charCodeAt(0));
}
const proofHex = bytes => Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('');
async function portableDigest(text) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
const proofDigest = async obj => proofHex(await portableDigest(JSON.stringify(obj)));

export async function verifyUsageFiles(order, response, pinned, extraReply) {
  proofCheck(order && typeof order === 'object' && !Array.isArray(order));
  exactProofFields(response,['provider','events','statements']);
  const {provider,events,statements} = response;
  proofCheck(provider === pinned, 'Different signer.');
  proofCheck(Array.isArray(statements) && [1,2].includes(statements.length));
  const versions = statements.slice();
  if (extraReply !== undefined) {
    proofCheck(versions.length === 1);
    versions.push(extraReply);
  }
  const key = await globalThis.crypto.subtle.importKey('raw', publicAccountBytes(pinned),
    'Ed25519', false, ['verify']);
  const report = calculateWork(order.csv,order.cap,order.id,proofDigest);
  const done = report.calls.filter(c=>c.status==='done');
  proofCheck(Array.isArray(events) && events.length===done.length);
  for (const [i,c] of done.entries()) {
    c.outputHash = await c.outputHash;
    exactProofFields(events[i], ['id','outputHash']);
    proofCheck(events[i].id===`${report.id}/${c.tool}` && events[i].outputHash===c.outputHash,
      'Usage does not match the buyer record.');
  }
  const reportHash = await proofDigest(report);
  const expected = done.map(c=>({tool:c.tool,amount:parseXlm(c.price)}));
  const revisions = [];
  let previous = null;
  for (const version of versions) {
    exactProofFields(version,['signature','charges']);
    const {charges,signature} = version;
    proofCheck(typeof signature==='string' && /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
      btoa(atob(signature))===signature && Array.isArray(charges) && charges.length && charges.length<=80);
    const rows = charges.map((c,i)=>{
      exactProofFields(c,['eventId','amount']);
      const prefix = report.id+'/';
      proofCheck(typeof c.eventId==='string' && c.eventId.startsWith(prefix) &&
        /^[a-z][a-z0-9_-]{0,31}$/.test(c.eventId.slice(prefix.length)) &&
        typeof c.amount==='string' && c.amount.length<=15 && formatXlm(parseXlm(c.amount))===c.amount);
      return {row:i+1,tool:c.eventId.slice(prefix.length),amount:parseXlm(c.amount)};
    });
    const message=statementText(reportHash,provider,events,previous,charges);
    const signed = await portableDigest('Stellar Signed Message:\n'+message);
    proofCheck(await globalThis.crypto.subtle.verify('Ed25519',key,proofBytes(signature),signed),
      'Signature or previous statement does not match.');
    previous = await proofDigest(['orbitpact-approval/2',message,signature]);
    const {lines,...totals}=matchLines(expected,rows,report.calls);
    revisions.push({...totals, fingerprint:previous, lines:lines.map(({operation,...line})=>line)});
  }
  const [first,corrected] = revisions;
  proofCheck(!corrected || (!first.matches && corrected.matches), 'Unresolved or invalid correction.');
  return {provider,report,reportHash,first,corrected,authorization:false,online:false,
    dispute:first.matches ? null : formatDispute(report.id,provider,first.fingerprint,first.lines)};
}

// Verify signed task envelopes and compare archived/public operation fields.
// Neither offline step establishes inclusion in a live ledger.
export async function verifyDeskProof(trail, snapshot) {
  const {order,response,pin,open,close,operations,buyer,task}=trail;
  const verified=await verifyUsageFiles(order,response,pin);
  const {first,corrected,report}=verified;
  const signedPlan=await verifyTaskPlan(trail.plan,verified);
  proofCheck(trail.plan.parties.task===task && trail.plan.parties.buyer===buyer &&
    signedPlan.open===open.hash && signedPlan.close===close.hash);
  proofCheck(corrected?.matches && !first.matches && first.billed === corrected.billed &&
    corrected.fingerprint===close.approval && open.approval===close.approval &&
    open.hash!==close.hash && open.ledger<close.ledger &&
    snapshot.hash===close.hash && snapshot.ledger===close.ledger);
  const done=report.calls.filter(c=>c.status==='done');
  proofCheck(snapshot.payments.length===done.length+1 && operations.length===done.length+2);
  for (const [i,payment] of snapshot.payments.entries()) {
    const line=done[i],op=operations[i];
    proofCheck(payment.from===task && payment.asset==='XLM' && payment.op===i+1 &&
      op.operation===i+1 && op.id===payment.id && op.amount===payment.amount &&
      op.tool===(line?.tool ?? 'refund') && payment.to===(line?pin:buyer) &&
      payment.amount===(line?.price ?? report.refund));
  }
  proofCheck(operations.at(-1).tool==='merge' && snapshot.skipped.length===1 &&
    snapshot.skipped[0].op===operations.length && snapshot.skipped[0].type==='account_merge');
  return {...verified,signedPlan};
}

// The MPP exchange covers a distinct audit, not the usage bill or its fee.
// Only the result digest and request are attested. SDK replay checks the SAC.
export async function verifyPortableAudit({audit,attestation,recipient,requestId}) {
  const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v==='object'
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])) : v;
  const a=attestation;
  proofCheck(a && a.schema==='orbitpact-mpp-audit-attestation/1' &&
    a.network==='Stellar Testnet' && a.provider===recipient && a.requestId===requestId &&
    /^[0-9a-f]{128}$/.test(a.signature) && audit.authorization===false && audit.synthetic===true &&
    a.resultSha256===await proofDigest(sorted(audit)));
  const key=await globalThis.crypto.subtle.importKey('raw',publicAccountBytes(recipient),'Ed25519',false,['verify']);
  const statement=[a.schema,a.network,recipient,requestId,a.resultSha256].join('\n');
  const signature=Uint8Array.from(a.signature.match(/../g),byte=>parseInt(byte,16));
  proofCheck(await globalThis.crypto.subtle.verify('Ed25519',key,signature,new TextEncoder().encode(statement)));
  return { authorization:false, online:false, summary:audit.summary };
}

function sameWork(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  return Object.keys(a).length===Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k) && sameWork(a[k],b[k]));
}

// A receipt embedded in an uploaded file is NOT a network response. Report
// only what can be reproduced from the two pins, order, statements and XDR.
export async function verifySignedPlan(bundle, buyerPin, providerPin) {
  proofCheck(bundle?.schema === 'orbitpact-bundle/2' && bundle.plan?.parties?.buyer === buyerPin);
  const {report,meter,fingerprint} = bundle.analysis;
  const {active,...response} = meter;
  const checked = await verifyUsageFiles(report,response,providerPin);
  proofCheck(active === response.statements.length-1 && sameWork(checked.report,report) &&
    (checked.corrected ?? checked.first).fingerprint === fingerprint);
  const pair = await verifyTaskPlan(bundle.plan,checked);
  return {order:report.id, buyer:buyerPin, provider:providerPin, task:bundle.plan.parties.task,
    cap:checked.report.cap, due:checked.report.due, refund:checked.report.refund, ...pair};
}

// Correlate a signed plan with names and ordinals from an independently
// loaded transaction, never with totals alone. IDs come from Horizon only.
export function bindPlanToPayment(pair, ref) {
  proofCheck(ref.hash===pair.close && ref.payments.length===pair.payments.length &&
    ref.skipped.length===1 && ref.skipped[0].type==='account_merge' &&
    ref.skipped[0].op===pair.payments.length+1);
  return pair.payments.map((item,i)=>{
    const p=ref.payments[i];
    proofCheck(p.op===i+1 && p.from===pair.task && p.to===item.to &&
      p.asset==='XLM' && p.amount===item.amount);
    return {...item, operation:p.op, id:p.id};
  });
}
