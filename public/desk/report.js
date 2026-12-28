function evidenceKind(a) {
  if (!a.online) return 'archive';
  return localApp ? 'horizon_envelope' : 'horizon';
}
function source(a) {
  const prefix = a.synthetic ? t('合成样例 · ', 'Synthetic · ') : '';
  if (!a.online) return prefix + t('测试网存档', 'Testnet archive');
  return prefix + (localApp ? t('测试网 · 已比对信封', 'Testnet · Envelope checked')
    : t('测试网 · 仅公开字段', 'Testnet · Fields only'));
}
function nameOf(a) {
  const ids = [...new Set(a.result.rows.map(r => r.invoice))];
  return ids.slice(0, 2).join(' / ') + (ids.length > 2 ? ` +${ids.length - 2}` : '');
}
const messages={reference_only:['仅参考表','Reference only'],unexpected_recipient:['非预期收款方','Unexpected recipient'],reused:['重复引用','Shared payment'],from:['付款方不符','Wrong sender'],to:['收款方不符','Wrong recipient'],asset:['资产或发行方不符','Wrong asset or issuer'],amount:['金额不符','Amount mismatch'],not_a_payment:['非付款操作','Not a payment'],ambiguous:['有多项可能，请补操作号','Specify operation'],no_exact_payment:['找不到对应付款','No exact payment']};
const status=row=>row.issues.map(i=>t(...messages[i])).join(' · ')||t('字段相符','Fields match');
function outcome(a){const r=a.result;const n=r.summary.reused,missing=r.coverage?.uncovered.length;
 if(n)return [t(`${n} 项付款被重复引用`,`${n} shared payment${n===1?'':'s'}`),t(`涉及 ${r.summary.exceptions} 行异常。请向开票方核实，重复引用不等于重复付款。`,`Review ${r.summary.exceptions} flagged lines with the issuer. Reused references are not duplicate transfers.`)];
 if(r.summary.exceptions)return [t(`${r.summary.exceptions} 行需要复核`,r.summary.exceptions===1?'1 flagged line':`${r.summary.exceptions} flagged lines`),t('请先确认标记的明细，再向开票方索取更正或补充凭证。','Check the flagged lines. Request corrections or additional evidence from the issuer.')];
 if(missing)return [t(`${missing} 项付款缺少发票明细`,`${missing} payments without a claim`),t('已提供的各行相符，但未覆盖指定收款方的全部付款。','The submitted lines match, but coverage is incomplete for this recipient.')];
 return [t(`${r.rows.length} 行明细与付款相符`,r.rows.length===1?'1 line matches the payment':`${r.rows.length} lines match the payments`),a.demo?t('这里只核对了第一张。加入另一张发票，检查是否使用了相同的付款凭证。','Only the first invoice is in scope. Add the other one to check whether both claim the same payments.'):r.coverage?t('指定收款方的付款均有对应明细。不证明服务交付或付款授权。','All payments to the selected recipient were claimed. Service and authorization are not verified.'):t('仅核对导入的行，未检查漏项或其他账单。','Submitted lines only. Missing items and other invoices have not been checked.')];
}
function record(input) {
  if(!roomForCase())return;
  const result=compareClaims(input.refs,input.csv,input.pin,Boolean(input.pin));
  const start=result.rows.findIndex(r=>r.issues.length);
  const marked=(input.marked??[]).filter(n=>result.rows[n-2]?.issues.length);
  active={steps:[], pending:null, closed:false, ...input, policy:spendCheck(input.csv,input.budget), result, marked, previous:[], time:new Date(), selected:Math.max(0,start),
    view:result.rows.length<=8 && result.payments.length<=10?'map':'list', query:'', filter:'all'};
  const overlap=active.closed && !mayComplete(active);
  if(overlap) active.closed=false;
  recent.unshift(active);
  if (input.persisted !== true) needsCopy.add(active);
  syncLeaveGuard();
  caseFilter='all';
  show('review');
  if(overlap)flash(t('与本次记录冲突，完成标记未沿用。','Conflicting case in this tab. Completion not carried over.'));
  else if (marked.length<(input.marked?.length??0))
    flash(t('部分行已无异常，未恢复对应标记。','Lines without current findings were not marked.'));
}
function example(both){record({refs:[demo.snapshots[0]],csv:both?demo.samples[0]+'\n'+demo.samples[1].split('\n').slice(1).join('\n'):demo.samples[0],pin:demo.pin,demo:true,synthetic:true,both,online:false})}
function report(){const a=active,r=a.result; const [title,sub]=outcome(a);const warn=r.needsReview;const g=r.coverage?.totals;
 const stats=`<div class="totals">${figures(r)}</div>`;
 $('root').innerHTML=`<div class="crumb">${btn('home',icon('back',16)+t('工作台','Workspace'),'subtle')}<em>/</em><b>${esc(nameOf(a))}</b><small>${source(a)}</small></div>
 <div class="outcome ${warn?'caution':''}"><div><h1 tabindex="-1">${icon(warn?'warn':'good',29)}${title}</h1><p>${sub}</p></div>${stats}</div>
 ${practiceStrip(a)}<div id="casebar"></div>
 <div class="tools">${a.demo?btn('toggle',icon(a.both?'minus':'plus')+ (a.both?t('只看第一张','First invoice only'):t('加入第二张发票','Add second invoice')),a.both?'secondary':'primary') :btn('add',icon('plus')+t('追加发票','Add invoice'),'secondary')}
 ${btn('edit',icon('paste',16)+(a.demo?t('修改样例','Edit example'):t('编辑明细','Edit rows')),'secondary')}
 ${btn('note',icon('file')+t('生成复核说明','Review note'),'secondary')}
 ${btn('save',icon('down',17)+t('导出明细','Export CSV'),'subtle')}
 ${btn('save-case',icon('save',17)+t('保存复核单','Save case'),'secondary')}</div>
 <div class="projection" id="projection" tabindex="-1" aria-live="polite"></div>
 <section class="panel"><div class="toolhead"><h2>${icon('map',20)}${t('付款去向','Payment links')}</h2><div class="seg">${r.rows.length<=8&&r.payments.length<=10?btn('map',icon('map')+t('对应图','Map'),'switch',`aria-pressed="${a.view==='map'}"`):''}${btn('list',icon('lines')+t('明细','List'),'switch',`aria-pressed="${a.view==='list'}"`)}</div></div>
 <div id="review-path"></div><div class="inspection"><div class="mainview" id="mainview"></div><aside tabindex="-1" id="detail" aria-live="polite"></aside></div></section>
 <div class="scope">${icon('info',16)}<div>${a.demo?t('合成发票 · 收款方取自样例，付款为历史测试网记录，未实时查询。','Synthetic invoices · Sample recipient. Archived Testnet payments, not a live query.'):a.online?(localApp?t('已比对 Horizon 操作与测试网交易信封。','Horizon operations checked against the Testnet envelope.'):t('仅查询 Horizon 公开字段，未验证交易信封。','Horizon fields only. No envelope verification.')):t('仅对照历史付款存档，未实时查询。','Compared with archived payments. Not a live lookup.')} ${r.coverage?t('覆盖范围：所列交易内的指定收款方。','Coverage: selected recipient in these transactions only.'):t('未指定独立收款方。','No independent recipient provided.')} ${t('不表示服务已交付，也不是付款授权。','Not proof of service or authorization.')}
 ${g?.length>1?`<strong class="block">${t('申报 / 指定收款方实收','Claimed / paid to recipient')}: ${g.map(v=>`${esc(v.asset)} ${price(v.claimed)} / ${price(v.paid)}`).join(' · ')}</strong>`:''}
 ${r.coverage?.uncovered.length?`<strong class="orange block">${t('未覆盖指定收款方的付款：','Missing claims: ')}${r.coverage.uncovered.map(p=>`${short(p.hash)} #${p.op} · ${p.amount} ${esc(assetName(p.asset))}`).join(' / ')}</strong>`:''}</div></div>
 <div class="finish">${btn('home',icon('plus')+(a.demo?t('核对自己的发票','Use my invoices'):t('新建核对','New review')),'text')}${btn('json',t('导出核对结果 JSON','Export report JSON')+icon('down',15),'subtle')}</div>`;
 caseBar();
 projection();
 evidence();
}
function metric(label,value,unit,ratio) {
  return `<div><small>${label}</small><strong>${value} <span>${unit}</span></strong>
    ${ratio===undefined?'':`<div class="ruler" aria-hidden="true"><i style="width:${ratio}%"></i></div>`}</div>`;
}
function figures(result) {
  const totals=result.coverage?.totals;
  if(totals?.length===1) {
    const {asset,claimed,paid}=totals[0];
    const unit=esc(assetName(asset));
    const value=s=>s==='0'?0n:parseXlm(s);
    const max=value(claimed)>value(paid)?value(claimed):value(paid);
    const ratio=s=>Number(value(s)*10000n/max)/100;
    return metric(t('发票申报','Claimed'),price(claimed),unit,ratio(claimed))+
      metric(t('指定收款方实收','Paid to recipient'),price(paid),unit,ratio(paid));
  }
  return metric(t('发票','Invoices'),new Set(result.rows.map(r=>r.invoice)).size,'')+
    metric(t('明细行','Invoice lines'),result.rows.length,'');
}
function mapLine(row,i,heading) {
  const flagged=active.marked.includes(row.row);
  const content=`<span>${flagged?icon('flag',13):''}${t('行','Line ')}${row.row}</span>
    <b>${price(row.amount)} <small>${esc(assetName(row.asset))}</small></b><i></i>`;
  return `${heading?`<b class="invname">${icon('file',15)}${esc(row.invoice)}</b>`:''}`+
    btn('select',content,'invline'+(flagged?' marked':''),`data-i="${i}" aria-label="${esc(row.invoice)} · ${t('行','Line ')}${row.row} · ${row.amount} ${esc(assetName(row.asset))}${flagged?' · '+t('待查','Follow-up'):''}"`);
}
function mapPayment(p,multi) {
  const props=p.rows.length?`type="button" data-act="op" data-lines="${p.rows.join(',')}"`:
    `type="button" data-act="locate" data-i="${reviewStops(active.result).findIndex(x=>x.payment?.hash===p.hash && x.payment.op===p.op)}"`;
  const label=p.rows.length>1?t(`被引用 ${p.rows.length} 次`,`${p.rows.length} claims`):p.rows.length?t('引用 1 次','1 claim'):t('未引用','Unclaimed');
  return `<button ${props} class="op ${p.rows.length>1?'shared':''}" data-op="${p.hash}:${p.op}">
    <i></i><div>${multi?`<small>${short(p.hash)}</small>`:''}
      <b>#${p.op} <span>${price(p.amount)} <small>${esc(assetName(p.asset))}</small></span></b>
      <small>${label}</small></div></button>`;
}
function evidence() {
  const a=active,r=a.result,m=$('mainview');
  $('detail').hidden=false;
  if (a.view==='map') {
    const pay=r.payments.filter(p=>p.rows.length||r.expectedRecipient&&p.to===r.expectedRecipient);
    const items=r.rows.map((row,i)=>mapLine(row,i,row.invoice!==r.rows[i-1]?.invoice)).join('');
    m.innerHTML=`<div class="labels"><span>${t('发票明细','Invoice lines')}</span><span>${t('链上付款操作','Payment operations')}</span></div>
      <div class="flow" id="flow"><svg id="wires" aria-hidden="true"></svg>
        <div class="left">${items}</div><div class="right">${pay.map(p=>mapPayment(p,r.references.length>1)).join('')||`<p class="muted">${t('没有对应操作','No linked payments')}</p>`}</div></div>
      <div class="caption2">${icon('cursor',16)}${t('选择明细或付款，追踪对应关系。','Select a line or payment to trace its links.')}</div>`;
  } else {
    renderList(m);
    return;
  }
  select(a.selected);
}
// Filters affect only what the operator sees. Recalculation and exports use the full review.
function renderList(container) {
  const a = active;
  const label = t('搜索发票号或交易哈希','Find invoice ID or transaction hash');
  container.innerHTML =
    '<div class="filterbar"><label>' + icon('search',17) +
    '<input type="search" autocomplete="off" spellcheck="false" id="find-line" aria-label="'+label+'" placeholder="'+label+'" maxlength="64"></label>' +
    '<select id="filter" aria-label="'+t('筛选明细','Filter lines')+'">' +
    '<option value="all">'+t('全部明细','All lines')+'</option>' +
    '<option value="issues">'+t('仅异常','Flagged')+'</option>' +
    '<option value="pending">'+t('仅待查','Follow-up')+'</option></select></div>' +
    '<div class="labels"><span>'+t('行号 / 发票','Line / Invoice')+'</span>' +
    '<span id="found" role="status"></span></div><div id="matches" class="lines"></div>';
  $('find-line').value = a.query;
  $('filter').value = a.filter;
  $('filter').onchange = $('find-line').oninput = () => {
    a.filter = $('filter').value;
    a.query = $('find-line').value;
    filterLines();
  };
  filterLines();
}

