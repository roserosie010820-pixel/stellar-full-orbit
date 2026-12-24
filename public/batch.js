import { accountNote, $, icon, safe, xlm, short, show, modal, toast, error, api, run, saveFile } from './common.js';

import { registerPanel, wireRegister } from './register.js';

const root = $('batch-view');
const samples = {reissue:'Reissued bill', offset:'Same total', partial:'Partial overlap', split:'Valid split', repeat:'V2 duplicate', separate:'Two payouts'};
const issues = {overlap:'Across files', duplicate:'In one file', price:'Wrong price', match:'Matched',
  blocked:'Blocked by cap', not_in_plan:'Not approved', missing:'No claim'};
const tools = {validate:'Validate quotes', dedupe:'Remove duplicates', rank:'Rank delivered costs', stress:'Freight stress test'};
let active, revision = 0;

// File names are only for the person looking at this browser. All server and
// export references use the byte digest, not the path or upload position.
async function fileNames(invoices, names) {
  const labels = new Map(), copies = new Map();
  for (const [i,text] of invoices.entries()) {
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    const sha = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
    const copy = 1 + (copies.get(sha) ?? 0);
    copies.set(sha,copy);
    labels.set(`${sha}:${copy}`,names[i]);
  }
  return labels;
}

async function load(input, options = {}, dialogButton) {
  const ticket = ++revision;
  const data = await input;
  const {proofs,invoices} = data;
  const [result,labels] = await Promise.all([
    api('batch',{proofs,invoices,...options}), fileNames(invoices,data.names),
  ]);
  if (ticket !== revision || (dialogButton && (!dialogButton.isConnected || !modal.open))) return;
  if (dialogButton) modal.close();
  active = {data,...result,labels,replayed:!!options.replay};
  display(active);
}

async function open(name) {
  if (!name && active) {
    try { return await refreshRegister(); }
    catch (e) { active = undefined; root.textContent = 'Register unavailable. Reopen this batch before proceeding.'; throw e; }
  }
  name ??= 'reissue';
  if (!active) root.textContent = 'Checking each signed operation…';
  try { await load(api(`demo-batch/${name}`).then(data => ({...data,name}))); }
  catch (e) {
    if (!active) {
      root.innerHTML = '<p class="error">Unable to load the batch or local register. Check the files before retrying.</p><button id="batch-retry">Retry batch</button>';
      run('batch-retry', () => open(name));
    }
    error(e);
  }
}

const badge = n => `<span class="file-key">${String(n+1).padStart(2,'0')}</span>`;
function mapRows(r, register) {
  const prior = new Set(register.conflicts.map(c => `${c.close}:${c.operation}`));
  const claim = c => `<span class="claim">${badge(r.files.findIndex(f => f.id === c.file))} Row ${c.row}
    <strong>${xlm(c.billed)}</strong>${c.exact === false ? '<small>Price differs</small>' : ''}</span>`;
  const row = (a, refs) => {
    const seen = prior.has(`${a.close}:${a.operation}`);
    return `<div class="op-row ${a.issue === 'match' && !seen ? '' : 'op-review'}">
    <div class="op-target"><small>${a.operation ? `Op ${a.operation} · ${xlm(a.signed)} XLM` : 'No payment op'}</small>
      <b>${Object.hasOwn(tools,a.tool) ? tools[a.tool] : safe(a.tool)}</b></div>
    <div class="op-claims">${refs.map(claim).join('') || '—'}</div>
    <span class="finding">${seen ? (a.issue === 'match' ? 'On file' : `${issues[a.issue]} · On file`) : issues[a.issue]}</span></div>`;
  };
  return r.plans.map(plan => `<section class="op-set">
    <div class="op-close"><span>Settlement <code>${short(plan.close)}</code></span>
      <button class="outline" data-trace="${plan.close}">${icon('shield')}Trace on Stellar</button></div>
    <div class="op-live" aria-live="polite"></div>
    ${r.operations.filter(o => o.close === plan.close).map(o => row(o,o.claims)).join('')}
    ${r.extras.filter(o => o.close === plan.close).map(o => row(o,[o])).join('')}
  </section>`).join('');
}

