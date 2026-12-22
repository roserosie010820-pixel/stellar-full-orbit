import { $, api, error, icon, modal, run, safe, saveFile, short, show, xlm } from './common.js';

const reasons = { match: 'Matched', price: 'Wrong price', duplicate: 'Duplicate', blocked: 'Blocked', missing: 'Missing', not_in_plan: 'Not ordered' };
function table(lines, report) {
  const label = tool => report.calls.find(c => c.tool === tool)?.label ?? tool;
  return `<div class="tablewrap"><table aria-label="Provider statement in test XLM">
    <thead><tr><th>Service</th><th>Billed</th><th>Expected</th><th>Finding</th></tr></thead>
    <tbody>${lines.map(l => `<tr class="${l.reason === 'match' ? '' : 'flag'}"><td>${safe(label(l.tool))}</td>
    <td>${xlm(l.billed)}</td><td>${xlm(l.expected)}</td><td><span class="finding">${reasons[l.reason]}</span></td></tr>`).join('')}</tbody>
  </table></div>`;
}

function guidedAction({dispute, proposal, gate}) {
  if (gate.matches) return `<small>Not paid. Settlement disabled for this exercise. Both signed bills are in your proof.</small>
    <button id="open-archive" class="primary wide">See archived payment ${icon('arrow')}</button>
    <small>Different order · same scenario · Stellar Testnet</small>`;
  if (proposal) return `<small>The same signer removed the duplicate and fixed the rate. The original is still on hold.</small>
    <button id="correct-bill" class="primary wide">Accept signed correction ${icon('arrow')}</button>
    <small>Accept this version locally. No payment.</small>`;
  return `<button id="request-bill" class="primary wide">Request correction ${icon('arrow')}</button>
    <small>Send ${dispute.findings.length} findings to the local provider. No quotes included. Request within 5 minutes of starting.</small>
    <button class="subtle" id="dispute-note">${icon('down')}Download dispute JSON</button>`;
}

export function showMeter(bundle, onCorrect, onArchive) {
  const box = $('meter');
  box.replaceChildren();
  box.hidden = !bundle.gate;
  if (!bundle.gate) return;
  const { gate:g, analysis:{ report, meter, fingerprint }, plan } = bundle;
  const guided = bundle.purpose === 'local-dispute';
  const proposal = bundle.proposal;
  const held = !g.matches;
  const equal = g.billed === g.expected;
  const title = proposal ? 'Signed revision ready' : held ? 'Payment on hold' : g.original ? 'Correction matched' : 'Charges matched';
  const summary = proposal ? 'All revised lines match the work.' : held ? `${equal ? 'Same total, wrong charges.' : 'Charges differ from completed work.'} ${xlm(g.excess)} XLM overbilled${g.shortfall !== '0' ? ` · ${xlm(g.shortfall)} XLM underbilled` : ''}.`
    : g.original ? 'Same work and signer. The revised bill now matches every event.' : 'One charge for each completed tool.';
  const visible = proposal ?? g;
  const billedLines = visible.lines.filter(l => l.row !== null).length;
  const identity = g.eventCount === 1 ? '1 completed step' : `${g.eventCount} completed steps`;
  box.innerHTML = `<div class="meter-table">
    <div class="heading"><h3>${icon('file')}${proposal ? 'Proposed bill' : 'Provider bill'} · v${visible.revision}</h3>
      <span class="tag green">Signature valid</span></div>
    <p>Local tool · ${identity} · ${billedLines} billed ${billedLines === 1 ? 'line' : 'lines'}</p>
    ${table(visible.lines, report)}
    ${visible.original ? `<details id="earlier"><summary>Original bill · two versions on file</summary>${table(visible.original.lines, report)}</details>` : ''}
    <details id="meter-refs"><summary>Signer &amp; usage events</summary>
    <p>Disposable provider address · not a verified business</p><code>${safe(g.provider)}</code>
    ${guided?`<p>Original bill</p><code>${visible.original?.fingerprint ?? g.fingerprint}</code>
      ${visible.original ? `<p>Linked correction</p><code>${visible.fingerprint}</code>` : ''}`:''}
    <p>Report SHA-256</p><code>${g.reportHash}</code>
    ${meter.events.map(e => `<p>${safe(e.id)}</p><code>${e.outputHash}</code>`).join('')}
    <p>Both parties use the same pricing rules. The tool signs output hashes, not proof of real-world delivery.</p>
    <button class="subtle" id="download-meter">${icon('down')}Provider JSON</button>
    ${guided && meter.statements.length===2 ? `<button class="subtle" id="download-reply">${icon('down')}Reply only</button>` : ''}
    <button class="subtle" id="download-request">${icon('down')}Request + quotes</button></details>
    </div>
    <div class="meter-result ${held ? 'hold' : 'pass'}" aria-live="polite">
    <h3>${icon(held ? 'stop' : 'check')}${title}</h3>
    <div class="meter-totals"><div>${proposal?'Proposed':'Billed'}<b>${xlm(visible.billed)} XLM</b></div><div>Expected<b>${xlm(g.expected)} XLM</b></div></div>
    <p>${summary}</p>
    ${guided ? guidedAction(bundle) : g.canCorrect ? `<button id="correct-bill" class="primary wide">Accept signed correction ${icon('arrow')}</button>
    <small>Intentional test error. The local tool supplied a second signed bill. No transfer or new run.</small>` :
    `<small>${plan ? 'This check is separate from settlement confirmation.' : held ? 'No settlement allowed.' : 'Not paid. Only a separate approval can start settlement.'}</small>`}
    <span class="meter-id">Signer ${short(g.provider)}</span></div>`;
  run('download-request', () => {
    const { id, csv, cap } = report;
    saveFile(`order-${id}.json`, JSON.stringify({id, csv, cap},null,2),'application/json');
  });
  run('download-meter', () => {
    const { provider, events, statements } = meter;
    saveFile(`provider-${report.id}.json`, JSON.stringify({provider, events, statements},null,2),'application/json');
  });
  run('download-reply', () => saveFile(`reply-${report.id}.json`, JSON.stringify(meter.statements[1],null,2),'application/json'));
  run('open-archive', onArchive);
  run('dispute-note', () => saveFile(`dispute-${report.id}.json`, JSON.stringify(bundle.dispute,null,2),'application/json'));
  async function update(id, path) {
    const btn = $(id);
    btn.disabled = true;
    try {
      const updated = await api(path, { id: report.id, fingerprint, proposal: proposal?.fingerprint });
      if (btn.isConnected) onCorrect(updated);
    } finally { btn.disabled = false; }
  }
  run('request-bill', () => update('request-bill','request-correction'));
  run('correct-bill', () => update('correct-bill','correct'));
}

