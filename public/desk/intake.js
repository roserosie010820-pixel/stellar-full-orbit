function modal(title,content,cls=''){
 refresh++;const dlg=$('dialog');dlg.className=cls;
 dlg.innerHTML=`<div class="dlghead"><h2 id="dlgtitle">${title}</h2>${btn('close',icon('close',22),'square',`aria-label="${t('关闭','Close')}"`)}</div><div class="dlgbody">${content}</div>`;
 if(!dlg.open)dlg.showModal();else dlg.querySelector('button')?.focus();dlg.scrollTop=0;
}
function dismiss() {
  cancelLookup();
  stopHistoryRead();
  refresh++;
  draft = null;
  editingInput=false;
  syncLeaveGuard();
  $('choose').value = '';
  $('case-file').value = '';
  $('print-sheet')?.remove();
  $('dialog').close();
  $('dialog').replaceChildren();
}
function explainFormat(){modal(t('准备发票明细','Prepare invoice rows'),`<p>${t('从开票方提供的记录中导出以下列。可用中文或英文表头，顺序不限。操作号可留空；若付款无法唯一匹配，请补充序号。','Use the issuer’s records. Columns can be reordered. Leave operation blank only if the fields uniquely identify the payment.')}</p>
 <div class="fieldlist">${fields.map((f,i)=>`<div><b>${f}</b><span>${t(names[i][2],['Invoice ID','Testnet transaction hash','Operation, starting at 1','Payer G address','Payee G address','XLM or CODE:issuer','Positive decimal'][i])}</span></div>`).join('')}</div>
 <p>${t('仅支持 Stellar 测试网普通 G 地址的经典付款。资产写 XLM 或代码:发行方地址。UTF-8 纯文本，英文逗号或制表符，每行一条，最多 200 行、128 KiB。多文件请包含相同类型的字段。','Classic Testnet payments between ordinary G accounts. UTF-8 CSV or tab-separated text. One record per line, up to 200 rows and 128 KiB total.')}</p>
 <div class="actions">${btn('template',icon('down')+t('下载空白模板','Blank CSV'),'primary')}${btn('starter',icon('files')+t('下载合成示例','Sample CSV'),'secondary')}</div>`)}
function guide(){modal(t('从哪里开始？','Where to start'),`<div class="guideblock"><h3>${t('有发票明细','I have invoice data')}</h3><p>${t('导入一张或多张发票，从表格粘贴，或手动填写一行。核对的是交易中的每项付款，而不只是交易总额。','Import one or more invoices, paste cells with headers, or enter a line by hand. Review individual payment operations, not just the total.')}</p>${btn('format',t('查看格式与模板','Format & template')+icon('more',16),'text')}</div>
 <div class="guideblock"><h3>${t('想先体验，不用准备材料','I want to try it first')}</h3><p>${t('用合成样例查看同一笔付款被两张发票引用的情况。点击行可追踪来源，再生成一份供复核的说明。','See two invoices claim the same payment. Select a line and generate a review note.')}</p>${btn('sample',t('开始体验','Try the example')+icon('right'),'text')}</div>
 <div class="guideblock"><h3>${t('稍后继续核对','Continue later')}</h3><p>${t('点选异常行，标记待查。试算不改变原结论。刷新前保存复核单，之后在工作台打开并重新核对。普通结果 JSON 仅供查阅。','Select a flagged line and set it aside. The preview leaves the findings intact. Save a case before reloading, then reopen it here to recheck. A result JSON is only a report.')}</p>${btn('restore',icon('folder',16)+t('打开复核单','Open a case'),'text')}</div>
 <div class="guideblock"><h3>${t('想了解付款前的核对','I want to check work before paying')}</h3><p>${t('另一个独立练习展示签名有效、总额相同也可能计费错误。练习导出的费用表不含独立付款凭证，不能直接作为本页发票。','A separate exercise explores a signed bill with the right total but wrong charges. Its usage exports are not independent payment invoices.')}</p><a class="text" href="${exerciseUrl()}" target="_blank" rel="noopener noreferrer">${t('打开付款前练习','Open receipt exercise')}${icon('extra',15)}</a></div>`)}

