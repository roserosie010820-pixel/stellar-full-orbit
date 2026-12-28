// Read-only, deliberately narrow XDR recognizer for the exact classic
// transaction pair in pair.mjs. No encoding, wallet, general-purpose XDR
// decoder or submission path. Reject anything outside that shape. Compare
// with the independent Stellar SDK on both the archive and in-memory plans.
import { publicAccountBytes } from './public-account.mjs';
import { parseXlm } from './accounting.mjs';

const xdrHex = data => Array.from(data, b=>b.toString(16).padStart(2,'0')).join('');
async function shaBytes(data) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',data));
}
function expectXdr(ok) {
  if (!ok) throw Error('The signed task envelope does not match this order.');
}

// stellar-xdr/Stellar-transaction.x: all variable fields in this profile have
// fixed, 4-byte-aligned sizes. Do not skip unknown unions or extra operations.
class TaskEnvelope {
  constructor(text) {
    expectXdr(typeof text === 'string' && text.length <= 4096);
    const decoded = atob(text);
    expectXdr(btoa(decoded) === text);
    this.bytes = Uint8Array.from(decoded,b=>b.charCodeAt(0));
    this.data = new DataView(this.bytes.buffer);
    this.pos = 0;
  }
  read(n) {
    expectXdr(this.pos+n <= this.bytes.length);
    const bytes = this.bytes.subarray(this.pos,this.pos+n);
    this.pos += n;
    return bytes;
  }
  u32(...values) {
    for (const v of values) {
      expectXdr(this.data.getUint32(this.pos) === v);
      this.pos += 4;
    }
  }
  i64(value) {
    expectXdr(this.data.getBigInt64(this.pos) === value);
    this.pos += 8;
  }
  key(bytes) {
    this.u32(0); // ordinary Ed25519 AccountID or MuxedAccount, no sub-ID
    expectXdr(xdrHex(this.read(32)) === xdrHex(bytes));
  }
  sourced(task, type) {
    this.u32(1); this.key(task); this.u32(type);
  }
  header(buyer,seq,fee,approval,count) {
    this.u32(2); // ENVELOPE_TYPE_TX
    this.key(buyer);
    this.u32(fee * count);
    this.i64(seq);
    this.u32(1); this.i64(0n); this.i64(0n); // unbounded time bounds
    this.u32(3); // MEMO_HASH
    expectXdr(xdrHex(this.read(32)) === approval);
    this.u32(count);
  }
  async signatures(network,hash,keys) {
    this.u32(0); // TransactionExt
    const payload = new Uint8Array(32+this.pos);
    payload.set(network); payload.set(this.bytes.subarray(0,this.pos),32);
    const digest = await shaBytes(payload);
    expectXdr(hash === xdrHex(digest));
    this.u32(keys.length);
    for (const key of keys) {
      expectXdr(xdrHex(this.read(4)) === xdrHex(key.subarray(28)));
      this.u32(64);
      const raw = await globalThis.crypto.subtle.importKey('raw',key,'Ed25519',false,['verify']);
      expectXdr(await globalThis.crypto.subtle.verify('Ed25519',raw,this.read(64),digest));
    }
    expectXdr(this.pos === this.bytes.length);
  }
}

export async function verifyTaskPlan(plan, verified) {
  const {buyer,task,provider,sequence} = plan.parties;
  const {report,first,corrected} = verified;
  const activeBill = corrected ?? first;
  expectXdr(plan.network === 'Stellar Testnet' && plan.feeBid === '1000' &&
    typeof sequence === 'string' && /^(0|[1-9]\d{0,18})$/.test(sequence) &&
    activeBill.matches && provider === verified.provider && new Set([buyer,task,provider]).size === 3);
  const [owner,unit,recipient] = [buyer,task,provider].map(publicAccountBytes);
  const network = await shaBytes(new TextEncoder().encode('Test SDF Network ; September 2015'));
  const payments = report.calls.filter(c=>c.status==='done')
    .map(c=>({tool:c.tool,to:provider,amount:c.price}));
  if (report.refund !== '0') payments.push({tool:'refund',to:buyer,amount:report.refund});
  const fee = Number(plan.feeBid), approval = activeBill.fingerprint;
  const close = new TaskEnvelope(plan.close.envelope);
  close.header(owner,BigInt(sequence)+2n,fee,approval,payments.length+1);
  for (const p of payments) {
    close.sourced(unit,1); // PAYMENT
    close.key(p.tool==='refund'?owner:recipient);
    close.u32(0); close.i64(parseXlm(p.amount)); // native XLM, stroops
  }
  close.sourced(unit,8); close.key(owner); // ACCOUNT_MERGE
  await close.signatures(network,plan.close.hash,[owner]);

  const open = new TaskEnvelope(plan.open.envelope);
  open.header(owner,BigInt(sequence)+1n,fee,approval,5);
  open.u32(0,16); open.key(unit); // sponsored reserves
  open.u32(0,0); open.key(unit); open.i64(parseXlm(report.cap)); // CREATE_ACCOUNT
  open.sourced(unit,5); // SET_OPTIONS, only signer present
  open.u32(0,0,0,0,0,0,0,0,1,1); // SIGNER_KEY_TYPE_PRE_AUTH_TX
  expectXdr(xdrHex(open.read(32)) === plan.close.hash);
  open.u32(1); // signer weight
  open.sourced(unit,17); // end sponsoring
  open.sourced(unit,5);
  open.u32(0,0,0,1,0,1,1,1,1,1,1,0,0); // master disabled; thresholds 1
  await open.signatures(network,plan.open.hash,[owner,unit]);
  return {open:plan.open.hash, close:plan.close.hash, approval, payments,
    signed:true, signatureCount:3, online:false, authorization:false};
}
