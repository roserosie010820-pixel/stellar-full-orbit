// Explicit two-party handoff over local files. Never treat an unsigned reply
// as the separate SEP-53 correction, nor send a message on the user's behalf.
async function readLocal(file, max=packetLimit) {
  if(!file || file.size>max)throw Error('Invalid file size.');
  return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
}
const localFile = (id,label,accept='.json,application/json') =>
  `<label class="choose-file">${label}<input id="${id}" type="file" accept="${accept}"></label>`;
function questionForm(useSelected=false){
  const a=active;
  if(a.pending||a.closed)return;
  if(a.steps?.length>=6){
    modal(t('本单已达 6 次更正上限','Six requests recorded'),`<p>${t('请先保存复核单，再独立核对新版本。','Save this case before reviewing another version separately.')}</p>${btn('save-case',t('保存复核单','Save case'),'ink')}`);
    return;
  }
  const chosen=useSelected?a.result.rows[a.selected]:a.result.rows.find(row=>a.marked.includes(row.row))??a.result.rows[a.selected];
  const ids=[...new Set(a.result.rows.map(r=>r.invoice))].filter(id=>id.toUpperCase()!=='REFERENCE');
  if(!ids.length){
    modal(t('请提供独立发票','Independent invoice required'),`<p>${t('付款参考表不能作为开票方证据。','A payment reference is not an invoice.')}</p>`);
    return;
  }
  const selectLabel=t('需要核实的发票','Invoice to question');
  modal(t('向开票方请求更正','Request a correction'),`<p>${t('选择一张发票。请求仅包含该发票的明细与公开地址、原因和关联编号。不包含其他发票、预算和内部标记。','Choose one invoice. The request includes its rows and public addresses, a reason and a reference. Other invoices, budgets and flags stay private.')}</p>
    <div class="form-pair">
      <label>${selectLabel}<select id="ask-id">${ids.map(id=>`<option ${id===chosen.invoice?'selected':''}>${esc(id)}</option>`).join('')}</select></label>
      <label>${t('原因','Reason')}<select id="ask-why">${Object.entries(reasonLabels).map(([code,name])=>`<option value="${code}">${t(...name)}</option>`).join('')}</select></label>
    </div><div id="ask-preview"></div>
    <div class="lookup">${t('请自行通过可信渠道发送请求文件，告知开票方从工作台选择「回复更正请求」。本页不发送邮件，也不会更改付款。','Send the file yourself through a trusted channel. Ask the issuer to choose “Reply to a request” on the home screen. No email or payment is sent.')}</div>
    <div id="error" role="alert"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('prepare-request',icon('file',16)+t('生成更正请求','Create request'),'primary')}</div>`,'wide');
  const set=$('ask-id'), why=$('ask-why');
  set.onchange=()=>{
    const group=a.result.rows.filter(r=>r.invoice===set.value);
    why.value=group.some(r=>r.issues.includes('reused'))?'reuse':
      group.some(r=>r.issues.length)?'fields':a.result.coverage?.uncovered.length?'missing':'clarify';
    $('ask-preview').innerHTML=`<div class="diff-list">${group.map(row=>`<div><b>${t('行','Line ')}${row.row}</b><span>${status(row)}</span>
      <strong>${price(row.amount)} ${esc(assetName(row.asset))}</strong></div>`).join('')}</div>`;
  };
  set.onchange();
  const create=document.querySelector('[data-act="prepare-request"]');
  create.onclick=async()=>{
    const token=++refresh;
    create.disabled=set.disabled=why.disabled=true;
    try{
      const q=await makeQuestion(a,set.value,why.value);
      const next=await openQuestion(a,q);
      if(token!==refresh||active!==a)return;
      replaceCase(next);
      requestFile();
    }catch{
      if(token!==refresh)return;
      $('error').textContent=t('无法生成，请检查空间上限或浏览器的 Web Crypto 支持。','Could not create the request. Check the case size or Web Crypto support.');
      create.disabled=set.disabled=why.disabled=false;
    }
  };
}
function requestFile(){
  const q=active.pending;
  if(!q)return;
  modal(t('已生成请求，尚未发送','Request ready · not sent'),`<p>${esc(q.invoice)} · ${t(...reasonLabels[q.reason])}</p>
    <div class="lookup">${t('下载第一个文件给开票方；第二个文件仅供内部保存，勿外发。回复时保留同一复核单。','Send only the request file. Save the case for your own records before leaving; you’ll need it to check the reply.')}</div>
    <div class="file-options">
    ${btn('export-question',icon('down',18)+t('下载请求 · 发给开票方','Download request for issuer'),'primary')}
    ${btn('save-case',icon('save',17)+t('保存复核单 · 仅供内部','Save case for internal use'),'secondary')}
    </div><details class="trail-more"><summary>${t('查看请求文件内容','Inspect request file')}</summary>
      <pre>${esc(JSON.stringify(q,null,2))}</pre></details>
    <div class="dialogacts">${btn('cancel-ask',t('取消此请求','Cancel request'),'subtle')}${btn('close',t('稍后处理','Later'),'secondary')}${btn('reply',t('核对回复','Check reply')+icon('right',16),'ink')}</div>`);
}
function providerForm(){
  modal(t('回复更正请求','Reply to a request'),`<p>${t('开票方入口。请选择收到的请求文件（不是内部复核单）。先核实发送方及明细，再从自己的开票系统提供更正版或撤回。','For issuers. Open the request file, not an internal case. Verify its sender and contents against your own billing records before responding.')}</p>
    ${localFile('issuer-request',t('选择更正请求 JSON','Choose request JSON'))}
    <div id="error" role="alert"></div>`);
  $('issuer-request').onchange=async event=>{
    const token=++refresh;
    try{
      const q=await readQuestion(await readLocal(event.target.files[0]));
      if(token===refresh)issuerResponse(q);
    }catch{
      if(token===refresh)$('error').textContent=t('无法打开，请选择未修改的更正请求 JSON。','Choose an unmodified request JSON from the reviewer.');
    }
  };
}
function issuerResponse(q) {
  modal(t('准备回复','Prepare a reply'),`<div class="tag">${q.synthetic?t('合成数据 · ','Synthetic · '):''}${esc(q.invoice)} · ${t(...reasonLabels[q.reason])}</div>
    <details class="trail-more" open><summary>${t('请求中的原始明细','Original lines in the request')}</summary>
      <pre>${esc(q.csv)}</pre></details>
    <div class="form-pair"><label>${t('处理方式','Response')}<select id="reply-action">
      <option value="replace">${t('替换整张发票','Replace invoice')}</option>
      <option value="withdraw">${t('撤回该发票','Withdraw invoice')}</option></select></label></div>
    <div id="replacement">
    <label for="replacement-csv">${t('粘贴整张更正后的 CSV（同一发票号和交易范围）','Paste the full corrected CSV · same invoice ID and transaction scope')}</label>
    <textarea id="replacement-csv" wrap="off" spellcheck="false" placeholder="${cleanHeader}"></textarea></div>
    <p id="withdrawal" hidden>${t('表示此发票不应再申报。不会撤销链上转账，不是退款。','This invoice should no longer be claimed. No Stellar transaction is reversed and no refund is made.')}</p>
    <div class="lookup">${t('文件未签名，请通过双方认可的渠道传回。','Unsigned file. Return through a mutually trusted channel.')}</div>
    <div id="error" role="alert"></div><div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}
    ${btn('export-reply',icon('down',16)+t('下载回复','Download reply'),'primary')}</div>`,'wide');
  const choice=$('reply-action'), text=$('replacement-csv'), submit=document.querySelector('[data-act="export-reply"]');
  choice.onchange=()=>{
    $('replacement').hidden=choice.value==='withdraw';
    $('withdrawal').hidden=!$('replacement').hidden;
    $('error').textContent='';
  };
  submit.onclick=async()=>{
    const token=++refresh;
    submit.disabled=choice.disabled=text.disabled=true;
    try{
      const reply=await makeReply(q,choice.value==='withdraw'?null:normalize(text.value));
      const d=changedClaims(q.csv,reply.csv);
      if(!d.removed.length&&!d.added.length)throw Error('Unchanged.');
      if(token!==refresh)return;
      exportObject('reply-'+q.invoice,reply);
      editingInput=false;
      dismiss();
      flash(t('请将回复文件交给复核方。','Return this file to the reviewer.'));
    }catch{
      if(token!==refresh)return;
      $('error').textContent=t('请检查格式，使用相同发票号和交易范围。更正内容不能只改变顺序。','Use the same invoice ID and transaction scope. Supply a changed, valid CSV, not reordered rows.');
      submit.disabled=choice.disabled=text.disabled=false;
    }
  };
}
function replyDialog(){
  const a=active,q=a.pending;
  if(!q)return;
  const demoReply=a.demo&&a.synthetic&&q.reason==='reuse'&&a.result.rows.some(r=>r.invoice!==q.invoice)&&
    a.result.rows.filter(r=>r.invoice===q.invoice).every(r=>r.issues.includes('reused'));
  modal(t('核对开票方回复','Check issuer reply'),`<p>${esc(q.invoice)} · ${short(q.requestId)}</p>
    <p>${t('仅接受对应请求的回复。不会联系开票方，不会同意更换收款方或从回复中读取新交易。','Only the matching reply is accepted. The recipient and payment scope stay fixed. Nothing is sent.')}</p>
    ${localFile('reply-json',t('选择回复 JSON','Choose reply JSON'))}
    ${demoReply?`<div class="example-answer"><small>${t('没有回复文件？仅限合成案例。','No reply file? Synthetic exercise only.')}</small>
    ${btn('mock-reply',t('模拟开票方撤回此票','Simulate issuer withdrawal')+icon('right',16),'ink')}</div>`:''}
    <div id="error" role="alert"></div>${btn('cancel-ask',t('取消此请求','Cancel request'),'text')}`);
  const verify=async get=>{
    const token=++refresh;
    try{
      const text=await get();
      if(token!==refresh)return;
      const preview=reviewReply(a,text);
      showChanges(q,preview.next.steps.at(-1).reply,preview);
    }catch(err){
      if(token!==refresh)return;
      $('error').textContent=/no lines/.test(err.message)?t('撤回后没有可核对的明细，无法办结。保留原单。','No rows remain after withdrawal. Cannot complete; original retained.'):
        t('回复无效、编号或范围不符，或未作实质改动。原单未改变。','Invalid, unrelated or unchanged reply. Original kept.');
    }
  };
  $('reply-json').onchange=e=>verify(()=>readLocal(e.target.files[0]));
  const sample=document.querySelector('[data-act="mock-reply"]');
  if(sample)sample.onclick=()=>verify(async()=>JSON.stringify(await makeReply(q,null)));
}
function deltaLines(items,add){
  if(!items.length)return '';
  return `<h3>${add?t('新增','Added'):t('移除','Removed')} · ${items.length}</h3>
    <div class="diff-list ${add?'added':'removed'}">${items.map(r=>`<div><b>${add?'+':'−'} ${esc(r.invoice)}</b><span>${short(r.hash)} #${r.op??'–'}</span>
      <strong>${price(r.amount)} ${esc(assetName(r.asset))}</strong></div>`).join('')}</div>`;
}
function showChanges(q,reply,preview=null) {
  const {removed,added}=preview??changedClaims(q.csv,reply.csv);
  const a=active;
  const next=preview?.next;
  const stats=r=>`${r.rows.length} / ${r.summary.exceptions} / ${r.coverage?.uncovered.length??'–'}`;
  modal(t('更正前后对比','Compare revisions'),`<div class="tag">${esc(q.invoice)} · ${reply.action==='withdraw'?t('撤回','Withdrawal'):t('整票替换','Replacement')} · ${q.synthetic?t('合成 · ','Synthetic · '):''}${t('未签名','Unsigned')}</div>
    ${next?`<div class="compare-stats"><small>${t('明细行 / 异常行 / 漏项','Lines / flagged / uncovered')}</small>
      <strong>${stats(a.result)} ${icon('right',18)} ${stats(next.result)}</strong>
      <p class="${next.result.needsReview?'orange':'green'}">${outcome(next)[0]}</p>${next.policy?`<small>${budgetSummary(next)}</small>`:''}</div>`:''}
    ${revisionWarnings(removed,added,next)}
    <div class="diff">${deltaLines(removed,false)}${deltaLines(added,true)}</div>
    <details class="trail-more"><summary>${t('原文与完整地址','Source rows and full addresses')}</summary><pre>${esc(q.csv)}</pre>${reply.csv?`<pre>${esc(reply.csv)}</pre>`:''}</details>
    <p>${t('关联编号不证明开票方身份。保留原单，重新计算所有行并清除旧标记，不会退款或授权付款。','The reference does not authenticate the sender. Rechecking keeps the original, clears old flags and never refunds or authorizes a payment.')}</p>
    ${next?`<label class="attest"><input id="ack-reply" type="checkbox">${q.synthetic?t('我知道这是合成案例。','I understand this is synthetic.'):t('已通过独立渠道核对来源，按此文件复核。','I checked the source separately. Use this file for review.')}</label>`:''}
    <div class="dialogacts">${next?btn('close',t('保留原单','Keep current'),'secondary')+btn('use-reply',t('应用并复核','Apply & recheck'),'primary','disabled'):btn('timeline',t('返回记录','Back to evidence'),'secondary')}</div>`,'wide');
  if(next){
    const apply=document.querySelector('[data-act="use-reply"]');
    $('ack-reply').onchange=e=>{apply.disabled=!e.target.checked};
    apply.onclick=()=>{
      if(active===a && $('ack-reply').checked)replaceCase(next,t('已重新核对。原单保留在证据记录中。','Rechecked. Original retained in Evidence.'));
    };
  }
}

