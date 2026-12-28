// View state stays in memory. Download is a request to the browser, not proof of a disk write.
const needsCopy = new WeakSet();
let editingInput = false;
function warnOnLeave(event) {
  event.preventDefault();
  event.returnValue = true;
}
function syncLeaveGuard() {
  const changed = editingInput || recent.some(a => needsCopy.has(a));
  if (changed) window.addEventListener('beforeunload', warnOnLeave);
  else window.removeEventListener('beforeunload', warnOnLeave);
}
function copyHint(a) {
  return needsCopy.has(a) ? t('仅在此页 · 退出前保存','Tab only · save before leaving') : '';
}
function resumePanel() {
  const a = active?.result ? active : recent[0];
  if (!a) return '';
  const next = a.pending ? t('继续核对','Resume case') : a.closed ? t('查看结果','View result') : t('继续核对','Resume');
  return `<section class="resume-strip">
    <div>${icon('clock',20)}<b>${esc(nameOf(a))}</b></div>
    <small>${source(a)} · ${caseLabel(a)} · ${copyHint(a) || outcome(a)[0]}</small>
    ${btn('resume',next+icon('right',16),'ink',`data-i="${recent.indexOf(a)}"`)}
  </section>`;
}
// Review each shared operation once, not once per duplicate line. Keep the
// separate exceptions visible when a line also has a field discrepancy.
function reviewStops(r) {
  const stops = [], seen = new Set();
  for (const [i,row] of r.rows.entries()) {
    if (!row.issues.length) continue;
    const key = row.hash + ':' + row.resolved;
    if (row.issues.length === 1 && row.issues[0] === 'reused' && seen.has(key)) continue;
    stops.push({i, row});
    if (row.issues.includes('reused')) seen.add(key);
  }
  for (const payment of r.coverage?.uncovered ?? []) stops.push({payment});
  return stops;
}
function pathBar() {
  const a = active, stops = reviewStops(a.result), box = $('review-path');
  if (!box || !stops.length) return;
  const row = a.result.rows[a.selected];
  let at = stops.findIndex(s => s.row === row);
  if (at < 0 && row.issues.includes('reused')) at = stops.findIndex(s =>
    s.row?.hash === row.hash && s.row.resolved === row.resolved);
  const next = (at + 1) % stops.length;
  const count = at < 0 ? t(`共 ${stops.length} 处待核实`,`${stops.length} to inspect`) :
    t(`问题 ${at+1} / ${stops.length}`,`Finding ${at+1} of ${stops.length}`);
  const focus = at < 0 ? null : row;
  const target = focus ? esc(focus.invoice) + ' · ' + status(focus) : t('检查整单','Review all lines');
  const missing = stops[next].payment;
  const label = missing ? t(`查看漏项 #${missing.op}`,`Missing #${missing.op}`) :
    at < 0 ? t('定位问题','Find issue') : stops.length===1 ? t('查看明细','Details') :
    next===0 ? t('回到第一处','First finding') : t('下一处','Next finding');
  const filtered = a.view==='list' && (a.query || a.filter!=='all');
  box.innerHTML = `<div class="path-row"><div><b>${count}</b><small>${target}${filtered?t(' · 跳转会清除筛选',' · Jump clears filters'):''}</small></div>
    <div class="path-nav">${at>0?btn('locate',icon('back',16),'square',`data-i="${at-1}" aria-label="${t('上一处','Previous finding')}"`):''}
    ${btn('locate',label+icon('right',16),'ink',`data-i="${next}"`)}</div></div>`;
}
function focusFinding(i) {
  const a = active, stops = reviewStops(a.result), stop = stops[i];
  if (!stop) return;
  if ($('dialog').open) dismiss();
  if (stop.payment) {
    const p = stop.payment, next = (i+1)%stops.length;
    modal(t('这项付款没有发票明细','Payment without an invoice line'),
      `<div class="tag">${t('问题','Finding')} ${i+1} / ${stops.length} · ${source(a)}</div>
      <h3>#${p.op} · ${price(p.amount)} ${esc(assetName(p.asset))}</h3>
      <p>${t('请对照独立的开票记录，补齐缺失的发票或向开票方核实。不要把付款记录本身当发票。','Check the issuer’s records. Add the missing invoice or ask for clarification. A payment is not an invoice.')}</p>
      <div class="lookup">${t('交易','Transaction')}<code>${p.hash}</code>${t('操作 ID','Operation ID')}<code>${p.id}</code>${t('指定收款方','Expected recipient')}<code>${esc(a.pin)}</code></div>
      <div class="dialogacts">${btn('close',t('返回','Back'),'secondary')}
      ${stops.length>1?btn('locate',next?t('下一处','Next finding'):t('回到第一处','First finding'),'ink',`data-i="${next}"`):''}
      ${a.exerciseOnly && !a.steps.length && !a.pending ? btn('try-fix',t('预览模拟更正','Preview sample fix'),'primary') :
        !a.pending?btn('append-missing',t('追加发票','Add invoice'),'primary'):''}</div>`);
    return;
  }
  if (a.view==='list') clearFilters();
  select(stop.i);
  const current = document.querySelector('[data-act="select"][aria-pressed="true"]');
  if (a.view==='list') current?.scrollIntoView({block:'nearest'});
  const detail=$('detail');
  detail.focus({preventScroll:true});
  detail.scrollIntoView({block:'nearest'});
}

