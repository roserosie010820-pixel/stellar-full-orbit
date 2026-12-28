// Project spreadsheet labels into the strict seven-field claims format.
// Never fill an invoice field from a payment. Extra columns do not enter the report.
import { fields, parseClaims } from './claims.mjs';

export const cleanHeader = fields.join(',');
export const names = [
  ['invoice_id', 'invoiceid', '发票号', '发票编号', '发票号码', 'invoice', 'invoice id'],
  ['settlement_tx', 'x_stellartransaction', '交易哈希', 'transaction', 'tx_hash', 'transaction hash'],
  ['op_1based', 'x_stellaroperation', '操作号', '操作序号', 'operation', 'operation number'],
  ['from', 'x_stellarfrom', '付款方', '付款人', '付款地址', '付款方地址', '付款人地址', 'sender', 'payer'],
  ['to', 'x_stellarto', '收款方', '收款人', '收款地址', '收款方地址', '收款人地址', 'merchant', 'recipient', 'payee'],
  ['asset', 'billingcurrency', '资产', '币种', 'currency'],
  ['amount', 'billedcost', '金额', '申报金额'],
];

// Single-line CSV and pasted TSV. Quoted delimiters are allowed in discarded
// columns, but never smuggled into the canonical (unquoted) rows.
function cells(line, sep, fail) {
  const row = [];
  let value = '', quoted = false, closed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (line[i+1] === '"') { value += c; i++; }
      else { quoted = false; closed = true; }
    } else if (c === sep) {
      row.push(value.trim()); value = ''; closed = false;
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (c === '"' || closed) fail();
    else value += c;
  }
  if (quoted) fail();
  return [...row, value.trim()];
}

export function invoiceTable(text, chinese = false, requireKnown = false) {
  const t = (zh, en) => chinese ? zh : en;
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > 131072)
    throw Error(t('请使用不超过 128 KiB 的表格。', 'Use a table up to 128 KiB.'));
  const raw = text.replace(/^\uFEFF/, '').replace(/(?:\r?\n)+$/, '');
  const [first, ...rows] = raw.split(/\r?\n/);
  if (!first || !rows.length)
    throw Error(t('请提供表头和至少一条发票明细。', 'Include headers and at least one row.'));
  if (rows.length > 200) throw Error(t('每次最多核对 200 行。', 'Up to 200 rows per review.'));
  if (/[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(raw) || /\r(?!\n)/.test(raw))
    throw Error(t('请移除隐藏字符。', 'Remove hidden characters.'));
  const sep = first.includes('\t') ? '\t' : ',';
  const fail = n => { throw Error(t(`第 ${n} 行：请检查列数、引号和分隔符。`,
    `Line ${n}: check column count, quotes and delimiters.`)); };
  const headers = cells(first, sep, () => fail(1));
  const cols = headers.map(s => s.toLowerCase());
  if (cols.includes('tool') && cols.includes('provider') && cols.includes('amount_xlm'))
    throw Error(t('这是用量表。请用本地工作区的 Batch 搭配签名凭证复核，不要用付款记录补填发票。',
      'This is a usage export. Use Batch with its signed proof in the local workspace.'));
  if (cols.length > 32 || cols.length !== new Set(cols).size || cols.some(c => !c) ||
      names.some(list => cols.filter(c => list.includes(c)).length > 1))
    throw Error(t('列名不能空白、重复或含义相同，最多 32 列。', 'Use up to 32 distinct, unambiguous column names.'));
  const indices = names.map(list => cols.findIndex(s => list.includes(s)));
  if (requireKnown) checkRequired(indices, chinese);
  const values = rows.map((line,i) => {
    const row = cells(line, sep, () => fail(i + 2));
    if (row.length !== cols.length) fail(i + 2);
    return row;
  });
  return { headers, indices, values };
}

function checkRequired(indices, chinese) {
  const t = (zh, en) => chinese ? zh : en;
  const missing = fields.filter((_, i) => indices[i] < 0 && i !== 2);
  if (missing.length) throw Error(t('缺少独立字段：', 'Missing independent fields: ') +
    missing.map(k => chinese ? names[fields.indexOf(k)][2] : k).join(' / ') +
    t('。请从开票记录补充，不能从付款反填。', ' — obtain from the invoice, not payment data.'));
}

// Use only explicitly chosen spreadsheet columns. A header we already
// recognize cannot be reassigned to a different role or silently discarded.
export function normalizeInvoice(text, chinese = false, mapping = null) {
  const t = (zh, en) => chinese ? zh : en;
  const data = invoiceTable(text, chinese, mapping === null);
  const indices = mapping ?? data.indices;
  if (!Array.isArray(indices) || indices.length !== fields.length ||
      !fields.every((_,i) => Number.isSafeInteger(indices[i]) && indices[i] >= -1 &&
        indices[i] < data.headers.length && (data.indices[i] < 0 || data.indices[i] === indices[i])) ||
      new Set(indices.filter(n => n >= 0)).size !== indices.filter(n => n >= 0).length)
    throw Error(t('请选择不同的来源列，已识别的列不可替换。','Choose distinct columns. Recognized fields cannot be reassigned.'));
  checkRequired(indices, chinese);
  const lines = data.values.map((row,i) => indices.map(j => {
    const value = j < 0 ? '' : row[j];
    if (/[",\t]/.test(value)) throw Error(t("第 "+(i+2)+" 行：已选字段不能含分隔符或引号。",
      "Line "+(i+2)+": check quotes and delimiters in the selected fields."));
    return value;
  }).join(','));
  const csv = [cleanHeader, ...lines].join('\n');
  try { parseClaims(csv); }
  catch (e) {
    if (!chinese) throw e;
    const row = e.message.match(/Row (\d+)/)?.[1];
    const reason = [
      [/decimal|amount|positive/i, '金额须为限额内的正数，最多七位小数。'],
      [/64-character/, '请使用 64 位小写测试网交易哈希。'],
      [/G addresses/, '请提供付款方和收款方的公开 G 地址。'],
      [/issuer/, '资产须为 XLM 或代码:发行方 G 地址。'],
      [/operation/, '操作号是 1 到 100 的整数，也可留空。'],
      [/200|KiB/, '最多支持 200 行、128 KiB。'],
    ].find(([pattern]) => pattern.test(e.message));
    throw Error((row ? `第 ${row} 行：` : '') + (reason?.[1] ?? '请检查发票号，使用 1–48 位字母、数字或 . _ -，以字母或数字开头。'));
  }
  return csv;
}

export function combineInvoices(tables, chinese = false) {
  const data = tables.map(s => normalizeInvoice(s, chinese).split('\n').slice(1).join('\n'));
  return normalizeInvoice([cleanHeader, ...data].join('\n'), chinese);
}
