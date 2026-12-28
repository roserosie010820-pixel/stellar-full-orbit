// Detached buyer + provider workflow. No use of the archive's signing pin
// unless the reviewer explicitly loads that synthetic exercise.
function signedFiles(){
  modal(t('付款前核验签名账单','Check signed usage before paying'),`<p>${t('适用于 OrbitPact 报价比较费率。使用买方自己的订单、独立核实的签名方 G 地址和供应商账单。仅在浏览器内核对。','For the OrbitPact quote-comparison tariff. Bring the buyer’s own order, an independently trusted provider G address and a signed bill. Browser only.')}</p>
    <label class="limit-input">${t('已核实的签名方 G 地址','Trusted provider G address')}
    <input id="usage-pin" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="G…"></label>
    ${localFile('order-json',t('买方订单 JSON（id、csv、cap）','Buyer order JSON · id, csv, cap'))}
    ${localFile('original-json',t('签名账单 JSON','Provider statement JSON'))}
    ${localFile('revision-json',t('独立更正 JSON（可选）','Detached correction JSON (optional)'))}
    <div class="lookup">${t('从示例包尝试？请使用独立合成订单，不能关联历史付款。','Trying the example files? This separate synthetic order has no payment.')}
      ${btn('signed-kit',icon('down',14)+t('查看文件与公钥','Get example files and public pin'),'text')}</div>
    <div id="error" role="alert"></div>
    <div class="dialogacts">${btn('close',t('返回','Back'),'secondary')}${btn('check-usage',t('核对签名与工作','Verify signed usage'),'primary')}</div>`,'wide');
  const submit=document.querySelector('[data-act="check-usage"]');
  const inputs=[...$('dialog').querySelectorAll('input')];
  inputs.forEach(x=>{x.oninput=()=>{$('error').textContent=''}});
  submit.onclick=async()=>{
    const n=++refresh;
    submit.disabled=true;
    inputs.forEach(x=>{x.disabled=true});
    try{
      const get=async id=>JSON.parse(await readLocal($(id).files[0],160*1024));
      const [order,original,reply]=await Promise.all([get('order-json'),get('original-json'),
        $('revision-json').files.length?get('revision-json'):undefined]);
      if(n!==refresh)return;
      const check=await verifyUsageFiles(order,original,$('usage-pin').value.trim(),reply);
      if(n===refresh)usageResult(check);
    }catch{
      if(n!==refresh)return;
      inputs.forEach(x=>{x.disabled=false});
      submit.disabled=false;
      $('error').textContent=t('未能核验。请检查公钥、订单、原签名及更正归属，或更换支持 Ed25519 的浏览器。每份最多 160 KiB。','Not verified. Check the public pin, buyer order, original signature and correction. Use a browser with Ed25519. Max 160 KiB per file.');
    }
  };
}
function usageResult(check){
  const {first,corrected}=check;
  const synthetic=check.report.id===demo.kit.order.id||check.report.id===demo.trail.order.id;
  modal(t('签名核验结果','Signed usage review'),`<div class="verified-sign">${icon('secure',16)}
    ${t('签名与执行输出一致','Signature and replayed outputs verified')}</div>
    <p>${synthetic?t('内置合成订单号 · ','Bundled synthetic order ID · '):''}${t('独立核验，不关联付款或批准。金额单位 XLM。','Independent check. No payment link or approval. Amounts in XLM.')}</p>
    <h3 class="${first.matches?'green':'orange'}">${first.matches?t('原账单相符','Original matches'):t('原账单应暂缓','Hold the original')}</h3>${revisionRows(first)}
    ${corrected?`<h3 class="green">${t('关联更正已核实','Linked correction verified')}</h3>${revisionRows(corrected)}`:''}
    ${reportInputs(check,!!corrected)}
    <div class="dialogacts">${btn('signed-files',t('核对其他文件','Another check'),'secondary')}
      ${check.dispute?btn('export-own',icon('down',17)+t('导出原始异议','Original dispute'),'ink'):''}
      ${btn('usage-summary',t('保存结果','Save result'),'primary')}</div>`,'wide');
  const dispute=document.querySelector('[data-act="export-own"]');
  if(dispute)dispute.onclick=()=>exportObject('dispute',check.dispute);
  document.querySelector('[data-act="usage-summary"]').onclick=()=>{
    // No quotes or outputs. This export is a report, not a signed statement.
    const {report,...summary}=check;
    exportObject('usage-review',{...summary,order:report.id,syntheticExampleId:synthetic,kind:'unsigned-review'});
  };
}
function usageKit(){
  const kit=demo.kit;
  modal(t('独立合成样例','Separate synthetic example'),`<p>${t('下载订单、原始账单和对应更正。记下以下样例专用公钥。先只核对前两份文件，再加上回复。与历史付款不是同一订单。','Save the order, original statement and correction. Copy this fixture-only public pin. Check the first two files, then include the reply. Not the historical settlement.')}</p>
   <div class="lookup"><code>${kit.original.provider}</code></div>
   <div class="file-options">${Object.keys(kit).map(k=>btn('kit-file',icon('down',16)+k+'.json','secondary',`data-key="${k}"`)).join('')}</div>
   <div class="dialogacts">${btn('signed-files',t('核对文件','Check files')+icon('right'),'primary')}</div>`);
  document.querySelectorAll('[data-act="kit-file"]').forEach(b=>{
    b.onclick=()=>exportObject(b.dataset.key,kit[b.dataset.key]);
  });
}
