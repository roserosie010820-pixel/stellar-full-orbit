import { accountNote, $, icon, safe, xlm, short, link, api, run, saveFile } from './common.js';

// Loading a receipt is read-only. A separate explicit action starts a local job.
// Re-entering resets online confirmation.
const root = $('receipt-view');
const labels = {validate:'Validate quotes',dedupe:'Remove duplicates',rank:'Rank suppliers',refund:'Refund',merge:'Merge'};
const horizonOp = op => `<a target="_blank" rel="noreferrer" href="https://horizon-testnet.stellar.org/operations/${op.id}">${op.id} ${icon('external')}</a>`;
let data, visit = 0;

function comparison({gate,operations}) {
  return gate.lines.map((line,i) => {
    const earlier = gate.original.lines.filter(l => l.tool === line.tool);
    const mismatch = earlier.some(l => l.reason !== 'match');
    const before = earlier.map(l => xlm(l.billed)).join(' + ');
    const issue = earlier.some(l => l.reason === 'duplicate') ? 'Duplicate charge' : mismatch ? 'Underpriced' : '';
    const op = operations[i];
    return `<tr><th scope="row">${labels[line.tool]}<small>${earlier.length === 1 ? 'Row' : 'Rows'} ${earlier.map(l=>l.row).join(' + ')}</small></th>
      <td data-label="Original bill" class="${mismatch?'changed':''}">${before}${issue ? `<small>${issue}</small>` : ''}</td>
      <td data-label="Approved charge"><b>${xlm(line.billed)}</b><small>XLM</small></td>
      <td data-label="Testnet operation"><button class="subtle" data-step="${i}" aria-pressed="${i===0}" aria-label="Inspect ${labels[line.tool]}, operation ${op.operation}">#${op.operation} ${icon('arrow')}</button></td></tr>`;
  }).join('');
}

function inspectStep(i) {
  const {bundle,operations,gate} = data;
  const op = operations[i], event = bundle.analysis.meter.events[i];
  const rows = gate.original.lines.filter(x=>x.tool===op.tool).map(x=>x.row);
  root.querySelectorAll('[data-step]').forEach(button => {
    const selected = Number(button.dataset.step) === i;
    button.setAttribute('aria-pressed', String(selected));
    button.closest('tr')?.classList.toggle('selected', selected);
    button.closest('li')?.classList.toggle('selected', selected);
  });
  $('step-proof').innerHTML = `<b>${labels[op.tool]} · ${xlm(op.amount)} XLM</b>
    <span>${rows.length===1?'Original row':'Original rows'} ${rows.join(' and ')} → corrected row ${gate.lines[i].row} → operation ${op.operation}</span>
    <span>Output hash <code title="${safe(event.outputHash)}">${safe(short(event.outputHash))}</code> · Horizon ${horizonOp(op)}</span>`;
}