function tools() {
  const repo = 'https://github.com/roserosie010820-pixel/stellar-full-orbit';
  const link = (href, name, description) => `<a class="tool-link" href="${href}" target="_blank" rel="noopener noreferrer">
    <div><b>${name}</b><small>${description}</small></div>${icon('extra', 16)}</a>`;
  const lab = link(exerciseUrl(), t('付款前 · 检查签名账单', 'Before payment · Check a signed bill'),
    t('练习：总额没变，为什么要暂缓付款？', 'Exercise: hold a bill even when its total is right.'));
  const inspector = link(inspectorUrl(), t('单笔交易检查器', 'Payment Inspector'),
    t('按交易哈希查询或对比不同结算案例。', 'Inspect one hash or compare different settlements.'));
  const local = localApp ? [
    ['receipt', t('签名账单', 'Signed bills'), t('检查用量、暂缓付款、请求更正并导出凭证。', 'Review usage, hold a bill and request a correction.')],
    ['invoice', t('供应商发票', 'Supplier invoices'), t('用签名凭证复核供应商明细。', 'Reconcile a bill with a signed proof.')],
    ['batch', t('批量与历史复核', 'Batch & register'), t('区分重复引用与重复执行的工作。', 'Separate reused operations from repeated work.')],
    ['paid-audit', t('MPP 审计回放', 'MPP audit replay'), t('复验既有付费结果，不发起新付款。', 'Check the archived paid result without paying again.')],
    ['review', t('采购报价', 'Supplier quotes'), t('比较报价并生成买方工作记录。', 'Compare quotes and capture the buyer’s work record.')],
  ].map(([route, name, body]) => link('/workspace#' + route, name, body)).join('')
    : link(repo + '#how-to-run', t('运行完整本地工作区', 'Run the local workspace'),
      t('批量复核、签名更正、历史登记、MPP 审计回放。需要 Node.js。',
        'Batch, signed correction, register and MPP replay. Requires Node.js.'));
  modal(t('更多工具', 'More tools'), `<div class="tool-links extra-links">
    ${btn('trail',icon('play')+t('重放签名与历史付款','Replay signed trail'),'text')}
    ${btn('signed-files',icon('folder')+t('核对自己的签名文件','Verify signed usage files'),'text')}
    ${btn('plan',icon('link')+t('核验签名交易与发票','Check signed plan & invoice'),'text')}
    ${btn('audit-proof',icon('secure')+t('独立 MPP 审计','Separate MPP audit'),'text')}
    ${btn('respond',icon('files')+t('回复更正请求','Reply to a request'),'text')}${lab}${inspector}${local}</div>`);
}

const normalize = text => normalizeInvoice(text, cn);

function startDraft(base = null) {
  draft = { editing:!!base?.result, budget:base?.budget??'', lookupRequired:!!(base?.lookupRequired||base?.online), wasMarked:!!base?.marked?.length, text: base?.csv ?? '', pin: base?.pin ?? '', synthetic: !!base?.synthetic };
}

function savedHint(unchanged) {
  const saved=draft.saved;
  if(draft.paired)return t('两份原单均保留。本次只合并明细，不沿用预算、回复或完成状态。请重新确认收款方。','Both cases kept. New review combines lines only, without budgets, replies or completion status. Confirm the recipient again.');
  if (!saved && !draft.wasMarked) return '';
  if (!unchanged) return t('新核对不沿用旧行号标记，原始复核单不变。','New reviews start without prior flags. The original case is unchanged.');
  const n=saved.followUp.length;
  if(saved.history?.length)return t(`含 ${saved.history.length} 份人工更正请求。下表为原始输入，核对后重放全部版本。修改即另建核对。`,
    `${saved.history.length} local requests. Original input shown. Recheck to replay revisions. Editing starts a separate review.`);
  return t(`复核单含 ${n} 行待查。请确认明细与收款方，重新核对后恢复仍有异常的标记。校验值不证明来源。`,
    `Saved case · ${n} lines set aside. Verify the inputs and recipient. Only still-flagged lines carry over after review. The checksum does not authenticate the author.`);
}

// Keep the canonical table editable; the compact preview never fills a field
// from the transaction. The original input remains available via Edit text.
function toggleGrid(show) {
  const grid=$('grid'), text=$('csv'), toggle=$('grid-toggle');
  if (show) {
    try {
      const rows=parseClaims(normalize(text.value));
      const heading=`<div><span>${t('发票号','Invoice')}</span><span>${t('交易 / 操作','Tx / Op')}</span><span>${t('金额','Amount')}</span></div>`;
      const body=rows.map((row,i)=>btn('edit-draft',
        `<span>${esc(row.invoice)}</span><span>${short(row.hash)} / ${row.op?'#'+row.op:'–'}</span><b>${price(row.amount)} ${esc(assetName(row.asset))}</b>${icon('more',15)}`,
        'gridrow', `data-i="${i}"`)).join('');
      grid.innerHTML=heading+body;
    } catch { text.focus();return; }
  }
  text.hidden=show;grid.hidden=!show;
  $('rows-label').textContent=show?t('选择明细修改','Select a line to edit'):t('含表头的明细','Rows with headers');
  toggle.innerHTML=show?icon('paste',15)+t('编辑原文','Edit text'):icon('lines',15)+t('表格预览','Preview');
  toggle.setAttribute('aria-pressed',String(show));
  if(!show)text.focus();
}

