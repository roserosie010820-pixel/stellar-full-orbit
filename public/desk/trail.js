// One continuous replay of the December 20 archive. A fresh usage check or
// the MPP audit is a different case and cannot inherit this settlement.
let journey=null, returnCase=null, liveRead=null;
const workName=code=>({
  validate:t('检查报价格式','Validate quotes'),dedupe:t('去除重复报价','Deduplicate lines'),
  rank:t('比较到货成本','Rank delivered costs'),stress:t('运费压力测试','Freight stress test'),
  refund:t('退回未用预算','Unused cap returned'),merge:t('合并任务账户','Merge task account'),
})[code] || esc(code);
const reasonName=code=>({
  match:t('相符','Match'),duplicate:t('重复收费','Duplicate'),price:t('单价不符','Wrong price'),
  missing:t('漏报','Missing'),blocked:t('未执行','Blocked'),not_in_plan:t('计划外','Unplanned'),
})[code];
function revisionRows(revision){
  return `<div class="revision">
    <div><span>${t('工具调用','Tool call')}</span><span>${t('应收','Due')}</span><span>${t('申报','Billed')}</span><span>${t('结果','Finding')}</span></div>
    ${revision.lines.map(row=>`<div class="${row.reason==='match'?'':'mismatch'}">
      <b>${workName(row.tool)}</b><span>${price(row.expected)}</span><span>${price(row.billed)}</span>
      <span class="${row.reason==='match'?'green':'orange'}">${reasonName(row.reason)}</span></div>`).join('')}</div>`;
}
const proofDetail=(label,items)=>`<details class="trail-more"><summary>${label}</summary>
  ${items.map(([title,value])=>`<div><small>${title}</small><code>${esc(value)}</code></div>`).join('')}</details>`;
