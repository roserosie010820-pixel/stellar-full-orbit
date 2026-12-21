import { detachedUsage } from './meter.js';
import { $, icon, safe, xlm, short, link, show, modal, toast, error, api, run, saveFile } from './common.js';

const examples = { overbill: 'Overbilled', 'equal-total': 'Same total', corrected: 'Corrected' };
const issues = {
  match: 'Matched', duplicate: 'Duplicate', blocked: 'Blocked by cap', price: 'Price differs',
  missing: 'Missing charge', not_in_plan: 'Not approved',
};
const workspace = $('invoice-view');
let active, revision = 0, onDemo;

async function open(name) {
  if (!name && active) return;
  name ??= 'overbill';
  const ticket = ++revision;
  if (!active) workspace.textContent = 'Reading the signed example…';
  try {
    const { bundle, csv } = await api(`demo-invoice/${name}`);
    const result = await api('invoice', { bundle, csv });
    if (ticket === revision) display({ bundle, csv, name, result });
  } catch (e) {
    if (ticket !== revision) return;
    if (!active) {
      workspace.innerHTML = '<p class="error">The public example could not be checked.</p><button class="outline" id="bill-retry">Retry</button>';
      run('bill-retry', () => open(name));
    }
    error(e);
  }
}

function lineMarkup(item, calls) {
  const title = calls.find(c => c.tool === item.tool)?.label ?? item.tool;
  const origin = item.row ? `Row ${item.row}` : 'No invoice row';
  const target = item.operation ? `Op ${item.operation}` : 'No matching op';
  return `<tr class="${item.reason === 'match' ? '' : 'flag'}">
    <td><b>${safe(title)}</b><small>${origin} · ${target}</small></td>
    <td>${xlm(item.billed)}</td><td>${xlm(item.signed)}</td>
    <td><span class="finding">${issues[item.reason]}</span></td></tr>`;
}

function summary(r, count) {
  const amount = r.matches ? r.signed : r.excess === '0' ? r.shortfall : r.excess;
  const label = r.matches ? 'Matched charges' : r.excess === '0' ? 'Missing value' : 'Excess charges';
  const subtitle = r.matches ? 'All line items match' : `${count} ${count === 1 ? 'line needs' : 'lines need'} review`;
  return `<div class="heading verdict-title"><h3>${icon('shield')}Audit result</h3>
    <span class="tag ${r.online ? 'green' : ''}" id="invoice-status">${r.online ? 'Confirmed on Testnet' : 'Signed · Not checked online'}</span></div>
    <div class="score ${r.matches ? 'clear' : ''}">
    <div>${icon(r.matches ? 'check' : 'stop')}${subtitle}</div>
    <div class="score-amount">${xlm(amount)} <small>XLM</small></div>
    <strong>${label}</strong>
    ${!r.matches && r.billed === r.signed ? '<p>Totals agree, but the charges do not.</p>' : ''}
    </div>
    <dl class="bill-numbers">
      <div><dt>Invoiced</dt><dd>${xlm(r.billed)} XLM</dd></div>
      <div><dt>${r.online ? 'Paid on Testnet' : 'Signed payout'}</dt><dd>${xlm(r.signed)} XLM</dd></div>
      ${r.shortfall !== '0' ? `<div><dt>Underbilled</dt><dd>${xlm(r.shortfall)} XLM</dd></div>` : ''}
      <div><dt>${r.online ? 'Refunded' : 'Planned refund'}</dt><dd>${xlm(r.refund)} XLM</dd></div>
    </dl>
    <button id="invoice-live" class="primary wide">${icon('shield')}${r.online ? 'Recheck on Stellar' : 'Check on Stellar'}</button>
    <p class="caption">${r.online ? 'Already settled on Testnet. Do not pay again.' : 'Read-only · No wallet or payment'}</p>
    <p id="invoice-error" class="error" role="alert" hidden></p>
    ${r.matches ? '' : `<button class="outline wide" id="dispute-note">${icon('file')}Review dispute note</button>`}`;
}

