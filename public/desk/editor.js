// A line can be added by hand or edited from the trace. Only commit it after
// validating the complete table; the source review in Session remains intact.
function lineEditor(index = null) {
  const editing = index !== null;
  try {
    const csv = draft.text.trim() ? normalize(draft.text) : cleanHeader;
    const lines = csv.split('\n');
    const values = editing ? lines[index + 1].split(',') : ['', '', '', '', '', 'XLM', ''];
    const labels = [t('发票号', 'Invoice ID'), t('交易哈希', 'Testnet transaction hash'),
      t('操作号（可选）', 'Operation (optional)'), t('付款方', 'Payer'), t('收款方', 'Payee'),
      t('资产', 'Asset'), t('金额', 'Amount')];
    const hints = ['INV-123', t('64 位小写交易哈希', '64 lowercase hex characters'),
      '1–100', 'G…', 'G…', 'XLM / CODE:G…', '0.00'];
    const inputs = [0, 2, 1, 3, 4, 5, 6].map(i => `
      <label class="${[1,3,4].includes(i) ? 'full' : ''}">${labels[i]}
        <input type="text" id="line-${i}" placeholder="${hints[i]}" value="${esc(values[i])}"
          autocomplete="off" autocapitalize="off" spellcheck="false" ${i===6?'inputmode="decimal"':''}>
      </label>`).join('');
    modal(editing ? t('修改发票明细', 'Edit invoice line') : t('录入一行', 'Enter a line'), `
      <p>${draft.synthetic ? t('合成样例。', 'Synthetic example. ') : ''}${t('请根据发票独立填写。只填公开 G 地址，不要输入私钥。', 'Use independent invoice data. Public G addresses only. Never enter private keys.')}</p>
      <div class="line-editor">${inputs}</div><div id="error" role="alert"></div>
      <div class="dialogacts">${btn('backdraft',t('返回表格','Back to rows'),'secondary')}
        ${btn('applyline', t('检查明细','Review rows')+icon('right'),'primary')}</div>`, 'wide');
    $('line-0').focus();
    $('dialog').querySelector('[data-act="applyline"]').onclick = () => {
      try {
        const cells = fields.map((_, i) => $('line-' + i).value.trim());
        if (cells.some(v => /[,"\t\r\n]/.test(v)))
          throw Error(t('请移除分隔符和引号。','Remove delimiters and quotes.'));
        const next = lines.slice();
        next[editing ? index + 1 : next.length] = cells.join(',');
        draft.text = normalize(next.join('\n'));
        editingInput=true;
        syncLeaveGuard();
        draftForm();
      } catch (e) { $('error').textContent = e.message; }
    };
  } catch (e) { $('error').textContent = e.message; }
}
