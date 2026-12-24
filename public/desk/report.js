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
function record(input){const result=compareClaims(input.refs,input.csv,input.pin,Boolean(input.pin));
 const start=result.rows.findIndex(r=>r.issues.length);active={...input,result,time:new Date(),selected:start<0?0:start,view:result.rows.length<=8&&result.payments.length<=10?'map':'list'}; recent.unshift(active);recent.length=Math.min(recent.length,10);show('review');
}
function example(both){record({refs:[demo.snapshots[0]],csv:both?demo.samples[0]+'\n'+demo.samples[1].split('\n').slice(1).join('\n'):demo.samples[0],pin:demo.pin,demo:true,synthetic:true,both,online:false})}
function report(){const a=active,r=a.result; const [title,sub]=outcome(a);const warn=r.needsReview;const g=r.coverage?.totals;
 const stats=g?.length===1?`<div class="totals"><div><small>${t('发票申报','Claimed')}</small><strong>${price(g[0].claimed)} <span>${esc(assetName(g[0].asset))}</span></strong></div><div><small>${t('付给指定收款方','Paid to recipient')}</small><strong>${price(g[0].paid)} <span>${esc(assetName(g[0].asset))}</span></strong></div></div>`:'';
 $('root').innerHTML=`<div class="crumb">${btn('home',icon('back',16)+t('工作台','Workspace'),'subtle')}<em>/</em><b>${esc(nameOf(a))}</b><small>${source(a)}</small></div>
 <div class="outcome ${warn?'caution':''}"><div><h1 tabindex="-1">${icon(warn?'warn':'good',29)}${title}</h1><p>${sub}</p></div>${stats}</div>
 <div class="tools">${a.demo?btn('toggle',icon(a.both?'minus':'plus')+ (a.both?t('只看第一张','First invoice only'):t('加入第二张发票','Add second invoice')),a.both?'secondary':'primary') :btn('add',icon('plus')+t('追加发票','Add invoice'),'secondary')}
 ${btn('edit',icon('paste',16)+(a.demo?t('修改样例','Edit example'):t('编辑明细','Edit rows')),'secondary')}
 ${btn('note',icon('file')+t('生成复核说明','Review note'),a.both||!a.demo?'primary':'secondary')}${btn('save',icon('down',17)+t('导出明细','Export CSV'),'subtle')}</div>
 <section class="panel"><div class="toolhead"><h2>${t('付款去向','Payment links')}</h2><div class="seg">${r.rows.length<=8&&r.payments.length<=10?btn('map',icon('map')+t('对应图','Map'),'switch',`aria-pressed="${a.view==='map'}"`):''}${btn('list',icon('lines')+t('明细','List'),'switch',`aria-pressed="${a.view==='list'}"`)}</div></div>
 <div class="inspection"><div class="mainview" id="mainview"></div><aside id="detail" aria-live="polite"></aside></div></section>
 <div class="scope">${icon('info',16)}<div>${a.demo?t('合成发票 · 收款方取自样例，付款为历史测试网记录，未实时查询。','Synthetic invoices · Sample recipient. Archived Testnet payments, not a live query.'):a.online?(localApp?t('已比对 Horizon 操作与测试网交易信封。','Horizon operations checked against the Testnet envelope.'):t('仅查询 Horizon 公开字段，未验证交易信封。','Horizon fields only. No envelope verification.')):t('仅对照历史付款存档，未实时查询。','Compared with archived payments. Not a live lookup.')} ${r.coverage?t('覆盖范围：所列交易内的指定收款方。','Coverage: selected recipient in these transactions only.'):t('未指定独立收款方。','No independent recipient provided.')} ${t('不表示服务已交付，也不是付款授权。','Not proof of service or authorization.')}
 ${g?.length>1?`<strong class="block">${t('申报 / 指定收款方实收','Claimed / paid to recipient')}: ${g.map(v=>`${esc(v.asset)} ${price(v.claimed)} / ${price(v.paid)}`).join(' · ')}</strong>`:''}
 ${r.coverage?.uncovered.length?`<strong class="orange block">${t('未覆盖指定收款方的付款：','Missing claims: ')}${r.coverage.uncovered.map(p=>`${short(p.hash)} #${p.op} · ${p.amount} ${esc(assetName(p.asset))}`).join(' / ')}</strong>`:''}</div></div>
 <div class="finish">${btn('home',icon('plus')+(a.demo?t('核对自己的发票','Use my invoices'):t('新建核对','New review')),'text')}${btn('json',t('下载核对记录 JSON','Download JSON')+icon('down',15),'subtle')}</div>`;
 evidence();
}
function evidence(){const a=active,r=a.result;const pay=r.payments.filter(p=>p.rows.length||r.expectedRecipient&&p.to===r.expectedRecipient);const m=$('mainview');
 if(a.view==='map'){
 let last='';const items=r.rows.map((row,i)=>{const heading=row.invoice!==last;last=row.invoice;
 return `${heading?`<b class="invname">${icon('file',15)}${esc(last)}</b>`:''}${btn('select',`<span>${t('行','Line ')} ${row.row}</span><b>${price(row.amount)} <small>${esc(assetName(row.asset))}</small></b><i></i>`,'invline',`data-i="${i}"`)}`}).join('');
 m.innerHTML=`<div class="labels"><span>${t('发票明细','Invoice lines')}</span><span>${t('链上付款操作','Payment operations')}</span></div><div class="flow" id="flow"><svg id="wires" aria-hidden="true"></svg><div class="left">${items}</div><div class="right">${pay.map(p=>`<div class="op ${p.rows.length>1?'shared':''}" data-op="${p.hash}:${p.op}"><i></i><div>${r.references.length>1?`<small>${short(p.hash)}</small>`:''}<b>#${p.op} <span>${price(p.amount)} <small>${esc(assetName(p.asset))}</small></span></b><small>${p.rows.length>1?t(`被引用 ${p.rows.length} 次`,`${p.rows.length} claims`):p.rows.length?t('引用 1 次','1 claim'):t('未引用','Unclaimed')}</small></div></div>`).join('')||`<p class="muted">${t('没有对应操作','No linked payments')}</p>`}</div></div>
 <div class="caption2">${icon('eye',16)}${t('点选明细，追踪相同付款。','Select a line to trace its payment.')}</div>`;
 }else{
 m.innerHTML=`<div class="labels"><span>${t('行号 / 发票','Line / Invoice')}</span><span>${t('金额与结论','Amount & result')}</span></div><div class="lines">${r.rows.map((row,i)=>btn('select',`<span><small>${row.row}</small> ${esc(row.invoice)}</span><span><b>${price(row.amount)} ${esc(assetName(row.asset))}</b><small class="${row.issues.length?'orange':'green'}">${status(row)}</small></span>`,'listline',`data-i="${i}"`)).join('')}</div>`;
 }
 select(a.selected);if(a.view==='map')requestAnimationFrame(draw);
}
function draw(){const canvas=$('wires');if(!canvas||screen!=='review')return;
 const origin=canvas.getBoundingClientRect();const pxy=e=>{const b=e.getBoundingClientRect();return [b.x+b.width/2-origin.x,b.y+b.height/2-origin.y]};
 const selected=active.result.rows[active.selected];
 canvas.innerHTML=active.result.rows.map((r,i)=>{const el=document.querySelector(`.invline[data-i="${i}"] i`),op=document.querySelector(`.op[data-op="${r.hash}:${r.resolved}"] i`);if(!el||!op)return '';
 const [x,y]=pxy(el),[xx,yy]=pxy(op);const mid=(x+xx)/2;const on=selected.hash===r.hash && selected.resolved===r.resolved;return `<path class="${on?'on':''}" d="M${x},${y} C${mid},${y} ${mid},${yy} ${xx},${yy}"/>`}).sort((x,y)=>+x.includes('class="on"')- +y.includes('class="on"')).join('');
}
function select(i){const a=active;a.selected=i;const r=a.result,row=r.rows[i],p=r.payments.find(x=>x.id===row.id&&x.hash===row.hash), ref=a.refs.find(x=>x.hash===row.hash);
 document.querySelectorAll('[data-act="select"]').forEach(b=>{b.setAttribute('aria-pressed',String(+b.dataset.i===i));b.classList.toggle('peer',Boolean(p&&+b.dataset.i!==i&&p.rows.includes(r.rows[+b.dataset.i].row)))});
 document.querySelectorAll('.op').forEach(b=>b.classList.toggle('selected',b.dataset.op===`${row.hash}:${row.resolved}`));
 const diff=(field,label)=>`<div class="detailrow ${row.issues.includes(field)?'orange':''}"><span>${label}</span><b>${field==='amount'?price(row.amount):field==='asset'?esc(assetName(row.asset)):short(row[field])}${row.issues.includes(field)&&p?`<small>${t('付款','Paid')}: ${field==='amount'?price(p.amount):field==='asset'?esc(assetName(p.asset)):short(p[field])}</small>`:''}</b></div>`;
 const peers=r.rows.filter(x=>p&&p.rows.includes(x.row)&&x.row!==row.row); const keys=[['from',t('付款方','From')],['to',t('收款方','To')],['asset',t('资产','Asset')],['amount',t('金额','Amount')]];
 $('detail').innerHTML=`<div class="detailtop"><strong>${esc(row.invoice)}</strong><small>${t('第 '+row.row+' 行','Line '+row.row)}</small></div><b class="flag ${row.issues.length?'orange':'green'}">${icon(row.issues.length?'warn':'good',17)}${status(row)}</b>
 ${peers.length?`<div class="join">${t('同一付款还出现在','Also claimed by')} ${peers.slice(0,3).map(x=>btn('peer',`${esc(x.invoice)} · ${t('行','Line ')} ${x.row}`,'text',`data-i="${r.rows.indexOf(x)}"`)).join(' ')}${peers.length>3?'…':''}</div>`:''}
 ${keys.map(([k,label])=>diff(k,label)).join('')}
 <div class="evidref"><small>${t('交易','Transaction')} · ${p?`#${p.op}`:t('无匹配','No match')}</small><div><a class="text" href="${horizon+row.hash}" target="_blank" rel="noopener noreferrer">${short(row.hash)}${icon('extra',15)}</a></div><small>Ledger ${ref.ledger}</small></div>
 <div class="details-actions">${btn('details',t('查看完整字段','Compare full fields')+icon('more',15),'text')}${btn('fix',t('修改此行','Edit line'),'text')}</div>`;draw();
}