// Detached mode is audit-only. File content never supplies the trusted address,
// and neither the uploaded request nor a replacement becomes a saved order.
export function detachedUsage() {
  show('Check signed usage', `<p>Compare your original request with the tool’s signed reply. This check cannot approve a transfer.</p>
    <div class="fields"><label for="trusted-key">Expected Stellar public key</label></div>
    <input id="trusted-key" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="G… public address only" maxlength="56">
    <p>Use a public key confirmed separately. Never use a secret or trust a key just because it is in the reply.</p>
    <label class="drop">${icon('file')}<span id="order-label">Buyer request JSON</span><input id="order-file" type="file" accept=".json" class="hidden-input"></label>
    <label class="drop">${icon('file')}<span id="provider-label">Provider JSON</span><input id="provider-file" type="file" accept=".json" class="hidden-input"></label>
    <button id="usage-check" class="primary wide" disabled>Check locally ${icon('shield')}</button>
    <label class="drop" id="reply-drop" hidden>${icon('file')}<span id="reply-label">Add later reply JSON</span><input id="reply-file" type="file" accept=".json" class="hidden-input"></label>
    <div id="usage-result" aria-live="polite"></div>`);
  const key = $('trusted-key'), request = $('order-file'), response = $('provider-file');
  const check = $('usage-check'), result = $('usage-result'), replyFile = $('reply-file');
  let revision = 0;
  function reset() {
    revision++;
    $('error').hidden = true;
    result.replaceChildren();
    $('reply-drop').hidden = true;
    replyFile.value = '';
    $('reply-label').textContent = 'Add later reply JSON';
    $('order-label').textContent = request.files[0]?.name || 'Buyer request JSON';
    $('provider-label').textContent = response.files[0]?.name || 'Provider JSON';
    check.disabled = !request.files[0] || !response.files[0] || !key.value.trim();
  }
  key.oninput = request.onchange = response.onchange = reset;
  async function read(file, max) {
    if (!file || file.size > max) throw new Error('Use a request up to 220 KB and a response up to 32 KiB.');
    try { return JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer())); }
    catch { throw new Error('Use valid UTF-8 JSON files.'); }
  }
  async function inspect(correction, file) {
    const ticket = ++revision;
    const provider = key.value.trim();
    if (!/^G[A-Z2-7]{55}$/.test(provider)) throw new Error('Use a 56-character Stellar public address starting with G.');
    check.disabled = true;
    result.replaceChildren();
    $('error').hidden = true;
    try {
      const [order, responseBody, reply] = await Promise.all([
        read(request.files[0], 220000), read(response.files[0],32768), file ? read(file,32768) : undefined,
      ]);
      if (ticket !== revision || !check.isConnected || !modal.open) return;
      const g = await api('usage', { order, response:responseBody, provider, correction, reply });
      if (ticket !== revision || !check.isConnected || !modal.open) return;
      $('reply-drop').hidden = !file && (g.matches || g.canCorrect);
      result.innerHTML = `<div class="meter-result ${g.matches?'pass':'hold'}">
        <h3>${g.matches ? 'Charges match' : 'Disputed charges'}</h3>
        <p>Signer matches · Bill v${g.revision} · ${g.eventCount} events</p>
        <p>Billed ${xlm(g.billed)} · Expected ${xlm(g.expected)} XLM</p>
        ${g.matches ? '' : `<p>${xlm(g.excess)} over · ${xlm(g.shortfall)} under</p>`}
        ${table(g.lines,{calls:[]})}<p>Offline audit. No approval or payment.</p></div>
        ${g.dispute ? `<button class="outline wide" id="usage-note">${icon('down')}Download dispute JSON</button>` : ''}
        ${file ? '<p>Linked to the original bill and the same signer. No new job.</p>' : ''}
        ${g.canCorrect ? '<button class="primary wide" id="usage-revision">Check signed correction</button>' : ''}
        <button class="outline wide" id="usage-export">${icon('down')}Export findings</button>`;
      run('usage-note', () => saveFile(`dispute-${order.id}.json`, JSON.stringify(g.dispute,null,2),'application/json'));
      run('usage-revision', () => inspect(true));
      run('usage-export', () => saveFile(`usage-${g.fingerprint.slice(0,8)}.json`, JSON.stringify(g,null,2),'application/json'));
      result.scrollIntoView({block:'nearest'});
    } catch (e) {
      if (ticket === revision && check.isConnected && modal.open) throw e;
    } finally {
      if (ticket === revision) check.disabled = false;
    }
  }
  replyFile.onchange = () => {
    const file = replyFile.files[0];
    $('reply-label').textContent = file?.name || 'Add later reply JSON';
    inspect(false, file).catch(error);
  };
  run('usage-check', () => inspect(false, replyFile.files[0]));
}
