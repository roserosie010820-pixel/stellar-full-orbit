function fieldsDialog(){const a=active,r=a.result,row=r.rows[a.selected],p=r.payments.find(x=>x.hash===row.hash&&x.id===row.id);
 const pairs=[['from',t('付款方','From')],['to',t('收款方','To')],['asset',t('资产','Asset')],['amount',t('金额','Amount')]];
 modal(t('发票与付款原始字段','Invoice and payment fields'),`<p>${esc(row.invoice)} · ${t('第 '+row.row+' 行','Line '+row.row)} · ${status(row)}</p><div class="fullfield"><b>${t('交易哈希','Transaction')}</b><code>${row.hash}</code><b>${t('付款操作','Operation')}</b><code>${p?'#'+p.op+' · '+p.id:t('无唯一对应项','Not uniquely resolved')}</code>${a.pin?`<b>${t('指定收款方','Expected recipient')}</b><code>${a.pin}</code>`:''}
 ${pairs.map(([k,label])=>`<b class="${row.issues.includes(k)?'orange':''}">${label}</b><small>${t('发票','Invoice')}</small><code>${esc(row[k])}</code><small>${t('付款','Payment')}</small><code>${esc(p?.[k]??'–')}</code>`).join('')}</div>`);
}
function note(){const a=active,r=a.result,[title,summary]=outcome(a);
 const out=['OrbitPact  /  Stellar Testnet',source(a)+(a.synthetic?' · '+t('仅作演示，非商业发票','Synthetic invoices only'):''),t('内部复核说明','Internal review')+' · '+a.time.toISOString(),'',title,summary,'',
 ...r.invoices.map(g=>`${g.invoice} · ${price(g.claimed)} ${g.asset} · ${g.exceptions} ${t('行异常','flagged lines')}`),
 ...(r.coverage?.totals||[]).map(x=>`${t('申报 / 付给指定收款方','Claimed / paid to recipient')}: ${price(x.claimed)} / ${price(x.paid)} ${x.asset}`),
 a.pin?`${t('指定收款方','Expected recipient')}: ${a.pin}`:t('未核对完整覆盖范围。','Coverage was not checked.'),'',
 ...r.rows.map(x=>`${x.row} · ${x.invoice} | ${x.hash} / #${x.resolved??'?'} | ${x.amount} ${x.asset} | ${status(x)}`),
 ...(r.coverage?.uncovered||[]).map(x=>`${t('遗漏付款','Unclaimed')}: ${x.hash} / #${x.op} · ${x.amount} ${x.asset}`),'',
 t('仅核对发票与付款字段，不证明服务交付、损失或付款授权。本工具未发起付款。','Field comparison only. Not evidence of delivery, loss or authorization. No payment initiated.')].join('\r\n');
 modal(t('复核说明','Review note'),`<p>${t('供内部复核，不会自动发送给开票方。','For internal review only. Nothing is sent to the issuer.')}</p><textarea id="note" aria-label="${t('复核说明','Review note')}" readonly>${esc(out)}</textarea><div class="dialogacts">${btn('copy',icon('copy')+t('复制','Copy'),'secondary')}${btn('txt',icon('down')+t('下载说明','Download note'),'primary')}</div>`,'wide');
}
function saveEvidence(){const a=active;download('review.json',JSON.stringify({evidence:evidenceKind(a),syntheticExample:!!a.synthetic,reviewedAt:a.time.toISOString(),...a.result},null,2)+'\n','application/json')}
function pick(append){$('choose').value='';$('choose').dataset.append=append?'1':'';$('choose').click()}
$('choose').onchange=()=>importFiles(Array.from($('choose').files),$('choose').dataset.append==='1');
$('dialog').oncancel=e=>{e.preventDefault();dismiss()};
$('dialog').onclick=e=>{if(e.target!==$('dialog'))return;const b=$('dialog').getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom){dismiss();refresh++}};
$('brand').onclick=()=>show('home');
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b||b.disabled)return;const act=b.dataset.act;const idx=+b.dataset.i;
 switch(act){
 case 'home': case 'history':show(act);break;
 case 'open':case 'resume':active=recent[idx||0];show('review');break;
 case 'clear':modal(t('清空本次记录？','Clear session?'),`<p>${t('页面内的核对结果将被移除。你已下载的文件不受影响。','Reviews will be removed from this page. Downloaded files are unaffected.')}</p><div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('confirm',t('清空','Clear'),'primary')}</div>`);break;
 case 'confirm':dismiss();recent=[];draft=null;active=null;show('history');break;
 case 'guide':guide();break;
 case 'tools':tools();break;
 case 'format':explainFormat();break;
 case 'lang':cn=!cn;show(screen,false);$('utils').querySelector('.lang').focus({preventScroll:true});break;
 case 'close':dismiss();break;
 case 'sample':dismiss();example(false);focusTitle();break;
 case 'toggle':example(!active.both);document.querySelector('[data-act="toggle"]')?.focus({preventScroll:true});break;
 case 'file':dismiss();pick(false);break;
 case 'morefile':pick(true);break;
 case 'paste':startDraft();draftForm();break;
 case 'manual':startDraft();lineEditor();break;
 case 'fix':startDraft(active);lineEditor(active.selected);break;
 case 'line':cancelLookup();refresh++;lineEditor();break;
 case 'backdraft':draftForm();break;
 case 'add':startDraft(active);draftForm();pick(true);break;
 case 'edit':startDraft(active);draftForm();break;
 case 'template':download('template.csv',cleanHeader+'\r\n','text/csv');break;
 case 'starter':download('sample.csv',demo.samples[0]+'\n'+demo.samples[1].split('\n').slice(1).join('\n')+'\n','text/csv');break;
 case 'run':await run();break;
 case 'list':case 'map':active.view=act;document.querySelectorAll('.switch').forEach(s=>s.setAttribute('aria-pressed',String(s===b)));evidence();break;
 case 'select':case 'peer':select(idx);if(act==='peer')document.querySelector(`[data-act="select"][data-i="${idx}"]`)?.focus({preventScroll:false});break;
 case 'details':fieldsDialog();break;
 case 'note':note();break;
 case 'save':download('lines.csv',reviewCsv(active.result,(active.synthetic?'synthetic_':'')+evidenceKind(active)),'text/csv');break;
 case 'json':saveEvidence();break;
 case 'txt':download('review.txt',$('note').value);break;
 case 'copy':{const target=$('note');target.select();try{await navigator.clipboard.writeText(target.value);b.textContent=t('已复制','Copied')}catch{b.textContent=t('已选中，请手动复制','Selected. Copy manually.')}break}
 }
});
window.addEventListener('resize',()=>requestAnimationFrame(draw));
for(const evt of ['dragover','drop'])document.addEventListener(evt,e=>{e.preventDefault();if($('dialog').open||screen!=='home')return;
 const target=$('drop');target.classList.toggle('over',evt==='dragover');if(evt==='drop')importFiles(Array.from(e.dataTransfer.files))});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop')?.classList.remove('over')});
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('drop')?.classList.remove('over')});
// Preserve previous shared exercise links and local workspace bookmarks.
function forwardBookmark() {
  const hash = location.hash;
  if (localApp && /^#(receipt|review|invoice|batch|paid-audit)$/.test(hash)) {
    location.replace('/workspace' + hash);
    return true;
  }
  if (/^#split=[1-7]-[1-7]$/.test(hash)) {
    const target = location.protocol === 'file:' ? 'split-compat.html' : 'split.html';
    location.replace(target + hash);
    return true;
  }
  return false;
}
window.addEventListener('hashchange', forwardBookmark);
if (!forwardBookmark()) show('home', false);