function fileRows(r, labels) {
  return r.files.map((f,i) => {
    const omitted = r.excluded.includes(f.id);
    const status = f.identicalCopies > 1 ? `${f.identicalCopies} identical copies` :
      f.standaloneMatch ? 'Matches on its own' : 'Not a full match alone';
    return `<div class="file-line${omitted ? ' omitted' : ''}">
      ${badge(i)}<div><b><bdi>${safe(labels.get(f.id))}</bdi></b>
      <small>${xlm(f.billed)} XLM · ${omitted ? 'Excluded' : status}</small></div>
      <button data-file="${i}" class="subtle" aria-label="${omitted?'Restore':'Exclude'} file ${i+1}"
        ${!omitted && r.files.length-r.excluded.length === 1 ? 'disabled' : ''}>${omitted ? 'Restore' : 'Exclude'}</button></div>`;
  }).join('');
}

// Live status belongs only to this exact settlement and this rendered view.
// Do not copy it into exported offline calculations or retain stale links.
async function trace(button, proofs) {
  const section = button.closest('.op-set');
  const note = section.querySelector('.op-live');
  const close = button.dataset.trace;
  const bundle = proofs.find(b => b.plan.close.hash === close);
  button.disabled = true;
  note.textContent = 'Checking signed payments, fees and balances against Horizon…';
  section.querySelectorAll('.op-id').forEach(a => a.remove());
  try {
    const read = await api('trace',{bundle});
    if (!button.isConnected) return;
    if (!read.history || read.close !== close) throw new Error('Wrong settlement.');
    const rows = section.querySelectorAll('.op-target');
    const anchor = op => `<a class="op-id" href="https://horizon-testnet.stellar.org/operations/${op.id}" target="_blank" rel="noreferrer">${op.id}${icon('external')}</a>`;
    const tail = [];
    for (const op of read.operations) {
      if (op.tool === 'merge' || op.tool === 'refund') {
        tail.push(`${op.tool === 'merge' ? 'Merge' : 'Refund '+xlm(op.amount)} ${anchor(op)}`);
      } else rows[op.operation-1].insertAdjacentHTML('beforeend',anchor(op));
    }
    note.innerHTML = `<b>Testnet ledger ${read.ledger} · ${read.operations.length} operations confirmed</b>
      <b class="${read.online ? '' : 'snapshot-warning'}">${accountNote(read.balanceStatus)}</b>
      <span>Horizon · ${safe(new Date(read.checkedAt).toLocaleString('en-US'))} · ${tail.join(' · ')}</span>`;
  } catch (e) {
    section.querySelectorAll('.op-id').forEach(a => a.remove());
    note.textContent = `Not confirmed online. ${e.message}`;
  } finally { button.disabled = false; }
}

// This is a prompt to ask the requester, not evidence of a duplicate charge.
function workNotice(groups = []) {
  if (!groups.length) return '';
  return `<section class="work-notice" aria-label="Work to clarify">
    <b>Same work, different settlements</b>
    ${groups.map(g => `<p>${g.closes.length} signed plans have the same parsed quotes and all ${g.steps.length} step ${g.steps.length === 1 ? 'result' : 'results'} in common.</p>
      <p>Buyer accounts: ${g.buyers} · Tool accounts: ${g.providers}</p>
      <p><code>${g.closes.map(short).join(' / ')}</code></p>`).join('')}
    <p>Ask who requested each run and why. Equal results alone do not prove a duplicate purchase.</p>
    <button class="outline" id="work-note">${icon('file')}Review question</button>
  </section>`;
}

function askRequester(r) {
  const text = ['OrbitPact | Request for clarification', `Batch: ${r.batchId}`, '',
    ...r.repeatedWork.flatMap((g,i) => [
      `Group ${i+1}: same parsed quotes and outputs for ${g.steps.join(', ')}.`,
      `Buyer accounts: ${g.buyers}. Tool accounts: ${g.providers}.`,
      ...g.closes.map(c => `Testnet close: ${c}`), '']),
    'Which request or purchase order explains each run? Was the repeat intentional?',
    'This offline comparison does not confirm ledger inclusion, duplicate billing or authorization.'].join('\n');
  show('Review question', `<p>Draft only. No message is sent. Includes settlement references, not quotes or filenames.</p>
    <pre class="note-copy">${safe(text)}</pre><button class="primary wide" id="save-question">${icon('down')}Download question</button>`);
  run('save-question', () => saveFile(`question-${r.batchId.slice(0,12)}.txt`,text,'text/plain'));
}