function filterLines() {
  const a=active, rows=a.result.rows, text=a.query.trim().toLowerCase();
  const results=[];
  rows.forEach((row,i)=>{
    const marked=a.marked.includes(row.row);
    if (a.filter==='issues' && !row.issues.length || a.filter==='pending' && !marked) return;
    if (text && !row.invoice.toLowerCase().includes(text) && !row.hash.includes(text)) return;
    results.push({row,marked,i});
  });
  $('found').textContent=t('显示 '+results.length+' / '+rows.length+' 行',results.length+' of '+rows.length+' lines');
  if (!results.length) {
    $('detail').hidden=true;
    $('review-path').replaceChildren();
    $('detail').replaceChildren();
    $('matches').innerHTML='<div class="no-lines">'+icon('search',26)+'<b>'+t('没有符合条件的明细','No matching lines')+'</b>' +
      btn('reset-filter',t('显示全部明细','Show all lines'),'text')+'</div>';
    return;
  }
  $('detail').hidden=false;
  $('matches').innerHTML=results.map(({row,marked,i})=>btn('select',
    '<span><small>'+row.row+(marked?' · '+t('待查','Follow-up'):'')+'</small>'+esc(row.invoice)+'</span>'+
    '<span><b>'+price(row.amount)+' '+esc(assetName(row.asset))+'</b><small class="'+(row.issues.length?'orange':'green')+'">'+status(row)+'</small></span>',
    'listline','data-i="'+i+'"')).join('');
  select(results.some(x=>x.i===a.selected) ? a.selected : results[0].i);
  const item=$('matches').querySelector('[aria-pressed="true"]');
  const list=$('matches');
  if (item) {
    const offset=item.getBoundingClientRect().top-list.getBoundingClientRect().top;
    if (offset<0 || offset+item.offsetHeight>list.clientHeight) list.scrollTop+=offset-list.clientHeight/3;
  }
}
function clearFilters() {
  active.filter=$('filter').value='all';
  active.query=$('find-line').value='';
  filterLines();
}

