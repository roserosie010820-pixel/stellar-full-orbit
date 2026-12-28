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
const inspectorUrl = () => (localApp ? '/inspector' : 'inspector.html') + '?lang=' + t('zh','en');
const exerciseUrl = () => 'receipt-lab.html?lang=' + t('zh','en');
const icons={
 print:'M6 8V3h12v5M6 17H3V9h18v8h-3m-12-4h12v8H6Zm11-2h1',
 search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2.4 5.6L22 22',
 workspace:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 play:'M9 7.6 16 12l-7 4.4ZM22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c6 6 6 14 0 20M12 2c-6 6-6 14 0 20',
 secure:'m12 2 8 3v7q0 6-8 10-8-4-8-10V5Zm-4 10 3 3 5-6',
 cursor:'M4 3 20 10 13 13 10 20ZM13 13l7 7',
 folder:'M3 18V4h7l2 3h8v3m-17 9h16l3-9H6Z',
 flag:'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
 undo:'M8 4 3 9l5 5M3 9h12a6 6 0 0 1 0 12h-2',
 save:'M3 3h14l4 4v14H3ZM8 3v6h8V3m-8 18v-7h8v7',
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
function shell() {
  document.documentElement.lang=cn?'zh-CN':'en';
  document.title='OrbitPact · '+t('核账工作台','Invoice review');
  $('nav').setAttribute('aria-label',t('主导航','Navigation'));
  $('nav').innerHTML=btn('home',icon('workspace',16)+t('工作台','Workspace'),'tab',screen!=='history'?'aria-current="page"':'')+
    btn('history',icon('folder',17)+t('复核中心','Cases')+(recent.length?`<span class="count">${recent.length}</span>`:''),'tab',screen==='history'?'aria-current="page"':'')+
    btn('tools',icon('layers',17)+t('更多工具','Tools'),'tab');
  $('utils').innerHTML=`<span class="net"><i></i>Stellar Testnet</span>`+
    btn('guide',icon('help',18)+`<span>${t('指南','Guide')}</span>`,'plain',`aria-label="${t('使用指南','Guide')}"`)+
    btn('lang',icon('globe',16)+(cn?'EN':'中文'),'lang');
  $('foot').innerHTML=`<span>${icon('secure',16)}${t('只读核对，不发起付款。刷新前请保存复核单。','Read only. No funds move. Save your case before reloading.')}</span>
    <span>${localApp?t('本地工作区','Local workspace'):t('浏览器版','Browser edition')}<i></i> Stellar Testnet</span>`;
}
function show(page,focus=true) {
  clearTimeout(noticeTimer);
  $('notice').textContent='';
  refresh++;screen=page;shell();
  if(page==='home')home();
  if(page==='history')historyPage();
  if(page==='review')report();
  if(page==='story')storyView();
  if(focus)focusTitle();
}

const artwork = name => `<svg aria-hidden="true" class="sculpt ${name}" viewBox="0 0 64 64"><use href="#art-${name}"/></svg>`;
function shortcut(key, art, title, sub, href='') {
  const inner=`${artwork(art)}<span><b>${title}</b><small>${sub}</small></span>${icon(href?'extra':'more',18)}`;
  return href?`<a href="${href}" target="_blank" rel="noopener noreferrer" class="shortcut">${inner}</a>`:btn(key,inner,'shortcut');
}
function exercise() {
  const peek=demo.samples.map(s=>{
    const lines=parseClaims(s);
    const total=formatXlm(lines.reduce((n,y)=>n+parseXlm(y.amount),0n));
    return `<div class="sheetrow"><span>${icon('file',21)}</span><b>${esc(lines[0].invoice)}</b><strong>${price(total)} <small>XLM</small></strong></div>`;
  }).join('');
  return `<section class="learn">
    <div class="lesson"><div class="tag">${icon('play',17)}${t('新手引导','Guided example')}<i></i>${t('合成数据','Synthetic data')}</div>
      <h2>${t('两张发票，付了几次？','Two invoices. How many payments?')}</h2>
      <p>${t('先核对一张，再加入第二张，看看哪些付款被重复引用。','Start with one invoice, then add the second to find shared payments.')}</p>
      ${btn('sample',t('用样例试试','Try the example')+icon('right',17),'ink')}
      ${btn('fast-review',t('直接对比两张','Compare both now'),'text skip-example')}
    </div>
    <div class="specimens" aria-hidden="true"><div class="sheets">${peek}</div>
      <svg class="paths" viewBox="0 0 132 80" preserveAspectRatio="none" fill="none"><path d="M1 4C83 4 47 40 131 40M1 76C83 76 47 40 131 40" stroke="url(#wireColor)" stroke-width="1.5"/><g fill="#dacfff"><circle cx="3" cy="4" r="3"/><circle cx="3" cy="76" r="3"/></g></svg>
      <div class="coin"><svg viewBox="0 0 44 44"><use href="#stellar"/></svg></div>
    </div>
  </section>`;
}
function home() {
  $('root').innerHTML=`<section id="drop" class="intro">
    <div class="universe" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="intent"><h1 tabindex="-1">${t('核对发票与付款','Review invoices')}</h1>
      <p>${t('逐项比对 AI 工具发票与 Stellar 付款。总额对得上，也可能有两张票在报同一笔钱。','Match AI tool invoices to Stellar payments. Even when totals agree, two invoices can claim the same payment.')}</p>
      <div class="actions">${btn('file',icon('up',19)+t('导入发票 CSV','Import invoices'),'primary')}${btn('challenge',icon('play',18)+t('试试等额错账','Try a sample'),'secondary')}</div>
      <div class="micro">${btn('paste',icon('paste',16)+t('粘贴表格','Paste rows'),'text')}<i></i>${btn('format',t('格式与模板','Format & template')+icon('more',14),'text')}<span class="drag-hint">${t('也可拖入 CSV 或 JSON','Or drop CSV or JSON')}</span></div>
      <div class="try-paths">${btn('trail',icon('secure',17)+t('追踪签名账单','Trace a signed bill')+icon('right',15),'trail-link')}</div>
    </div></section>
    ${resumePanel()}
    <section class="shortcuts" aria-label="${t('快捷操作','Quick actions')}">
      ${shortcut('manual','write',t('手动录入','Enter a line'),t('没有表格？直接填写发票','Start without a spreadsheet'))}
      ${shortcut('restore','case',t('打开复核单','Open a case'),t('从本地文件继续核对','Resume a saved review'))}
      ${shortcut('','search',t('查询交易','Inspect a payment'),t('用交易哈希查看付款明细','Look up a transaction hash'),inspectorUrl()+'#custom')}
    </section>
    <section class="workflow-links">
      ${btn('signed-files',icon('secure',19)+t('核对签名账单','Check signed usage'),'text')}
      ${btn('cap-test',icon('layers',19)+t('试算调用预算','Test a spend limit'),'text')}
      ${btn('respond',icon('files',19)+t('回复更正请求','Reply to a request'),'text')}
    </section>
    ${exercise()}
    <div class="below"><a class="subtle" target="_blank" rel="noopener noreferrer" href="${exerciseUrl()}">${icon('files',17)}${t('付款前练习：总额相同，账单就对吗？','Before payment: can the right total hide a mistake?')}${icon('extra',15)}</a>${btn('tools',icon('layers',16)+t('签名账单与更多工具','Signed bills & more tools')+icon('more',16),'subtle')}</div>`;
}