function trace(r) {
  return `<section class="card bill-trace">
    <div class="heading"><h3>${icon('shield')}Settlement trail</h3>
      <button class="subtle" id="signed-review">${icon('file')}See signed review ${icon('arrow')}</button>
    </div>
    <div class="bill-steps">
      <div><small>01  /  Fund review</small><b>${xlm(r.cap)} XLM</b>${link({hash:r.open})}</div>
      <div><small>02  /  Pay tool provider</small><b>${xlm(r.signed)} XLM</b>${link({hash:r.close})}</div>
      <div><small>03  /  Return to buyer</small><b>${xlm(r.refund)} XLM</b><span>In settlement · task closes</span></div>
    </div>
    <p>${r.online ? `Horizon · Ledgers ${r.ledger.open} and ${r.ledger.close} · ${xlm(r.ledger.fees)} XLM fees outside cap · Checked ${safe(new Date(r.checkedAt).toLocaleString('en-US'))}` : 'Report and signatures match. Check on Stellar to verify both transactions, fees and balances.'}</p>
    <details><summary>Reference IDs</summary>
      <p>Review: ${r.reviewId}<br>Memo fingerprint: ${r.fingerprint}<br>Provider: ${safe(r.provider)}<br>Invoice SHA-256: ${r.invoiceSha256}</p>
    </details></section>`;
}

function display(state) {
  active = state;
  const { bundle, result: r, name, csv } = state;
  const count = r.lines.filter(l => l.reason !== 'match').length;
  const controls = Object.entries(examples).map(([id,title]) =>
    `<button data-example="${id}" aria-pressed="${name === id}">${title}</button>`).join('');
  workspace.innerHTML = `<div class="bill-heading">
    <img class="bill-graphic" src="/cargo.svg" alt="">
    <div><div class="overline"><span></span>Tool fees · Stellar Testnet</div><h1>Invoice check</h1>
    <p>Check every tool charge against a signed Stellar payment.</p></div>
    <div class="tools"><button id="invoice-import">${icon('upload')}Open files</button><button id="invoice-export">${icon('down')}Export audit</button></div>
    </div>
    <div class="case-line"><span>${name ? 'Sample invoices' : 'Try a sample'}</span><div class="case-buttons" role="group" aria-label="Sample invoice">${controls}</div>
    <button id="try-hold">${icon('shield')}Try a payment hold ${icon('arrow')}</button></div>
    <div class="layout">
      <section class="card bill-table">
        <div class="heading"><h3>${name ? 'Sample bill' : 'Imported bill'} <small>· XLM</small></h3>
          <button id="invoice-csv" class="subtle">${icon('down')}Invoice CSV</button></div>
        <p>${name ? 'Synthetic charges · V1 signed proof' : 'Local files · Signed proof'} #${r.reviewId.slice(0,8).toUpperCase()}</p>
        <div class="tablewrap"><table aria-label="Invoice lines in test XLM"><thead><tr><th>Review step</th><th>Billed</th><th>${r.online ? 'Paid' : 'Signed'}</th><th>Finding</th></tr></thead>
        <tbody>${r.lines.map(l => lineMarkup(l, bundle.analysis.report.calls)).join('')}</tbody></table></div>
        <p class="line-note">Row = invoice CSV line. Op = payment in the settlement transaction. Each operation can match only once.</p>
        <a href="#batch" class="batch-link">${icon('copy')}Check for duplicates across bills ${icon('arrow')}</a>
      </section>
      <aside class="card bill-outcome" aria-live="polite">${summary(r,count)}</aside>
    </div>${trace(r)}`;
  for (const key of Object.keys(examples)) {
    const button = workspace.querySelector(`[data-example="${key}"]`);
    button.onclick = async () => {
      await open(key);
      workspace.querySelector(`[data-example="${key}"]`)?.focus({ preventScroll: true });
    };
  }
  run('try-hold', () => onDemo());
  run('dispute-note', () => dispute(r));
  run('signed-review', () => signedReview(bundle,r));
  run('invoice-import', () => upload(bundle));
  run('invoice-csv', () => saveFile(`invoice-${name || r.reviewId}.csv`,csv,'text/csv'));
  run('invoice-export', () => {
    saveFile(`audit-${r.reviewId.slice(0,8)}-${r.invoiceSha256.slice(0,8)}.json`,JSON.stringify(r,null,2),'application/json');
    toast('Audit exported. Includes public IDs and amounts, not supplier quotes.');
  });
  run('invoice-live', async () => {
    const button = $('invoice-live');
    const ticket = ++revision;
    button.disabled = true;
    button.textContent = 'Checking Horizon…';
    $('invoice-error').hidden = true;
    try {
      const result = await api('invoice', { bundle, csv, online:true });
      if (ticket !== revision) return;
      display({ ...state, result });
      $('invoice-live').focus({preventScroll:true});
    } catch (e) {
      if (ticket !== revision) return;
      // Do not keep an old success badge after a failed refresh.
      const { ledger, checkedAt, ...offline } = r;
      display({ ...state, result: { ...offline, online: false } });
      $('invoice-error').textContent = `Live check failed. ${e.message}`;
      $('invoice-error').hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = 'Check on Stellar';
    }
  });
}