function reportInputs(check,corrected=false){
  return proofDetail(t('查看签名方与核验依据','Signer & verification details'),[
    [t('采购单号','Order'),check.report.id],[t('签名方','Signer'),check.provider],
    [t('重算工作指纹','Recomputed work'),check.reportHash],
    ...check.report.calls.filter(c=>c.outputHash).map(c=>[workName(c.tool),c.outputHash]),
    [t('原账单指纹','Original fingerprint'),check.first.fingerprint],
    ...(corrected?[[t('更正指纹','Corrected fingerprint'),check.corrected.fingerprint]]:[]),
  ]);
}
function stagePanel(title,desc,body,actions,positive=false) {
  return `<div class="story-head"><span class="seal ${positive?'valid':''}">${icon(positive?'secure':'warn',21)}</span>
    <div><h2 tabindex="-1" id="stage-heading">${title}</h2><p>${desc}</p></div></div>
    ${body}<div class="stage-foot">${actions}</div>`;
}
async function beginTrail(fromCase=false) {
  const prior=fromCase?active:null;
  dismiss();
  const n=++refresh;
  try{
    const check=await verifyDeskProof(demo.trail,demo.snapshots[0]);
    if(n!==refresh)return;
    returnCase=prior;
    journey={check,stage:fromCase?2:0,live:null};
    show('story');
  }catch{
    if(n!==refresh)return;
    modal(t('无法核验存档','Archive not verified'),`<p>${t('未确认签名或存档不完整。请在支持 Ed25519 的浏览器用 HTTPS 或本机地址访问，或在本地运行 npm run check。','Use a browser with Ed25519 on HTTPS or localhost, or run npm run check locally. No verification is claimed.')}</p>`);
  }
}
function storyView() {
  const {check,stage}=journey;
  const {first,corrected,report}=check;
  const {open,close,operations}=demo.trail;
  const tabs=[
    [t('原始账单','Original bill'),t('签名与收费','Signature & charges')],
    [t('签名更正','Signed correction'),t('版本与计费差异','Revision & fees')],
    [t('链上结算','Stellar settlement'),t('授权、付款、退回','Authority & refund')],
    [t('发票复核','Invoice review'),t('核对付款凭证','Trace shared claims')],
  ];
  const nav=tabs.map(([name,hint],i)=>btn('stage',`<span>${String(i+1).padStart(2,'0')}</span>
    <div>${name}<small>${hint}</small></div>`,'stage',`data-i="${i}" ${stage===i?'aria-current="step"':''}`)).join('');
  const next=(n,label)=>btn('stage',label+icon('right',17),'primary',`data-i="${n}"`);
  const valid=`<div class="verified-sign">${icon('secure',16)} ${t('Ed25519 签名通过','Ed25519 signature verified')} · ${short(check.provider)}</div>`;
  const meter=(label,val)=>`<div><small>${label}</small><strong>${price(val)} <small>XLM</small></strong></div>`;
  let panel;
  if(stage===0){
    panel=stagePanel(t('总额没错，先暂缓付款','Right total. Hold the bill.'),
      t('已完成三次调用，供应商却收了四笔费用。校验多收的 0.05 恰好抵消了排序少收的 0.05。','Three completed calls, four charges. An extra 0.05 for validation offsets a 0.05 shortfall on ranking.'),
      `<div class="story-metrics">${meter(t('重算应收','Recomputed'),report.due)}${meter(t('签名申报','Signed total'),first.billed)}
      <div><small>${t('异常行','Flagged')}</small><strong class="orange">${check.dispute.findings.length} / ${first.lines.length}</strong></div></div>
      ${revisionRows(first)}${valid}${reportInputs(check)}`,
      btn('signed-question',icon('down',16)+t('导出异议','Export dispute'),'text')+
      next(1,t('核对更正版本','Check correction')));
  }else if(stage===1){
    panel=stagePanel(t('同一签名方，逐行更正','Same signer. Every charge now matches.'),
      t('更正签名包含原账单指纹。原始收费仍保留。两版总额相同，只有更正版与三项工作一一对应。','The new signature binds the original fingerprint. Both bills total the same, but only the revision matches all three completed calls.'),
      `<div class="patch-pair"><div><span>${t('去除重复校验','Extra validation removed')}</span><b>0.05 → 0.00</b></div>
        <div><span>${t('恢复约定排序费','Ranking rate restored')}</span><b>0.10 → 0.15</b></div></div>
        ${revisionRows(corrected)}${valid}
        <div class="lineage"><code>${short(first.fingerprint)}</code>${icon('link',18)}<code>${short(corrected.fingerprint)}</code></div>
        ${reportInputs(check,true)}`,
      btn('download-usage',icon('down',16)+t('下载签名账单','Signed statements'),'text')+next(2,t('追踪历史付款','Trace settlement')),true);
  }else if(stage===2){
    const ref=(tx,name)=>`<div class="tx-ref"><span>${name} · Ledger ${tx.ledger}</span>
      <a class="text" href="${horizon+tx.hash}" target="_blank" rel="noopener noreferrer">${short(tx.hash)} ${icon('extra',14)}</a></div>`;
    panel=stagePanel(t('只有更正版进入结算','The correction is the one that settled'),
      t('两笔历史交易的 memo 都对应更正指纹。开户时 preAuthTx 只授权指定的结算交易，不给 Agent 通用付款权限。','Both archived transaction memos bind the corrected fingerprint. A preAuthTx signer restricted the task account to the exact close transaction.'),
      `<div class="story-metrics">${meter(t('任务预算','Funded cap'),report.cap)}${meter(t('工具费用','Tool charges'),report.due)}${meter(t('退回买方','Returned'),report.refund)}</div>
       <div class="pair-proof">${icon('secure',17)}<div>${t('交易签名 3/3 · 精确授权','3/3 transaction signatures · exact authorization')}<small>${t('本机已核对签名、两笔交易及指定结算哈希','Both signed envelopes and the authorized close hash checked locally')}</small></div>
        ${btn('pair-detail',t('查看核验','Inspect checks')+icon('more',15),'text')}</div>
       ${ref(open,t('开户','Open'))}${ref(close,t('结算','Close'))}
       <div class="ops-table">${operations.map(op=>`<div><small>#${op.operation}</small><b>${workName(op.tool)}</b>
       <code>${op.id}</code><strong>${op.amount?price(op.amount)+' XLM':'–'}</strong></div>`).join('')}</div>
       ${proofDetail(t('完整交易与授权指纹','Full hashes & approval'),[
         [open.at,open.hash],[close.at,close.hash],[t('两笔交易的 memo','Both hash memos'),close.approval],
         [t('任务账户','Task account'),demo.trail.task],[t('买方','Buyer'),demo.trail.buyer],[t('工具提供方','Tool provider'),demo.pin]])}
       <div class="live-status" id="story-status" role="status">${journey.live===false?
        t('本次查询失败，没有在线确认。下方操作可继续复核存档。','Live verification failed. No live confirmation. You can still review the labeled archive.'):
        journey.live?t('已在线核对历史付款字段 · ','Historical payment fields rechecked · ')+journey.live:
        t('当前仅核对存档。在线复查需要查询两笔历史交易。','Archive only. A fresh read checks two historical transactions.')}</div>`,
      btn('live-story',icon('globe',16)+t('在线复查','Recheck online'),'text')+next(3,t('查两张发票','Compare invoices')),true);
  }else{
    panel=stagePanel(t('这三笔费用被申报了两次','Three payments claimed twice'),
      t('与更正账单关联的同一笔结算，被两张合成发票各引用一次。找出共用的操作，并决定要向哪张发票的开票方提问。','Two synthetic invoices point to the same corrected close. Find the shared operations, then decide which invoice to question.'),
      `<div class="story-compare">${exercise()}</div><p class="story-tip">${t('这是凭证复用，不是重复转账。没有实际损失或节省的结论。','Shared references are not duplicate transfers or proof of a loss.')}</p>`,
      btn('fast-review',t('打开双票复核','Review both invoices')+icon('right',17),'primary'));
  }
  $('root').innerHTML=`<section class="story">
    <div class="crumb">${btn(returnCase?'back-case':'home',icon('back',15)+(returnCase?t('返回复核单','Back to case'):t('工作台','Workspace')),'subtle')}
       <em>/</em><b>${t('签名账单复盘','Signed trail')}</b><small>${t('合成案例 · 测试网存档','Synthetic · Testnet archive')}</small></div>
    <div class="story-title"><div><h1 tabindex="-1">${t('追踪一笔 Agent 支出','Trace an agent bill')}</h1>
      <p>${t('报价比较工具','Supplier comparison tool')} · ${close.at.slice(0,10)} · ${short(report.id)}</p></div>
      ${btn('signed-files',icon('folder',16)+t('核对自己的签名文件','Check my signed files'),'secondary')}</div>
    <div class="story-grid"><div class="stage-rail"><div class="stages">${nav}</div>
      <div class="proof-links">${btn('audit-proof',icon('secure')+t('独立 MPP 审计','Separate MPP audit'),'text')}
        ${btn('cap-test',icon('layers')+t('预算试算','Try another cap'),'text')}</div>
      </div><section class="stage-body">${panel}</section></div>
    <div class="scope">${icon('info',16)}<span>${t('重放历史签名，不是新下单。浏览器重算费用，核对签名和交易信封，不代表实时查链。未发起付款。','Historical replay. This browser checks fees per tool and signed envelopes, not live inclusion. No payment is sent.')}</span></div></section>`;
}
function confirmStoryRead(){
  const {open,close}=demo.trail;
  modal(t('联网核对历史交易？','Read historical transactions?'),
    `<p>${t('仅向 Stellar 测试网 Horizon 查询以下两笔存档交易与付款明细。不发送发票。查询失败不视作在线核实。','Query Stellar Testnet Horizon for the two archived hashes and settlement operations. No invoice will be sent. Failure is not confirmation.')}</p>
     <div class="lookup"><code>${open.hash}</code><code>${close.hash}</code></div>
     <div id="error" role="alert"></div><div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('confirm-live',t('同意并复查','Allow & recheck'),'primary')}</div>`);
}
function stopHistoryRead() {
  if (!liveRead) return;
  ++refresh;
  const current=liveRead;
  liveRead=null;
  current.abort();
  if (journey) journey.live=null;
  const status=$('story-status');
  if (status) status.textContent=t('已取消。仅显示存档，未在线确认。','Check cancelled. Archive only, no live confirmation.');
}
async function onlineStory(button) {
  const controller=new AbortController();
  liveRead=controller;
  const n=++refresh;
  const timeout=setTimeout(()=>controller.abort(),30000);
  const read=async url=>{
    const response=await fetch(url,{redirect:'error',cache:'no-store',credentials:'omit',
      referrerPolicy:'no-referrer',signal:controller.signal});
    proofCheck(response.ok);
    return response.json();
  };
  const {open,close,operations,task,buyer}=demo.trail;
  button.disabled=true;button.textContent=t('正在核对…','Checking…');
  journey.live=null;
  $('story-status').textContent=t('正在核对…','Checking…');
  try{
    if(localApp){
      const live=await read('/api/receipt/live');
      proofCheck(live.history===true && live.close===close.hash && live.ledger===close.ledger &&
        JSON.stringify(live.operations)===JSON.stringify(operations));
    }else{
      const [fund,settled,page]=await Promise.all([read(horizon+open.hash),read(horizon+close.hash),
        read(horizon+close.hash+'/operations?order=asc&limit=100')]);
      const records=page._embedded.records;
      for(const [tx,ref] of [[fund,open],[settled,close]]) proofCheck(tx.hash===ref.hash &&
        tx.successful===true && tx.ledger===ref.ledger && tx.source_account===buyer && tx.operation_count===5 &&
        tx.created_at===ref.at && tx.memo_type==='hash' &&
        proofHex(proofBytes(tx.memo))===ref.approval);
      const snapshot=fromHorizon(close.hash,settled,records);
      const merge=records.at(-1);
      proofCheck(merge.id===operations.at(-1).id && merge.into===buyer && merge.account===task &&
        merge.source_account===task && !['into_muxed','account_muxed','source_account_muxed',
          'into_muxed_id','account_muxed_id','source_account_muxed_id'].some(k=>k in merge));
      proofCheck(fund.envelope_xdr===demo.trail.plan.open.envelope &&
        settled.envelope_xdr===demo.trail.plan.close.envelope);
      await verifyDeskProof(demo.trail,snapshot);
    }
    if(n===refresh)journey.live=new Date().toISOString();
  }catch{if(n===refresh)journey.live=false}
  finally{
    clearTimeout(timeout);
    if(liveRead===controller)liveRead=null;
    if(n===refresh){dismiss();storyView();$('story-status').scrollIntoView({block:'nearest'})}
  }
}
async function auditProof(){
  const n=++refresh;
  try{
    const {summary:s}=await verifyPortableAudit(demo.paid);
    if(n!==refresh)return;
    const p=demo.paid;
    modal(t('独立的 MPP 审计','A separate MPP audit'),`<div class="verified-sign">${icon('secure',16)}${t('收款方的结果签名通过','Payee signature on result verified')}</div>
      <h3>${p.amountXlm} XLM · Ledger ${p.ledger}</h3>
      <p>${t('另一笔历史测试网费用，购买的是对另一组发票的审计，不是本订单的服务费。审计总额相同，但逐项不符。','A different Testnet charge paid for an audit of a different invoice set. It is not part of this order. Equal totals hid line discrepancies.')}</p>
      <div class="patch-pair"><div>${t('申报 / 签名','Billed / signed')}<b>${price(s.billedXlm)} / ${price(s.signedXlm)}</b></div>
        <div>${t('多报 / 少报','Excess / shortfall')}<b>${price(s.excessXlm)} / ${price(s.shortfallXlm)}</b></div></div>
      ${proofDetail(t('请求、结果与公钥','Request, result and key'),[['MPP',p.requestId],['SHA-256',p.attestation.resultSha256],[t('收款方','Payee'),p.recipient]])}
      <a class="text raw-id" target="_blank" rel="noopener noreferrer" href="${horizon+p.transactionHash}">${p.transactionHash}${icon('extra',15)}</a>
      <div class="lookup">${t('仅签署请求号和结果摘要，不包括交易哈希或输入文件。离线，不证明实时入账。用 npm run proof:mpp 重放 SAC 转账和审计。','The signer covers the request ID and result digest, not the payment hash or input files. Offline only. Run npm run proof:mpp for the SAC transfer and audit replay.')}</div>
      <div class="dialogacts">${btn('export-audit',icon('down',16)+t('结果与签名','Result & signature'),'secondary')}${btn('close',t('返回','Back'),'primary')}</div>`,'wide');
  }catch{if(n===refresh)modal(t('核验失败','Could not verify'),`<p>${t('未确认 MPP 结果的签名。请在本地运行 npm run proof:mpp。','No MPP signature confirmed. Use npm run proof:mpp locally.')}</p>`)}
}
function tryBudget() {
  const {order}=demo.trail;
  modal(t('Agent 支出预检','Agent spend preflight'),`<p>${t('按相同工具费率试算新任务。超预算时停在第一项无法承担的调用，不会改变历史账单或发起付款。','Try a new job with the same tariff. Stop before the first unaffordable call. No historical record changes or payment.')}</p>
    <label class="limit-input">${t('预算上限 · XLM','Maximum spend · XLM')}
      <input id="cap-entry" type="text" autocomplete="off" inputmode="decimal" value="0.40"></label>
    <div class="actions">${['0.2999999','0.30','0.55'].map(x=>btn('limit-preset',x,'ink',`data-limit="${x}"`)).join('')}</div>
    <div id="cap-output" aria-live="polite"></div>
    <details class="trail-more"><summary>${t('替换报价表 CSV','Use my own quote CSV')}</summary>
      <textarea aria-label="Quote CSV" id="quote-input" spellcheck="false" wrap="off">${esc(order.csv)}</textarea></details>
    <div class="dialogacts">${btn('close',t('完成','Done'),'primary')}</div>`,'wide');
  const field=$('cap-entry');
  const calculate=()=>{
    try{
      const r=calculateWork($('quote-input').value,field.value.trim(),order.id,()=>null);
      const rank=r.outputs.rank;
      $('cap-output').innerHTML=`<div class="patch-pair">${r.calls.map(c=>`<div><span>${workName(c.tool)} · ${price(c.price)}</span>
        <b class="${c.status==='blocked'?'orange':'green'}">${c.status==='blocked'?t('超预算，未执行','Blocked'):t('完成','Done')}</b></div>`).join('')}</div>
        <p>${t('计费 / 未用','Due / unused')} · ${price(r.due)} / ${price(r.refund)} XLM</p>
        ${rank?`<div class="lookup">${t('最低到货成本','Lowest delivered cost')}: ${esc(rank.leader??t('并列','Tie'))} · USD ${(rank.costs[0].total/100).toFixed(2)}</div>`:''}`;
    }catch(e){$('cap-output').textContent=cn?'请检查预算（0.05–10 XLM）和报价表的格式、字段与数量。':e.message}
  };
  $('quote-input').oninput=field.oninput=calculate;
  document.querySelectorAll('[data-act="limit-preset"]').forEach(b=>{b.onclick=()=>{field.value=b.dataset.limit;calculate()}});
  calculate();
}

