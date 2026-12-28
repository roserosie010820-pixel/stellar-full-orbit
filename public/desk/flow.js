// Cases live in this tab only. Replacing a pending question or a revision
// updates the same entry; deliberately editing source data starts a new one.
const caseLabels = {
  new:['待处理','To review'], review:['复核中','In review'],
  waiting:['等开票方回复','Awaiting reply'], done:['已完成','Completed'],
};
const caseLabel = a => t(...caseLabels[workflowState(a)]);
const reasonLabels = {
  reuse:['付款凭证重复引用','Shared payment reference'],
  fields:['付款与账单字段不符','Payment details differ'],
  missing:['缺少发票明细','Missing invoice lines'],
  clarify:['请核实本次收费','Clarify these charges'],
};
const exportObject = (name,obj) => download(name+'.json',JSON.stringify(obj,null,2)+'\n','application/json');
let caseFilter='all';
function historyPage() {
  const tabs=['all',...Object.keys(caseLabels)];
  const chosen=recent.map((a,i)=>({a,i})).filter(({a})=>caseFilter==='all'||workflowState(a)===caseFilter);
  const tabButtons=tabs.map(k=>{
    const n=k==='all'?recent.length:recent.filter(a=>workflowState(a)===k).length;
    const title=k==='all'?t('全部','All'):t(...caseLabels[k]);
    return btn('queue-filter',`${title} <b>${n}</b>`,'queue-tab',`data-key="${k}" aria-pressed="${caseFilter===k}"`);
  }).join('');
  const cards=chosen.map(({a,i})=>{
    const link=caseLinks(a,recent);
    const summary=link.count?linkLabel(link):a.pending?t('请求更正：','Asked about ')+esc(a.pending.invoice):
      a.result.needsReview?outcome(a)[0]:a.policy?.within===false?t('预算需复核','Budget check needed'):t('明细字段相符','Line fields match');
    const badge=`<span class="wf-state ${workflowState(a)}">${caseLabel(a)}</span>`;
    return `<div class="case-entry">${btn('open',icon(a.pending?'clock':a.closed?'good':'files',21)+
      `<div><b>${esc(nameOf(a))}</b><small>${copyHint(a)?copyHint(a)+" · ":""}${source(a)} · ${a.time.toLocaleTimeString(cn?'zh-CN':'en-US',{hour:'2-digit',minute:'2-digit'})}</small></div>
       <div class="${link.count?'orange':''}">${summary}<small>${a.marked.length?t(`${a.marked.length} 行待查`,`${a.marked.length} for follow-up`):t(`${a.result.rows.length} 行明细`,`${a.result.rows.length} lines`)}</small></div>${badge}${icon('more',16)}`,
        'historyrow',`data-i="${i}"`)}
      ${btn('remove-one',icon('bin',16),'square',`data-i="${i}" aria-label="${t('移除','Remove')} ${esc(nameOf(a))}"`)}</div>`;
  }).join('');
  $('root').innerHTML=`<section class="simple queue"><div class="split"><h1 tabindex="-1">${t('复核中心','Review cases')}</h1>
    <div class="actions">${btn('restore',icon('folder')+t('打开复核单','Open case'),'secondary')}${btn('home',icon('plus')+t('新建核对','New review'),'primary')}</div></div>
    <p>${t('仅保留在当前标签页。关闭或刷新前请保存。','Stored in this tab only. Save cases before reloading or leaving.')}</p>
    ${queueOverview()}
    <div class="queue-tabs">${tabButtons}</div>
    ${cards?`<div class="recentlist">${cards}</div>`:`<div class="empty">${artwork('case')}<h2>${recent.length?t('这里没有匹配的复核单','No cases in this view'):t('还没有复核单','No reviews yet')}</h2>
      ${recent.length?btn('queue-filter',t('查看全部','Show all'),'text','data-key="all"'):btn('sample',t('用样例核对','Try the example')+icon('right'),'text')}</div>`}
    <div class="finish">${btn('respond',icon('files',16)+t('我是开票方 · 回复更正请求','Supplier · Reply to a request'),'text')}
    ${recent.length?btn('clear',icon('bin',16)+t('清空本次记录','Clear session'),'subtle'):''}</div></section>`;
}

