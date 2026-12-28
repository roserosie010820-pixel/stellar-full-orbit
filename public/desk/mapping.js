// Use only issuer-provided values. A bad row never turns into a partial import.
const mapRoles = () => [
  t('发票号','Invoice ID'),t('交易哈希','Transaction hash'),t('操作号（可选）','Operation (optional)'),
  t('付款方','Payer'),t('收款方','Recipient'),t('资产','Asset'),t('金额','Amount'),
];
function mapTable(text, apply, back, label='') {
  const table=invoiceTable(text,cn);
  const {headers,values,indices}=table;
  const options=indices.map((value,i)=>{
    const name=mapRoles()[i];
    return `<div class="column-role">
      <label for="col-${i}">${name}</label>
      <select id="col-${i}" ${value>=0?'disabled':''}>
        <option value="-1">${i===2?t('不使用','Not supplied'):t('请选择','Choose column')}</option>
        ${headers.map((h,j)=>`<option value="${j}" ${value===j?'selected':''} ${j!==value&&indices.includes(j)?'disabled':''}>${esc(h.slice(0,90))}</option>`).join('')}
      </select><code id="cell-${i}"></code></div>`;
  }).join('');
  modal(t('匹配开票表格的列','Map invoice columns'),`<p>${esc(label)} ${t('仅使用开票方记录。识别出的列已锁定。缺列请向开票方索取，不从链上补填。','Use the issuer’s data only. Recognized columns are locked. Obtain missing fields from the issuer, never the payment.')}</p>
    <div class="columns-head"><span>${t('字段','Field')}</span><span>${t('源列名','Source column')}</span><span>${t('第 1 条样例','First value')}</span></div>
    <div class="columns">${options}</div><div id="error" role="alert"></div><div id="map-ready" role="status"></div>
    <div class="dialogacts">${btn('exit-map',t('返回','Back'),'secondary')}${btn('mapped',t('应用并预览','Apply & preview'),'primary','disabled')}</div>`,'wide');
  const cells=indices.map((_,i)=>$('col-'+i));
  const set=document.querySelector('[data-act="mapped"]');
  document.querySelector('[data-act="exit-map"]').onclick=back;
  function preview(){
    const chosen=cells.map(el=>Number(el.value));
    $('map-ready').textContent=$('error').textContent='';
    set.disabled=true;
    cells.forEach((_,i)=>{
      const raw=values[0][chosen[i]]??'';
      $('cell-'+i).textContent=raw.length>24?short(raw):raw||'–';
    });
    try{
      const csv=normalizeInvoice(text,cn,chosen);
      $('map-ready').textContent=t(`已检查全部 ${values.length} 行。应用时只保留选中列。`,`All ${values.length} rows checked. Only mapped columns will be kept.`);
      set.disabled=false;
      set.onclick=()=>apply(csv);
    }catch(err){$('error').textContent=err.message}
  }
  cells.forEach(el=>{el.onchange=preview});
  preview();
}
function mapDraft() {
  if(!draft)return;
  cancelLookup();
  const back=()=>draftForm();
  try{ mapTable(draft.text,csv=>{draft.text=csv;editingInput=true;syncLeaveGuard();draftForm()},back); }
  catch(err){$('error').textContent=err.message}
}
async function prepareFiles(files,append){
  if(!files.length)return;
  const n=++refresh;
  try{
    if(files.length>10 || files.reduce((sum,f)=>sum+f.size,0)>131072)
      throw Error(t('最多 10 个文件，共 128 KiB。','Use up to 10 files, 128 KiB total.'));
    const base=append&&draft?.text.trim()? [normalize(draft.text)] : [];
    const raw=[];
    for(const file of files){
      if(!/\.csv$/i.test(file.name))throw Error(t('请选择 CSV 文件。','Choose CSV files.'));
      try{raw.push(await readLocal(file,131072))}
      catch{throw Error(t('请保存为 UTF-8 CSV。','Save the file as UTF-8 CSV.'))}
      if(n!==refresh)return;
    }
    const tables=[...base];
    const cancel=()=>append?draftForm():dismiss();
    function next(i) {
      if(i===raw.length){
        try{
          const csv=combineInvoices(tables,cn);
          if(!append)startDraft();
          draft.text=csv;
          editingInput=true;
          syncLeaveGuard();
          draftForm();
        }catch(err){
          modal(t('不能合并表格','Cannot combine tables'),`<p>${esc(err.message)}</p>
            <div class="dialogacts">${btn('exit-map',t('返回','Back'),'secondary')}</div>`);
          document.querySelector('[data-act="exit-map"]').onclick=cancel;
        }
        return;
      }
      const value=raw[i];
      const label=`${i+1}/${files.length} · ${files[i].name}`;
      const advance=csv=>{tables.push(csv);next(i+1)};
      let csv;
      try{csv=normalize(value)}
      catch(err){
        let canMap=false;
        try{
          const {indices,headers}=invoiceTable(value,cn);
          const missing=indices.filter((j,i)=>j<0&&i!==2).length;
          const available=headers.length-indices.filter(j=>j>=0).length;
          canMap=missing>0&&available>=missing;
        }catch{}
        modal(t('请检查文件','Check the file'),`<p>${esc(label)}</p><p class="orange">${esc(err.message)}</p>
          <div class="actions">${canMap?btn('map-file',icon('map')+t('匹配列名','Map columns'),'primary'):''}
          ${btn('edit-import',t('编辑表格','Edit table'),'secondary')}
          ${append?btn('exit-import',t('返回原表','Back to rows'),'secondary'):btn('file',t('重新选择','Choose again'),'secondary')+btn('format',t('查看格式','View format'),'text')}</div>`);
        const map=document.querySelector('[data-act="map-file"]');
        if(map)map.onclick=()=>mapTable(value,advance,()=>next(i),label);
        const exit=document.querySelector('[data-act="exit-import"]');
        if(exit)exit.onclick=cancel;
        document.querySelector('[data-act="edit-import"]').onclick=()=>{
          modal(t('修正开票数据','Fix invoice data'),`<p>${esc(label)}</p>
            <textarea id="raw-table" spellcheck="false" wrap="off" aria-label="${t('发票数据','Invoice data')}">${esc(value)}</textarea>
            <div class="dialogacts">${btn('exit-map',t('取消','Cancel'),'secondary')}${btn('retry-table',t('重新检查','Check again'),'primary')}</div>`,'wide');
          document.querySelector('[data-act="exit-map"]').onclick=cancel;
          document.querySelector('[data-act="retry-table"]').onclick=()=>{raw[i]=$('raw-table').value;next(i)};
        };
        return;
      }
      advance(csv);
    }
    next(0);
  }catch(err){
    if(n!==refresh)return;
    if(append&&$('error'))$('error').textContent=err.message;
    else modal(t('请检查文件','Check the file'),`<p class="orange">${esc(err.message)}</p><div class="actions">${btn('file',t('重新选择','Choose again'),'primary')}</div>`);
  }
}