function render(replay) {
  const {bundle,gate,fees,operations,capturedAt} = replay;
  const {plan,receipts,analysis:{report}} = bundle;
  const [refund,merge] = operations.slice(-2);
  const disputed = gate.original.lines.filter(line=>line.reason !== 'match').length;
  const phase = (key,label) => `<div class="paid-phase"><span>${label}<small>Ledger ${safe(receipts[key].ledger)}</small></span>${link(plan[key])}</div>`;
  const steps = gate.lines.map((line,i) => {
    const earlier = gate.original.lines.filter(item=>item.tool===line.tool);
    const issue = earlier.some(item=>item.reason==='duplicate') ? 'Duplicate held' :
      earlier.some(item=>item.reason!=='match') ? 'Rate corrected' : `${xlm(line.billed)} XLM approved`;
    const op = operations[i];
    return `<li><button class="receipt-step" type="button" data-step="${i}" aria-pressed="${i===0}" aria-label="Inspect ${labels[line.tool]}, operation ${op.operation}" aria-describedby="step-proof">
      <span class="receipt-step-index">0${i+1}</span><span class="receipt-step-copy"><b>${safe(labels[line.tool])}</b><small>${safe(issue)}</small></span><span class="receipt-step-op">#${safe(op.operation)}</span></button></li>`;
  }).join('');
  root.innerHTML = `<section class="receipt-intro" aria-labelledby="receipt-title">
      <div class="receipt-intro-copy">
        <div class="receipt-kicker"><span class="receipt-live-dot" aria-hidden="true"></span><span>Synthetic bill audit</span><span class="receipt-kicker-divider">/</span><span>Case #${safe(report.id.slice(0,8).toUpperCase())}</span></div>
        <h1 id="receipt-title">Same total.<br><em>Two charges were wrong.</em></h1>
        <p>A quote tool signed four charges for three steps. Both bills total ${xlm(gate.billed)} XLM. Only one matches the work.</p>
        <div class="receipt-hero-facts" aria-label="Audit findings">
          <div><b>${xlm(gate.original.excess)} XLM</b><span>duplicate removed</span></div>
          <div><b>${xlm(gate.original.shortfall)} XLM</b><span>shortfall restored</span></div>
          <div><b>${operations.length-2} calls</b><span>mapped to operations</span></div>
        </div>
        <div class="receipt-start"><button id="receipt-try" class="accent" aria-describedby="local-hint">Try a payment hold ${icon('arrow')}</button>
          <p id="local-hint" class="receipt-truth">Synthetic work data<span>New local order · no payment</span></p></div>
      </div>
      <aside class="receipt-hero-check" aria-label="Settlement verification">
        <span class="receipt-seal">${icon('shield')}</span>
        <span class="receipt-hero-label">Archived correction · Testnet</span>
        <strong>${xlm(report.cap)} <small>XLM cap</small></strong>
        <div class="receipt-hero-split"><span>Provider ${xlm(report.due)}</span><span>Refund ${xlm(report.refund)}</span></div>
        <button class="accent" id="receipt-check">${icon('shield')}Check on Stellar</button>
        <small class="receipt-hero-foot">Read-only · separate from your order</small>
      </aside>
    </section>
    <div class="receipt-status"><span id="receipt-state" role="status">Archive only · ${safe(capturedAt.slice(0,10))} · Not checked online this session</span>
      <div class="receipt-actions"><a class="inspector" href="/inspector">Payment Inspector ${icon('arrow')}</a><button class="outline" id="receipt-invoice">${icon('file')}Check invoice CSV</button>
      <button class="subtle" id="receipt-save">${icon('down')}Download proof</button></div></div>
    <section class="receipt-flow" aria-labelledby="receipt-flow-title">
      <div class="receipt-flow-heading"><div><span class="receipt-section-kicker">Review path</span><h2 id="receipt-flow-title">Follow each charge to its proof</h2></div><span class="receipt-flow-count">${disputed} disputed lines · ${operations.length-2} approved calls</span></div>
      <ol aria-label="Approved service operations">${steps}</ol>
    </section>
    <div class="receipt-grid">
      <section class="card receipt-lines" aria-labelledby="charge-review-title">
        <div class="receipt-card-heading"><div><span class="receipt-section-kicker">Line-by-line decision</span><h2 id="charge-review-title">What changed in the bill?</h2></div><span class="receipt-count-tag">${operations.length-2} signed outputs</span></div>
        <p>Both provider signatures pass. Select a step to connect the original rows, corrected charge and exact Stellar operation.</p>
        <div class="receipt-table-wrap"><table aria-label="Signed bill, buyer-approved correction, and matching Testnet operation, in XLM" aria-describedby="step-proof">
          <thead><tr><th scope="col">Tool step</th><th scope="col">Original</th><th scope="col">Approved</th><th scope="col">Operation</th></tr></thead>
          <tbody>${comparison(replay)}</tbody><tfoot><tr><th scope="row">Total</th><td data-label="Original total">${xlm(gate.original.billed)} XLM<small>held</small></td><td data-label="Approved total">${xlm(gate.billed)} XLM<small>corrected</small></td><td></td></tr></tfoot>
        </table></div>
        <div id="step-proof" aria-live="polite"></div>
        <p class="receipt-explanation">The ${xlm(gate.original.excess)} XLM duplicate hid a ${xlm(gate.original.shortfall)} XLM shortfall. The blocked freight check incurred no tool charge.</p>
      </section>
      <aside class="card receipt-money" aria-labelledby="allocation-title">
        <div class="receipt-card-heading"><div><span class="receipt-section-kicker">Stellar Testnet</span><h2 id="allocation-title">Where did the cap go?</h2></div><span class="receipt-network-tag">Test network</span></div>
        <div class="allocation"><div><b>${xlm(report.due)}</b><span>Tool provider</span></div><div><b>${xlm(report.refund)}</b><span>Buyer refund</span></div></div>
        <div class="paid-strip" role="img" aria-label="${xlm(report.due)} XLM to provider and ${xlm(report.refund)} XLM returned to buyer"><i style="width:${100*Number(report.due)/Number(report.cap)}%"></i></div>
        <p class="receipt-fee-note">Network fees: ${safe(fees)} XLM, outside the cap.</p>
        ${phase('open','Funding')}${phase('close','Settlement')}
        <ul class="receipt-binding" aria-label="Settlement checks">
          <li>${icon('check')}Bill signer matches the recipient</li>
          <li>${icon('check')}Both memos bind this correction</li>
          <li>${icon('check')}Funding authorizes this exact close</li>
        </ul>
        <details id="binding"><summary>Inspect hashes and return</summary>
          <dl><dt>Held bill</dt><dd>${safe(gate.original.fingerprint)}</dd><dt>Approval in both memos</dt><dd>${safe(gate.fingerprint)}</dd>
          <dt>Signing provider &amp; payment recipient</dt><dd>${safe(gate.provider)}</dd><dt>Preauthorized close</dt><dd>${safe(plan.close.hash)}</dd>
          <dt>Refund · ${xlm(refund.amount)} XLM</dt><dd>${horizonOp(refund)}</dd><dt>Account merge · ${xlm(receipts.close.mergedExtra)} extra XLM</dt><dd>${horizonOp(merge)}</dd></dl>
        </details>
      </aside>
    </div>
    <section class="receipt-next" aria-labelledby="receipt-next-title"><div><span class="receipt-section-kicker">Next check</span><h2 id="receipt-next-title">Could two invoices claim the same work?</h2><p>Record the first bill locally, then check whether next month’s bill reuses its three payments.</p></div>
      <button class="primary" id="receipt-batch">Review two periods ${icon('arrow')}</button></section>
    <p class="receipt-limit">This archive uses synthetic quotes and billing errors. Its Stellar transactions are public Testnet records. A signature and payment record do not prove service quality; checking only reads Horizon and cannot move funds.</p>`;
  inspectStep(0);
  for (const el of root.querySelectorAll('[data-step]')) el.onclick = () => inspectStep(Number(el.dataset.step));
  run('receipt-save',()=> saveFile(`orbitpact-${report.id}.json`, JSON.stringify(bundle,null,2)+'\n','application/json'));
  run('receipt-check',check);
}