// This panel belongs only to the untouched bundled case. A local file or
// exclusion with the same totals must never inherit the archived result.
function paidAuditPanel() {
  return `<section class="paid-audit" aria-labelledby="paid-title">
    <div class="paid-head"><div><b class="paid-kicker">MPP · Recorded Testnet payment</b>
      <h2 id="paid-title">What did the 0.01 XLM audit fee buy?</h2>
      <p>A demo script paid for this audit, not the bill. Check the signed result without paying again.</p></div>
      <button id="paid-replay" class="outline">${icon('shield')}Verify offline</button></div>
    <div id="paid-outcome" role="status" aria-live="polite"></div>
  </section>`;
}

async function replayPaidAudit(report) {
  const button = $('paid-replay');
  const out = $('paid-outcome');
  button.disabled = true;
  out.textContent = 'Checking the transfer and recomputing both invoices…';
  try {
    const proof = await api('mpp-proof');
    if (!button.isConnected) return;
    if (proof.reviewId !== report.reviewId || proof.authorization !== false || proof.online !== false) {
      throw new Error('Different review');
    }
    const s = proof.summary;
    out.innerHTML = `<div class="paid-steps">
      <div><b>01 · Payer signed</b><p>${safe(xlm(proof.amountXlm))} Test XLM · ledger ${safe(proof.ledger)}. The transfer matches the archived event and operation result.</p></div>
      <div><b>02 · Payee signed</b><p>The recipient signed the request ID and result digest. The receipt itself is unsigned.</p></div>
      <div><b>03 · Result reproduced</b><p>${safe(s.overlappingOperations)} shared operations. ${safe(xlm(s.excessXlm))} XLM over, ${safe(xlm(s.shortfallXlm))} short. <strong>Bill still needs review.</strong></p></div>
    </div>
    <details class="paid-refs"><summary>Evidence &amp; limits · ${safe(short(proof.transactionHash))}</summary>
      <p>Offline replay does not confirm live ledger inclusion. The payee did not sign the payment hash, fee or invoice files. The audit result is not on-chain.</p>
      <dl>${[['Fee transaction', proof.transactionHash], ['Network fee', `${proof.networkFeeStroops} stroops`],
        ['Request', proof.requestId], ['Payer', proof.payer], ['Payee', proof.recipient],
        ['Result SHA-256', proof.resultSha256], ['Local review', proof.reviewId]]
        .map(([label,value]) => `<dt>${label}</dt><dd><code>${safe(value)}</code></dd>`).join('')}</dl></details>`;
  } catch {
    out.textContent = 'Not verified. Check the original sample and the local proof files before retrying.';
  } finally {
    button.disabled = false;
  }
}

async function refreshRegister() {
  if (!active) return;
  await load(active.data,active.replayed ? {replay:active.report} : {excluded:active.report.excluded});
}