// A dropped file never auto-applies a correction. The request ID selects a
// candidate, not an identity; require one unambiguous open request and review.
async function routeFile(file) {
  const token = ++refresh;
  try {
    const text = await readLocal(file);
    if (token !== refresh) return;
    const data = JSON.parse(text);
    if (data?.schema === packetTypes.request) {
      const q = await readQuestion(text);
      if (token === refresh) issuerResponse(q);
      return;
    }
    if (data?.schema !== packetTypes.reply) return openCase(file);
    const matches = recent.filter(a => a.pending && a.pending.requestId === data.requestId);
    if (matches.length !== 1) {
      modal(t('先打开对应的复核单','Open the matching case first'),
        `<p>${t('没有唯一匹配的待回复请求。请打开自己保存的复核单，重新核对后选择「核对回复」。','No unique waiting request in this tab. Recheck your saved case, then choose Check reply in the matching review.')}</p>
        <div class="dialogacts">${btn('go-queue',t('复核中心','Cases'),'secondary')}${btn('restore',t('打开复核单','Open case'),'primary')}</div>`);
      return;
    }
    const [a] = matches;
    const preview = reviewReply(a,text);
    active = a;
    show('review');
    showChanges(a.pending,preview.next.steps.at(-1).reply,preview);
  } catch {
    if (token === refresh) modal(t('无法识别文件','File not recognized'),
      `<p>${t('请选择原始复核单、更正请求或对应回复，最大 1 MiB。没有修改任何明细。','Use an original case, request or matching reply up to 1 MiB. No lines changed.')}</p>`);
  }
}

// Keep typed data when a user accidentally clicks the backdrop or presses Esc.
$('dialog').addEventListener('input', event => {
  if (!event.target.matches('#csv,#pin,.line-editor input,#replacement-csv')) return;
  editingInput = true;
  syncLeaveGuard();
});
function closeOrKeep() {
  if (!editingInput) return dismiss();
  if ($('discard-warning')) return $('keep-editing').focus();
  const warning = document.createElement('div');
  warning.id = 'discard-warning';
  warning.className = 'lookup';
  warning.innerHTML = `<b>${t('放弃尚未核对的输入？','Discard your unsaved input?')}</b>
    <div class="actions">${btn('keep-editing',t('继续编辑','Keep editing'),'ink','id="keep-editing"')}${btn('discard-input',t('放弃并关闭','Discard & close'),'text')}</div>`;
  $('dialog').querySelector('.dlgbody').prepend(warning);
  $('keep-editing').focus();
  $('dialog').scrollTop = 0;
}
