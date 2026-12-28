// The handoff is intentionally separate from a resumable case. This view,
// the plain text note and the browser printout include every original line.
function note() {
  const a=active, r=a.result, [title, summary]=outcome(a);
  const scope=a.pin?t('指定收款方','Expected recipient')+': '+a.pin
    :t('未指定收款方，未检查覆盖范围。','No expected recipient. Coverage was not checked.');
  const limit=t('只核对发票与付款字段，不证明服务交付、损失或付款授权。未发起付款。',
    'Field comparison only. Not evidence of delivery, loss or authorization. No payment initiated.');
  const coverage=r.coverage?.totals ?? [];
  const missing=r.coverage?.uncovered ?? [];
  const reviewed=a.time.toISOString();
  const preview=a.marked.length?previewFollowUp(a,a.marked):null;
  const held=preview ? [t('人工待查标记（行号）：','Manual follow-up (line numbers): ')+a.marked.join(', '),
    ...preview.amounts.map(x=>`${x.asset} · ${t('待查 / 剩余申报','Set aside / remaining claims')}: ${x.followUp} / ${x.remaining}`),
    preview.remaining?t(`试算：剩余 ${preview.remaining} 行，异常 ${preview.flagged} 行，重复引用 ${preview.shared} 项。`,
      `Preview: ${preview.remaining} remaining lines, ${preview.flagged} flagged, ${preview.shared} shared.`)
      :t('未剩余明细，无法判断是否相符。','No lines left to compare.'),
    preview.missing===null?t('未检查覆盖范围。','Coverage not checked.')
      :t(`试算未覆盖付款：${preview.missing} 项。`,`Preview: ${preview.missing} uncovered payments.`),
    t('试算不改变原始结论。','Preview only. Original findings are unchanged.')] : [];
  const paidLabel=t('申报 / 指定收款方实收','Claimed / paid to recipient');
  const totals=coverage.map(x=>`${paidLabel}: ${price(x.claimed)} / ${price(x.paid)} ${x.asset}`);
  const gaps=missing.map(x=>`${t('遗漏付款','Unclaimed')}: ${x.hash} / #${x.op} · ${x.amount} ${x.asset}`);
  const docs=r.invoices.map(g=>`${g.invoice} · ${price(g.claimed)} ${g.asset} · ${g.exceptions} ${t('行异常','flagged lines')}`);
  const refs=r.references.map(x=>`Ledger ${x.ledger} · ${x.hash}`);
  const rows=r.rows.map(x=>`${x.row} · ${x.invoice} | ${x.hash} / #${x.resolved??'?'} | ${x.amount} ${x.asset} | ${status(x)}`);
  const text=['OrbitPact / Stellar Testnet',source(a),t('内部复核说明','Internal review')+' · '+reviewed,'',
    title,summary,'',...docs,...totals,scope,'',...manualTrail(a),...held,...rows,...gaps,'',...refs,'',limit].join('\r\n');
  const lineRows=r.rows.map(x=>{
    const tx=r.references.findIndex(ref=>ref.hash===x.hash)+1;
    return `<tr><td>${x.row}</td><td>${esc(x.invoice)}</td><td>T${tx} / #${x.resolved??'–'}</td>
      <td>${price(x.amount)} ${esc(assetName(x.asset))}</td><td class="${x.issues.length?'orange':'green'}">${status(x)}
      ${a.marked.includes(x.row)?`<b class="manual-mark">${t('人工待查','Follow-up')}</b>`:''}</td></tr>`;
  }).join('');
  const paragraphs=items=>items.map(item=>`<div>${esc(item)}</div>`).join('');
  const head=[t('行','Line'),t('发票号','Invoice'),t('交易 / 操作','Tx / Op'),t('申报','Claim'),t('结论','Finding')];
  const article=`<article class="memo">
    <div class="memo-head"><strong>OrbitPact</strong><span>Stellar Testnet · ${source(a)}</span></div>
    <div class="memo-meta">${t('内部复核 · 全部明细','Internal review · All lines')} · ${reviewed}</div>
    <h2>${title}</h2><p>${summary}</p>
    <div class="memo-summary">${paragraphs(docs)}${paragraphs(totals)}</div>
    ${manualTrail(a).length?`<div class="memo-hold">${paragraphs(manualTrail(a))}</div>`:''}
    ${held.length?`<div class="memo-hold">${paragraphs(held)}</div>`:''}
    <table><thead><tr>${head.map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${lineRows}</tbody></table>
    ${paragraphs(gaps)}<div class="memo-refs"><div>${esc(scope)}</div>
    ${refs.map((s,i)=>`<div>T${i+1} · ${esc(s)}</div>`).join('')}</div>
    <p class="memo-limit">${limit}</p>
  </article>`;
  modal(t('复核说明','Review note'),`<p>${t('包含全部明细，不受筛选影响。仅供内部使用，请妥善保管。',
    'Includes all lines, even when filtered. Keep these records private.')}</p>
    ${article}<details class="note-raw"><summary>${t('查看纯文本','Plain text')}</summary>
      <textarea id="note" aria-label="${t('复核说明','Review note')}" readonly>${esc(text)}</textarea></details>
    <div class="dialogacts">${btn('copy',icon('copy',16)+t('复制','Copy'),'secondary')}
      ${btn('txt',icon('down',16)+t('下载文本','Save TXT'),'secondary')}
      ${btn('print',icon('print',17)+t('打印 / 存为 PDF','Print / PDF'),'primary')}</div>`,'wide note-dialog');
}

// Native print dialogs are viewport-bound. A transient, print-only copy allows
// long tables to paginate instead of clipping the rows beyond the modal.
window.addEventListener('beforeprint',()=>{
  const note=$('dialog').querySelector('.memo');
  if (!note || $('print-sheet'))return;
  const sheet=note.cloneNode(true);
  sheet.id='print-sheet';
  document.body.append(sheet);
});
window.addEventListener('afterprint',()=>$('print-sheet')?.remove());