function draftForm() {
  cancelLookup();
  modal(draft.saved?t('重新核对复核单','Recheck saved case'):t('导入发票明细', 'Review invoice lines'), `
    <p>${draft.synthetic ? t('含合成样例，仅供练习。', 'Includes synthetic example data. ') : ''}${t('在本机处理。请勿粘贴私钥、助记词或敏感信息。', 'Processed locally. Never enter secrets or sensitive data.')}</p>
    ${draft.editing?`<p class="lookup">${t('将另建一份核对，旧单保留。更正记录、标记与办结状态不会复制。','This starts a separate review. The prior case stays intact. Its revisions, flags and completion do not transfer.')}</p>`:''}
    <div id="saved-hint" role="status"></div>
    <div class="split"><span id="rows-label"></span>
      <div class="pairbtn">${btn('grid','','text','id="grid-toggle"')}${btn('morefile', icon('files',15)+t('追加文件','Add CSV'),'text')}
        ${btn('line',icon('plus',15)+t('添加一行','Add line'),'text')}
        ${btn('template',icon('down',15)+t('模板','Template'),'text')}</div></div>
    <div id="grid" hidden></div>
    <textarea aria-labelledby="rows-label" spellcheck="false" autocomplete="off" autocapitalize="off" id="csv" wrap="off" placeholder="${cleanHeader}">${esc(draft.text)}</textarea>
    <div id="readout" aria-live="polite"></div>
    ${btn('map-cols',icon('map',15)+t('匹配列名','Map columns'),'text','hidden id="map-cols"')}
    <div class="pinlbl"><label for="pin">${t('指定收款方（可选）','Expected recipient (optional)')}</label>
      <small>${t('填写后还会检查所列交易中有无漏报给该方的付款。','Also check for unclaimed payments to this account in these transactions.')}</small></div>
    <input id="pin" type="text" value="${esc(draft.pin)}" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="${t('来自采购记录的 G 地址','Public G address from purchase records')}">
    <div class="lookup"><div id="modehint"></div>
      <label class="consent" id="onlineopt" hidden><input type="checkbox" id="fetch">${t('同意发送列出的哈希给 Stellar 测试网 Horizon。表格不上传。','Send the listed hashes to Stellar Testnet Horizon. Invoice rows stay local.')}</label></div>
    <div role="alert" id="error"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('run',t('开始核对','Run review')+icon('right'),'primary','disabled')}</div>`, 'wide');
  for (const id of ['csv','pin','fetch']) $(id).oninput = syncDraft;
  syncDraft();
  toggleGrid(Boolean(draft.text));
}

function syncDraft(event) {
  cancelLookup();
  stopHistoryRead();
  refresh++;
  draft.text = $('csv').value;
  draft.pin = $('pin').value.trim();
  draft.ready = false;
  draft.marked = [];
  $('grid-toggle').disabled=true;
  $('map-cols').hidden=true;
  $('saved-hint').textContent=savedHint(false);
  if (event?.target.id === 'csv') $('fetch').checked = false;
  $('error').textContent = $('readout').textContent = '';
  $('onlineopt').hidden = true;
  $('modehint').textContent = t('仅在明确同意后查询测试网。', 'No network lookup without consent.');
  const button = $('dialog').querySelector('[data-act="run"]');
  button.disabled = true;
  button.innerHTML = t('开始核对','Run review') + icon('right');
  if (!draft.text.trim()) return;
  try {
    const csv = normalize(draft.text);
    const rows = parseClaims(csv);
    $('grid-toggle').disabled=false;
    const hashes = [...new Set(rows.map(r => r.hash))];
    const unchanged=sameCaseInputs(draft.saved,csv,draft.pin);
    $('saved-hint').textContent=savedHint(unchanged);
    if(unchanged)draft.marked=draft.saved.followUp;
    const requireLive=draft.saved?.lookupRequired||draft.lookupRequired;
    const archive = !requireLive && hashes.every(h => demo.snapshots.some(x => x.hash === h));
    if (hashes.length > 4) throw Error(t('一次最多核对 4 笔交易。', 'Up to four transactions per review.'));
    const count = new Set(rows.map(x => x.invoice)).size;
    $('readout').textContent = t(`${count} 张发票 · ${rows.length} 行 · ${hashes.length} 笔交易`,
      `Invoices: ${count} · Lines: ${rows.length} · Transactions: ${hashes.length}`);
    $('onlineopt').hidden = false;
    const hint = requireLive?t('此复核单需重新授权后在线核对。','This case needs fresh consent for online verification.'):archive ? t('可离线核对。默认使用随附测试网存档。', 'Archive available. Offline by default.')
      : t('未找到完整存档。核对需联网查询以下交易。', 'No complete archive. Online lookup required.');
    $('modehint').innerHTML = `<b>${hint}</b>` + hashes.map(h => `<code>${h}</code>`).join('');
    if (draft.pin && !isPublicAccount(draft.pin)) throw Error(t('请填写有效的公开 G 地址，或清空收款方。', 'Check the public G address and checksum, or leave blank.'));
    const live = $('fetch').checked;
    Object.assign(draft, { hashes, csv, live, ready: archive || live });
    button.disabled = !draft.ready;
    const label = live ? t('在线查询并核对', 'Look up & compare') : archive ? t('用存档核对', 'Compare offline') : t('需授权查询', 'Consent needed');
    button.innerHTML = label + icon('right');
  } catch (error) {
    $('error').textContent = error.message;
    try{
      const table=invoiceTable(draft.text,cn);
      $('map-cols').hidden=!table.indices.some((n,i)=>n<0&&i!==2);
    }catch{}
  }
}
