import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {exampleCases} from '../src/inspect.mjs';

// Checked-in, dependency-free review page. Embed the SAME comparison functions
// used in Node. LF normalization keeps the inline CSP stable on Windows clones.
const root=name=>new URL('../'+name,import.meta.url);
const text=async name=>(await readFile(root(name),'utf8')).replace(/\r\n/g,'\n').trim();
export async function buildPage(){
  const [layout,css,js,accounts,publicAccount,claims,logo,examples]=await Promise.all([
    text('public/inspector.html'),text('public/inspector.css'),text('public/inspector.js'),
    text('src/accounting.mjs'),text('src/public-account.mjs'),text('src/claims.mjs'),text('public/logo.svg'),exampleCases()]);
  const core=[accounts,publicAccount,claims].map(t=>t.replace(/^import .*?;$/gm,'').replace(/^export /gm,'')).join('\n');
  const data=JSON.stringify(examples).replaceAll('<','\\u003c');
  const script=`'use strict';\n${core}\nconst examples=${data};\n${js}\n`;
  const hash=createHash('sha256').update(script).digest('base64');
  return layout.replace('%%LOGO%%',()=>logo).replace('%%STYLE%%',()=>css).replace('%%CSP%%',hash).replace('%%SCRIPT%%',()=>script)+'\n';
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const html=await buildPage();
  if(process.argv[2]==='--check') {
    if((await text('inspector.html'))!==html.trim()) throw new Error('Inspector is stale. Run npm run build:inspector.');
  } else await writeFile(root('inspector.html'),html);
  console.log(`Portable inspector: ${Buffer.byteLength(html)} bytes.`);
}