function display({data,report:r,csv,labels,replayed,register}) {
  const s = r.summary;
  const unchanged = !r.excluded.length;
  const balanced = !s.matches && s.billed === s.signed;
  const both = r.plans.length === 1 && r.files.length === 2 && r.files.every(f => f.standaloneMatch) && unchanged && s.overlaps;
  const distinct = r.repeatedWork?.length && s.matches;
  const claimed = register.conflicts.length;
  const title = claimed ? (register.conflicts.every(c => register.reproduced.includes(c.entry)) && s.matches ? 'This review is already on file.' : 'These fees appeared in an earlier batch.') : distinct ? 'The lines match. Why repeat the work?' : both ? 'Two bills. One payout plan.' : balanced ? 'Same total. Different work.' : s.matches ? 'Every charge has its own operation.' : 'Review the unmatched charges.';
  const message = claimed ? 'Check the earlier record before accepting these lines. A second claim is not a second payment.' : distinct ? 'No payment operation is shared, but the same results appear in different signed plans.' : both ? 'Each bill matches alone. Together they claim the same signed operations twice.' :
    balanced ? 'The total looks right. Excess claims hide an equal shortfall on other steps.' :
    s.matches ? 'Each signed fee is claimed once, at the expected price.' : 'Check the flagged rows. Missing charges never offset excess claims.';
  const total = (label,value) => `<div><small>${label}</small><b>${xlm(value)} <span>XLM</span></b></div>`;
  root.innerHTML = `<div class="bill-heading batch-heading"><div><div class="overline"><span></span>Batch review · Stellar Testnet</div>
    <h1>${title}</h1><p>${message}</p></div><button class="accent" id="batch-upload">${icon('upload')}Open batch</button></div>
    <div class="case-line"><span>${data.name ? 'Samples' : 'Try a sample'}</span>
      <div class="case-buttons" role="group" aria-label="Sample batch">${Object.entries(samples).map(([name,label]) =>
        `<button data-batch="${name}" aria-pressed="${data.name === name}">${label}</button>`).join('')}</div>
      <span class="batch-proof">${icon('shield')}Signatures checked · Local audit</span></div>
    ${registerPanel(register,data.name)}
    <div class="batch-stats card ${s.matches && !claimed ? 'clean' : ''}" aria-live="polite">
      <div><small>${distinct ? 'Check repeated work' : s.matches ? 'This batch only' : 'Needs review'}</small><b>${distinct ? 'Lines match' : s.matches ? (claimed ? 'Lines match here' : 'All matched') : s.overlaps ?
        `${s.overlaps} shared ${s.overlaps === 1?'operation':'operations'}` : `${s.exceptions} ${s.exceptions === 1?'finding':'findings'}`}</b></div>
      ${total('Claimed',s.billed)}${total('Signed once',s.signed)}${total('Excess',s.excess)}${total('Shortfall',s.shortfall)}
    </div>
    ${data.name === 'offset' && unchanged ? paidAuditPanel() : ''}
    <div class="layout batch-grid"><section class="card claim-map"><div class="heading"><h3>${icon('grid')}Payment operations</h3>
      <button class="subtle" id="batch-csv">${icon('down')}Line CSV</button></div>
      <p>Each fee comes from one signed operation. The numbered labels identify invoice files and rows.</p>
      ${mapRows(r,register)}<p>Refunds, account merges and network fees are not billable steps.</p></section>
    <aside class="card batch-files"><div class="heading"><h3>${icon('file')}Invoice files</h3>
      <span class="tag">${data.name ? 'Synthetic bills' : 'Local files'}</span></div>
      ${fileRows(r,labels)}${workNotice(r.repeatedWork)}
      <div class="resolution ${s.matches && !claimed ? 'ok' : ''}"><b>${replayed ? 'Review reproduced' : unchanged ? 'No files excluded' : `${r.excluded.length} excluded by reviewer`}</b>
      <p>${unchanged ? s.overlaps ? 'Ask the issuer which charges belong. Excluding a file never removes its signed obligations.' : 'Review JSON covers these files only. Prior claims are in the separate register.' :
        `Originally ${xlm(r.original.billed)} XLM claimed · ${r.original.overlaps} shared ops. The original rows remain in the review JSON.`}</p></div>
      <button id="batch-export" class="primary wide">${icon('down')}Export review JSON</button>
      <button id="batch-replay" class="outline wide">${icon('shield')}Replay saved review</button>
      <p class="caption">Offline exports · A repeated claim does not prove a second transfer.</p></aside></div>
    <details class="card batch-details"><summary>File IDs &amp; settlement references</summary>
      <p>Batch: ${r.batchId}<br>Review: ${r.reviewId}</p>
      ${r.files.map((f,i) => `<p>${badge(i)} ${f.id} · settlement ${short(f.close)}</p>`).join('')}
      ${r.plans.map(p => `<p>Funding: ${p.open}<br>Settlement: ${p.close}</p>`).join('')}
      <p>Trace on Stellar reads one proof at a time. Changing files clears these checks. Review JSON covers only these inputs. The separate register checks prior records in this workspace.</p></details>`;
  for (const button of root.querySelectorAll('[data-trace]')) button.onclick = () => trace(button,data.proofs);
  for (const el of root.querySelectorAll('[data-batch]')) el.onclick = async () => {
    await open(el.dataset.batch);
    root.querySelector(`[data-batch="${el.dataset.batch}"]`)?.focus({preventScroll:true});
  };
  for (const button of root.querySelectorAll('[data-file]')) button.onclick = async () => {
    const index = Number(button.dataset.file);
    const id = r.files[index].id;
    const excluded = r.excluded.includes(id) ? r.excluded.filter(x => x !== id) : [...r.excluded,id];
    root.querySelectorAll('[data-file]').forEach(el => {el.disabled = true;});
    try {
      await load(data, {excluded});
      root.querySelector(`[data-file="${index}"]`)?.focus({preventScroll:true});
    } catch (e) { if (button.isConnected) display(active); error(e); }
  };
  wireRegister({data,report:r,register,open,refresh:refreshRegister});
  run('paid-replay', () => replayPaidAudit(r));
  run('work-note', () => askRequester(r));
  run('batch-upload', () => importFiles(false));
  run('batch-replay', () => importFiles(true));
  run('batch-export', () => saveFile(`review-${r.reviewId.slice(0,12)}.json`,JSON.stringify(r,null,2),'application/json'));
  run('batch-csv', () => saveFile(`lines-${r.reviewId.slice(0,12)}.csv`,csv,'text/csv'));
}

