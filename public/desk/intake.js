function modal(title,content,cls=''){
 refresh++;const dlg=$('dialog');dlg.className=cls;
 dlg.innerHTML=`<div class="dlghead"><h2 id="dlgtitle">${title}</h2>${btn('close',icon('close',22),'square',`aria-label="${t('关闭','Close')}"`)}</div><div class="dlgbody">${content}</div>`;
 if(!dlg.open)dlg.showModal();else dlg.querySelector('button')?.focus();dlg.scrollTop=0;
}
function dismiss() {
  cancelLookup();
  refresh++;
  draft = null;
  $('choose').value = '';
  $('dialog').close();
  $('dialog').replaceChildren();
}
function explainFormat(){modal(t('准备发票明细','Prepare invoice rows'),`<p>${t('从开票方提供的记录中导出以下列。可用中文或英文表头，顺序不限。操作号可留空；若付款无法唯一匹配，请补充序号。','Use the issuer’s records. Columns can be reordered. Leave operation blank only if the fields uniquely identify the payment.')}</p>
 <div class="fieldlist">${fields.map((f,i)=>`<div><b>${f}</b><span>${t(names[i][2],['Invoice ID','Testnet transaction hash','Operation, starting at 1','Payer G address','Payee G address','XLM or CODE:issuer','Positive decimal'][i])}</span></div>`).join('')}</div>
 <p>${t('仅支持 Stellar 测试网普通 G 地址的经典付款。资产写 XLM 或代码:发行方地址。UTF-8 纯文本，英文逗号或制表符，每行一条，最多 200 行、128 KiB。多文件请包含相同类型的字段。','Classic Testnet payments between ordinary G accounts. UTF-8 CSV or tab-separated text. One record per line, up to 200 rows and 128 KiB total.')}</p>
 <div class="actions">${btn('template',icon('down')+t('下载空白模板','Blank CSV'),'primary')}${btn('starter',icon('files')+t('下载合成示例','Sample CSV'),'secondary')}</div>`)}
function guide(){modal(t('从哪里开始？','Where to start'),`<div class="guideblock"><h3>${t('有发票明细','I have invoice data')}</h3><p>${t('导入一张或多张发票，从表格粘贴，或手动填写一行。核对的是交易中的每项付款，而不只是交易总额。','Import one or more invoices, paste cells with headers, or enter a line by hand. Review individual payment operations, not just the total.')}</p>${btn('format',t('查看格式与模板','Format & template')+icon('more',16),'text')}</div>
 <div class="guideblock"><h3>${t('想先体验，不用准备材料','I want to try it first')}</h3><p>${t('用合成样例查看同一笔付款被两张发票引用的情况。点击行可追踪来源，再生成一份供复核的说明。','See two invoices claim the same payment. Select a line and generate a review note.')}</p>${btn('sample',t('开始体验','Try the example')+icon('right'),'text')}</div>
 <div class="guideblock"><h3>${t('想了解付款前的核对','I want to check work before paying')}</h3><p>${t('另一个独立练习展示签名有效、总额相同也可能计费错误。练习导出的费用表不含独立付款凭证，不能直接作为本页发票。','A separate exercise explores a signed bill with the right total but wrong charges. Its usage exports are not independent payment invoices.')}</p><a class="text" href="receipt-lab.html" target="_blank" rel="noopener noreferrer">${t('打开付款前练习','Open receipt exercise')}${icon('extra',15)}</a></div>`)}