async function check() {
  const button = $('receipt-check'), note = $('receipt-state');
  const ticket = visit;
  button.disabled = true;
  button.setAttribute('aria-busy','true');
  note.className = '';
  note.textContent = 'Reading both transactions, balances and five operations…';
  try {
    const live = await api('receipt/live');
    if (ticket !== visit) return;
    if (!live.history || live.close !== data.bundle.plan.close.hash || live.operations.length !== data.operations.length) {
      throw new Error('Unexpected settlement.');
    }
    note.className = live.online ? 'confirmed' : 'unavailable';
    note.textContent = `Testnet history · 2 transactions, ${live.operations.length} operations verified. ${accountNote(live.balanceStatus)} · ${new Date(live.checkedAt).toLocaleString('en-US')}`;
  } catch {
    if (ticket !== visit) return;
    note.className = 'unavailable';
    note.textContent = 'Not confirmed online. Showing the archive only. Retry or run npm run judge -- --online.';
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

async function open(onBatch, onInvoice, onTry) {
  const ticket = ++visit;
  data = undefined;
  root.textContent = 'Replaying provider signatures and settlement records…';
  try {
    const result = await api('receipt');
    if (ticket !== visit) return;
    data = result;
    render(result);
    run('receipt-try',()=>onTry($('receipt-try')));
    run('receipt-batch',onBatch);
    run('receipt-invoice',()=>onInvoice(result.bundle));
  } catch {
    if (ticket !== visit) return;
    data = undefined;
    root.innerHTML = '<p role="alert">Receipt unavailable. Check the local evidence files and server.</p><button class="outline" id="receipt-retry">Retry receipt</button>';
    run('receipt-retry',()=>open(onBatch,onInvoice,onTry));
  }
}
export const receiptView = { open, proof:()=>data?.bundle };