import { accountNote, $, icon, safe, xlm, short, link, modal, toast, show, error, api, saveFile, run } from './common.js';
import { receiptView } from './receipt.js';
import { batches } from './batch.js';
import { invoices } from './invoice.js';
import { showMeter } from './meter.js';

const usd = cents => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 ? 2 : 0 });
let example, current, isSample, sending = false, settlementEnabled = false;
const checkedLive = new Set();
// Two different signers can sign plans for the same report. Bind UI state to this exact pair and receipt.
const proofKey = bundle => JSON.stringify([bundle.plan?.open.hash, bundle.plan?.close.hash, bundle.receipts]);

function view(name) {
  for (const id of ['review','invoice','batch','receipt']) {
    $(`${id}-view`).hidden = id !== name;
    const button = $(`${id}-tab`);
    button.classList.toggle('current', id === name);
    if (id === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  const hash = `#${name}`;
  if (location.hash !== hash) window.history.replaceState(null, '', location.pathname + hash);
  const titles = {receipt:'Settlement receipt',invoice:'Invoice check', review:'Quote review', batch:'Batch review'};
  document.title = `OrbitPact — ${titles[name]}`;
}

function source() {
  const { csv } = current.analysis.report;
  show('Source quotes', `<p>Original input · local copy</p><pre>${safe(csv)}</pre><button class="primary wide" id="reuse">Edit as new review ${icon('arrow')}</button>`);
  run('reuse', () => edit(csv, current.analysis.report.cap));
}
function focusReview() {
  const target = $('exercise').hidden ? $('summary') : $('exercise');
  target.tabIndex = -1;
  target.focus({ preventScroll:true });
  target.scrollIntoView({block:'start',behavior:'instant'});
}

function render(bundle, sample = false) {
  current = bundle;
  isSample = sample;
  const { analysis: { report: r, fingerprint }, plan, receipts } = bundle;
  const { validate, dedupe, rank, stress } = r.outputs;
  const count = validate.length;
  const dup = dedupe?.repeats.length ?? 0;
  const verified = receipts && checkedLive.has(proofKey(bundle));
  const held = bundle.gate?.matches === false;
  const guided = bundle.purpose === 'local-dispute';
  $('quote-hero').hidden = guided;
  $('exercise').hidden = !guided;
  if (guided) {
    const step = !held ? 3 : bundle.proposal ? 2 : 1;
    $('exercise').innerHTML = `<div><span>LOCAL EXERCISE &nbsp; / &nbsp; TEST BILL</span>
      <h1>${['Would you pay this bill?', 'Check the revised charges', 'Corrected, not paid'][step-1]}</h1></div>
      <ol aria-label="Dispute progress">${['Hold','Review','Accept'].map((text,i) =>
        `<li ${i+1===step?'aria-current="step"':''}><span>${i+1<step ? icon('check') : i+1}</span>${text}</li>`).join('')}</ol>`;
  }
  const legacy = !sample && !plan && !bundle.gate;
  const state = verified ? 'Confirmed now' : receipts ? 'Receipt saved · verify online' : plan ? 'Pending confirmation' :
    sample ? 'Local preview' : held ? 'On hold' : guided ? 'Unpaid' : legacy ? 'Legacy · read only' : 'Awaiting approval';
  showMeter(bundle, updated => {
    render(updated);
    if (!$('review-view').hidden && !modal.open) {
      focusReview();
      if (!guided) toast('Correction checked. No payment made.');
    }
  }, async () => {
    await showReceipt();
    if (!$('receipt-view').hidden) {
      window.scrollTo({top:0,behavior:'instant'});
      $('receipt-check')?.focus({preventScroll:true});
    }
  });
  const editText = sample ? 'Edit sample' : 'View input';
  $('summary').innerHTML = `<div class="row-wrap"><h2>${sample ? 'Sample comparison' : `Review #${r.id.slice(0,8).toUpperCase()}`}</h2><span class="tag ${held?'hold':verified?'green':''}">${state}</span></div>
    <div class="tools"><button id="source">${icon('file')}${editText}</button><button id="export">${icon('down')}Export proof</button></div>`;
  $('report').innerHTML = `
    <div class="heading"><h3>Supplier comparison</h3><span class="muted">${validate[0].units.toLocaleString('en-US')} units · USD</span></div>
    ${rank ? `<div class="winner"><div><p class="label">${rank.leader?'Lowest delivered cost':'Tied lowest cost'}</p><div class="headline">${safe(rank.leader || 'No single winner')}</div></div>
      <div class="cost"><b>${usd(rank.costs[0].total)}</b><p>${rank.gap ? `${usd(rank.gap)} below next quote` : 'Review tied quotes'}</p></div></div>` :
      `<div class="empty"><b>Comparison paused</b><p>The first ${r.calls.length-1} checks fit this cap. Set at least 0.30 XLM to rank suppliers.</p></div>`}
    ${rank ? `<div class="tablewrap"><table><thead><tr><th>Supplier</th><th>Goods</th><th>Freight</th><th>Delivered</th></tr></thead><tbody>${rank.costs.map((c,i) => `
      <tr><td><div class="supplier"><span class="avatar a${i%4}">${safe([...c.vendor][0].toUpperCase())}</span><div><b>${safe(c.vendor)}</b><small>${safe(c.line)}</small></div></div></td><td>${usd(c.goods)}</td><td>${usd(c.shipping)}</td><td><b>${usd(c.total)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="notes">${dedupe ? `<details><summary>${icon('copy')}${dup?`${dup} duplicate ${dup===1?'line':'lines'} excluded`:'No duplicate lines'}<small>${dedupe.quotes.length} of ${count} rows kept</small></summary>
       <p>${dup ? dedupe.repeats.map(d => `Row ${d.removed} repeats ${safe(d.line)} on row ${d.kept}.`).join(' ') : 'Every quote ID is unique.'}</p></details>`:''}
    ${stress ? `<details open><summary>${icon('shield')}Freight +25%<small>Stress test</small></summary><p>${stress.leader ? `${safe(stress.leader)} ${stress.leader===rank.leader?'stays':'is now'} lowest at ${usd(stress.costs[0].total)}.` : 'Lowest quotes are tied.'} ${stress.costs.map(c=>`${safe(c.vendor)} ${usd(c.total)}`).join(' · ')}</p></details>`:''}</div>`;
  const percent = Math.round(Number(r.due) / Number(r.cap) * 100);
  const blocked = r.calls.at(-1).status === 'blocked';
  $('budget').innerHTML = `<div class="heading"><h3>${icon('wallet')}Review budget</h3><button id="edit" class="subtle">${!sample?'New cap':'Edit cap'}</button></div>
    <div class="amount"><b>${xlm(r.due)}</b><span>/ ${xlm(r.cap)} XLM</span><small>${percent}%</small></div>
    <div class="meter"><i style="width:${percent}%"></i></div>
    <div class="refund"><span>${verified?'Confirmed return':receipts?'Saved return · recheck':plan?'Planned return':'Unused budget'}</span><b>${xlm(r.refund)} XLM</b></div>
    <div class="checks">${r.calls.map(c=>`<div class="call ${c.status}"><span class="icon">${icon(c.status==='done'?'check':'stop')}</span><span>${safe(c.label)}</span><b>${c.status==='done'?xlm(c.price):'Blocked'}</b></div>`).join('')}</div>
    ${blocked?`<p class="reason">Next check costs ${xlm(r.calls.at(-1).price)} XLM. Nothing billed for it.</p>`:''}
    <button class="primary wide" id="settle" ${sending || held || legacy || guided ? 'disabled':''}>${sending?'Confirming on Testnet…':receipts?'Verify on Stellar':plan?'Resume settlement':held?'Payment on hold':guided?'Settlement disabled':legacy?'New review required':sample?'Run metered review':'Review settlement'} ${icon(held?'stop':'arrow')}</button>
    <p class="caption">${verified?'Both ledgers and balances checked live this session':receipts?'Saved receipts are not independently checked yet':plan?'Not confirmed · Retry the same signed plan':guided?'Local exercise · No transaction':held?'Resolve disputed charges first':sample?'Run the local provider · No payment':legacy?'Edit the cap to start a signed usage review':'Test XLM only · No wallet required'}</p>`;
  $('proof').innerHTML = `<div class="card proof-bar"><span class="stamp">${icon('shield')}</span><div><strong>${held?'Held bill fingerprint':bundle.gate?'Approval fingerprint':'Review fingerprint'}</strong><p>${short(fingerprint)} · ${receipts?'Testnet receipts included':plan?'Signed, not confirmed':guided?'Local only':'Not yet on Stellar'}</p></div>
      <button class="outline" id="audit">Verify proof ${icon('arrow')}</button></div>
    ${plan?`<div class="card chain"><h3>${receipts?'Testnet receipts':'Pending transaction IDs'}</h3>
      ${['open','close'].map(phase=>`<div><b>${phase==='open'?'Fund':'Settle'}</b>${link(plan[phase])}<span>${verified?`Ledger ${safe(receipts[phase].ledger)} · Fee ${safe(receipts[phase].fee)} XLM`:receipts?`Saved ledger ${safe(receipts[phase].ledger)} · online recheck needed`:'Not verified'}</span></div>`).join('')}
      <p>Tool provider: ${safe(plan.parties.provider)}</p>
      <button id="bill-against" class="subtle">${icon('file')}Match an invoice</button></div>`:''}`;
  run('edit', () => edit(r.csv, r.cap, true));
  run('source', () => sample ? edit(r.csv,r.cap) : source());
  run('export', () => {
    const { gate, dispute, proposal, ...proof } = bundle;
    saveFile(`orbitpact-${r.id.slice(0,8)}.json`,JSON.stringify(proof,null,2),'application/json');
    toast('Export includes the input CSV. Share only with your reviewer.');
  });
  run('settle', () => sample ? runSample('clean', $('settle')) : receipts ? verify(bundle, true) : confirmPayment());
  run('audit', () => verify(bundle));
  run('bill-against', () => invoices.upload(bundle, () => view('invoice')));
}
async function runSample(scenario, button) {
  const { csv, cap, id } = example.analysis.report;
  button.disabled = true;
  const label = button.innerHTML;
  button.setAttribute('aria-busy','true');
  button.textContent = 'Running local tool…';
  try {
    const result = scenario === 'dispute' ? await api('disputes', {}) :
      await api('runs', { csv, cap, scenario, sampleId: scenario === 'clean' ? id : undefined });
    if (!button.isConnected || button.closest('[hidden]') || modal.open) return;
    render(result);
    view('review');
    focusReview();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.innerHTML = label;
  }
}
invoices.onHold(() => runSample('offset', $('try-hold')));
invoices.onBatch(async data => {
  await batches.fromInvoice(data);
  if ($('invoice-view').hidden || modal.open) return;
  view('batch');
  window.scrollTo(0,0);
  $('claims-history').focus({preventScroll:true});
});

function edit(csv = '', cap = '0.4', focusCap = false) {
  show('New quote review', `<p>One item with equal quantities in USD. One quote per supplier, up to 200 rows. Prices exclude tax.</p>
    <div class="fields"><label for="csv">Supplier quotes</label><button class="subtle" id="load-example">Load sample</button></div>
    <label class="drop">${icon('upload')}Choose a CSV file <input id="file-picker" type="file" accept=".csv,text/csv" class="hidden-input"></label>
    <textarea spellcheck="false" id="csv" rows="6" placeholder="vendor,line,units,unit_usd,freight_usd"></textarea>
    <div class="fields"><label for="cap">Review cap (test XLM)</label><small>0.05 – 10.00</small></div>
    <input id="cap" inputmode="decimal" maxlength="15">
    <div class="presets"><button data-cap="0.2999999">1 stroop short</button><button data-cap="0.40">0.40 · Compare</button><button data-cap="0.55">0.55 · All checks</button></div>
    <p>Format 0.05, duplicates 0.10, comparison 0.15, freight stress 0.25. Stops before exceeding the cap.</p>
    <div class="fields"><label for="provider-mode">Local tool billing</label></div>
    <p id="meter-help">The tool signs its charges. Choose a test error to see a hold before payment.</p>
    <select id="provider-mode" aria-describedby="meter-help"><option value="clean">Actual usage</option><option value="exchange">Two-turn dispute · same total, wrong lines</option><option value="offset">Test: both bills supplied together</option><option value="retry">Test: duplicate after retry</option></select>
    <button id="analyze" class="primary wide">Run review ${icon('arrow')}</button>
    <p class="caption" id="order-scope">Saved locally. No payment on this screen.</p>`);
  $('csv').value = csv;
  $('cap').value = cap;
  if (focusCap) $('cap').select();
  $('file-picker').onchange = async event => {
    const f = event.target.files[0];
    if (!f) return;
    if (f.size > 32768) return error(new Error('CSV limit is 32 KiB.'));
    try {
      $('csv').value = new TextDecoder('utf-8',{ fatal: true }).decode(await f.arrayBuffer());
      $('error').hidden = true;
    } catch { error(new Error('Use UTF-8 CSV.')); }
  };
  $('provider-mode').onchange = () => {
    const twoTurn = $('provider-mode').value === 'exchange';
    $('analyze').textContent = twoTurn ? 'Start unpaid dispute' : 'Run review';
    $('order-scope').textContent = twoTurn ? 'Minimum 0.15 XLM. Synthetic billing error. Saved locally. Never payable.' : 'Saved locally. No payment on this screen.';
  };
  run('load-example', () => { $('csv').value = example.analysis.report.csv; });
  for (const button of document.querySelectorAll('[data-cap]')) button.onclick = () => { $('cap').value = button.dataset.cap; };
  run('analyze', async () => {
    const button = $('analyze');
    button.disabled = true;
    try {
      const input = {csv:$('csv').value,cap:$('cap').value};
      const scenario = $('provider-mode').value;
      const result = scenario === 'exchange' ? await api('disputes',input) : await api('runs',{...input,scenario});
      if (!button.isConnected || !modal.open) return;
      render(result);
      view('review');
      modal.close();
      if (scenario === 'exchange') focusReview();
      else $('summary').scrollIntoView({ block: 'nearest' });
    } finally { button.disabled = false; }
  });
}

async function history() {
  const reviews = await api('runs');
  show('Review history', `<p>Last 30 local reviews. Select one to inspect its proof or resume settlement.</p>
    ${reviews.map(item=>`<button class="past" data-id="${item.id}" ${item.status==='Unreadable'?'disabled':''}>
       <span><b>${safe(item.leader || `#${item.id.slice(0,8)}`)}</b><small>${new Date(item.mtimeMs).toLocaleString('en-US')}</small></span>
       <span>${item.due?`${xlm(item.due)} XLM`:''}<small>${item.status}</small></span>${icon('arrow')}</button>`).join('') || '<p class="empty">No saved reviews yet. Run a review to start.</p>'}`);
  for (const button of document.querySelectorAll('.past')) button.onclick = async () => {
    try { render(await api(`runs/${button.dataset.id}`)); view('review'); modal.close(); focusReview(); }
    catch (e) { error(e); }
  };
}
function confirmPayment() {
  const approved = current;
  const { report } = approved.analysis;
  const pending = Boolean(approved.plan);
  if (approved.purpose === 'local-dispute') throw new Error('This local exercise can never settle.');
  if (!pending && !current.gate?.matches) throw new Error('Check provider charges first.');
  const steps = report.calls.filter(c => c.status === 'done').length;
  const maxFee = ((6 + steps + (report.refund === '0' ? 0 : 1)) / 10000).toFixed(4);
  show(pending?'Resume settlement':'Review Testnet settlement', `<p>${pending?'Check the same transaction IDs and submit only if missing.':'Friendbot funds the disposable buyer and tool accounts on Testnet. The recipient is the tool signer. The final signed payout is fixed before funding.'}</p>
    <div class="bill"><div>Approval<b>${short(current.analysis.fingerprint)}</b></div><div>Task funding<b>${xlm(report.cap)} XLM</b></div><div>Tool provider<b>${xlm(report.due)} XLM</b></div><div>Back to buyer<b>${xlm(report.refund)} XLM</b></div><div>Network fee outside cap<b>≤ ${maxFee} XLM</b></div></div>
    ${current.gate ? `<p>Signed tool recipient · bill v${current.gate.revision}</p><p class="digest-line">${safe(current.gate.provider)}</p>` : ''}
    <p>Test tokens only. A payment would make the fingerprint and amounts public. Names and quotes stay local unless you share the export. No purchase order is placed.</p>
    ${settlementEnabled ? `<button class="primary wide" id="approve">${pending?'Check and resume':'Approve & settle'} ${icon('arrow')}</button>` :
      `<p id="review-only" class="verdict"><b>Review mode · Settlement disabled</b><br>You can check the approval and export the proof. This server cannot submit a payment.</p>`}`);
  run('approve', () => settleCurrent(approved));
}
async function settleCurrent(approved) {
  if (!settlementEnabled || sending || (!approved.plan && !approved.gate?.matches)) return;
  if (current !== approved) throw new Error('Review changed. Close and review this order again.');
  sending = true;
  const button = $('approve');
  $('dismiss').disabled = button.disabled = true;
  button.textContent = 'Checking Stellar Testnet…';
  $('error').hidden = true;
  try {
    const { analysis } = approved;
    current = await api('settle', { id: analysis.report.id, fingerprint: analysis.fingerprint });
    checkedLive.add(proofKey(current));
    modal.close();
    toast('Both transactions confirmed. Your proof is ready to export.');
  } catch (e) {
    current = await api(`runs/${approved.analysis.report.id}`).catch(() => approved);
    // A retry may now have a different revision, or an already signed plan.
    // Never reuse the approval from a stale modal.
    button.textContent = 'Close and review status';
    button.onclick = () => modal.close();
    button.disabled = false;
    error(new Error(`Settlement not confirmed. ${e.message} Open History to resume this review.`));
  } finally {
    sending = false;
    $('dismiss').disabled = false;
    render(current);
  }
}
function verify(bundle, online = false) {
  show('Verify a proof', `<p>Recompute every check from the CSV. Signed plans also bind the payout to that report. Only an online check verifies ledger inclusion and fees.</p>
    <p>Or choose the earlier report-only settlement (v1). Loading it is read-only; the online check only reads Stellar records.</p>
    <button id="load-demo-proof" class="outline wide">Load v1 Testnet receipt ${icon('shield')}</button>
    <label class="drop">${icon('upload')}Open a proof JSON file<input id="proof-picker" type="file" accept=".json,application/json" class="hidden-input"></label>
    <div class="choice" id="chosen"></div><div id="verdict" aria-live="polite"></div>
    <button id="recheck" class="primary wide">${icon('shield')}Verify locally</button>
    <button id="onchain" class="outline wide">Check both Stellar transactions ${icon('external')}</button>`);
  let selected, revision = 0;
  function choose(value, label) {
    revision++;
    selected = value;
    $('chosen').textContent = label;
    $('verdict').textContent = '';
    $('error').hidden = true;
    $('recheck').disabled = !value;
    $('onchain').disabled = !value?.plan;
  }
  choose(bundle, `Selected: review #${bundle.analysis.report.id.slice(0,8).toUpperCase()}`);
  run('load-demo-proof', async () => {
    const button = $('load-demo-proof');
    button.disabled = true;
    const ticket = ++revision;
    try {
      const proof = await api('demo-proof');
      if (ticket === revision && button.isConnected) choose(proof, 'Loaded: public synthetic Testnet receipt (v1)');
    }
    finally { button.disabled = false; }
  });
  $('proof-picker').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    choose(null,'No file selected');
    const ticket = revision;
    try {
      if (f.size > 580000) throw new Error('File exceeds 580 KB.');
      const proof = JSON.parse(await f.text());
      if (ticket === revision && e.target.isConnected) choose(proof,`Selected: ${f.name}`);
    } catch { error(new Error('Choose a valid proof JSON file smaller than 580 KB.')); }
  };
  async function check(online) {
    const box = $('verdict');
    const input = selected;
    const ticket = ++revision;
    box.textContent = online ? 'Reading both ledger records…' : 'Recomputing…';
    $('error').hidden = true;
    try {
      const result = await api('verify', { bundle: input, online });
      if (ticket !== revision || !box.isConnected) return;
      if (online && current?.receipts && proofKey(current) === proofKey(input)) {
        if (result.online) checkedLive.add(proofKey(current));
        else checkedLive.delete(proofKey(current));
        render(current, isSample);
      }
      const r = input.analysis.report;
      const gate = result.gate;
      box.innerHTML = `<div class="verdict ${(gate && !gate.matches) || (result.history && !result.online)?'error':''}"><b>${result.history?'Both transactions confirmed':'Recalculation passed'}</b>
        ${gate ? `<p>Provider signature valid · ${gate.eventCount} completed · ${gate.matches ? 'charges match' : 'payment on hold'}. Bill v${gate.revision}.</p><p class="digest-line">${safe(gate.provider)}</p>` : ''}
        <p>${safe(r.outputs.rank?.leader || 'No single winner')} · ${xlm(r.due)} XLM due · ${xlm(r.refund)} unused</p>
        <p>${result.signed?'Transaction signatures and operation order match.':gate?'No buyer payment signed.':'Unsigned local report. Originals are not authenticated.'} ${result.history?`Ledgers ${result.receipts.open.ledger} and ${result.receipts.close.ledger}. ${accountNote(result.balanceStatus)}`:'Ledger inclusion and fees not checked.'}</p>
        ${result.signed ? `<div class="tx-links">Fund ${link(input.plan.open)} · Settle ${link(input.plan.close)}</div>` : ''}</div>`;
    } catch (e) {
      if (ticket !== revision || !box.isConnected) return;
      if (online && current?.receipts && proofKey(current) === proofKey(input)) {
        checkedLive.delete(proofKey(current));
        render(current, isSample);
      }
      box.textContent = '';
      error(e);
    }
  }
  run('recheck', () => check(false));
  run('onchain', () => check(true));
  if (online) check(true);
}

run('dismiss', () => modal.close());
modal.oncancel = event => { if (sending) event.preventDefault(); };
run('history-tab', history);
run('review-tab', () => view('review'));
function showReceipt() {
  view('receipt');
  return receiptView.open(async () => {
    view('batch');
    await batches.open('first');
    window.scrollTo(0,0);
    $('batch-view').querySelector('[data-batch=first]')?.focus({preventScroll:true});
  }, bundle => invoices.upload(bundle, () => view('invoice')), button => runSample('dispute', button));
}
run('receipt-tab', showReceipt);
async function route() {
  const name = location.hash.slice(1);
  const page = name === 'paid-audit' ? 'batch' : ['batch','invoice','review'].includes(name) ? name : 'receipt';
  view(page);
  if (page === 'receipt') await showReceipt();
  if (page === 'batch') await batches.open(name === 'paid-audit' ? 'offset' : undefined);
  if (page === 'invoice') await invoices.open();
}
window.addEventListener('hashchange', () => route().catch(error));
run('batch-tab', () => { view('batch'); return batches.open(); });
run('invoice-tab', () => { view('invoice'); return invoices.open(); });
run('try-invoice', () => { view('invoice'); return invoices.open('overbill'); });
run('new', () => edit());
run('import', () => { edit(); $('file-picker').click(); });
run('verify-tab', () => {
  if (!$('receipt-view').hidden) return receiptView.proof() ? verify(receiptView.proof()) : toast('Open the receipt first.');
  if (!$('batch-view').hidden) return batches.selectProof(verify);
  verify($('invoice-view').hidden ? current : invoices.proof() ?? current);
});
try {
  const [sample,mode] = await Promise.all([api('sample'),api('mode')]);
  example = sample;
  settlementEnabled = mode.settlement === true;
  render(example, true);
  await route();
  run('template', () => saveFile('orbitpact-quotes.csv',example.analysis.report.csv,'text/csv'));
} catch (e) { view('review'); $('summary').textContent = `Start the local server and refresh. ${e.message}`; }
