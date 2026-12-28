// Only a click on the explicit training entry can opt in to a simulated reply.
async function startEqualReview() {
  if (!roomForCase()) return;
  dismiss();
  const n = ++refresh;
  try {
    const [ref] = demo.snapshots;
    const {csv} = equalInputs(demo.samples);
    const report = await inspectSignedBill(demo.bundle,demo.trail.buyer,demo.pin,csv,ref);
    if (n !== refresh) return;
    if (report.invoice.summary.reused !== 2 || report.invoice.coverage.uncovered.length !== 1)
      throw Error('Example mismatch.');
    record({csv, refs:[ref], pin:demo.pin, online:false, synthetic:true, exerciseOnly:true, demo:false});
    focusTitle();
  } catch {
    if (n === refresh) modal(t('样例未通过核验','Example not verified'),
      `<p>${t('请用支持 Ed25519 的浏览器访问 HTTPS 或本机页面。','Use a browser with Ed25519 over HTTPS or localhost. No match is claimed.')}</p>`);
  }
}
function practiceStrip(a) {
  if (!a.exerciseOnly || !a.synthetic) return '';
  const {fixed,csv} = equalInputs(demo.samples);
  const initial = !a.pending && !a.closed && !a.steps.length && a.csv === csv;
  const revised = a.csv === fixed && !a.result.needsReview;
  if (!initial && !revised) return '';
  const detail = initial ? t('两张发票都引用了第 1、2 项付款，第 3 项却没有明细。总额看不出差错。',
    'Both invoices claim #1 and #2. Neither claims #3. The totals hide the error.') :
    t('更正只改了第二张发票。每项工具费现在都对应一条明细，付款总额没变。',
      'Only the second invoice changed. Each tool fee now has one claim. The total stayed the same.') +
      t(' 模拟回复未签名。',' Simulated reply, unsigned.');
  return `<section class="practice" aria-label="${t('合成练习','Synthetic exercise')}">
    <div><b>${t('合成练习 · 本机已核验交易签名','Synthetic exercise · transaction signatures checked locally')}</b><p>${detail}</p></div>
    <div class="practice-buttons">${btn('proof-here',icon('secure',16)+t('追溯签名','Trace signatures'),'text')}
      ${initial ? btn('practice-reply',t('预览模拟更正','Preview a sample fix')+icon('right',16),'primary') :
        btn('timeline',t('查看更正记录','See what changed'),'text')+btn('file',t('核对自己的发票','Use my invoices')+icon('right',16),'primary')}</div></section>`;
}
async function practiceReply() {
  const a = active, n = ++refresh;
  try {
    const {next} = await previewEqualReply(a,demo.samples);
    if (n !== refresh || a !== active) return;
    const summary = r => r.rows.filter(row=>row.invoice === next.steps[0].question.invoice)
      .map(row=>`#${row.resolved} · ${price(row.amount)} XLM`).join(' + ');
    modal(t('更正预览 · 模拟回复','Preview a synthetic reply'),
      `<p>${t('仅练习。未联系开票方，模拟回复未经签名。不修改交易，也不批准付款。',
        'Practice only. No issuer was contacted. This simulated reply is unsigned. No transfer or approval.')}</p>
      <div class="patch-pair"><div>${t('第二张发票 · 原始','Second invoice · before')}<b>${summary(a.result)}</b></div>
        <div>${t('第二张发票 · 更正后','Second invoice · after')}<b>${summary(next.result)}</b></div></div>
      <p>${t('合计仍为','Combined claims still total')} ${price(next.result.coverage.totals[0].claimed)} XLM.
        ${t('保留原件和更正历史，重新核对全部明细。待查标记将重置。',
        'Keep the original, record this practice exchange and recheck all rows. Follow-up flags will reset.')}</p>
      <div class="dialogacts">${btn('close',t('保持原样','Keep original'),'secondary')}
        ${btn('apply-practice',t('应用练习更正','Apply sample fix'),'primary')}</div>`,'wide');
    $('dialog').querySelector('[data-act="apply-practice"]').onclick=()=>{
      if (active === a) replaceCase(next);
    };
  } catch {
    if (n === refresh) flash(t('未应用更正，原件不变。','No correction applied. Original retained.'));
  }
}