function tools() {
  const repo = 'https://github.com/roserosie010820-pixel/stellar-full-orbit';
  const link = (href, name, description) => `<a class="tool-link" href="${href}" target="_blank" rel="noopener noreferrer">
    <div><b>${name}</b><small>${description}</small></div>${icon('extra', 16)}</a>`;
  const lab = link('receipt-lab.html', t('付款前 · 检查签名账单', 'Before payment · Check a signed bill'),
    t('练习：总额没变，为什么要暂缓付款？', 'Exercise: hold a bill even when its total is right.'));
  const inspector = link(localApp ? '/inspector' : 'inspector.html', t('单笔交易检查器', 'Payment Inspector'),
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
  modal(t('更多工具', 'More tools'), `<div class="tool-links">${lab}${inspector}${local}</div>`);
}

const normalize = text => normalizeInvoice(text, cn);

function startDraft(base = null) {
  draft = { text: base?.csv ?? '', pin: base?.pin ?? '', synthetic: !!base?.synthetic };
}

function draftForm() {
  cancelLookup();
  modal(t('导入发票明细', 'Review invoice lines'), `
    <p>${draft.synthetic ? t('含合成样例，仅供练习。', 'Includes synthetic example data. ') : ''}${t('在本机处理。请勿粘贴私钥、助记词或敏感信息。', 'Processed locally. Never enter secrets or sensitive data.')}</p>
    <div class="split"><label for="csv">${t('含表头的明细', 'Rows with headers')}</label>
      <div class="pairbtn">${btn('morefile', icon('files',15)+t('追加文件','Add CSV'),'text')}
        ${btn('line',icon('plus',15)+t('添加一行','Add line'),'text')}
        ${btn('template',icon('down',15)+t('模板','Template'),'text')}</div></div>
    <textarea spellcheck="false" autocomplete="off" autocapitalize="off" id="csv" wrap="off" placeholder="${cleanHeader}">${esc(draft.text)}</textarea>
    <div id="readout" aria-live="polite"></div>
    <div class="pinlbl"><label for="pin">${t('指定收款方（可选）','Expected recipient (optional)')}</label>
      <small>${t('填写后还会检查所列交易中有无漏报给该方的付款。','Also check for unclaimed payments to this account in these transactions.')}</small></div>
    <input id="pin" type="text" value="${esc(draft.pin)}" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="${t('来自采购记录的 G 地址','Public G address from purchase records')}">
    <div class="lookup"><div id="modehint"></div>
      <label class="consent" id="onlineopt" hidden><input type="checkbox" id="fetch">${t('同意发送列出的哈希给 Stellar 测试网 Horizon。表格不上传。','Send the listed hashes to Stellar Testnet Horizon. Invoice rows stay local.')}</label></div>
    <div role="alert" id="error"></div>
    <div class="dialogacts">${btn('close',t('取消','Cancel'),'secondary')}${btn('run',t('开始核对','Run review')+icon('right'),'primary','disabled')}</div>`, 'wide');
  for (const id of ['csv','pin','fetch']) $(id).oninput = syncDraft;
  syncDraft();
  if (!draft.text) $('csv').focus();
}

function syncDraft(event) {
  cancelLookup();
  refresh++;
  draft.text = $('csv').value;
  draft.pin = $('pin').value.trim();
  draft.ready = false;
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
    const hashes = [...new Set(rows.map(r => r.hash))];
    const archive = hashes.every(h => demo.snapshots.some(x => x.hash === h));
    if (hashes.length > 4) throw Error(t('一次最多核对 4 笔交易。', 'Up to four transactions per review.'));
    const count = new Set(rows.map(x => x.invoice)).size;
    $('readout').textContent = t(`${count} 张发票 · ${rows.length} 行 · ${hashes.length} 笔交易`,
      `Invoices: ${count} · Lines: ${rows.length} · Transactions: ${hashes.length}`);
    $('onlineopt').hidden = false;
    const hint = archive ? t('可离线核对。默认使用随附测试网存档。', 'Archive available. Offline by default.')
      : t('未找到完整存档。核对需联网查询以下交易。', 'No complete archive. Online lookup required.');
    $('modehint').innerHTML = `<b>${hint}</b>` + hashes.map(h => `<code>${h}</code>`).join('');
    if (draft.pin && !account.test(draft.pin)) throw Error(t('请提供公开 G 地址，或清空收款方。', 'Use a public G address or leave blank.'));
    const live = $('fetch').checked;
    Object.assign(draft, { hashes, csv, live, ready: archive || live });
    button.disabled = !draft.ready;
    const label = live ? t('在线查询并核对', 'Look up & compare') : archive ? t('用存档核对', 'Compare offline') : t('需授权查询', 'Consent needed');
    button.innerHTML = label + icon('right');
  } catch (error) { $('error').textContent = error.message; }
}

async function importFiles(files, append = false) {
  if (!files.length) return;
  const n = ++refresh;
  try {
    if (files.length > 10 || files.reduce((s,f) => s + f.size, 0) > 131072)
      throw Error(t('最多 10 个文件，共 128 KiB。','Use up to 10 files, 128 KiB total.'));
    const data = [];
    if (append && draft?.text.trim()) data.push(normalize(draft.text));
    for (const f of files) {
      if (!/\.csv$/i.test(f.name)) throw Error(t('请选择 CSV 文件。', 'Choose CSV files.'));
      let raw;
      try { raw = new TextDecoder('utf-8', { fatal:true }).decode(await f.arrayBuffer()); }
      catch { throw Error(t('请将文件另存为 UTF-8 CSV。','Save the file as UTF-8 CSV.')); }
      if (n !== refresh) return;
      try { data.push(normalize(raw)); }
      catch (err) { throw Error(f.name + ' · ' + err.message); }
    }
    const csv = combineInvoices(data, cn);
    if (!append) startDraft();
    draft.text = csv;
    draftForm();
  } catch (err) {
    if (n !== refresh) return;
    if (append && $('error')) $('error').textContent = err.message;
    else modal(t('请检查文件','Check the file'), `<p class="orange">${esc(err.message)}</p>
      <div class="actions">${btn('file',t('重新选择','Choose again'),'primary')}${btn('format',t('查看格式','View format'),'secondary')}${btn('tools',t('其他工具','Other tools'),'text')}</div>`);
  }
}
