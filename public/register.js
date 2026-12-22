import { $, icon, safe, xlm, short, show, modal, api, run, saveFile, toast, error } from './common.js';

const date = at => new Date(at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const names = {validate:'Validation',dedupe:'Deduplication',rank:'Ranking',stress:'Freight check'};
const count = n => `${n} ${n===1?'fee':'fees'}`;

export function registerPanel(reg, sample) {
  const {active,entries,canRecord,conflicts,remaining,reproduced,claims} = reg;
  const recorded = conflicts.length > 0 && conflicts.every(c => reproduced.includes(c.entry));
  const next = sample === 'first' && recorded;
  const title = conflicts.length ? (recorded ? 'Recorded here' : `${count(conflicts.length)} already recorded`) :
    canRecord ? 'No prior claims found' : 'Resolve this batch first';
  const subtitle = conflicts.length ? `Signed value in common: ${xlm(reg.sharedSignedXlm)} XLM. Counted once per operation, not a second payment.` :
    canRecord ? (remaining ? `${count(remaining)} still unclaimed after these lines. Record only whole fees.` : 'Each current fee is new to this register.') :
    'No earlier records overlap. Resolve the flagged lines before recording.';
  const groups = new Map();
  for (const item of conflicts) {
    if (!groups.has(item.entry)) groups.set(item.entry,[]);
    groups.get(item.entry).push(item);
  }
  const past = [...groups.values()].map(group => {
    const ref = group[0];
    return `<details class="prior-claim"><summary>${date(ref.at)} · ${count(group.length)} · Review ${short(ref.reviewId)}</summary>
      ${group.map(c => `<p>${names[c.tool]} · ${xlm(c.signed)} XLM · ${short(c.close)} / Op ${c.operation}</p>`).join('')}
      <p>Prior review ID: ${ref.reviewId}</p></details>`;
  }).join('');
  return `<section class="claims-card ${conflicts.length?'prior':canRecord?'':'pending'}" aria-labelledby="claims-title">
    <div class="claims-copy"><span class="claims-eyebrow">Local register · ${active} active · ${entries} entries</span>
    <p class="register-feedback" id="claims-feedback" aria-live="polite"></p>
    <h2 id="claims-title" role="status">${title}</h2><p>${subtitle}</p>${past}</div>
    <div class="claims-actions">
      ${conflicts.length ? `<button class="primary" id="prior-note">${icon('file')}Review overlaps</button>` : ''}
      ${canRecord ? `<button class="primary" id="record-claims">Record ${count(claims)} ${icon('arrow')}</button>` : ''}
      ${next ? `<button class="primary" id="later-bill">Open next bill ${icon('arrow')}</button>` :
        sample === 'first' || sample === 'later' ? '' : `<button class="outline" id="period-sample">Try two periods</button>`}
      <button class="outline" id="claims-history">${icon('clock')}Register</button>
    </div>
    ${sample === 'first' || sample === 'later' ? `<p class="period-guide">${sample==='first'? (recorded?'01 / Original · Recorded. Open the next bill to check the reordered copy.':conflicts.length?'01 / Original · Reverse the earlier sample record to start over.':'01 / Original · Synthetic. Record this bill locally, then open its reordered copy.') : '02 / Reissue · Same three operations, different row order.'} No money moves.</p>`:''}
  </section>`;
}

// Deliberately an INTERNAL memo: several vendors may share a batch. The
// snapshot head ties it to the same state as the downloadable register.
function memo(reg) {
  const lines = ['OrbitPact | Earlier claims | Internal review only',
    'Stellar Testnet · offline snapshot. Do not forward a multi-party review to vendors.',
    `Register head: ${reg.head}`, `Current review: ${reg.reviewId}`,
    `Shared signed value: ${xlm(reg.sharedSignedXlm)} XLM (${count(reg.conflicts.length)}, once per operation).`,
    'This is not the total invoiced, a second transfer, a loss estimate or payment approval.', ''];
  for (const c of reg.conflicts) {
    lines.push(`Settlement: ${c.close}`,`Op ${c.operation} / ${c.tool} / signed ${xlm(c.signed)} XLM`,
      ...c.claims.map(item => `Current file ${item.file} / row ${item.row} / billed ${xlm(item.billed)} XLM`),
      `Earlier review: ${c.reviewId}`,`Entry: ${c.entry} / ${c.at}`, '');
  }
  lines.push('Was this a copy, a correction or a new request? Check both source bills before recording.',
    'File IDs identify the audited CSVs (projected columns if mapped). Local records can be reversed.',
    'Use the original proofs, CSVs and the same register export to reproduce this check.');
  const text = lines.join('\n');
  show('Review earlier claims', `<p>Internal draft · no message sent. Includes references and amounts, not quotes or filenames.</p>
    <pre class="note-copy">${safe(text)}</pre><button class="primary wide" id="save-prior-note">${icon('down')}Download review note</button>`);
  run('save-prior-note',() => saveFile(`overlap-${reg.reviewId.slice(0,10)}-${reg.head.slice(0,10)}.txt`,text,'text/plain'));
}

export function wireRegister({data,report,register,open,refresh}) {
  const focus = () => {
    const title = $('claims-title');
    if (title) { title.tabIndex = -1; title.focus({preventScroll:true}); title.closest('section').scrollIntoView({block:'nearest'}); }
  };
  const reload = async () => {
    try { await refresh(); focus(); }
    catch { $('batch-view').textContent = 'Register status unknown. Reload the page before reviewing.'; }
  };
  run('prior-note',async () => {
    const button = $('prior-note');
    const book = await api('register');
    if (!button.isConnected || modal.open) return;
    if (book.head !== register.head) { await reload(); return toast('The register changed. Review the updated totals.'); }
    memo(register);
  });
  run('period-sample',async () => { await open('first'); focus(); });
  run('later-bill',async () => { await open('later'); focus(); });
  async function commit(request) {
    let feedback;
    const button = $('confirm-claims');
    button.disabled = true;
    $('dismiss').disabled = true;
    const cancel = event => event.preventDefault();
    modal.addEventListener('cancel',cancel);
    try {
      await api('register',{...request,head:register.head});
      modal.close();
      feedback = request.action==='record' ? 'Recorded locally. No payment was made. The original and any reversal remain in the register.' :
        'Reversal recorded locally. Earlier entry preserved; this was not a refund.';
    } catch (e) {
      modal.close(); error(e);
    } finally {
      $('dismiss').disabled = false;
      modal.removeEventListener('cancel',cancel);
      await reload();
      const status = $('claims-feedback');
      if (status && feedback) status.textContent = feedback;
    }
  }
  run('record-claims',() => {
    const lines = report.operations.filter(o => o.issue === 'match');
    show('Record these fees locally?',`<p>${data.name?'Synthetic sample. ':''}The next batch will flag these operations, even after you restart. This does not verify settlement, approve a bill or move money.</p>
      <div class="bill claims-list">${lines.map(o => `<div><span>${names[o.tool]} · Op ${o.operation}<small>${short(o.close)}</small></span><b>${o.signed} XLM</b></div>`).join('')}</div>
      ${register.remaining ? `<p class="error">Partial coverage. ${count(register.remaining)} would remain open. No part of an individual fee is recorded.</p>`:''}
      ${report.repeatedWork ? '<p class="error">Different payments cover identical results. Confirm the reason before recording.</p>':''}
      <p>Review ${short(report.reviewId)} · ${report.excluded.length} excluded. Only references and timestamps are saved on this computer. Reverse from Register.</p>
      <button class="primary wide" id="confirm-claims">Confirm local record</button>`);
    run('confirm-claims',() => commit({action:'record',proofs:data.proofs,invoices:data.invoices,
      excluded:report.excluded,reviewId:report.reviewId}));
  });
  run('claims-history',async () => {
    const button = $('claims-history');
    const book = await api('register');
    if (!button.isConnected || modal.open) return;
    if (book.head !== register.head) { await reload(); return toast('The register changed. Review the updated totals.'); }
    const reversed = new Set(book.entries.filter(e => e.type === 'reverse').map(e => e.target));
    show('Local register',`<p>One workspace · Stellar Testnet. The register stores references, not invoice files, signatures or proof of payment. Keep your inputs for replay.</p>
      <button class="outline wide" id="export-claims">${icon('down')}Export register JSON</button>
      <p class="claims-digest">Head: ${book.head}</p>
      <div class="register-log">${[...book.entries].reverse().map(entry => {
        const reversedHere = reversed.has(entry.id);
        const matches = register.reproduced.includes(entry.id);
        return `<article><small>${date(entry.at)} · ${short(entry.id)}</small>${entry.type === 'record' ? `
          <b>${count(entry.keys.length)} · ${reversedHere ? 'Reversed' : 'Active'}</b>
          <p>${matches?'Reproduced with this batch':'Review'} · ${short(entry.reviewId)}</p>
          <details><summary>Settlement references</summary>${entry.keys.map(k=>`<p>${k}</p>`).join('')}</details>
          ${reversedHere ? '' : `<button class="outline" data-reverse="${entry.id}">Reverse entry</button>`}` :
          `<b>Reversal · ${short(entry.target)}</b>`}</article>`;
      }).join('') || '<p>No records. Viewing, tracing or exporting a batch never records it.</p>'}</div>`);
    run('export-claims',() => saveFile(`claims-${book.head.slice(0,12)}.json`,JSON.stringify(book)+'\n','application/json'));
    for (const el of $('content').querySelectorAll('[data-reverse]')) el.onclick = () => {
      const target = el.dataset.reverse;
      const entry = book.entries.find(e => e.id === target);
      show('Reverse this entry?',`<p>Review ${short(entry.reviewId)} · ${count(entry.keys.length)} · ${date(entry.at)}.</p>
        <p>All fees in this entry become available again. The original record stays visible. This is not a refund.</p>
        <button id="confirm-claims" class="primary wide">Confirm reversal</button>`);
      run('confirm-claims',() => commit({action:'reverse',target}));
    };
  });
}