function pairDetails() {
  const p=journey.check.signedPlan;
  const {buyer,task}=demo.trail;
  const parts=[
    [t('签名更正','Signed correction'),t('两笔交易的 memo 均为更正指纹。','Both transaction memos match this approval.'),p.approval],
    [t('开户 · 2 个签名','Open · 2 signatures'),t('买方与任务账户签名。主密钥权重设为 0。','Buyer and task account signed. Master weight set to zero.'),p.open],
    [t('结算 · 1 个签名','Close · 1 signature'),t('买方签名。任务账户仅授权此哈希，未使用通用 Agent 密钥。','Buyer signed. The task account authorized only this close hash.'),p.close],
  ];
  modal(t('离线重算交易信封','Offline envelope replay'),`<div class="events">
    ${parts.map(([name,desc,value])=>`<section class="event"><h3>${name}</h3><p>${desc}</p><code class="raw-id">${value}</code></section>`).join('')}</div>
    <div class="lookup">${t('合成历史样例的公钥。请勿用于其他订单。签名不证明入账。','Public keys for this historical example only. Signatures alone do not prove inclusion.')}
      <p>${t('买方','Buyer')}<code>${buyer}</code></p>
      <p>${t('任务账户','Task')}<code>${task}</code></p>
      <p>${t('提供方','Provider')}<code>${demo.pin}</code></p></div>
    <div class="dialogacts">${btn('demo-bundle',icon('down',15)+t('样例凭证','Sample bundle'),'secondary')}
      ${btn('plan',t('核对其他凭证','Verify my bundle'),'primary')}</div>`,'wide');
}
