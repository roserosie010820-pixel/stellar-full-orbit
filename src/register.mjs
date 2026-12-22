// A local reviewer records whole, exactly matched claims. This is not a
// payment ledger: no account, amount, filename, quote or approval is stored.
import { isDeepStrictEqual } from 'node:util';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { digest } from './quotes.mjs';
import { parseXlm, formatXlm } from './accounting.mjs';
import { auditBatch } from './batch.mjs';

const schema = 'orbitpact-claims/1';
const network = 'Stellar Testnet';
const id = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const key = op => `${op.close}:${op.operation}`;
const initial = digest([schema,network]);
const invalid = () => { throw new Error('Invalid register. Check the network, entries and saved head.'); };
export const emptyRegister = () => ({schema,network,entries:[],head:initial});

// Canonical payloads are arrays of validated primitives. The chain catches
// inconsistent edits, not a rewrite by someone controlling the local files.
function event(previous, at, data) {
  const fields = data.type === 'record' ? ['record',data.reviewId,data.keys] : ['reverse',data.target];
  return { ...data, at, id:digest([schema,network,previous,at,...fields]) };
}

export function replayRegister(book) {
  if (book?.schema !== schema || book.network !== network || !Array.isArray(book.entries) ||
      Object.keys(book).length !== 4 || book.entries.length > 2000 || Buffer.byteLength(JSON.stringify(book)) > 1500000) invalid();
  const active = new Map(), records = new Map();
  let head = initial;
  for (const entry of book.entries) {
    if (typeof entry?.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) ||
        new Date(entry.at).toISOString() !== entry.at) invalid();
    const {type,at} = entry;
    let data;
    if (type === 'record') {
      const {reviewId,keys} = entry;
      if (!id(reviewId) || !Array.isArray(keys) || !keys.length || keys.length > 48 ||
          keys.some((k,i) => typeof k !== 'string' || !/^[0-9a-f]{64}:[1-4]$/.test(k) ||
            (i > 0 && keys[i-1] >= k) || active.has(k))) invalid();
      data = {type,reviewId,keys};
      for (const k of keys) active.set(k,entry);
      records.set(entry.id,entry);
    } else if (type === 'reverse') {
      const prior = records.get(entry.target);
      if (!prior || !id(entry.target)) invalid();
      data = {type,target:entry.target};
      for (const k of prior.keys) active.delete(k);
      records.delete(entry.target);
    } else invalid();
    if (!isDeepStrictEqual(entry,event(head,at,data))) invalid();
    head = entry.id;
  }
  if (head !== book.head) invalid();
  return {active,records};
}

// Only pass a fresh auditBatch result here. Missing *whole* operations can
// arrive next month. Neither underpricing nor a second line is a valid split.
export function compareRegister(book, report) {
  const {active} = replayRegister(book);
  if (report?.network !== network || report.schema !== 'orbitpact-batch/1') invalid();
  const claims = report.operations.filter(o => o.claims.length);
  const keys = claims.map(key).sort();
  const conflicts = [];
  let shared = 0n;
  for (const op of claims) {
    const prior = active.get(key(op));
    if (!prior) continue;
    // Count each signed operation once, even if several current rows claim it
    // at different prices. This is neither the sum billed nor a loss estimate.
    shared += parseXlm(op.signed);
    conflicts.push({close:op.close,operation:op.operation,tool:op.tool,signed:op.signed,
      claims:op.claims.map(({file,row,billed}) => ({file,row,billed})),
      at:prior.at,entry:prior.id,reviewId:prior.reviewId});
  }
  const exact = !report.extras.length && claims.length > 0 && claims.every(o => o.issue === 'match');
  const remaining = report.operations.filter(op => !op.claims.length && !active.has(key(op))).length;
  const reproduced = exact ? book.entries.filter(e => e.type === 'record' && e.reviewId === report.reviewId &&
    isDeepStrictEqual(e.keys,keys)).map(e => e.id) : [];
  return {head:book.head,entries:book.entries.length,active:active.size,reviewId:report.reviewId,
    claims:keys.length,exact,conflicts,sharedSignedXlm:formatXlm(shared),remaining,reproduced,canRecord:exact && conflicts.length === 0,
    online:false,authorization:false};
}

export function updateRegister(book, request) {
  const {records} = replayRegister(book);
  if (request?.head !== book.head) throw new Error('Register changed. Refresh the batch before confirming.');
  let data;
  if (request.action === 'record') {
    const {proofs,invoices,excluded,reviewId} = request;
    const report = auditBatch({proofs,invoices,excluded});
    if (report.reviewId !== reviewId) throw new Error('Review changed. Recheck the original inputs.');
    if (!compareRegister(book,report).canRecord) throw new Error('Resolve disputed or previously recorded claims first.');
    const keys = report.operations.filter(op => op.issue === 'match').map(key).sort();
    data = {type:'record',reviewId,keys};
  } else if (request.action === 'reverse' && records.has(request.target)) {
    data = {type:'reverse',target:request.target};
  } else throw new Error('Choose a new record or an active entry to reverse.');
  const next = event(book.head,new Date().toISOString(),data);
  const updated = {...book,entries:[...book.entries,next],head:next.id};
  // Reserve enough space to reverse every open record, even when full.
  if (data.type === 'record' && (updated.entries.length+records.size+1 > 2000 ||
      Buffer.byteLength(JSON.stringify(updated)) + 1 + 256*(records.size+1) > 1500000)) {
    throw new Error('Register full. Export this register for review.');
  }
  replayRegister(updated);
  return updated;
}

export function claimRegister(root) {
  const path = join(root,'claims.json');
  async function read() {
    let text;
    try { text = await readFile(path,'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return emptyRegister(); throw e; }
    let book;
    try { book = JSON.parse(text); } catch { invalid(); }
    replayRegister(book);
    return book;
  }
  async function change(request) {
    const book = await read();
    const next = updateRegister(book,request);
    await mkdir(root,{recursive:true});
    // An exclusive staging name locks the previous head, even across tabs or
    // processes. Never replace a newer book from a stale preview.
    const pending = `${path}.${book.head}.pending`;
    try { await writeFile(pending,JSON.stringify(next)+'\n',{flag:'wx',mode:0o600,flush:true}); }
    catch (e) {
      if (e.code === 'EEXIST') throw new Error('Register busy or interrupted. Refresh and check the local pending file.');
      throw e;
    }
    if ((await read()).head !== book.head) throw new Error('Register changed. Refresh the batch before confirming.');
    await rename(pending,path);
    return {head:next.head,action:request.action,authorization:false};
  }
  return {read,change};
}
