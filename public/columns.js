// A projection only, not proof. These exports are deliberately limited to
// plain, unquoted, comma-delimited rows. Never invent a hash, payee or unit.
export const fields = ['settlement_tx','provider','tool','amount_xlm'];
const header = fields.join(',');
export function readColumns(text) {
  const [first,...lines] = text.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
  const columns = first.split(',');
  if (first === header) return null;
  if (columns.length < 4 || columns.length > 32 || !lines.length || lines.length > 80 ||
      columns.some(name => !name.trim() || name.length > 64) ||
      new Set(columns.map(name => name.trim().toLowerCase())).size !== columns.length ||
      /["\p{Cf}]/u.test(text.replace(/^\uFEFF/,'')) || /[\p{Cc}]/u.test(first)) {
    throw new Error('Use 4–32 distinct headers, 1–80 rows and a plain CSV without quoted fields.');
  }
  const rows = lines.map(line => line.split(','));
  if (rows.some(row => row.length !== columns.length)) throw new Error('The columns change between invoice rows.');
  const currency = columns.findIndex(name => name.trim().toLowerCase() === 'currency');
  if (currency >= 0 && rows.some(row => row[currency].trim().toUpperCase() !== 'XLM')) {
    throw new Error('Only XLM invoices can be mapped. No currency conversion is performed.');
  }
  return {columns,rows};
}
export function projectInvoice({columns,rows}, indexes) {
  if (indexes.length !== 4 || new Set(indexes).size !== 4 ||
      indexes.some(i => !Number.isInteger(i) || i<0 || i>=columns.length)) {
    throw new Error('Choose four different source columns.');
  }
  return [header,...rows.map(row => indexes.map(i => row[i]).join(','))].join('\n')+'\n';
}
