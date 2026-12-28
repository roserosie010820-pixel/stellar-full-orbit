import { Script } from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildDesk } from '../scripts/desk-page.mjs';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('generated Review Desk embeds the tested core, has a pinned CSP and no remote assets', async () => {
  const [page, checked, site, split, inspector, lab, accounting, claims, intake, oldSplit] = await Promise.all([
    read('review.html'), buildDesk(), read('index.html'), read('split.html'), read('inspector.html'), read('receipt-lab.html'), read('src/accounting.mjs'), read('src/claims.mjs'),
    read('src/intake.mjs'), read('public/desk/split-compat.html'),
  ]);
  assert.equal(page.trim(), checked.trim());
  assert.equal(site, page);
  assert.equal(split, oldSplit);
  assert.ok(inspector.includes('id=\"file\"'));
  assert.ok(lab.includes('id=\"archive\"'));
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  new Script(script); // Compiling each source file alone misses collisions in the one-file bundle.
  for (const name of ['verifyUsageFiles','verifyDeskProof','verifyPortableAudit','restoreWorkflow','reviewReply','mapTable'])
    assert.ok(script.includes('function '+name+'('), name);
  assert.ok(page.includes(`sha256-${createHash('sha256').update(script).digest('base64')}`));
  assert.doesNotMatch(page, /<(?:script[^>]+src=|link[^>]+href=\"https?:)/i);
  assert.doesNotMatch(page, /(?:\.local|C:\\Users\\|%%(?:CSP|STYLE|ART|SCRIPT)%%)/i);
  assert.match(accounting, /function parseXlm/);
  assert.match(claims, /function compareClaims/);
  assert.match(intake, /function normalizeInvoice/);
  assert.match(script, /No fallback to archived data/);
  assert.match(script, /function previewFollowUp/);
  assert.match(script, /function readReviewCase/);
  assert.match(page, /data:image\/webp;base64,UklGR/);
  assert.doesNotMatch(page, /%%ORBIT%%/);
  assert.match(page, /prefers-reduced-motion:reduce/);
  assert.ok(Buffer.byteLength(page) < 600 * 1024, 'Keep the self-contained desk under 600 KiB');
  assert.match(oldSplit, /splitUrl\(\)/);
});
