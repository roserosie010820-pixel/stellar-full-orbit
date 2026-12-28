// Shared by the CLI, the localhost app and the portable HTML inspector.
// A payment is identified by (Testnet, transaction hash, 1-based operation),
// never by amount or invoice ID. This module cannot sign or move funds.
import { isPublicAccount } from './public-account.mjs';
import {parseXlm, formatXlm} from './accounting.mjs';

export const fields = ['invoice_id','settlement_tx','op_1based','from','to','asset','amount'];
const issuedAsset = value => typeof value === 'string' &&
  /^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$/.test(value) && isPublicAccount(value.split(':')[1]);
const allowed = (test, message) => { if (!test) throw new Error(message); };
const units = value => {
  allowed(typeof value === 'string' && /^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(value), 'Expected a positive decimal with at most seven places.');
  const n = parseXlm(value);
  allowed(n <= 9223372036854775807n,'Amount exceeds the Stellar limit.');
  return n;
};
export function checkHash(hash) {
  allowed(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash),'Use one 64-character lowercase Testnet transaction hash.');
  return hash;
}

// The browser-only path checks Horizon records, not XDR. Never follow _links.
export function fromHorizon(hash, tx, records) {
  checkHash(hash);
  allowed(tx?.hash === hash && tx.successful === true && Number.isSafeInteger(tx.ledger) && tx.ledger > 0,
    'No successful transaction matches this Testnet hash.');
  allowed(Array.isArray(records) && records.length === tx.operation_count && records.length >= 1 && records.length <= 100,
    'The operation list is missing or incomplete.');
  let previous = 0n;
  const payments = [], skipped = [];
  records.forEach((r,i) => {
    const op = i+1;
    allowed(r?.transaction_hash === hash && r.transaction_successful === true && typeof r.id === 'string' &&
      /^[1-9]\d{0,19}$/.test(r.id) && r.paging_token === r.id && BigInt(r.id) > previous &&
      typeof r.type === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(r.type), `Inconsistent evidence at operation ${op}.`);
    previous = BigInt(r.id);
    if (r.type !== 'payment') {
      skipped.push({op,type:r.type});
      return;
    }
    allowed(typeof r.from === 'string' && typeof r.to === 'string' && r.source_account === r.from && isPublicAccount(r.from) && isPublicAccount(r.to) &&
      !['source_account_muxed','from_muxed','to_muxed','from_muxed_id','to_muxed_id','source_account_muxed_id'].some(k=>k in r),
      `Operation ${op}: only ordinary G-address payments are supported.`);
    let asset = 'XLM';
    if (r.asset_type === 'native') {
      allowed(!('asset_code' in r || 'asset_issuer' in r), 'Inconsistent native asset.');
    } else {
      asset = `${r.asset_code}:${r.asset_issuer}`;
      allowed(typeof r.asset_code === 'string' && typeof r.asset_issuer === 'string' && issuedAsset(asset) &&
        r.asset_type === (r.asset_code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12'), `Operation ${op}: unsupported asset.`);
    }
    payments.push({op,id:r.id,from:r.from,to:r.to,asset,amount:formatXlm(units(r.amount))});
  });
  allowed(payments.length,'No classic payment operations. Path payments and contract transfers are not supported.');
  return {hash,ledger:tx.ledger,payments,skipped};
}

// Deliberately restricted text columns: no formula cells, names or free-form notes.
// A small projection of familiar cost-export labels, NOT a FOCUS implementation.
const aliases = ['InvoiceId','x_StellarTransaction','x_StellarOperation','x_StellarFrom','x_StellarTo','BillingCurrency','BilledCost'];
export function parseClaims(csv) {
  allowed(typeof csv === 'string' && new TextEncoder().encode(csv).length <= 131072, 'Use a UTF-8 CSV up to 128 KiB.');
  const [first,...rows] = csv.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
  const cols = first.split(',').map(s=>s.trim());
  const indices = fields.map((f,i)=>cols.findIndex(c=>c===f || c===aliases[i]));
  allowed(cols.length===fields.length && !indices.includes(-1),`Expected seven distinct columns: ${fields.join(', ')}.`);
  allowed(rows.length && rows.length<=200,'Use 1–200 rows.');
  return rows.map((line,i)=>{
    const row=i+2, parts=line.split(',').map(s=>s.trim());
    const [invoice,hash,op,from,to,asset,price]=indices.map(j=>parts[j]);
    allowed(parts.length===7 && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/.test(invoice),`Row ${row}: check invoice ID and seven plain fields.`);
    try { checkHash(hash); } catch (e) { throw Error(`Row ${row}: ${e.message}`); }
    allowed(op==='' || /^(?:[1-9]\d?|100)$/.test(op),`Row ${row}: operation must be 1–100 or blank.`);
    allowed(isPublicAccount(from) && isPublicAccount(to),`Row ${row}: use two valid public G addresses (including checksums).`);
    allowed(asset==='XLM' || issuedAsset(asset),`Row ${row}: use XLM or CODE:G…issuer. An asset code alone is not an identity.`);
    let amount;
    try { amount=formatXlm(units(price)); } catch (e) {throw new Error(`Row ${row}: ${e.message}`);}
    return {row,invoice,hash,op:op?Number(op):null,from,to,asset,amount};
  });
}

export function paymentTemplate(snapshot) {
  const lines=snapshot.payments.map(p=>['REFERENCE',snapshot.hash,p.op,p.from,p.to,p.asset,p.amount].join(','));
  return [fields.join(','),...lines].join('\n')+'\n';
}
const differences = (c,p) => ['from','to','asset','amount'].filter(k=>c[k]!==p[k]);
// A row-only review is not a completeness assertion. Full coverage needs
// an explicit buyer-supplied scope; never infer it from the invoice itself.
export function compareClaims(snapshots,csv,expectedRecipient='',complete=false) {
  allowed(typeof complete==='boolean' && (!complete || expectedRecipient), 'Set an expected recipient before requesting full coverage.');
  allowed(expectedRecipient==='' || (typeof expectedRecipient==='string' && isPublicAccount(expectedRecipient)),
    'Supply a public G address from your purchasing record, or leave the expected recipient blank.');
  const byHash = new Map(snapshots.map(s=>[s.hash,s]));
  allowed(byHash.size>0 && byHash.size===snapshots.length,'Choose distinct transaction references.');
  const used = new Map(), groups = new Map();
  const rows = parseClaims(csv).map(c=>{
    const source=byHash.get(c.hash);
    allowed(source,`Row ${c.row}: transaction not loaded. Nothing was fetched from the CSV.`);
    const candidates=source.payments.filter(p=>c.op!==null ? p.op===c.op : !differences(c,p).length);
    const issues=[];
    // Reference rows are generated from the payment itself, not supplier evidence.
    if(c.invoice.toUpperCase()==='REFERENCE') issues.push('reference_only');
    const p=candidates.length===1 ? candidates[0] : null;
    if (!p) issues.push(candidates.length?'ambiguous':c.op===null?'no_exact_payment':'not_a_payment');
    else {
      issues.push(...differences(c,p));
      if(expectedRecipient && p.to!==expectedRecipient) issues.push('unexpected_recipient');
    }
    const row={...c,resolved:p?.op??null,id:p?.id??null,issues};
    if(p) {
      const key=`${c.hash}:${p.op}`;
      if(!used.has(key)) used.set(key,[]);
      used.get(key).push(row);
    }
    return row;
  });
  // Mark every competing row, including the first; file order is not authority.
  for (const claims of used.values()) if(claims.length>1) for(const c of claims) c.issues.push('reused');
  const payments=snapshots.flatMap(s=>s.payments.map(p=>{
    const claims=used.get(`${s.hash}:${p.op}`)??[];
    return {...p,hash:s.hash,rows:claims.map(c=>c.row)};
  }));
  for(const r of rows){
    const key=`${r.invoice}:${r.asset}`;
    if(!groups.has(key)) groups.set(key,{invoice:r.invoice,asset:r.asset,claimed:0n,exceptions:0});
    const g=groups.get(key);
    g.claimed+=units(r.amount);
    if(r.issues.length)g.exceptions++;
  }
  const uncovered=complete?payments.filter(p=>p.to===expectedRecipient && !p.rows.length):[];
  const totals=new Map();
  function add(asset,kind,amount) {
    if(!totals.has(asset)) totals.set(asset,{asset,claimed:0n,paid:0n});
    totals.get(asset)[kind]+=units(amount);
  }
  if(complete){
    for(const row of rows) add(row.asset,'claimed',row.amount);
    for(const p of payments) if(p.to===expectedRecipient) add(p.asset,'paid',p.amount);
  }
  const coverage=complete?{
    uncovered:uncovered.map(({hash,op,id,asset,amount})=>({hash,op,id,asset,amount})),
    totals:[...totals.values()].map(g=>({asset:g.asset,claimed:formatXlm(g.claimed),paid:formatXlm(g.paid)})),
  }:null;
  const invoices=[...groups.values()].map(g=>({...g,claimed:formatXlm(g.claimed)}));
  const exceptions=rows.filter(r=>r.issues.length).length;
  const summary={exceptions,matched:rows.length-exceptions,reused:payments.filter(p=>p.rows.length>1).length,
    unreferenced:payments.filter(p=>!p.rows.length).length,skipped:snapshots.reduce((n,s)=>n+s.skipped.length,0)};
  return {schema:'orbitpact-payment-review/1',network:'Stellar Testnet',authorization:false,serviceVerified:false,
    coverage,needsReview:exceptions>0||uncovered.length>0,expectedRecipient:expectedRecipient||null,
    references:snapshots.map(({hash,ledger,skipped})=>({hash,ledger,skipped})),summary,invoices,rows,payments};
}

// A Horizon ID must stay an exact string even when the file opens in Excel.
export function reviewCsv(result,source) {
  const lines=[['network','evidence','invoice_id','line','transaction','operation','horizon_reference','from','to','asset','claimed','payment_from','payment_to','payment_asset','payment_amount','expected_recipient','findings','authorization']];
  for (const r of result.rows) {
    const p=result.payments.find(p=>p.hash===r.hash && p.op===r.resolved);
    lines.push(['Testnet',source,r.invoice,r.row,`tx:${r.hash}`,r.resolved,r.id?`id:${r.id}`:'',r.from,r.to,r.asset,r.amount,p?.from,p?.to,p?.asset,p?.amount,result.expectedRecipient,
      r.issues.join('|')||'fields_match','no']);
  }
  for(const p of result.coverage?.uncovered??[]) {
    const item=result.payments.find(op=>op.hash===p.hash && op.op===p.op);
    lines.push(['Testnet',source,'','',`tx:${p.hash}`,p.op,`id:${p.id}`,'','','','',item.from,item.to,p.asset,p.amount,result.expectedRecipient,'unreferenced_in_scope','no']);
  }
  return lines.map(line=>line.join(',')).join('\r\n')+'\r\n';
}
