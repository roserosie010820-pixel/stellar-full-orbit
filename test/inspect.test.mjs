import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { isPublicAccount } from '../src/public-account.mjs';
import {Account,Asset,Keypair,Networks,Operation,StrKey,TransactionBuilder} from '@stellar/stellar-sdk';
import {exampleCases,inspectLive,inspectEnvelope,inspectClaimsLive} from '../src/inspect.mjs';
import {checkHash,fields,parseClaims,paymentTemplate,fromHorizon,compareClaims,reviewCsv} from '../src/claims.mjs';

const {repeat,separate}=await exampleCases();
const [ref]=repeat.refs, [payment]=ref.payments;
const [header,first,...other]=repeat.csv.trimEnd().split('\n');
const single=(line=first)=>compareClaims([ref],`${header}\n${line}`).rows[0];
const path=name=>new URL(`../${name}`,import.meta.url);
const read=async name=>JSON.parse(await readFile(path(`evidence/${name}.json`),'utf8'));
const records=(await read('v2-operations')).records;
const bundle=await read('15b679ad-09ad-4890-99c6-a74d506dddbb');
const tx={...(await read('v2-results')).records.close,operation_count:records.length,envelope_xdr:bundle.plan.close.envelope};

test('inspect: 0.60 vs 0.60 does not decide the result, archive CSVs align with signed Batch',async()=>{
  for(const [name,sample,matched,reused] of [['repeat',repeat,0,3],['separate',separate,6,0]]) {
    assert.equal(sample.csv,await readFile(path(`examples/inspect-${name}.csv`),'utf8'));
    const data=compareClaims(sample.refs,sample.csv);
    assert.equal(data.summary.matched,matched);
    assert.equal(data.summary.reused,reused);
    assert.equal(data.summary.unreferenced,sample.refs.length); // return, not missing revenue
    assert.deepEqual(data.invoices.map(g=>g.claimed),['0.3','0.3']);
    assert.equal(data.serviceVerified,false);
    assert.equal(data.authorization,false);
    assert.equal(data.rows.every(c=>c.issues.includes('reused')),!!reused);
  }
});

test('inspect: legal split across invoices in one transaction; unrelated returns stay separate',()=>{
  const csv=[header,first,other[0].replace('1042','1043'),other[1]].join('\r\n');
  const r=compareClaims([ref],csv);
  assert.deepEqual(r.summary,{exceptions:0,matched:3,reused:0,unreferenced:1,skipped:1});
  assert.equal(r.payments[3].rows.length,0);
  assert.ok(reviewCsv(r,'archive').includes('id:27258379311255553'));
});

test('inspect: single stroop, source, destination and asset discrepancies do not cancel',()=>{
  assert.deepEqual(single(first.replace('0.05','0.0500001')).issues,['amount']);
  assert.deepEqual(single(first.replace(payment.from,payment.to)).issues,['from']);
  assert.deepEqual(single(first.replace(payment.to,payment.from)).issues,['to']);
  assert.deepEqual(single(first.replace('XLM',`XLM:${payment.to}`)).issues,['asset']);
  assert.deepEqual(single(first.replace(',1,',',5,')).issues,['not_a_payment']);
  assert.deepEqual(single(first.replace('0.05','0.0500000')).issues,[]);
  const changed=first.replace('0.05','0.10');
  const r=compareClaims([ref],[header,changed,first].join('\n'));
  assert.deepEqual(r.rows.map(row=>row.issues),[['amount','reused'],['reused']]);
});

test('inspect: omitted operation inferred only for exactly one candidate, never by greedy allocation',()=>{
  const line=first.replace(',1,',',,');
  assert.equal(single(line).resolved,1);
  assert.deepEqual(single(line.replace('0.05','0.07')).issues,['no_exact_payment']);
  const ambiguous=structuredClone(ref);
  ambiguous.payments[1].amount='0.05';
  const report=compareClaims([ambiguous],[header,line,first].join('\n'));
  assert.deepEqual(report.rows[0].issues,['ambiguous']);
  assert.equal(report.rows[0].resolved,null);
});

test('inspect: accepts cost column aliases and exact decimals, rejects unsupported CSV and unpinned hashes',()=>{
  const order='BilledCost,InvoiceId,x_StellarTransaction,x_StellarOperation,x_StellarFrom,x_StellarTo,BillingCurrency';
  assert.deepEqual(parseClaims(`\uFEFF${order}\n0.05,${first.slice(0,-5)}\n`)[0].amount,'0.05');
  for(const s of ['0','-1','+1','1e1','0.00000001','922337203685.4775808','000.1','=2+2']) assert.throws(()=>single(first.replace('0.05',s)));
  for(const s of ['=X','@x','+01','-99','foo bar','a,b']) assert.throws(()=>single(first.replace('INV-1042',s)));
  for(const s of [first.replace(',1,',',0,'), first.replace('XLM','USD'),first.replace(ref.hash,'0'.repeat(64))]) assert.throws(()=>single(s));
  assert.throws(()=>parseClaims(`${fields.map(()=>fields[0])}\n${first}`));
  assert.throws(()=>parseClaims(`${header}\n${(first+'\n').repeat(201)}`));
  assert.throws(()=>parseClaims('a'.repeat(131073)));
  assert.throws(()=>compareClaims([ref,ref],repeat.csv));
});