// Deliberately separate from Review: an imported signed envelope is never a payment input.
function signedReview(bundle, r) {
  const { report } = bundle.analysis;
  const { rank, dedupe } = report.outputs;
  const cost = rank ? (rank.costs[0].total / 100).toLocaleString('en-US', { style:'currency',currency:'USD' }) : null;
  const description = rank ? `${rank.leader || 'Tied lowest'} · ${cost} delivered` : 'No ranking within this cap';
  const rows = report.calls.map((call,index) => {
    const blocked = call.status === 'blocked';
    return `<div><span>${safe(call.label)}<small>${blocked ? 'Blocked before execution' : `Settlement op ${index+1}`}</small></span>
      <b>${blocked ? 'Not billed' : xlm(call.price)+' XLM'}</b></div>`;
  }).join('');
  show('Signed quote review', `<p>Review #${r.reviewId.slice(0,8).toUpperCase()} · ${r.online ? 'Checked on Testnet' : 'Signatures only'}</p>
    <div class="review-lead"><b>${safe(description)}</b><p>${report.outputs.validate.length} quote rows${dedupe ? ` · ${dedupe.quotes.length} unique offers` : ''} · ${xlm(r.cap)} XLM cap</p></div>
    <div class="bill signed-calls">${rows}</div>
    <p>Both transaction memos bind ${bundle.analysis.meter?'the provider bill and report':'this report'}. The temporary account authorizes only the signed settlement.</p>
    <p class="digest-line">${r.fingerprint}</p>
    <details><summary>Source quotes · may be confidential</summary><pre>${safe(report.csv)}</pre></details>
    <button id="signed-download" class="outline wide">${icon('down')}Export proof with source quotes</button>`);
  run('signed-download', () => saveFile(`proof-${r.reviewId.slice(0,8)}.json`, JSON.stringify(bundle,null,2), 'application/json'));
}

