import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = new URL('../', import.meta.url);
const text = name => readFile(new URL(name, here), 'utf8');
const [review, compatibility] = await Promise.all([
  text('review.html'), text('public/desk/split-compat.html'),
]);
if (!review.includes('<!doctype html>') || /%%(?:CSP|STYLE|ART|SCRIPT)%%/.test(review))
  throw new Error('Review Desk is not built.');
if (!compatibility.includes('splitUrl()'))
  throw new Error('Shared signed split compatibility source is missing.');
await Promise.all([
  writeFile(new URL('index.html', here), review),
  writeFile(new URL('split.html', here), compatibility),
]);
console.log('Static homepage and legacy split link generated. Inspector and Receipt Lab remain in the root.');