function roomForCase() {
  if(recent.length<10)return true;
  modal(t('请先保存并移除一份复核单','Your case list is full'),
    `<p>${t('为避免丢失，未覆盖已有记录。请去复核中心保存并移除不再使用的复核单，再重试。','Nothing was overwritten. Save and remove an earlier case in Review cases, then try again.')}</p>
    <div class="dialogacts">${btn('go-queue',t('查看复核中心','Review cases'),'primary')}</div>`);
  return false;
}
function replaceCase(next, message) {
  const index=recent.indexOf(active);
  if(index<0)return;
  active=recent[index]={...next,time:new Date()};
  needsCopy.add(active);
  syncLeaveGuard();
  dismiss();
  show('review');
  if(message) flash(message);
}
function removeCase(index) {
  if(!recent[index])return;
  modal(t('从本次会话移除？','Remove from this tab?'),
    `<p>${esc(nameOf(recent[index]))}</p><p>${t('未保存的修改将丢失，下载过的文件不受影响。','Unsaved changes will be lost. Downloaded files are unaffected.')}</p>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('drop-case',t('移除','Remove'),'primary',`data-i="${index}"`)}</div>`);
}
function budgetSummary(a) {
  const p=a.policy;
  if(!p)return '';
  if(p.mixed)return t('含非 XLM 资产，不能用该预算判断。','Non-XLM assets present. XLM limit cannot cover this review.');
  const used=`${price(p.claimedXlm)} / ${price(p.limit)} XLM`;
  return p.within?t('预算内 ','Within budget: ')+used:
    t('超过预算 ','Over budget by ')+price(p.excessXlm)+' XLM · '+used;
}
function caseBar(){
  const a=active, box=$('casebar');
  const n=a.steps?.length||0;
  const link=caseLinks(a,recent);
  let primary;
  if(a.closed) primary=btn('reopen',icon('undo',15)+t('重新打开','Reopen'),'secondary');
  else if(a.pending) primary=btn('reply',icon('up',16)+t('核对回复','Check reply'),'primary');
  else if(!a.pin&&!a.result.needsReview) primary=btn('pin-case',icon('plus',15)+t('指定收款方','Set recipient'),'ink');
  else if(link.count) primary=btn('links',icon('link',16)+t('对比复核单','Compare cases'),'ink');
  else if(canFinish(a)) primary=btn('finish',icon('check',17)+t('完成复核','Complete review'),'ink');
  else if(a.policy?.within===false&&!a.result.needsReview)primary=btn('budget',icon('flag',16)+t('检查预算','Review limit'),'ink');
  else primary=btn('ask',icon('file',16)+t('请求更正','Request correction'),'ink');
  const explanation=a.pending?t('等待回复：','Waiting on ')+esc(a.pending.invoice):
    a.closed?t('仅本地记录，未授权付款','Local status only · No authorization'):
    a.steps?.at(-1)?.reply?t('更正已重新核对','Correction rechecked'):!a.pin&&!a.result.needsReview?
    t('完成前需指定收款方','Recipient needed to finish'):a.marked.length?t(`${a.marked.length} 行待查`,`${a.marked.length} for follow-up`):'';
  box.innerHTML=`<div class="state-copy"><b class="wf-state ${workflowState(a)}">${caseLabel(a)}</b>
    <small>${[explanation,copyHint(a)].filter(Boolean).join(" · ")}</small></div><div class="flow-actions">
    ${btn('timeline',icon('clock',16)+t('证据记录','Evidence')+(n?` · ${n}`:''),'text')}
    ${a.pending?btn('request-file',icon('down',16)+t('请求文件','Request file'),'text'):(!a.closed?
    (!a.pin||a.result.needsReview||link.count||a.policy?.within!==false?btn('budget',icon('secure',16)+t('支出预算','Spend limit'),'text'):''):'')}
    ${!a.closed&&!a.pending&&!a.result.needsReview?btn('ask',icon('file',16)+t('请求核实','Ask issuer'),'text'):''}
    ${primary}</div>${link.count?linkBanner(link):''}${a.policy?`<div class="limit-text ${a.policy.within?'green':'orange'}">${budgetSummary(a)}</div>`:''}`;
}
function budgetDialog() {
  if(active.closed||active.pending)return;
  modal(t('设置本批支出预算','Set a batch spend limit'),`<p>${t('输入采购记录的 XLM 上限。按所有申报金额计算，包含重复引用及待查行。不是链上限制，也不会授权付款。','Use the XLM cap from your purchase record. Gross claims include shared and flagged lines. Not an on-chain limit or spending approval.')}</p>
    <div class="limit-input"><label for="limit-val">${t('预算上限 · XLM（留空移除）','Limit in XLM · blank removes it')}</label>
    <input id="limit-val" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(active.budget)}"></div>
    <div id="limit-live" class="lookup" aria-live="polite"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('apply-limit',t('应用预算','Apply limit'),'primary')}</div>`);
  const field=$('limit-val'), apply=document.querySelector('[data-act="apply-limit"]');
  field.oninput=()=>{
    try{
      const policy=spendCheck(active.csv,field.value.trim());
      $('limit-live').textContent=policy?budgetSummary({policy}):t('未设置预算。','No spend limit.');
      apply.disabled=false;
    }catch{
      $('limit-live').textContent=t('请输入有效的正数，最多 7 位小数。','Enter a positive amount with up to 7 decimals.');
      apply.disabled=true;
    }
  };
  field.oninput();field.focus();
  apply.onclick=()=>{
    const policy=spendCheck(active.csv,field.value.trim());
    replaceCase({...active,policy,budget:policy?.limit??''});
  };
}
function completeDialog(){
  if(!mayComplete(active))return;
  modal(t('完成本次复核？','Complete this review?'),`<p>${t('在本次交易范围内，指定收款方的付款都有对应明细。仅更改本地状态。不代表已验收服务、已确认开票方身份或授权付款。','Each payment to the selected recipient is covered in this scope. This changes a local label only. It does not confirm delivery, authenticate the issuer or authorize payment.')}</p>
    <div class="lookup">${source(active)} · ${esc(nameOf(active))}</div>
    <div class="dialogacts">${btn('close',t('返回','Back'),'secondary')}${btn('finish-yes',t('标为已完成','Mark complete'),'primary')}</div>`);
}
function manualTrail(a) {
  const info=[];
  if(a.budget)info.push(budgetSummary(a));
  const link=caseLinks(a,recent);
  if(link.count)info.push(t('本标签页的跨单提示：','Session-only alert: ')+linkLabel(link)+t('。不表示重复付款。','. Not duplicate payment.'));
  for(const [i,{question:q,reply,cancelled}] of (a.steps??[]).entries()){
    info.push(`${t('请求','Request')} ${i+1} · ${q.invoice} · ${t(...reasonLabels[q.reason])} · ${q.requestId}`);
    if(reply) {
      const d=changedClaims(q.csv,reply.csv);
      info.push(t('人工导入，未签名 · ','Manual import, unsigned · ')+(reply.action==='withdraw'?t('撤回','Withdrawn'):t('更正','Replaced'))+
        t(` · 移除 ${d.removed.length} 行，新增 ${d.added.length} 行`,` · ${d.removed.length} removed, ${d.added.length} added`));
    } else info.push(cancelled?t('复核方已在本机取消。','Cancelled locally by reviewer.'):t('待回复，尚未核实。','Awaiting reply. Not verified.'));
  }
  if(a.synthetic)info.push(t('合成练习，非真实开票方。','Synthetic exercise, not a real issuer.'));
  if(a.steps?.length||a.budget||a.closed)info.push(t('本地状态：','Local status: ')+caseLabel(a));
  return info;
}
function timeline(){
  const a=active, details=[];
  const step=(title,body,kind='')=>details.push(`<section class="event ${kind}"><h3>${title}</h3>${body}</section>`);
  const first=a.original??a.csv;
  const start=compareClaims(a.refs,first,a.pin,!!a.pin);
  step(t('原始发票','Original invoices'),
    `<p>${esc(nameOf({result:start}))} · ${outcome({result:start})[0]}</p>
    ${btn('prior',icon('files',15)+t('查看原始明细','View original lines'),'text')}`);
  for(const ref of a.refs){
    const linked=ref.hash===demo.trail.close.hash;
    step(`Stellar · Ledger ${ref.ledger}`,`<p>${source(a)}</p>
      <a class="text raw-id" target="_blank" rel="noopener noreferrer" href="${horizon+ref.hash}">${ref.hash}${icon('extra',14)}</a>
      ${linked?btn('proof-here',t('核验此交易的历史签名与更正','Verify this transaction’s signed history')+icon('right',16),'text'):''}`);
  }
  (a.steps??[]).forEach(({question:q,reply,cancelled},i)=>{
    step(`${t('更正请求','Question')} ${i+1} · ${esc(q.invoice)}`,`<p>${t(...reasonLabels[q.reason])} · ${short(q.requestId)}</p>
      ${cancelled?t('已在本机取消，未更改明细。','Cancelled locally, no change to claims.'):reply?btn('show-revision',t('查看未签名的回复与差异','Inspect unsigned reply and changes')+icon('more',16),'text',`data-i="${i}"`):
      btn('reply',t('导入回复','Import reply')+icon('right',16),'text')+btn('cancel-ask',t('取消此请求','Cancel request'),'text')}`,'human');
  });
  if(a.refs.length===1)step(t('独立签名凭证','Independent signed proof'),
    `<p>${t('有买方保存的 v2 结算凭证？核对原始签名、工具费与当前发票。','Check a buyer-held v2 bundle against the current payment, work and invoice lines.')}</p>
    ${btn('plan-case',icon('secure',16)+t('核验结算凭证','Verify settlement bundle'),'text')}`);
  step(t('当前复核','Current review'),`<p>${outcome(a)[0]} · ${caseLabel(a)}</p>
    ${a.policy?`<small>${budgetSummary(a)}</small>`:''}
    <p>${t('复核单历史及回复为本地记录，不证明开票方身份。','History and replies are local records, not proof of issuer identity.')}</p>`,'human');
  modal(t('复核证据记录','Case evidence'),`<div class="events">${details.join('')}</div>
    <div class="dialogacts">${btn('note',t('复核说明','Review note'),'secondary')}${btn('save-case',t('保存复核单','Save case'),'primary')}</div>`,'wide');
}