function revisionWarnings(removed,added,next) {
  if (!added.length) return '';
  const changes=[];
  for(const [key,zh,en] of [['from','付款方','Payer'],['to','收款方','Recipient'],['asset','资产或发行方','Asset or issuer']]){
    const fresh=[...new Set(added.map(r=>r[key]))].filter(value=>!removed.some(r=>r[key]===value));
    for(const value of fresh) changes.push(`<small>${t(zh,en)}</small><code>${esc(value)}</code>`);
  }
  if(!changes.length)return '';
  return `<div class="lookup change-warning"><b>${t('新增明细包含以下付款信息，请独立核实','Check these payment details independently')}</b>
    ${changes.join('')}${next?.pin?`<small>${t('原指定收款方不变','Expected recipient unchanged')}</small><code>${next.pin}</code>`:''}</div>`;
}
function cancelDialog() {
  const q=active.pending;
  if(!q)return;
  modal(t('取消更正请求？','Cancel this request?'),`<p>${esc(q.invoice)} · ${short(q.requestId)}</p>
    <p>${t('已下载的文件无法撤回，请自行通知开票方。本机保留请求记录，原始明细和待查标记不变。该编号的回复将不再接受。','Downloaded files cannot be recalled. Notify the issuer yourself. Keep the request history, lines and flags; stop accepting replies to this ID.')}</p>
    <div class="dialogacts">${btn('close',t('继续等待','Keep waiting'),'secondary')}${btn('cancel-yes',t('在本机取消','Cancel locally'),'primary')}</div>`);
}
function pinDialog() {
  if(active.pending||active.closed||active.pin)return;
  modal(t('指定独立收款方','Set expected recipient'),`<p>${t('请从采购记录独立获取收款地址。将重新核查全部原始交易范围，保留更正记录及预算。不会再联网。','Use the public address from your purchase record, not a value copied from the payment. Recheck the original payment scope, preserving revisions and budget. No new network call.')}</p>
    <label class="limit-input">${t('预期收款方 G 地址','Expected public G address')}
    <input type="text" id="set-pin" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="G…"></label>
    <div id="error" role="alert"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('apply-pin',t('重新核对','Recheck'),'primary')}</div>`);
  $('set-pin').focus();
  document.querySelector('[data-act="apply-pin"]').onclick=()=>{
    try{replaceCase(setRecipient(active,$('set-pin').value.trim()))}
    catch{$('error').textContent=t('请检查 G 地址与校验位。','Check the public G address and its checksum.')}
  };
}