async function read(file,limit,json) {
  if (!file || file.size > limit) throw new Error(`Choose a file up to ${limit} bytes.`);
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:!json}).decode(await file.arrayBuffer());
  return json ? JSON.parse(text) : text;
}

function importFiles(replayOnly) {
  const picker = (id,label,ext,many=true) => `<label class="drop">${icon('upload')}${label}<input type="file" class="hidden-input" id="${id}" accept=".${ext}" ${many?'multiple':''}></label><p id="${id}-count">None selected</p>`;
  show(replayOnly ? 'Replay saved review' : 'Open batch', replayOnly ?
    `<p>Recompute a review against the files currently open. To use a different input set, open that batch first.</p>${picker('past-review','Review JSON','json',false)}
    <p>A match checks the calculation, not the identity of the reviewer.</p>` :
    `<p>Use your own trusted signed proofs, not just the biller’s copies. Invoices must follow the OrbitPact CSV format.</p>
    ${picker('batch-proofs','Signed proofs · 1–12 JSONs','json')}${picker('batch-bills','Invoices · 1–32 CSVs','csv')}
    <p>One settlement per CSV · 16 KiB each · 400 rows total. Files stay on this machine. Nothing is added to History.</p>`);
  $('content').insertAdjacentHTML('beforeend',`<button class="primary wide" id="batch-run" disabled>${replayOnly ? 'Recompute & compare' : 'Review locally'} ${icon('arrow')}</button>`);
  const button = $('batch-run');
  const inputs = [...$('content').querySelectorAll('input')];
  for (const el of inputs) el.onchange = () => {
    $('error').hidden = true;
    $(`${el.id}-count`).textContent = `${el.files.length} selected`;
    button.disabled = inputs.some(i => !i.files.length);
  };
  run('batch-run', async () => {
    button.disabled = true;
    inputs.forEach(i => {i.disabled = true;});
    try {
      if (replayOnly) {
        const replay = await read(inputs[0].files[0],500000,true);
        if (!replay || typeof replay !== 'object') throw new Error('Choose a review JSON.');
        if (button.isConnected && modal.open) await load(active.data,{replay},button);
      } else {
        const proofs = [...inputs[0].files], files = [...inputs[1].files];
        if (proofs.length > 12 || files.length > 32) throw new Error('Use up to 12 proofs and 32 invoices.');
        const data = {proofs:await Promise.all(proofs.map(f => read(f,580000,true))),
          invoices:await Promise.all(files.map(f => read(f,16384,false))), names:files.map(f => f.name)};
        if (button.isConnected && modal.open) await load(data,{},button);
      }
      if (!modal.open && !button.isConnected) root.scrollIntoView({block:'start'});
    } catch (e) {
      if (button.isConnected && modal.open) error(e instanceof SyntaxError ? new Error('Use valid JSON files.') : e);
    } finally {
      button.disabled = false;
      inputs.forEach(i => {i.disabled = false;});
    }
  });
}

function selectProof(verify) {
  const proofs = active?.data.proofs;
  if (!proofs) return toast('Open a batch first.');
  if (proofs.length === 1) return verify(proofs[0]);
  show('Choose a signed proof',proofs.map((b,i) => `<button class="outline wide" data-proof="${i}">Settlement ${short(b.plan.close.hash)}</button>`).join(''));
  for (const button of $('content').querySelectorAll('[data-proof]')) button.onclick = () => verify(proofs[Number(button.dataset.proof)]);
}

export const batches = {open,selectProof,fromInvoice:data => load(data)};
