const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const short=s=>s?`${s.slice(0,7)}…${s.slice(-5)}`:'–';
const price=s=>{const [a,b='']=s.split('.');return `${a}.${b.padEnd(2,'0')}`};
const assetName=s=>s==='XLM'?'XLM':s.split(':')[0]+' · '+short(s.split(':')[1]);
const horizon='https://horizon-testnet.stellar.org/transactions/';
const localApp = document.body.hasAttribute('data-workspace');
const lang = new URLSearchParams(location.search).get('lang');
let cn = lang === 'zh' || (lang !== 'en' && /^zh/i.test(navigator.language)), screen='home', recent=[], active=null, draft=null, busy=0, ticket=0, refresh=0;
const t=(zh,en)=>cn?zh:en;
const icons={
 file:'M14 3H5v18h14V8Zm0 0v5h5M9 12h6M9 16h4', files:'M6 17H3V3h12v2m-6 3h8l4 4v9H9Zm8 0v4h4M12 16h5',
 up:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',down:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
 paste:'M9 5H5v16h14V5h-4M9 3h6v4H9ZM9 12h6m-6 4h4', clock:'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l3 2',
 lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
 right:'M4 12h16m-6-6 6 6-6 6', back:'M20 12H4m6-6-6 6 6 6',more:'m9 6 6 6-6 6',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.7 2.5q-1.7 1-1.7 2.5m0 3h.01',
 dot:'M12 2 21 7v10l-9 5-9-5V7Zm9 5-9 5-9-5m9 5v10',close:'M6 6l12 12M6 18 18 6',
 extra:'M6 18 18 6M7 6h11v11',plus:'M4 12h16M12 4v16',minus:'M5 12h14',
 check:'m5 12 5 5 9-10', good:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-15 0 3 3 6-6',
 warn:'M12 3 1.8 21h20.4ZM12 9v5m0 3h.01',info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9h.01',
 lines:'M8 6h13M8 12h13M8 18h13M3 6h.3M3 12h.3M3 18h.3',
 link:'M9 7h4a5 5 0 1 1 0 10h-1M8 17H6a5 5 0 1 1 0-10M6 12h7',
 map:'M3 4h4v4H3ZM3 16h4v4H3Zm14-6h4v4h-4ZM7 6c6 0 3 6 10 6M7 18c6 0 3-6 10-6',
 copy:'M8 8h12v13H8ZM4 16V3h11', bin:'M4 6h16m-14 0 1 15h10l1-15m-9 0V3h6v3M10 10v7m4-7v7',
 eye:'M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 layers:'m2 8 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
};
const icon=(name,size=18)=>`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const btn=(act,label,cls='plain',props='')=>`<button type="button" data-act="${act}" class="${cls}" ${props}>${label}</button>`;
function download(name,content,type='text/plain'){
 const url=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'})); const a=document.createElement('a'); a.href=url;a.download='orbitpact-'+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);
}

function focusTitle(){const title=document.querySelector('h1');title?.focus({preventScroll:true});window.scrollTo(0,0)}
function shell(){
 document.documentElement.lang=cn?'zh-CN':'en';document.title='OrbitPact · '+t('核账工作台','Invoice review');
 $('nav').setAttribute('aria-label',t('主导航','Navigation'));
 $('nav').innerHTML=btn('home',t('工作台','Workspace'),'tab',screen!=='history'?'aria-current="page"':'')+btn('history',t('本次记录','Session')+(recent.length?`<span class="count">${recent.length}</span>`:''),'tab',screen==='history'?'aria-current="page"':'')+btn('tools',t('更多工具','Tools'),'tab');
 $('utils').innerHTML=`<span class="net">${icon('dot',16)}Stellar Testnet</span>`+btn('guide',icon('help',19)+`<span>${t('使用指南','Guide')}</span>`,'plain',`aria-label="${t('使用指南','Guide')}"`)+btn('lang',cn?'EN':'中文','lang');
 $('foot').innerHTML=`<span>${icon('lock',15)}${t('只读核对，不发起付款。关闭或刷新页面后不保留账单。','Read only. No funds move. Invoices clear on reload or close.')}</span><span>${localApp?t('本地工作区','Local workspace'):t('浏览器版','Browser edition')}<i></i> Stellar Testnet</span>`;
}
function show(page,focus=true){refresh++;screen=page; shell();if(page==='home')home();if(page==='history')historyPage();if(page==='review')report();if(focus)focusTitle()}
function home(){
 const [a,b]=demo.samples.map(s=>parseClaims(s));const peek=[a,b].map(x=>`<div class="sheetrow"><div class="sheeticon">${icon('file',22)}</div><div><b>${x[0].invoice}</b><small>${x.length} ${t('条费用明细','line items')}</small></div><strong>${price(formatXlm(x.reduce((n,y)=>n+parseXlm(y.amount),0n)))} <small>XLM</small></strong></div>`).join('');
 $('root').innerHTML=`<section id="drop" class="intro"><div class="intent">
 <h1 tabindex="-1">${t('核对发票与付款','Check invoices against <br>Stellar payments')}</h1>
 <p>${t('逐行比对 Stellar 付款，找出金额不符、收款方错误和多张发票共用同一笔付款的情况。','Match invoice lines to payment records. Spot amount errors, wrong recipients and reused payments.')}</p>
 <div class="actions">${btn('file',icon('up',19)+t('导入发票 CSV','Import invoices'),'primary')}${btn('paste',icon('paste',18)+t('粘贴表格','Paste rows'),'secondary')}</div>
 <div class="micro">${t('支持多文件拖放','Drop CSVs here')}<i></i>${btn('manual',t('手动录入','Enter a line'),'text')}<i></i>${btn('format',t('格式与模板','Template')+icon('more',14),'text')}</div>
 </div><div class="art">${$('art').innerHTML}</div></section>
 ${recent.length?`<div class="resume-strip">${btn('resume',icon('clock')+t('继续核对','Resume')+`<b>${esc(nameOf(recent[0]))}</b>`+icon('right',16),'text')}</div>`:''}
 <section class="learn"><div class="lesson"><span class="tag">${t('合成样例','Synthetic example')}</span>
 <h2>${t('两张发票，付了几次？','Two invoices. How many payments?')}</h2>
 <p>${t('没有现成的账单？先核对第一张，再加入第二张，看看结论有什么变化。','No invoice handy? Review the first one, then add the second and see what changes.')}</p>
 ${btn('sample',t('试核第一张','Review the first')+icon('right'),'ink')}</div>
 <div class="specimens">${peek}<div class="caption">${icon('layers',16)}${t('测试网付款存档','Testnet payment archive')}<span>${demo.date.slice(0,10)}</span></div></div></section>
 <div class="below"><a class="subtle" target="_blank" rel="noopener noreferrer" href="receipt-lab.html">${icon('files',17)}${t('付款前练习：总额相同，账单就对吗？','Before payment: can the right total hide a mistake?')}${icon('extra',15)}</a>${btn('tools',icon('layers',16)+t('签名账单与更多工具','Signed bills & more tools')+icon('more',16),'subtle')}</div>`;
}
function historyPage(){
 $('root').innerHTML=`<section class="simple"><div class="split"><h1 tabindex="-1">${t('本次记录','This session')}</h1>${btn('home',icon('plus')+t('新建核对','New review'),'primary')}</div><p>${t('只在当前页面临时保留最近 10 次核对。记录不会自动互查；打开一条记录，选择「追加发票」即可合并核对。','Up to 10 reviews, held in this tab only. Reviews are independent. Open an imported review and choose Add invoice to compare more rows.')}</p>
 ${recent.length?`<div class="recentlist">${recent.map((a,i)=>btn('open',icon('files',21)+`<div><b>${esc(nameOf(a))}</b><small>${source(a)} · ${a.time.toLocaleTimeString(cn?'zh-CN':'en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</small></div><span class="${a.result.needsReview?'orange':'green'}">${a.result.needsReview?t('有待复核','Review needed'):t('字段相符','Fields match')}</span>${icon('more')}`,'historyrow',`data-i="${i}"`)).join('')}</div>${btn('clear',icon('bin')+t('清空本次记录','Clear session'),'subtle')}`:`<div class="empty">${icon('clock',34)}<h2>${t('还没有核对记录','No reviews yet')}</h2>${btn('sample',t('用样例试一次','Try an example')+icon('right'),'text')}</div>`}</section>`;
}