function draw(){
  const canvas=$('wires');if(!canvas||screen!=='review')return;
  const origin=canvas.getBoundingClientRect();
  const point=e=>{const b=e.getBoundingClientRect();return [b.x+b.width/2-origin.x,b.y+b.height/2-origin.y]};
  const selected=active.result.rows[active.selected];
  const base=[],focus=[];
  active.result.rows.forEach((r,i)=>{
    const el=document.querySelector(`.invline[data-i="${i}"] i`);
    const op=document.querySelector(`.op[data-op="${r.hash}:${r.resolved}"] i`);
    if(!el||!op)return;
    const [x,y]=point(el),[xx,yy]=point(op),mid=(x+xx)/2;
    const d=`M${x},${y} C${mid},${y} ${mid},${yy} ${xx},${yy}`;
    if(selected.hash===r.hash && selected.resolved===r.resolved) {
      focus.push(`<path class="on" d="${d}"/><path class="trace" pathLength="100" d="${d}"/>`);
    } else base.push(`<path d="${d}"/>`);
  });
  canvas.innerHTML=base.join('')+focus.join('');
}
function select(i){const a=active;a.selected=i;pathBar();const r=a.result,row=r.rows[i],p=r.payments.find(x=>x.id===row.id&&x.hash===row.hash), ref=a.refs.find(x=>x.hash===row.hash);
 document.querySelectorAll('[data-act="select"]').forEach(b=>{b.setAttribute('aria-pressed',String(+b.dataset.i===i));b.classList.toggle('peer',Boolean(p&&+b.dataset.i!==i&&p.rows.includes(r.rows[+b.dataset.i].row)))});
 document.querySelectorAll('.op').forEach(b=>b.classList.toggle('selected',b.dataset.op===`${row.hash}:${row.resolved}`));
 const diff=(field,label)=>`<div class="detailrow ${row.issues.includes(field)?'orange':''}"><span>${label}</span><b>${field==='amount'?price(row.amount):field==='asset'?esc(assetName(row.asset)):short(row[field])}${row.issues.includes(field)&&p?`<small>${t('付款','Paid')}: ${field==='amount'?price(p.amount):field==='asset'?esc(assetName(p.asset)):short(p[field])}</small>`:''}</b></div>`;
 const peers=r.rows.filter(x=>p&&p.rows.includes(x.row)&&x.row!==row.row); const keys=[['from',t('付款方','From')],['to',t('收款方','To')],['asset',t('资产','Asset')],['amount',t('金额','Amount')]];
 $('detail').innerHTML=`<div class="detailtop"><strong>${esc(row.invoice)}</strong><small>${t('第 '+row.row+' 行','Line '+row.row)}</small></div><b class="flag ${row.issues.length?'orange':'green'}">${icon(row.issues.length?'warn':'good',17)}${status(row)}</b>
 ${peers.length?`<div class="join">${t('同一付款还出现在','Also claimed by')} ${peers.slice(0,3).map(x=>btn('peer',`${esc(x.invoice)} · ${t('行','Line ')} ${x.row}`,'text',`data-i="${r.rows.indexOf(x)}"`)).join(' ')}${peers.length>3?'…':''}</div>`:''}
 ${keys.map(([k,label])=>diff(k,label)).join('')}
 <div class="evidref"><small>${t('交易','Transaction')} · ${p?`#${p.op}`:t('无匹配','No match')}</small><div><a class="text" href="${horizon+row.hash}" target="_blank" rel="noopener noreferrer">${short(row.hash)}${icon('extra',15)}</a></div><small>Ledger ${ref.ledger}</small></div>
 ${row.issues.length && !a.pending && !a.closed && row.invoice.toUpperCase()!=='REFERENCE' ?
   btn('ask-row',icon('file',15)+t('就此票请求更正','Question this invoice'),'text row-question'):''}
 ${followActions(a,row)}
 <div class="details-actions">${btn('details',t('查看完整字段','Compare full fields')+icon('more',15),'text')}${btn('fix',t('修改此行','Edit line'),'text')}</div>
 ${a.marked.length?btn('preview',t('查看试算','See preview')+icon('right',15),'text to-preview'):''}`;draw();
}
