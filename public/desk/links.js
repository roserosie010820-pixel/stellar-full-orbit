// A session check is advisory, not a permanent record. Only an earlier
// completion blocks another local completion; active peers need a decision.
function mayComplete(a) {
  const link=caseLinks(a,recent);
  return canFinish(a) && !link.blocked && !link.inconsistent;
}
function linkLabel(link) {
  return link.blocked?t(`${link.count} 项付款跨单引用，涉及已完成记录`,`${link.count} shared with other cases · includes completed`):
    t(`${link.count} 项付款也在其他复核单`,`${link.count} shared with other cases`);
}
function linkBanner(link) {
  return `<div class="linked-banner">${icon('link',19)}<div><b>${linkLabel(link)}</b>
    <small>${t('同一标签页，不同发票号。可能是改版，不等于重复付款。','Different invoice IDs in this tab. Could be a revision, not a second transfer.')}</small></div>
    ${!active.pin||active.pending||active.closed?btn('links',t('查看引用','See references')+icon('right',15),'text'):''}</div>`;
}
function queueOverview() {
  if(!recent.length)return '';
  const prior=recent.filter(a=>a.closed).length, waiting=recent.filter(a=>a.pending).length;
  const linked=recent.filter(a=>caseLinks(a,recent).count).length;
  const stats=[
    ['files',t('待复核','Needs review'),recent.length-prior-waiting],
    ['clock',t('待回复','Waiting on issuer'),waiting],
    ['good',t('已完成','Completed'),prior],
    ['link',t('跨单共用凭证','Cases sharing references'),linked],
  ];
  return `<div class="queue-stats">${stats.map(([symbol,title,n])=>`<div class="q-${symbol}">${icon(symbol,19)}<small>${title}</small><b>${n}</b></div>`).join('')}</div>
    <div class="capacity"><span>${t('本标签页','This tab')} · ${recent.length} / 10</span><div>${recent.map(a=>`<i class="${workflowState(a)}"></i>`).join('')}</div>
    <small>${t('仅对比明细已匹配的复核单；移除记录后不再比较。','Cross-checks matched cases only. Removing a case ends its comparison.')}</small></div>`;
}
function showLinks() {
  const a=active, link=caseLinks(a,recent);
  if (!link.count)return;
  const total=link.totals.map(x=>price(x.amount)+' '+esc(assetName(x.asset))).join(' · ');
  const pairs=link.matches.map(({index,pairs})=>{
    const other=recent[index];
    let allowed=true;
    try{pairedInputs(a,other)}catch{allowed=false}
    return `<section class="cross-case">
      <h3>${esc(nameOf(other))} · ${caseLabel(other)}</h3>
      <div class="diff-list">${pairs.map(pair=>{
        const row=a.result.rows[pair.current-2], prior=other.result.rows[pair.other-2];
        return `<div><b>${esc(row.invoice)} → ${esc(prior.invoice)}</b>
          <span>${short(row.hash)} #${row.resolved}</span>
          <strong>${pair.consistent?price(row.amount)+' '+esc(assetName(row.asset)):t('证据冲突','Inconsistent')}</strong></div>`;
      }).join('')}</div>
      <div class="actions">${btn('see-other',t('打开对应单据','Open other case')+icon('more',15),'text',`data-i="${index}"`)}
        ${allowed?btn('pair',icon('plus',15)+t('合并复核','Review together'),'ink',`data-i="${index}"`):
         `<small>${t('范围或证据不一致，或超出导入限制。','Incompatible scope, evidence or import size.')}</small>`}</div>
      </section>`;
  }).join('');
  const stopped=link.inconsistent||link.blocked;
  modal(t('跨复核单核对','Compare across cases'),`<div class="compare-stats">
      <small>${t('同一付款只计一次，不是损失金额','Each shared payment counted once · not a loss estimate')}</small>
      <strong>${link.inconsistent?t('证据不一致','Inconsistent evidence'):total}</strong>
      <p>${linkLabel(link)}</p></div>
      <p>${t('仅比对本标签页内明细相符、发票号不同的记录。交易与操作号相同才计入。同一发票改版需单独核实。合并会新建一份复核单，不沿用旧状态。','Matched cases in this tab only. Same transaction and operation, different invoice IDs. Check revisions separately. Reviewing together creates a new case with no inherited decision.')}</p>
      ${pairs}
      ${stopped?`<div class="lookup">${t('已有完成记录或证据冲突，不能再次标记为完成。请核实来源及旧记录。','Prior completion or inconsistent records: cannot mark this case complete. Check the source and earlier decision.')}</div>`:''}
      <div class="dialogacts">${btn('close',t('返回','Back'),'secondary')}
        ${mayComplete(a)&&!a.closed?btn('same-scope',t('已核对，只办结本单','Reviewed · finish this case only'),'primary'):''}</div>`,'wide');
}
function pairCases(other) {
  if(!roomForCase())return;
  const input=pairedInputs(active,other);
  startDraft(input);
  draft.paired=true;
  draftForm();
}
