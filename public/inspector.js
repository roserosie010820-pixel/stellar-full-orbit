const el=id=>document.getElementById(id);
const horizon='https://horizon-testnet.stellar.org';
const workspace=document.body.hasAttribute('data-workspace');
const sample=examples.repeat.refs[0];
const html=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const short=s=>`${s.slice(0,8)}…${s.slice(-6)}`;
const money=s=>{const [a,b='']=s.split('.');return `${a}.${b.padEnd(2,'0')}`;};
const link=(url,label)=>`<a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(label)} ↗</a>`;
let zh=false,mode='repeat',current=null,review=null,epoch=0,openRow=2;
const t=(en,cn)=>zh?cn:en;
if(workspace) el('workspace').href='/workspace#receipt';
const i18n=[...document.querySelectorAll('[data-zh]')].map(node=>[node,node.textContent]);
const issueLabels={reference_only:['Reference only','仅参考表'],unexpected_recipient:['Unexpected recipient','非预期收款方'],reused:['Shared payment','重复引用'],from:['Wrong sender','付款方不符'],to:['Wrong recipient','收款方不符'],
  asset:['Wrong asset or issuer','资产或发行方不符'],amount:['Amount differs','金额不符'],not_a_payment:['Not a payment','非付款操作'],
  ambiguous:['Ambiguous · add op #','不唯一，请填操作号'],no_exact_payment:['No exact payment','无匹配付款']};
function status(r){return r.issues.map(i=>t(...issueLabels[i])).join(' · ')||t('Fields match','字段相符');}
function source(){return ({archive:t('Archive · not live','存档 · 非实时'),horizon:t('Horizon · fields only','Horizon · 仅字段'),
  horizon_xdr:t('Horizon + envelope check','Horizon + 交易信封核对')})[current.source];}
