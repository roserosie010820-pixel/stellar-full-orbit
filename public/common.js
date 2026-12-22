const $ = id => document.getElementById(id);
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const safe = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function accountNote(status) {
  if (status === 'matched') return 'Current balances and reserves match.';
  if (status === 'different') return 'Current balances or reserves differ. Account check incomplete.';
  return 'Current account check unavailable. Only historical transactions verified.';
}
const xlm = value => { const [a,b=''] = String(value).split('.'); return `${a}.${b.padEnd(2,'0')}`; };
const short = s => `${s.slice(0, 9)}…${s.slice(-7)}`;
const link = tx => `<a target="_blank" rel="noreferrer" href="https://horizon-testnet.stellar.org/transactions/${tx.hash}">${short(tx.hash)} ${icon('external')}</a>`;
let toastTimer;
const modal = $('dialog');
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
function show(title, markup) {
  $('title').textContent = title;
  $('content').innerHTML = markup;
  $('error').hidden = true;
  if (!modal.open) modal.showModal();
}
function error(err) {
  if (!modal.open) return toast(err.message);
  $('error').textContent = err.message;
  $('error').hidden = false;
}
async function api(path, input) {
  const response = await fetch(`/api/${path}`, input ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OrbitPact': '1' }, body: JSON.stringify(input),
  } : {});
  const json = await response.json();
  if (!response.ok) throw new Error(json.error);
  return json;
}
function saveFile(name, body, type) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function run(id, action) {
  const el = $(id);
  if (el) el.onclick = async () => { try { await action(); } catch (e) { error(e); } };
}
export { $, icon, safe, xlm, short, link, modal, toast, show, error, api, saveFile, run };