function dispute(r) {
  const lines = r.lines.filter(l => l.reason !== 'match').map(l => {
    const id = l.row === null ? 'Missing row' : `Row ${l.row}`;
    const reference = l.operation ? `settlement op ${l.operation}` : 'no matching payment';
    return `${id} / ${l.tool}: ${issues[l.reason]}. Billed ${xlm(l.billed)}, expected ${xlm(l.signed)} XLM (${reference}).`;
  });
  const note = [
    `Please reconcile the tool charges for review ${r.reviewId}.`, '',
    `Stellar Testnet only. Invoiced ${xlm(r.billed)} XLM; signed payout ${xlm(r.signed)} XLM.`,
    `Excess: ${xlm(r.excess)} XLM. Shortfall: ${xlm(r.shortfall)} XLM.`, '', ...lines, '',
    r.online ? `Checked Testnet ledgers ${r.ledger.open} and ${r.ledger.close} at ${r.checkedAt}.` : 'Signatures checked offline. Payment not confirmed.',
    `Provider: ${r.provider}`, `Settlement: ${r.close}`, `Invoice SHA-256: ${r.invoiceSha256}`, '',
    'Please send a corrected itemization or explain these differences. This note does not authorize a payment.',
  ].join('\n');
  show('Dispute note', `<p>Draft only. No message is sent. Includes payment references, not supplier quotes.</p>
    <pre class="note-copy">${safe(note)}</pre><button class="primary wide" id="note-download">${icon('down')}Download note</button>`);
  run('note-download', () => saveFile(`dispute-${r.invoiceSha256.slice(0,8)}.txt`,note,'text/plain'));
}

// Both inputs stay in memory; the API never stores a bill or submits a payment.
function upload(initial, onSuccess) {
  show('Match an invoice', `<p>One Testnet settlement per CSV. Use your own trusted proof, not one supplied only by the biller.</p>
    <div class="fields"><label for="invoice-proof">Signed review</label><button class="subtle" id="bill-template">${icon('down')}Expected CSV</button></div>
    <label class="drop">${icon('file')}Choose proof JSON<input id="invoice-proof" class="hidden-input" type="file" accept=".json"></label>
    <p id="proof-file">Selected: review #${initial.analysis.report.id.slice(0,8).toUpperCase()}</p>
    <div class="fields"><label for="bill-file">Provider invoice</label><small>16 KiB max</small></div>
    <label class="drop">${icon('upload')}Choose invoice CSV<input id="bill-file" class="hidden-input" type="file" accept=".csv"></label>
    <p id="bill-file-name">No invoice selected</p>
    <button class="primary wide" id="compare-bill" disabled>Match locally ${icon('arrow')}</button>
    <p class="caption">Expected CSV is a template, not a bill from a provider.</p>
    <button id="usage-switch" class="outline wide">${icon('shield')}Before payment: check signed usage</button>`);
  run('usage-switch', detachedUsage);
  const proofFile = $('invoice-proof'), billFile = $('bill-file'), compare = $('compare-bill');
  const read = async (file, limit) => {
    if (!file || file.size > limit) throw new Error('Choose a proof under 580 KB and an invoice up to 16 KiB.');
    return new TextDecoder('utf-8', { fatal:true, ignoreBOM:true }).decode(await file.arrayBuffer());
  };
  async function getProof() {
    const file = proofFile.files[0];
    if (!file) return initial;
    const text = await read(file,580000);
    try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw new Error('Choose a valid signed proof JSON file.'); }
  }
  proofFile.onchange = () => {
    $('proof-file').textContent = proofFile.files[0]?.name || `Selected: review #${initial.analysis.report.id.slice(0,8).toUpperCase()}`;
    $('error').hidden = true;
  };
  billFile.onchange = () => {
    $('bill-file-name').textContent = billFile.files[0]?.name || 'No invoice selected';
    compare.disabled = !billFile.files.length;
    $('error').hidden = true;
  };
  run('bill-template',async () => {
    const { csv } = await api('invoice-template', { bundle: await getProof() });
    if (compare.isConnected && modal.open) saveFile('expected-payments.csv',csv,'text/csv');
  });
  run('compare-bill',async () => {
    proofFile.disabled = billFile.disabled = compare.disabled = true;
    try {
      const bundle = await getProof();
      const csv = await read(billFile.files[0],16384);
      const result = await api('invoice',{bundle,csv});
      if (!compare.isConnected || !modal.open) return;
      revision++;
      display({bundle,csv,result});
      modal.close();
      onSuccess?.();
      workspace.scrollIntoView({block:'start'});
    } finally {
      proofFile.disabled = billFile.disabled = compare.disabled = false;
    }
  });
}

export const invoices = { open, upload, proof: () => active?.bundle, onHold: callback => { onDemo = callback; } };
