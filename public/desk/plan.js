// Bundle and pins exist only for the current dialog. Receipts contained in
// the file are not used to claim inclusion in a ledger.
function planForm(withCase=false) {
  const a=withCase?active:null;
  const pin=(id,label)=>`<label class="limit-input">${label}<input id="${id}" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="G…"></label>`;
  modal(t('核验 Stellar 签名指令','Verify a signed Stellar plan'),`<p>${t('选择自己的 OrbitPact v2 结算凭证和独立取得的两方公钥。离线重算工作、账单与交易签名，不信任文件中的回执。','Use an OrbitPact v2 settlement bundle and two independently obtained public keys. Replay work, charges and signed transactions offline. Receipt claims inside the file are ignored.')}</p>
    ${localFile('plan-bundle',t('买方保存的 v2 凭证 JSON','Buyer-held v2 proof JSON'))}
    ${pin('plan-buyer',t('买方公开地址','Trusted buyer address'))}
    ${pin('plan-provider',t('工具提供方公开地址','Trusted provider address'))}
    ${a?`<div class="lookup">${esc(nameOf(a))} · ${t('将逐行核对本单，须只涉及该笔结算。原结果不变。','Compare these lines with one close transaction. The case is unchanged.')}</div>`:
      localFile('plan-csv',t('可选：独立发票 CSV','Optional: independent invoice CSV'),'.csv,text/csv')}
    <div class="lookup">${t('仅支持本项目交易格式。最多 580 KiB。不会上传文件或发送付款。','OrbitPact task pairs only. Up to 580 KiB. No upload or payment.')}
      ${btn('plan-sample',t('用历史合成订单试试','Try the historical synthetic order')+icon('right',15),'text')}</div>
    <div role="alert" id="error"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('check-plan',icon('secure',16)+t('离线核验','Verify offline'),'primary')}</div>`,'wide');
  const submit=document.querySelector('[data-act="check-plan"]');
  const sample=document.querySelector('[data-act="plan-sample"]');
  const runPlan=async example=>{
    const n=++refresh;
    const controls=Array.from($('dialog').querySelectorAll('input,[data-act="check-plan"],[data-act="plan-sample"]'));
    controls.forEach(el=>el.disabled=true);
    try{
      const buyer=example?demo.trail.buyer:$('plan-buyer').value.trim();
      const provider=example?demo.pin:$('plan-provider').value.trim();
      const file=example?null:$('plan-bundle').files[0];
      const invoice=!example&&!a?$('plan-csv').files[0]:null;
      if(!buyer||!provider||(!example&&!file))throw Error('inputs');
      if(!isPublicAccount(buyer)||!isPublicAccount(provider))throw Error('address');
      const bundle=example?demo.bundle:JSON.parse(await readLocal(file,580*1024));
      const csv=a?a.csv:example?combineInvoices(demo.samples):
        invoice?await readLocal(invoice,131072):'';
      if(invoice&&!csv.trim())throw Error('invoice');
      if (a && (a.refs.length!==1 || a.pin && a.pin!==provider))throw Error('scope');
      const result=await inspectSignedBill(bundle,buyer,provider,csv,a?.refs[0]);
      if(n!==refresh)return;
      planResult(result,a,example);
    }catch(err){
      if(n!==refresh)return;
      controls.forEach(el=>el.disabled=false);
      const messages={
        inputs:t('请提供凭证和两方公钥。','Choose a bundle and enter both public keys.'),
        address:t('请检查两个 G 地址和校验位。','Check both G addresses and their checksums.'),
        invoice:t('发票为空。','The selected invoice is empty.'),
        scope:t('请核查指定收款方，并仅选择同一笔结算。','Use one transaction and the same expected recipient.'),
      };
      $('error').textContent=messages[err.message]??t('未核实。请检查签名、公钥、订单和交易范围。不会改用样例。','Not verified. Check the bundle, public keys, signatures, CSV format and close hash. No fallback to an example.');
    }
  };
  submit.onclick=()=>runPlan(false);
  sample.onclick=()=>runPlan(true);
}
function planResult(report,a,example) {
  const {signedPlan:p,operations,invoice:r}=report;
  const historical=p.close===demo.trail.close.hash;
  const sourceText=a?source(a):t('仅签名指令 · 未查链','Signed instructions only · no ledger check');
  const flags=issues=>issues.map(i=>i==='not_service_fee'?t('非服务费','Not a service fee'):t(...messages[i])).join(' · ');
  const cells=operations.map(item=>{
    const claims=r?.rows.filter(row=>row.operation===item.operation)??[];
    const refund=item.tool==='refund';
    const issue=r && (refund?!!claims.length:claims.length!==1||claims.some(row=>row.issues.length));
    const count=!r?'–':!claims.length?(refund?t('非服务费','Not a fee'):t('漏项','Missing')):t(`${claims.length} 行`,`${claims.length} claims`);
    return `<div class="${issue?'mismatch':''}"><span>#${item.operation}</span>
      <b>${workName(item.tool)}</b><span>${price(item.amount)}</span><span class="${issue?'orange':''}">${count}</span></div>`;
  }).join('');
  const billed=r?.rows.map(row=>`<div><b>${esc(row.invoice)} · ${row.row}</b>
    <span>#${row.operation??'–'} · ${price(row.claimed)} ${esc(assetName(row.asset))}</span>
    <strong class="${row.issues.length?'orange':'green'}">${flags(row.issues)||t('相符','Match')}</strong></div>`).join('');
  modal(t('签名指令核验结果','Signed plan review'),`<div class="tag">${historical?t('历史合成订单 · ','Historical synthetic order · '):''}${sourceText}</div>
    <div class="verified-sign">${icon('secure',17)}${t('账单与交易签名已通过 · 指定结算授权相符','Bill & transaction signatures verified · exact preAuthTx')}</div>
    <h3 class="${r?.needsReview?'orange':''}">${r?r.needsReview?t('发票需复核','Invoice needs review'):t('发票与签名指令相符','Invoice matches the signed plan'):t('未提供独立发票','No independent invoice supplied')}</h3>
    <div class="revision plan-lines"><div><span>${t('操作','Op')}</span><span>${t('用途','Purpose')}</span><span>XLM</span><span>${t('发票引用','Claims')}</span></div>${cells}</div>
    ${billed?`<div class="diff-list">${billed}</div>`:''}
    ${proofDetail(t('交易、签名者与账单指纹','Transactions, signers & fingerprint'),[
      [t('开户','Open'),p.open],[t('结算','Close'),p.close],[t('买方','Buyer'),p.buyer],[t('任务账户','Task account'),p.task],
      [t('提供方','Provider'),p.provider],[t('账单指纹','Approval'),p.approval]])}
    <p>${t('签名证明交易内容，不能单独证明已入账、履约或业务批准。未发起付款。','A signed plan alone is not proof of inclusion, delivery or approval. No payment initiated.')}</p>
    <div class="dialogacts">${btn('close',t('关闭','Close'),'secondary')}
      ${example?btn('demo-bundle',t('示例凭证','Sample bundle'),'secondary'):''}
      ${btn('save-plan',icon('down',15)+t('导出核验结果','Export check'),'primary')}</div>`,'wide');
  document.querySelector('[data-act="save-plan"]').onclick=()=>exportObject('plan-review',{
    ...report, historicalSyntheticOrder:historical, referenceSource:a?evidenceKind(a):null,
    syntheticExample:!!(example||a?.synthetic||historical),
  });
}
