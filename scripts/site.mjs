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
const files = [['index.html', review], ['split.html', compatibility]];
if (process.argv[2] === '--check') {
  for (const [name, expected] of files) {
    if (await text(name) !== expected) throw Error(`${name} is stale. Run npm run build:site.`);
  }
  console.log('Static homepage and compatibility page match their sources.');
} else {
  await Promise.all(files.map(([name, contents])=>writeFile(new URL(name, here), contents)));
  console.log('Static homepage and compatibility page generated.');
}