test('inspect: full successful transaction and strictly ordered matching operation records required',()=>{
  for(const broken of [{successful:false},{hash:'a'.repeat(64)},{ledger:0},{operation_count:4}])
    assert.throws(()=>fromHorizon(ref.hash,{...tx,...broken},records));
  for(const broken of [{transaction_hash:'f'.repeat(64)},{transaction_successful:false},{to_muxed:'M'},{source_account_muxed_id:'0'},
    {source_account:payment.to},{paging_token:'002'},{asset_type:'liquidity_pool_shares'},{amount:'0'}]){
    const copy=structuredClone(records); Object.assign(copy[0],broken);
    assert.throws(()=>fromHorizon(ref.hash,tx,copy));
  }
  assert.throws(()=>fromHorizon(ref.hash,tx,records.toReversed()));
  assert.throws(()=>fromHorizon(ref.hash,tx,records.slice(1)));
  assert.throws(()=>fromHorizon(ref.hash,tx,records.map(r=>({...r,type:'invoke_host_function'}))),/No classic/);
});

test('inspect: envelope cross-check catches successful but inconsistent payment fields',()=>{
  assert.deepEqual(inspectEnvelope(ref.hash,tx,records),ref);
  for(const change of [{to:payment.from},{amount:'0.051'},{type:'manage_data'},{asset_type:'credit_alphanum4',asset_issuer:payment.to,asset_code:'XLM'}]){
    const altered=structuredClone(records); Object.assign(altered[0],change);
    assert.throws(()=>inspectEnvelope(ref.hash,tx,altered),/differs from the envelope/);
  }
  assert.throws(()=>inspectEnvelope(ref.hash,{...tx,envelope_xdr:bundle.plan.open.envelope},records),/does not match/);
});

test('inspect: independent SDK fixture, different issuer, optional ordinal, unrelated op and fee bump',()=>{
  const [from,to,issuer]=Array.from({length:3},()=>Keypair.random().publicKey());
  const asset=new Asset('USDX',issuer);
  const txn=new TransactionBuilder(new Account(from,'5'),{fee:'100',networkPassphrase:Networks.TESTNET})
    .addOperation(Operation.manageData({name:'sample',value:'example'}))
    .addOperation(Operation.payment({destination:to,asset,amount:'1.0000001'})).setTimeout(30).build();
  for(const raw of [txn,TransactionBuilder.buildFeeBumpTransaction(issuer,'200',txn,Networks.TESTNET)]) {
    const hash=Buffer.from(raw.hash()).toString('hex');
    const data={hash,ledger:1,successful:true,operation_count:2,envelope_xdr:raw.toEnvelope().toXDR('base64')};
    const base={transaction_hash:hash,transaction_successful:true,source_account:from};
    const ops=[{...base,id:'3',paging_token:'3',type:'manage_data'},
      {...base,id:'4',paging_token:'4',type:'payment',from,to,amount:'1.0000001',asset_type:'credit_alphanum4',asset_code:'USDX',asset_issuer:issuer}];
    const snap=inspectEnvelope(hash,data,ops);
    assert.equal(snap.payments[0].op,2);
    const csv=paymentTemplate(snap).replace('REFERENCE','INV-44');
    assert.equal(compareClaims([snap],csv).summary.matched,1);
    assert.deepEqual(compareClaims([snap],csv.replace(issuer,from)).rows[0].issues,['asset']);
  }
});

test('inspect: no order, no submit, explicit hash only; unavailable network cannot fall back',async()=>{
  const calls=[];
  const net={async checkNetwork(){calls.push('network');},async lookup(hash){calls.push(hash);return tx;},
    async operations(hash,limit){calls.push(limit);return records;}};
  for(const bad of [null,[ref.hash],ref.hash+'/operations','https://example.org',ref.hash.toUpperCase()]) {
    assert.throws(()=>checkHash(bad));
    await assert.rejects(inspectLive(bad,net));
  }
  assert.equal(calls.length,0);
  assert.deepEqual(await inspectLive(ref.hash,net),ref);
  assert.deepEqual(calls,['network',ref.hash,100]);
  await assert.rejects(inspectLive(ref.hash,{...net,lookup:async()=>null}),/not found/);
  await assert.rejects(inspectLive(ref.hash,{...net,checkNetwork:async()=>{throw new Error('offline');}}),/offline/);
});

