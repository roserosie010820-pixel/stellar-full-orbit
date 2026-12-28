function fieldsDialog(){const a=active,r=a.result,row=r.rows[a.selected],p=r.payments.find(x=>x.hash===row.hash&&x.id===row.id);
 const pairs=[['from',t('付款方','From')],['to',t('收款方','To')],['asset',t('资产','Asset')],['amount',t('金额','Amount')]];
 modal(t('发票与付款原始字段','Invoice and payment fields'),`<p>${esc(row.invoice)} · ${t('第 '+row.row+' 行','Line '+row.row)} · ${status(row)}</p><div class="fullfield"><b>${t('交易哈希','Transaction')}</b><code>${row.hash}</code><b>${t('付款操作','Operation')}</b><code>${p?'#'+p.op+' · '+p.id:t('无唯一对应项','Not uniquely resolved')}</code>${a.pin?`<b>${t('指定收款方','Expected recipient')}</b><code>${a.pin}</code>`:''}
 ${pairs.map(([k,label])=>`<b class="${row.issues.includes(k)?'orange':''}">${label}</b><small>${t('发票','Invoice')}</small><code>${esc(row[k])}</code><small>${t('付款','Payment')}</small><code>${esc(p?.[k]??'–')}</code>`).join('')}</div>`);
}
function saveEvidence(){const a=active;download('review.json',JSON.stringify({localReview:manualTrail(a),policy:a.policy,evidence:evidenceKind(a),syntheticExample:!!a.synthetic,reviewedAt:a.time.toISOString(),...a.result},null,2)+'\n','application/json')}
function pick(append){$('choose').value='';$('choose').dataset.append=append?'1':'';$('choose').click()}
$('choose').onchange=()=>prepareFiles(Array.from($('choose').files),$('choose').dataset.append==='1');
$('dialog').oncancel=e=>{e.preventDefault();closeOrKeep()};
$('dialog').onclick=e=>{if(e.target!==$('dialog'))return;const b=$('dialog').getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom){closeOrKeep()}};
$('brand').onclick=()=>show('home');
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b||b.disabled)return;const act=b.dataset.act;const idx=+b.dataset.i;
 if (editingInput && $('dialog').open && ['challenge','sample','fast-review','trail','home','history','tools','guide'].includes(act)) { closeOrKeep(); return; }
 switch(act){
 case 'locate':focusFinding(idx);break;
 case 'append-missing':dismiss();startDraft(active);draftForm();break;
 case 'try-fix':dismiss();await practiceReply();break;
 case 'ask-row':questionForm(true);break;
 case 'challenge':await startEqualReview();break;
 case 'practice-reply':await practiceReply();break;
 case 'trail':case 'proof-here':await beginTrail(act==='proof-here');break;
 case 'stage':journey.stage=idx;storyView();$('stage-heading').focus({preventScroll:true});$('stage-heading').scrollIntoView({block:'nearest'});break;
 case 'back-case':active=returnCase;returnCase=null;show('review');break;
 case 'audit-proof':await auditProof();break;
 case 'export-audit':exportObject('mpp-attestation',demo.paid);break;
 case 'pair-detail':pairDetails();break;
 case 'plan':case 'plan-case':planForm(act==='plan-case');break;
 case 'demo-bundle':exportObject('example-signed-pair',demo.bundle);break;
 case 'cap-test':tryBudget();break;
 case 'signed-files':signedFiles();break;
 case 'signed-kit':usageKit();break;
 case 'signed-question':exportObject('signed-bill-dispute',journey.check.dispute);break;
 case 'download-usage':exportObject('archive-statements',demo.trail.response);break;
 case 'live-story':confirmStoryRead();break;
 case 'confirm-live':await onlineStory(b);break;
 case 'fast-review':dismiss();example(true);break;
 case 'map-cols':mapDraft();break;
 case 'budget':budgetDialog();break;
 case 'finish':completeDialog();break;
 case 'finish-yes':if(mayComplete(active))replaceCase({...active,closed:true},t('已标记完成，请在离开前保存复核单。','Completed. Save your case before leaving.'));break;
 case 'reopen':replaceCase({...active,closed:false});break;
 case 'ask':questionForm();break;
 case 'pin-case':pinDialog();break;
 case 'cancel-ask':cancelDialog();break;
 case 'cancel-yes':replaceCase(cancelQuestion(active),t('请求已取消。原始明细未改变。','Request cancelled. Invoice unchanged.'));break;
 case 'links':showLinks();break;
 case 'pair':pairCases(recent[idx]);break;
 case 'same-scope':dismiss();completeDialog();break;
 case 'see-other':dismiss();active=recent[idx];show('review');break;
 case 'request-file':requestFile();break;
 case 'export-question':exportObject('request-'+active.pending.invoice,active.pending);break;
 case 'respond':providerForm();break;
 case 'reply':replyDialog();break;
 case 'timeline':timeline();break;
 case 'show-revision':{const step=active.steps[idx];showChanges(step.question,step.reply);break}
 case 'prior':modal(t('原始明细','Original lines'),`<pre class="original-table">${esc(active.original??active.csv)}</pre><div class="dialogacts">${btn('timeline',t('返回证据记录','Back to evidence'),'secondary')}</div>`,'wide');break;
 case 'remove-one':removeCase(idx);break;
 case 'drop-case':dismiss();recent.splice(idx,1);if(!recent.includes(active))active=null;returnCase=null;syncLeaveGuard();show('history');break;
 case 'go-queue':dismiss();caseFilter='all';show('history');break;
 case 'queue-filter':caseFilter=b.dataset.key;historyPage();document.querySelector('.queue-tab[aria-pressed=true]').focus({preventScroll:true});break;
 case 'restore':pickCase();break;
 case 'save-case':askSave();break;
 case 'download-case':await saveCase();break;
 case 'undo':case 'reset':case 'mark':case 'mark-group':updateFollow(act);break;
 case 'preview':$('projection').focus();$('projection').scrollIntoView({block:'start'});break;
 case 'op':{
   const lines=b.dataset.lines.split(',').map(Number);
   const line=lines[(lines.indexOf(active.result.rows[active.selected].row)+1)%lines.length];
   select(active.result.rows.findIndex(row=>row.row===line));break;
 }
 case 'home':case 'history':caseFilter='all';show(act);break;
 case 'open':case 'resume':active=recent[idx||0];show('review');break;
 case 'clear':modal(t('清空本次记录？','Clear session?'),`<p>${t('页面内的核对结果将被移除。你已下载的文件不受影响。','Reviews will be removed from this page. Downloaded files are unaffected.')}</p><div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('confirm',t('清空','Clear'),'primary')}</div>`);break;
 case 'confirm':dismiss();recent=[];syncLeaveGuard();draft=null;active=null;returnCase=null;caseFilter='all';show('history');break;
 case 'guide':guide();break;
 case 'tools':tools();break;
 case 'format':explainFormat();break;
 case 'lang':cn=!cn;show(screen,false);$('utils').querySelector('.lang').focus({preventScroll:true});break;
 case 'close':closeOrKeep();break;
 case 'discard-input':dismiss();break;
 case 'keep-editing':$('discard-warning').remove();($('line-0')||$('replacement-csv')||$('csv')||$('dialog').querySelector('button')).focus();break;
 case 'sample':dismiss();example(false);focusTitle();break;
 case 'toggle':example(!active.both);document.querySelector('[data-act="toggle"]')?.focus({preventScroll:true});break;
 case 'file':dismiss();pick(false);break;
 case 'morefile':pick(true);break;
 case 'paste':startDraft();draftForm();break;
 case 'manual':startDraft();lineEditor();break;
 case 'fix':startDraft(active);lineEditor(active.selected);break;
 case 'grid':toggleGrid($('grid').hidden);break;
 case 'edit-draft':cancelLookup();refresh++;lineEditor(idx);break;
 case 'line':cancelLookup();refresh++;lineEditor();break;
 case 'backdraft':draftForm();break;
 case 'add':startDraft(active);draftForm();pick(true);break;
 case 'edit':startDraft(active);draftForm();break;
 case 'template':download('template.csv',cleanHeader+'\r\n','text/csv');break;
 case 'starter':download('sample.csv',demo.samples[0]+'\n'+demo.samples[1].split('\n').slice(1).join('\n')+'\n','text/csv');break;
 case 'run':await run();break;
 case 'list':case 'map':active.view=act;document.querySelectorAll('.switch').forEach(s=>s.setAttribute('aria-pressed',String(s===b)));evidence();break;
 case 'reset-filter':clearFilters();$('find-line').focus();break;
 case 'select':select(idx);break;
 case 'peer':{
   const target='[data-act="select"][data-i="'+idx+'"]';
   if (active.view==='list' && !document.querySelector(target)) clearFilters();
   select(idx);
   document.querySelector(target)?.focus();
   break;
 }
 case 'details':fieldsDialog();break;
 case 'note':note();break;
 case 'save':download('lines.csv',reviewCsv(active.result,(active.synthetic?'synthetic_':'')+evidenceKind(active)),'text/csv');break;
 case 'json':saveEvidence();break;
 case 'txt':download('review.txt',$('note').value);break;
 case 'print':window.print();break;
 case 'copy':{const target=$('note');try{await navigator.clipboard.writeText(target.value);b.textContent=t('已复制','Copied')}catch{target.parentElement.open=true;target.select();b.textContent=t('已选中，请手动复制','Selected. Copy manually.')}break}
 }
});
window.addEventListener('resize',()=>requestAnimationFrame(draw));
for(const evt of ['dragover','drop'])document.addEventListener(evt,e=>{e.preventDefault();if($('dialog').open||screen!=='home')return;
 const target=$('drop');target.classList.toggle('over',evt==='dragover');if(evt==='drop'){
  const files=Array.from(e.dataTransfer.files);
  if(files.length===1 && /\.json$/i.test(files[0].name))routeFile(files[0]);else prepareFiles(files);
 }});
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
if (!forwardBookmark()) {
  show('home', false);
  if(location.hash==='#signed')beginTrail();
  else if(location.hash==='#challenge')startEqualReview();
  else if(location.hash==='#compare')example(true);
  else if(location.hash==='#supplier')providerForm();
  else if(location.hash==='#plan')planForm();
  else if(location.hash==='#usage')signedFiles();
  else if(location.hash==='#mpp')auditProof();
}
