let pending;
function cancelLookup() {
  ++ticket;
  pending?.abort();
  pending = undefined;
  busy = 0;
}

async function lookup(hash, controller) {
  checkHash(hash);
  const timeout = setTimeout(() => controller.abort(), 30000);
  const json = async (url, options = {}) => {
    const res = await fetch(url, { ...options, redirect: 'error', credentials: 'omit',
      cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal });
    if (!res.ok) throw Error('Lookup failed.');
    return res.json();
  };
  try {
    if (localApp) {
      const snapshot = await json('/api/inspect', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OrbitPact': '1' },
        body: JSON.stringify({ hash }) });
      if (snapshot.hash !== hash || !Number.isSafeInteger(snapshot.ledger) || !snapshot.payments?.length)
        throw Error('Missing transaction.');
      return snapshot;
    }
    const url = horizon + hash;
    const [tx, ops] = await Promise.all([json(url), json(url + '/operations?order=asc&limit=100')]);
    return fromHorizon(hash, tx, ops._embedded?.records);
  } finally { clearTimeout(timeout); }
}

async function run() {
  if (!draft?.ready || busy || !roomForCase()) return;
  const n = ++ticket;
  busy = n;
  refresh++;
  const { csv, pin, hashes, live, synthetic, marked } = draft;
  const button = $('dialog').querySelector('[data-act="run"]');
  button.disabled = true;
  try {
    const refs = [];
    if (live) {
      pending = new AbortController();
      for (const hash of hashes) {
        if (n !== ticket) return;
        button.textContent = t('正在只读查询', 'Checking Testnet') + ` ${refs.length+1}/${hashes.length}…`;
        refs.push(await lookup(hash, pending));
      }
    } else {
      for (const hash of hashes) {
        const ref = demo.snapshots.find(x => x.hash === hash);
        if (!ref) throw Error('Archive missing.');
        refs.push(ref);
      }
    }
    if (n !== ticket) return;
    const saved=sameCaseInputs(draft.saved,csv,pin)?draft.saved:null;
    const data=saved?.history?restoreWorkflow(saved,refs,live):
      { refs, csv, pin, synthetic, marked, online:live, budget:draft.budget };
    record({ ...data, changed:!saved, demo:false });
    dismiss();
    focusTitle();
  } catch {
    if (n !== ticket) return;
    syncDraft();
    $('error').textContent = live ? t('未完成核对。请检查测试网历史、网络和付款类型，不会自动改用存档。',
      'Not verified. Check Testnet history, connection and payment type. No fallback to archived data.')
      : t('未能核对，请检查明细与付款范围。', 'Review the rows and payment scope.');
    $('error').scrollIntoView({ block: 'nearest' });
  }
}