test('inspect: pinned live invoice review binds the CSV before network and checks full recipient coverage',async()=>{
  const calls=[];
  const net={async checkNetwork(){calls.push('network');},async lookup(hash){calls.push(hash);return tx;},
    async operations(hash,limit){calls.push(limit);return records;}};
  await assert.rejects(inspectClaimsLive(ref.hash,repeat.csv.replace(ref.hash,'0'.repeat(64)),'',false,net),/pinned transaction hash/);
  await assert.rejects(inspectClaimsLive(ref.hash,repeat.csv,'',true,net),/expected recipient/);
  assert.deepEqual(calls,[]);
  const report=await inspectClaimsLive(ref.hash,repeat.csv,payment.to,true,net);
  assert.deepEqual(calls,['network',ref.hash,100]);
  assert.deepEqual([report.online,report.envelopeVerified,report.authorization,report.serviceVerified],[true,true,false,false]);
  assert.deepEqual(report.summary,{exceptions:6,matched:0,reused:3,unreferenced:1,skipped:1});
  assert.deepEqual(report.coverage.totals,[{asset:'XLM',claimed:'0.6',paid:'0.3'}]);
  assert.deepEqual(report.coverage.uncovered,[]);
  assert.ok(report.needsReview);
});

test('inspect: an independent payee overrides a perfect invoice/payment match, not vice versa',()=>{
  const csv=`${header}\n${first}`;
  const match=compareClaims([ref],csv,payment.to);
  assert.equal(match.summary.exceptions,0);
  const other=compareClaims([ref],csv,payment.from);
  assert.deepEqual(other.rows[0].issues,['unexpected_recipient']);
  assert.ok(reviewCsv(other,'archive').includes(`${payment.from},unexpected_recipient,no`));
  assert.throws(()=>compareClaims([ref],csv,'invoice-id'));
});

test('inspect: the exported payment reference is not an independent bill',()=>{
  const rpt=compareClaims([ref],paymentTemplate(ref));
  assert.equal(rpt.summary.matched,0);
  assert.ok(rpt.rows.every(r=>r.issues.includes('reference_only')));
});

test('portable page is generated from the same inspector functions and signed example inputs',async()=>{
  const {buildPage}=await import('../scripts/inspector-page.mjs');
  assert.ok(await buildPage()===await readFile(path('inspector.html'),'utf8'),'Run npm run build:inspector');
});

test('inspect: full coverage flags a missing payment, but not a return to another account',()=>{
  const subset=[header,first,other[0]].join('\n');
  assert.equal(compareClaims([ref],subset,payment.to).needsReview,false);
  assert.throws(()=>compareClaims([ref],subset,'',true),/expected recipient/);
  const report=compareClaims([ref],subset,payment.to,true);
  assert.equal(report.summary.matched,2);
  assert.equal(report.needsReview,true);
  assert.deepEqual(report.coverage.totals,[{asset:'XLM',claimed:'0.15',paid:'0.3'}]);
  assert.deepEqual(report.coverage.uncovered.map(op=>op.op),[3]);
  assert.equal(reviewCsv(report,'archive').match(/unreferenced_in_scope/g).length,1);
  const covered=compareClaims([ref],subset+'\n'+other[1],payment.to,true);
  assert.equal(covered.needsReview,false);
  assert.deepEqual(covered.coverage.uncovered,[]);
  assert.equal(covered.summary.unreferenced,1);
});

test('inspect: net-zero discrepancy remains reviewable; mixed issuers do not net out',()=>{
  const csv=[header,first,other[0],other[1]].join('\n');
  const adjusted=csv.replace(',0.15',',0.14').replace(',0.05',',0.06');
  const report=compareClaims([ref],adjusted,payment.to,true);
  assert.deepEqual(report.coverage.totals,[{asset:'XLM',claimed:'0.3',paid:'0.3'}]);
  assert.ok(report.needsReview && report.summary.exceptions===2);
  const mixed=compareClaims([ref],csv.replace('XLM',`USD:${payment.to}`).replace('XLM',`USD:${payment.from}`),payment.to,true);
  assert.equal(mixed.coverage.totals.length,3);
  assert.deepEqual(mixed.coverage.totals.map(t=>t.paid),['0','0','0.3']);
  assert.ok(mixed.needsReview);
});

test('inspect: public key checksums agree with the SDK for parties, recipient pin and asset issuer',()=>{
  const bad=payment.to.slice(0,-1)+(payment.to.endsWith('A')?'B':'A');
  for (const key of [payment.to,payment.from,bad,'G'.repeat(56),payment.to.toLowerCase(),...Array.from({length:8},()=>Keypair.random().publicKey())])
    assert.equal(isPublicAccount(key),StrKey.isValidEd25519PublicKey(key));
  assert.equal(isPublicAccount(bad),false);
  for (const account of [payment.from,payment.to])
    assert.throws(()=>single(first.replace(account,bad)),/checksum/);
  assert.throws(()=>single(first.replace('XLM','USD:'+bad)),/issuer/);
  assert.throws(()=>compareClaims([ref],repeat.csv,bad,true),/G address/);
  for (const replacement of [{to:bad},{from:bad,source_account:bad},{asset_issuer:payment.to},
    {asset_type:'credit_alphanum4',asset_code:'USD',asset_issuer:bad}]) {
    const copy=structuredClone(records);Object.assign(copy[0],replacement);
    assert.throws(()=>fromHorizon(ref.hash,tx,copy));
  }
});