function file(name,text,type){
  const a=document.createElement('a');a.download=`orbitpact-${name}`;
  a.href=URL.createObjectURL(new Blob([text],{type}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function clearReport(){review=null;el('error').textContent='';el('result').replaceChildren();el('report').hidden=true;}
function reset(){
  epoch++;current=null;clearReport();el('case').replaceChildren();el('complete').checked=false;el('pin').value='';el('csv').value='';el('file').value='';
  el('current').textContent='';el('loaded').replaceChildren();el('bill').hidden=el('template').hidden=true;
  el('lookup').disabled=false;
}
function displayRef(ref){
  return `<div class="ref"><span>${t('Ledger','账本')} ${ref.ledger}</span> ${link(`${horizon}/transactions/${ref.hash}`,short(ref.hash))}<details><summary>${ref.payments.length} ${t('payment operations','项付款操作')} · ${ref.skipped.length} ${t('other','其他')}</summary>
    <code>${ref.hash}</code>${ref.payments.map(p=>`<div class="record"><b>#${p.op}</b><span>${html(short(p.from))} → ${html(short(p.to))}</span><b>${money(p.amount)} ${html(p.asset==='XLM'?'XLM':short(p.asset))}</b> ${link(`${horizon}/operations/${p.id}`,p.id)}</div>`).join('')}
    ${ref.skipped.map(s=>`<small>#${s.op} ${html(s.type)} · ${t('not a payment','不是付款')}</small>`).join('')}</details></div>`;
}
function decision(){
  if(mode==='custom' && review.rows.some(r=>r.issues.includes('reference_only')))return [t('Reference, not an invoice.','参考表不是发票。'), t('The REFERENCE marker belongs to the payment export. Compare an independently supplied invoice instead.','REFERENCE 为付款参考表的保留标识，请改用独立取得的发票。')];
  if(mode==='custom' && review.rows.some(r=>r.issues.includes('unexpected_recipient')))return [t('The payment went elsewhere.','付款流向其他账户。'),t('The payment recipient differs from your purchasing record. Check the vendor details before clearing the invoice.','实际收款方与采购记录不符。核销前请核对商户信息。')];
  if(mode==='custom' && review.coverage?.uncovered.length)return [t('Payments without a line.','付款缺少对应明细。'),t('Review the unreferenced payments to the expected recipient. A missing reference does not prove an undercharge.','请核对指定收款方未被引用的付款。这并不代表一定少收了费用。')];
  if(mode==='custom')return review.summary.exceptions?
    [t('Check the flagged rows.','请复核异常行。'),t('Get the missing reference or request a corrected bill. A discrepancy alone is not a loss.','请补充付款凭证或要求修订发票。差异本身不等于损失。')]:
    [t('Payment fields match.','付款字段相符。'),review.coverage?t('All payments to this recipient have one matching line. Service delivery is a separate check.','指定收款方每项付款都对应一条正确的明细。服务交付须另核。'):t('Confirm service delivery separately. This result covers the listed rows, not the whole transaction.','服务交付须另核。此结果只覆盖所列明细，不代表整笔交易。')];
  return mode==='repeat'?[t('One payout, claimed twice.','一笔结算，被申报两次。'),
    t('Both invoices point to the same three payments. Hold the second claim and ask for the original reference. This is not a second transfer.','两张发票引用了同三项付款。暂停第二次登记，索取原始凭证。不能认定发生了第二次转账。')]:
    [t('Two payouts, same work.','两笔独立结算，工作结果相同。'),
    t(`Six different payments. The signed examples also have ${examples.separate.steps.length} identical step outputs. Ask why the work ran twice, not which payment to delete.`,`六项不同的付款。两份签名样例中还有 ${examples.separate.steps.length} 项步骤输出相同。应追问为何执行两次，而非删除某笔付款。`)];
}
function displayCase(){
  const example=examples[mode], repeated=mode==='repeat';
  const [title,body]=decision();
  const invoice=(g,i)=>`<div class="slip"><small>${g.invoice}</small><b>${money(g.claimed)} <small>XLM</small></b><span>${review.rows.filter(r=>r.invoice===g.invoice).map(r=>`#${r.resolved}`).join(' · ')}</span></div>`;
  const destination=(ref,i)=>`<div class="target"><small>${t('PAYOUT','结算')} 0${i+1}</small><b>${short(ref.hash)}</b><span>${t('Ops','操作')} #1 · #2 · #3</span></div>`;
  const path=repeated?'M0,24 C48,24 45,50 100,50 M0,76 C48,76 45,50 100,50':'M0,24 H100 M0,76 H100';
  el('case').innerHTML=`<section class="case-panel ${repeated?'hold':''}">
   <div class="outcome"><span class="tag">${repeated?t('Hold for review','暂停登记'):t('Ask the requester','核对采购请求')}</span>
   <h2>${title}</h2><p>${body}</p><div class="metrics"><div><small>${t('Billed','申报额')}</small><b>${money(example.billed)}</b></div><div><small>${t('Distinct fees','不重复的付费项')}</small><b>${money(example.signed)}</b></div><div><small>${t('Shared operations','重复引用')}</small><b>${review.summary.reused}</b></div></div><small>${t('Test XLM · excludes refunds and fees for the network','测试币 XLM · 不含退款及网络费')}</small></div>
   <div class="diagram"><div class="split"><span class="kicker">${t('INVOICE → PAYMENT','发票 → 付款')}</span><small>${source()}</small></div>
    <div class="map"><div>${review.invoices.map(invoice).join('')}</div><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/><path class="signal" d="${path}"/></svg><div>${example.refs.map(destination).join('')}</div></div>
    <button class="next" id="next">${repeated?t('Compare with two payouts →','对比两笔结算 →'):t('Try your own transaction →','核对自己的交易 →')}</button></div></section>`;
  el('next').onclick=()=>choose(repeated?'separate':'custom',true);
}
function detail(){
  const row=review.rows.find(r=>r.row===openRow);
  const p=review.payments.find(p=>p.hash===row.hash&&p.op===row.resolved);
  const pair=(key,label)=>`<div class="pair ${row.issues.includes(key)?'alert':''}"><small>${label}</small><code>${html(row[key])}</code><code>${p?html(p[key]):'—'}</code></div>`;
  el('detail').innerHTML=`<div class="split"><h3>${t('Line','第')} ${row.row} ${t('','行')} · ${html(row.invoice)}</h3><b>${status(row)}</b></div>
    <p>${link(`${horizon}/transactions/${row.hash}`,short(row.hash))} ${p?` · ${link(`${horizon}/operations/${p.id}`,`#${p.op} · ${p.id}`)} · ${t('Lines','引用行')} ${p.rows.join(', ')}`:t('No unique payment','未确定唯一付款')}</p>
    <div class="pair labels"><span></span><small>${t('Invoice','发票')}</small><small>${t('Payment','付款')}</small></div>
    ${review.expectedRecipient?`<div class="pin-note"><small>${t('Expected recipient','预期收款方')}</small><code>${html(review.expectedRecipient)}</code></div>`:''}
    ${pair('from',t('Sender','付款方'))}${pair('to',t('Recipient','收款方'))}${pair('asset',t('Asset','资产'))}${pair('amount',t('Amount','金额'))}`;
  for(const b of document.querySelectorAll('[data-line]')) b.setAttribute('aria-pressed',String(Number(b.dataset.line)===openRow));
}
function showReport(){
  const custom=mode==='custom';const [title,body]=decision();const s=review.summary;
  if(!custom)displayCase();
  el('result').innerHTML=`<section class="card results"><div class="split"><h2 id="review-head" tabindex="-1">${custom?title:t('Follow a charge','逐行查看')}</h2><span class="tag ${review.needsReview?'attention':''}">${source()} · ${s.matched}/${review.rows.length} ${t('unflagged','无异常')}</span></div>
    ${custom?`<p>${body}</p><div class="group">${review.invoices.map(g=>`<span>${html(g.invoice)} · ${money(g.claimed)} ${html(g.asset)} · ${g.exceptions} ${t('flagged','处异常')}</span>`).join('')}</div>`:''}
    ${review.coverage?`<div class="group">${review.coverage.totals.map(g=>`<span>${html(g.asset)} · ${t('Billed','申报')} ${money(g.claimed)} / ${t('Paid to recipient','付给指定收款方')} ${money(g.paid)}</span>`).join('')}</div>
    ${review.coverage.uncovered.map(p=>`<p class="warning">${t('Not referenced','未引用')} · ${link(`${horizon}/operations/${p.id}`,`#${p.op} · ${p.id}`)} · ${money(p.amount)} ${html(p.asset)}</p>`).join('')}`:''}
    <div class="audit"><div class="lines"><div class="line keys"><span>${t('CSV / Invoice','行号 / 发票')}</span><span>${t('Amount','金额')}</span><span>${t('Finding','结论')}</span></div>
    ${review.rows.map(r=>`<button class="line" data-line="${r.row}" aria-controls="detail"><span>${r.row} · ${html(r.invoice)}</span><b>${money(r.amount)}</b><span class="${r.issues.length?'warning':'ok'}">${status(r)}</span></button>`).join('')}</div>
    <div id="detail" tabindex="-1"></div></div>
    <p>${t('Unreferenced payments: ','未引用的付款：')}${s.unreferenced} · ${t('Other operations excluded: ','排除的其他操作：')}${s.skipped}. ${custom?t('A return or unrelated payment need not be invoiced.','退款或无关付款不一定需要发票。'):t('The examples also return 0.10 XLM per payout.','每组结算还退回 0.10 XLM。')}</p>
    ${custom?'':current.refs.map(displayRef).join('')}</section>`;
  for (const b of document.querySelectorAll('[data-line]')) b.onclick=()=>{
    openRow=Number(b.dataset.line);detail();if(innerWidth<800)el('detail').focus();
  };
  detail();el('report').hidden=false;
}
function presentSource(){
  el('current').textContent=`${source()} · ${current.at??t('Synthetic bill · Testnet history','合成账单 · 测试网历史')}`;
  el('loaded').innerHTML=current.refs.map(displayRef).join('');
  el('bill').hidden=el('template').hidden=false;
  sampleTools(current.refs[0].hash===sample.hash && !current.edited);
}
function sampleTools(visible){
  for(const id of ['missing','different','load-example','nudge']) el(id).hidden=!visible;
}
function fillSample(){
  clearReport();el('complete').checked=false;el('pin').value='';el('file').value='';el('csv').value=examples.repeat.csv.split('\n').slice(0,4).join('\n')+'\n';
}
function choose(name,focus=false){
  reset();mode=name;openRow=2;
  for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(b.id===mode));
  el('intro-example').hidden=mode==='custom';el('intro-custom').hidden=mode!=='custom';
  el('tools').hidden=mode!=='custom';el('bring').hidden=mode==='custom';
  if(mode!=='custom') {
    current={refs:examples[name].refs,source:'archive'};
    review=compareClaims(current.refs,examples[name].csv);showReport();
  } else el('hash').value='';
  if(focus)el(mode==='custom'?'hash':mode).focus();
}
for(const name of ['repeat','separate','custom'])el(name).onclick=()=>choose(name);
el('bring').onclick=()=>choose('custom',true);
function applyLanguage(){
  document.documentElement.lang=zh?'zh-CN':'en';el('language').textContent=zh?'EN':'中文';
  el('desk').href=(workspace ? '/' : 'index.html') + t('?lang=en','?lang=zh');
  el('hash').placeholder=t('Testnet transaction hash','Stellar 测试网交易哈希');
  el('hash').setAttribute('aria-label',el('hash').placeholder);
  for(const [node,en] of i18n)node.textContent=t(en,node.dataset.zh);
  if(current && mode==='custom')presentSource();if(review)showReport();
}
el('language').onclick=()=>{zh=!zh;applyLanguage();};
el('offline').onclick=()=>{
  reset();el('hash').value=sample.hash;current={source:'archive',refs:[sample]};presentSource();fillSample();
};
el('paste-example').onclick=()=>{reset();el('hash').value=sample.hash;el('lookup').focus();};
el('hash').oninput=reset;
el('hash').onkeydown=e=>{if(e.key==='Enter'&&!el('lookup').disabled)el('lookup').click();};
async function getJSON(url,options={}){
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(25000),redirect:'error',cache:'no-store',credentials:'omit'});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);
  return r.json();
}
el('lookup').onclick=async()=>{
  reset();const ticket=epoch;el('lookup').disabled=true;el('current').textContent=t('Reading Testnet…','正在查询测试网…');
  try {
    const hash=checkHash(el('hash').value.trim());let ref;
    if(workspace) ref=await getJSON('/api/inspect',{method:'POST',headers:{'Content-Type':'application/json','X-OrbitPact':'1'},body:JSON.stringify({hash})});
    else {
      const url=`${horizon}/transactions/${hash}`;
      const [tx,ops]=await Promise.all([getJSON(url),getJSON(`${url}/operations?order=asc&limit=100`)]);
      ref=fromHorizon(hash,tx,ops._embedded?.records);
    }
    if(ticket!==epoch)return;
    current={refs:[ref],source:workspace?'horizon_xdr':'horizon',at:new Date().toISOString()};presentSource();
  } catch(e) {
    if(ticket===epoch)el('current').textContent=t('Not verified. Check the hash, Testnet history and connection. ','未核验，请检查哈希、历史记录和网络。')+e.message;
  } finally {if(ticket===epoch)el('lookup').disabled=false;}
};
el('load-example').onclick=()=>{epoch++;fillSample();};
el('nudge').onclick=()=>{epoch++;fillSample();el('csv').value=el('csv').value.replace(',0.05\n',',0.0500001\n');el('compare').click();};
el('different').onclick=()=>{epoch++;fillSample();el('pin').value=sample.payments.at(-1).to;el('compare').click();};
el('missing').onclick=()=>{
  epoch++;fillSample();el('pin').value=sample.payments[0].to;el('complete').checked=true;
  el('csv').value=el('csv').value.split('\n').slice(0,3).join('\n')+'\n';el('compare').click();
};
el('complete').onchange=clearReport;
el('pin').oninput=clearReport;
el('csv').oninput=()=>{epoch++;current.edited=true;sampleTools(false);el('file').value='';clearReport();};
el('file').onchange=async()=>{
  const chosen=el('file').files[0];if(!chosen)return;
  const ticket=++epoch;current.edited=true;sampleTools(false);clearReport();el('csv').value='';
  try{
    if(chosen.size>131072)throw new Error(t('Use a CSV up to 128 KiB.','文件上限 128 KiB。'));
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await chosen.arrayBuffer());
    if(ticket===epoch){clearReport();el('csv').value=text;}
  }catch(e){if(ticket===epoch)el('error').textContent=e.message;}
};
el('compare').onclick=()=>{
  clearReport();
  try{review=compareClaims(current.refs,el('csv').value,el('pin').value.trim(),el('complete').checked);openRow=review.rows.find(r=>r.issues.length)?.row??2;showReport();el('review-head').focus();}
  catch(e){el('error').textContent=e.message;}
};
el('template').onclick=()=>file('reference.csv',paymentTemplate(current.refs[0]),'text/csv');
el('export').onclick=()=>file('lines.csv',reviewCsv(review,current.source),'text/csv');
el('report-json').onclick=()=>file('review.json',JSON.stringify({evidence:current.source,checkedAt:current.at??null,...review},null,2)+'\n','application/json');
el('memo').onclick=()=>{
  const [title,body]=decision();
  const lines=['OrbitPact  /  Stellar Testnet',source(),current.at??'Archive',title,body,'',
    ...(review.expectedRecipient?[`${t('Expected recipient','预期收款方')}: ${review.expectedRecipient}`]:[]),
    ...(review.coverage?.totals??[]).map(g=>`${g.asset} · ${t('Billed','申报')} ${g.claimed} / ${t('Paid to recipient','付给指定收款方')} ${g.paid}`),
    ...(review.coverage?.uncovered??[]).map(p=>`${t('Unreferenced','未引用')}: ${p.hash} / ${p.op} · ${p.amount} ${p.asset}`),
    ...current.refs.map(s=>`Ledger ${s.ledger} · ${s.hash}`),'',
    ...review.invoices.map(g=>`${g.invoice} · ${g.claimed} ${g.asset} · ${g.exceptions} ${t('flagged','处异常')}`),'',
    ...review.rows.map(r=>`#${r.row} ${r.invoice} | ${r.hash} / ${r.resolved??'?'} | ${r.amount} ${r.asset} | ${status(r)}`),'',
    t('Internal only. Not service evidence or authorization. No payment.','仅供内部复核。不证明服务交付或授权，未付款。')];
  file('memo.txt',lines.join('\r\n'),'text/plain');
};
el('print').onclick=()=>window.print();
zh = new URLSearchParams(location.search).get('lang') === 'zh';
applyLanguage();
choose(location.hash === '#custom' ? 'custom' : 'repeat');
