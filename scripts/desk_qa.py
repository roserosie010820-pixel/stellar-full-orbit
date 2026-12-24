# Optional offline browser regression for the first-run reviewer flow.
import json, os, subprocess, tempfile, sys, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
os.chdir(root)
local=root/'.local'/'tmp';local.mkdir(parents=True,exist_ok=True)
os.environ.update(TEMP=str(local),TMP=str(local),TMPDIR=str(local))
tempfile.tempdir=str(local)
work=Path(tempfile.mkdtemp(dir=local,prefix='desk-'))
screens=root/'evidence' if '--refresh-screens' in sys.argv else work
screens.mkdir(parents=True,exist_ok=True)
edge=os.environ.get('EDGE_PATH',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
source=(root/'examples'/'inspect-repeat.csv').read_text(encoding='utf8').splitlines()
first=source[0]+'\n'+'\n'.join(r for r in source[1:] if r.split(',',1)[0]=='INV-1042')+'\n'
second=source[0]+'\n'+'\n'.join(r for r in source[1:] if r.split(',',1)[0]=='INV-1043')+'\n'
files=[work/'INV-1042.csv',work/'INV-1043.csv']
for p,data in zip(files,[first,second]):p.write_text(data,encoding='utf8',newline='\n')
launcher="import {createServer} from './server.mjs';import {workspace} from './src/workspace.mjs';const s=createServer(workspace(process.env.QA_ROOT),{allowTestnet:false});s.listen(0,'127.0.0.1',()=>console.log(`http://127.0.0.1:${s.address().port}`))"
class QuietStatic(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
static=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietStatic,directory=str(root)))
threading.Thread(target=static.serve_forever,daemon=True).start()
static_url=f'http://127.0.0.1:{static.server_port}'
service=subprocess.Popen(['node','--use-env-proxy','--input-type=module','-e',launcher],cwd=root,env={**os.environ,'QA_ROOT':str(work/'orders')},stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf8')
try:
    url=service.stdout.readline().strip();assert url.startswith('http://127.0.0.1:')
    with sync_playwright() as p:
        ctx=p.chromium.launch_persistent_context(str(work/'profile'),executable_path=edge,accept_downloads=True,headless=True,downloads_path=str(work/'downloads'),viewport={'width':1440,'height':940},locale='en-US',args=['--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync'])
        page=ctx.pages[0];page.set_default_timeout(10000);errors=[];external=[];requests=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda r:r.continue_() if any(r.request.url.startswith(base+'/') for base in (url,static_url)) else (external.append(r.request.url),r.abort()))
        page.goto(url);expect(page.locator('#drop')).to_be_visible();expect(page.locator('body')).to_have_attribute('data-workspace','')
        def click(action):page.locator(f'[data-act="{action}"]:visible').first.click()
        def screenshot(name):
            page.screenshot(path=str(screens/f'review-desk-{name}.png'),full_page=True,animations='disabled')
            print('SCREEN',name,flush=True)
        screenshot('home-1440')
        # The simple finance export is rejected because it lacks an independent payer.
        click('file');page.locator('#choose').set_input_files(str(root/'examples'/'finance-export.csv'))
        expect(page.locator('dialog')).to_contain_text('Missing independent fields')
        page.locator('dialog [data-act=\"file\"]').click();page.locator('#choose').set_input_files(str(files[0]));expect(page.locator('#pin')).to_be_visible()
        page.locator('#pin').fill(first.splitlines()[1].split(',')[4]);expect(page.locator('[data-act=\"run\"]')).to_be_enabled()
        click('run');expect(page.locator('.outcome h1')).to_contain_text('3 lines match')
        click('add');page.locator('#choose').set_input_files(str(files[1]));expect(page.locator('#readout')).to_contain_text('Invoices: 2 · Lines: 6')
        expect(page.locator('#pin')).to_have_value(first.splitlines()[1].split(',')[4]);click('run')
        expect(page.locator('.outcome h1')).to_contain_text('3 shared payments');expect(page.locator('.outcome')).to_contain_text('0.60');expect(page.locator('.outcome')).to_contain_text('0.30')
        screenshot('duplicate-map')
        page.locator('.invline').nth(5).click();expect(page.locator('#detail')).to_contain_text('Also claimed by INV-1042')
        with page.expect_download() as d:click('save')
        saved=d.value;download=work/saved.suggested_filename;saved.save_as(str(download));assert 'archive' in download.read_text(encoding='utf8')
        click('fix');expect(page.locator('#line-0')).to_have_value('INV-1043');expect(page.locator('#line-6')).to_have_value('0.1')
        screenshot('edit-line');page.locator('#line-6').fill('0.11');click('applyline');expect(page.locator('[data-act=\"run\"]')).to_be_enabled();click('run')
        page.locator('.invline').nth(5).click();expect(page.locator('#detail')).to_contain_text('Amount mismatch');expect(page.locator('.outcome')).to_contain_text('0.61');expect(page.locator('.outcome')).to_contain_text('0.30')
        click('home');click('manual');row=first.splitlines()[1].split(',')
        for i,v in enumerate(row):page.locator(f'#line-{i}').fill(v)
        click('applyline');expect(page.locator('[data-act=\"run\"]')).to_be_enabled();click('run');expect(page.locator('.outcome h1')).to_contain_text('1 line matches the payment')
        click('home');click('paste');page.locator('#csv').fill(first.replace('4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6','0'*64))
        page.locator('#fetch').check()
        page.route('**/api/inspect',lambda r:r.fulfill(status=404,headers={'content-type':'application/json'},body='{\"error\":\"offline fixture\"}'))
        click('run');expect(page.locator('#error')).to_contain_text('No fallback to archived data')
        assert page.locator('.outcome').count()==0, 'No prior report or stale result after failed lookup.'
        screenshot('failed-lookup')
        click('close');click('lang');expect(page.locator('h1')).to_contain_text('核对发票与付款');click('lang')
        page.set_viewport_size({'width':390,'height':844});page.goto(url);screenshot('mobile')
        page.set_viewport_size({'width':320,'height':780});assert page.evaluate('document.documentElement.scrollWidth===320')
        page.set_viewport_size({'width':1440,'height':940});page.goto(static_url+'/');expect(page.locator('#drop')).to_be_visible()
        assert not page.evaluate("document.body.hasAttribute('data-workspace')"), 'Pages must use the standalone Horizon path.'
        click('file');page.locator('#choose').set_input_files(str(files[0]));expect(page.locator('#pin')).to_be_visible()
        click('run');expect(page.locator('.outcome h1')).to_contain_text('3 lines match')
        screenshot('static-pages')
        assert not external,external
        page.goto(url+'/#split=2-5');expect(page).to_have_url(__import__('re').compile(r'/split\.html#split=2-5$'))
        page.goto(url+'/#invoice');expect(page).to_have_url(__import__('re').compile(r'/workspace#invoice$'))
        print('PASS: local user flow, static Pages and shared/local deep links',flush=True)
        print('Requests:',requests,'blocked external:',external,'browser errors:',errors,flush=True)
        assert not errors and not external
        ctx.close()
finally:
    service.terminate()
    static.shutdown();static.server_close()
    try:service.wait(timeout=10)
    except subprocess.TimeoutExpired:service.kill();service.wait(timeout=5)
