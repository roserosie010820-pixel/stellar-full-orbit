// Portable review cases include only invoice inputs and manual flags, never a cached verdict.
let noticeTimer;
function flash(text) {
  clearTimeout(noticeTimer);
  $('notice').textContent=text;
  noticeTimer=setTimeout(()=>{ $('notice').textContent=''; },3200);
}
function followActions(a,row) {
  if (!row.issues.length) return '';
  const marked=a.marked.includes(row.row);
  const group=a.result.rows.filter(x=>x.invoice===row.invoice && x.issues.length);
  const all=group.every(x=>a.marked.includes(x.row));
  return `<div class="follow-actions">
    ${btn('mark',icon('flag',16)+ (marked?t('取消本行待查','Unmark this line'):t('标记此行待查','Flag for follow-up')),'ink',`aria-pressed="${marked}"`)}
    ${group.length>1?btn('mark-group',all?t('取消该票全部待查','Unmark invoice'):t(`标记该票 ${group.length} 行异常`,`Flag all ${group.length} on invoice`),'text',`aria-pressed="${all}"`):''}
  </div>`;
}
function updateFollow(action) {
  const a=active, row=a.result.rows[a.selected];
  if (action==='undo') {
    if (!a.previous.length) return;
    a.marked=a.previous.pop();
  } else {
    const lines=a.result.rows.filter(r=>r.issues.length && (action==='reset' ||
      (action==='mark' ? r===row : r.invoice===row.invoice))).map(r=>r.row);
    if(!lines.length) return;
    const next=new Set(a.marked);
    const remove=action==='reset'||lines.every(n=>next.has(n));
    for(const n of lines) remove?next.delete(n):next.add(n);
    a.previous.push(a.marked);
    if(a.previous.length>20)a.previous.shift();
    a.marked=[...next].sort((a,b)=>a-b);
  }
  needsCopy.add(a);
  syncLeaveGuard();
  const top=$('detail').getBoundingClientRect().top;
  caseBar();
  projection();
  evidence();
  const focus=$('detail').hidden?$('filter'):document.querySelector(`[data-act="${action}"]`) || document.querySelector('[data-act="mark"]');
  if (!$('detail').hidden && window.matchMedia('(max-width: 820px)').matches && (action==='mark'||action==='mark-group')) {
    window.scrollBy(0,$('detail').getBoundingClientRect().top-top);
    flash(a.marked.length?t(`${a.marked.length} 行待查，点「查看试算」查看剩余明细。`,`${a.marked.length} for follow-up. See preview for the remaining lines.`):t('标记已清除','Flags cleared'));
  }
  focus?.focus({preventScroll:!$('detail').hidden});
  if (!window.matchMedia('(max-width: 820px)').matches) focus?.scrollIntoView({block:'nearest'});
}
function projection() {
  const a=active, box=$('projection');
  if (!a.marked.length) {
    box.innerHTML=a.previous.length?`<div class="unmarked">${t('已清除标记','Flags cleared')}${btn('undo',icon('undo',15)+t('撤销','Undo'),'text')}</div>`:'';
    return;
  }
  const p=previewFollowUp(a,a.marked);
  const summary=p.remaining?t(`剩余 ${p.remaining} 行：异常 ${p.flagged} 行，重复引用 ${p.shared} 项`,`${p.remaining} lines left · ${p.flagged} flagged · ${p.shared} shared`):t('未剩余明细，无法判断是否相符。','No lines left to compare.');
  const missing=p.missing===null?t('未检查覆盖范围','Coverage not checked'):t(`未覆盖付款 ${p.missing} 项`,`${p.missing} uncovered payments`);
  box.innerHTML=`<div class="split"><h2>${icon('flag',17)}${t(`待查 ${a.marked.length} 行 · 试算`,`Follow-up preview · ${a.marked.length} set aside`)}</h2>
    <div class="actions">${a.previous.length?btn('undo',icon('undo',15)+t('撤销','Undo'),'text'):''}${btn('reset',t('清除标记','Clear flags'),'subtle')}</div></div>
    <div class="scenario">${p.amounts.map(x=>`<div><b>${esc(assetName(x.asset))}</b><span>${t('原申报','Claimed')} <strong>${price(x.claimed)}</strong></span><span>${t('待查','Set aside')} <strong>${price(x.followUp)}</strong></span><span>${t('剩余','Remaining')} <strong>${price(x.remaining)}</strong></span></div>`).join('')}</div>
    <p>${summary} · ${missing}</p><small>${t('仅试算移除待查行后的情况。原核对结果不变，不代表付款批准。','Preview excludes these lines. Original findings remain below. Not payment approval.')}</small>`;
}
function askSave() {
  modal(t('保存复核单','Save a case'),`<p>${t('复核单包含发票明细、公开地址、待查标记、预算与更正记录，是未加密的本地 JSON 文件。请妥善保管。','This unencrypted JSON file contains your invoice rows, public addresses, flags, budget and any revision history. Store it privately.')}</p>
    <div class="lookup">${t('返回工作台选择「打开复核单」重新计算。文件校验值只检查意外修改，不证明签名或付款。','Choose Open a case to recalculate. The checksum detects accidental edits, not the identity of the author or proof of payment.')}</div>
    <div role="alert" id="error"></div><div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('download-case',icon('down',16)+t('下载复核单','Download case'),'primary')}</div>`);
}
async function saveCase() {
  const n=++refresh;
  try {
    const text=await writeWorkflow(active);
    if(n!==refresh)return;
    const id=active.result.rows[0].invoice;
    download('case-'+id+'-'+workflowState(active)+'-'+JSON.parse(text).checksum.slice(0,8)+'.json', text, 'application/json');
    needsCopy.delete(active);
    syncLeaveGuard();
    dismiss();
    caseBar();
    flash(t('已请求下载，稍后可用「打开复核单」继续。','Download requested. Choose Open a case to resume.'));
  } catch {
    if(n===refresh)$('error').textContent=t('无法保存。请检查大小（最多 1 MiB）以及是否在 HTTPS 或本机使用支持 Web Crypto 的浏览器。','Could not save. Check the 1 MiB limit and use Web Crypto on HTTPS or localhost.');
  }
}
function pickCase(){dismiss();$('case-file').value='';$('case-file').click()}
$('case-file').onchange=()=>openCase($('case-file').files[0]);
async function openCase(file) {
  if(!file)return;
  const n=++refresh;
  try {
    if(file.size>packetLimit)throw Error('Case too large.');
    const saved=await readWorkflow(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    if(n!==refresh)return;
    startDraft({csv:saved.invoiceCsv,pin:saved.expectedRecipient,synthetic:saved.syntheticExample});
    draft.saved=saved;
    draftForm();
  } catch {
    if(n!==refresh)return;
    modal(t('无法打开复核单','Cannot open this case'),`<p>${t('请使用「保存复核单」下载的原始 JSON（最多 1 MiB），而非结果导出。文件可能被修改或格式不符。','Choose the original file from Save case (up to 1 MiB), not an exported report. The file may be changed or invalid.')}</p><div class="dialogacts">${btn('restore',t('重新选择','Choose another'),'primary')}</div>`);
  }
}
