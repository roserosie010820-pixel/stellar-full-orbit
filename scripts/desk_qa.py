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
            page.screenshot(path=str(screens/f'review-desk-{name}.png'),full_page=not page.locator('dialog').is_visible(),animations='disabled')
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
        page.set_viewport_size({'width':320,'height':740})
        click('home');click('paste');page.locator('#csv').fill(first.replace('4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6','0'*64))
        page.locator('#fetch').check()
        page.route('**/api/inspect',lambda r:r.fulfill(status=404,headers={'content-type':'application/json'},body='{\"error\":\"offline fixture\"}'))
        click('run');expect(page.locator('#error')).to_contain_text('No fallback to archived data')
        assert page.locator('#error').is_visible(), 'Live lookup failure must be visible on narrow screens.'
        error_box=page.locator('#error').bounding_box(); action_box=page.locator('.dialogacts').bounding_box()
        assert error_box and action_box and error_box['y']+error_box['height']<=action_box['y']+1, (error_box,action_box)
        assert page.locator('.outcome').count()==0, 'No prior report or stale result after failed lookup.'
        screenshot('failed-lookup')
        click('close');click('discard-input');page.set_viewport_size({'width':1440,'height':940});click('lang');expect(page.locator('h1')).to_contain_text('核对发票与付款');click('lang')
        # Select a payment to cycle its competing claims. Keep the original finding visible.
        click('sample');click('toggle');click('op')
        expect(page.locator('#detail')).to_contain_text('INV-1043')
        expect(page.locator('.invline[aria-pressed="true"]')).to_have_attribute('data-i','4')
        expect(page.locator('#wires .on')).to_have_count(2)
        click('mark');expect(page.locator('.marked')).to_have_count(1)
        click('mark-group');expect(page.locator('.marked')).to_have_count(3)
        expect(page.locator('.scenario strong')).to_have_text(['0.60','0.30','0.30'])
        expect(page.locator('#projection')).to_contain_text('3 lines left · 0 flagged · 0 shared · 0 uncovered')
        expect(page.locator('.outcome h1')).to_contain_text('3 shared payments')
        screenshot('follow-up')
        click('reset');expect(page.locator('.marked')).to_have_count(0)
        click('undo');expect(page.locator('.marked')).to_have_count(3)
        click('list');page.select_option('#filter','pending');expect(page.locator('.listline')).to_have_count(3)
        page.fill('#find-line','inv-1042');expect(page.locator('#detail')).to_be_hidden()
        click('reset-filter');expect(page.locator('.listline')).to_have_count(6)
        page.fill('#find-line','1043');click('peer')
        expect(page.locator('.listline')).to_have_count(6)
        expect(page.locator('.detailtop')).to_contain_text('INV-1042')
        click('note');note=page.input_value('#note');assert 'Manual follow-up (line numbers): 5, 6, 7' in note and '3 shared payments' in note
        expect(page.locator('.memo tbody tr')).to_have_count(6)
        expect(page.locator('.memo .manual-mark')).to_have_count(3)
        pdf=page.pdf(format='A4',prefer_css_page_size=True,path=str(work/'review-note.pdf'))
        assert pdf.startswith(b'%PDF') and len(pdf)>10000
        expect(page.locator('#print-sheet')).to_have_count(0)
        with page.expect_download() as txt:click('txt')
        txt.value.save_as(work/'note.txt')
        assert (work/'note.txt').read_text(encoding='utf8').strip()==note.strip()
        click('close');click('save-case')
        expect(page.locator('#dialog')).to_contain_text('unencrypted')
        with page.expect_download() as file:click('download-case')
        case_path=work/file.value.suggested_filename;file.value.save_as(case_path)
        saved=json.loads(case_path.read_text(encoding='utf8'))
        assert saved['followUp']==[5,6,7] and saved['syntheticExample'] and not saved['authorization']
        assert 'result' not in saved and 'payments' not in saved and not saved['lookupRequired']
        page.reload();expect(page.locator('.resume-strip')).to_have_count(0)
        assert page.evaluate('localStorage.length+sessionStorage.length')==0
        def reopen(path):
            with page.expect_file_chooser() as picker:click('restore')
            picker.value.set_files(path)
        altered=work/'altered.json'
        altered.write_text(json.dumps({**saved,'followUp':[5]}),encoding='utf8')
        reopen(altered);expect(page.locator('#dlgtitle')).to_have_text('Cannot open this case')
        expect(page.locator('.outcome')).to_have_count(0);click('close')
        reopen(case_path);expect(page.locator('#saved-hint')).to_contain_text('3 lines set aside')
        expect(page.locator('.gridrow')).to_have_count(6);expect(page.locator('#fetch')).not_to_be_checked()
        click('run');expect(page.locator('.marked')).to_have_count(3)
        expect(page.locator('.outcome h1')).to_contain_text('3 shared payments')
        click('home');reopen(case_path);expect(page.locator('#grid')).to_be_visible()
        click('edit-draft');page.fill('#line-6','0.0500001');click('applyline')
        expect(page.locator('#saved-hint')).to_contain_text('without prior flags')
        click('run');expect(page.locator('.marked')).to_have_count(0)
        expect(page.locator('.outcome')).to_contain_text('0.6000001')
        click('history');expect(page.locator('.historyrow')).to_have_count(2)
        page.locator('.historyrow').nth(1).click();expect(page.locator('.marked')).to_have_count(3)
        click('home');click('resume');expect(page.locator('.marked')).to_have_count(3)
        print('PASS: select, single + invoice flags, undo, filters, full note, private download, reload, reject edited case, recompute and invalidate stale flags',flush=True)

        # Large review: filters must not change the scope of the export or of the preview.
        click('home');click('paste')
        large='\n'.join([source[0]]+[source[1].replace('INV-1042',f'BILL-{i:03}') for i in range(200)])
        page.fill('#csv',large);click('run');expect(page.locator('.listline')).to_have_count(200)
        page.fill('#find-line','bill-199');expect(page.locator('.listline')).to_have_count(1)
        click('mark');page.select_option('#filter','pending');expect(page.locator('.detailtop')).to_contain_text('Line 201')
        expect(page.locator('#projection')).to_contain_text('Coverage not checked')
        with page.expect_download() as file:click('json')
        report=work/file.value.suggested_filename;file.value.save_as(report)
        assert len(json.loads(report.read_text(encoding='utf8'))['rows'])==200
        click('note');expect(page.locator('.memo tbody tr')).to_have_count(200)
        page.pdf(format='A4',prefer_css_page_size=True,path=str(work/'large-note.pdf'))
        click('close');click('mark');expect(page.locator('#detail')).to_be_hidden();click('reset-filter')
        page.fill('#find-line',row[1]);expect(page.locator('.listline')).to_have_count(200)
        click('home');reopen(report);expect(page.locator('#dlgtitle')).to_have_text('Cannot open this case');click('close')
        print('PASS: 200 rows, invoice/hash filter, empty state, report is not a case, original export retained',flush=True)

        # Local read adapter fixture only. A saved online case must never silently use an archive.
        def fake_lookup(route):
            payload=route.request.post_data_json
            assert payload=={'hash':row[1]}
            requests.append('hash-only')
            if len(requests)==1:
                route.fulfill(json=archive)
            else:
                route.fulfill(status=503,json={'error':'offline fixture'})
        archive=page.evaluate('demo.snapshots[0]')
        page.route('**/api/inspect',fake_lookup)
        click('paste');page.fill('#csv',first);page.check('#fetch');click('run')
        expect(page.locator('.outcome h1')).to_contain_text('3 lines match')
        click('save-case')
        with page.expect_download() as file:click('download-case')
        online_case=work/'online-case.json';file.value.save_as(online_case)
        assert json.loads(online_case.read_text(encoding='utf8'))['lookupRequired']
        page.reload();reopen(online_case);expect(page.locator('#fetch')).not_to_be_checked()
        expect(page.locator('[data-act="run"]')).to_be_disabled();assert requests==['hash-only']
        page.check('#fetch');click('run');expect(page.locator('#error')).to_contain_text('No fallback')
        assert page.locator('#error').is_visible(), 'Live lookup failure must be visible on narrow screens.'
        error_box=page.locator('#error').bounding_box(); action_box=page.locator('.dialogacts').bounding_box()
        assert error_box and action_box and error_box['y']+error_box['height']<=action_box['y']+1, (error_box,action_box)
        expect(page.locator('.outcome')).to_have_count(0);assert len(requests)==2
        click('close');page.unroute('**/api/inspect',fake_lookup)
        print('PASS: mocked adapter, fresh consent for online case, no network before consent, unavailable source never falls back to archive',flush=True)
        page.set_viewport_size({'width':390,'height':844});page.goto(url);screenshot('mobile')
        page.set_viewport_size({'width':320,'height':780});assert page.evaluate('document.documentElement.scrollWidth===320')
        page.set_viewport_size({'width':1440,'height':940});page.goto(static_url+'/');expect(page.locator('#drop')).to_be_visible()
        assert not page.evaluate("document.body.hasAttribute('data-workspace')"), 'Pages must use the standalone Horizon path.'
        click('file');page.locator('#choose').set_input_files(str(files[0]));expect(page.locator('#pin')).to_be_visible()
        click('run');expect(page.locator('.outcome h1')).to_contain_text('3 lines match')
        screenshot('static-pages')
        def fits(width,stage):
            page.set_viewport_size({'width':width,'height':844})
            bad=page.evaluate('''() => {
              const root=document.documentElement;
              const over=[...document.querySelectorAll('.bar,.intent,.actions,.tools,.toolhead,.mainview,.outcome,.totals,.labels,.details-actions,.filterbar,.dialogacts,.dlgbody,.scenario,.shortcut,.projection,.historyrow,.wrap,body')]
                .filter(x=>x.clientWidth && x.scrollWidth>x.clientWidth+1).map(x=>[x.className,x.id,x.scrollWidth,x.clientWidth]);
              if(root.scrollWidth>window.innerWidth)over.push(['root',root.scrollWidth,window.innerWidth]);
              return over;
            }''')
            assert not bad,(width,stage,bad)
        click('home');expect(page.locator('#drop')).to_be_visible()
        for width in [320,360,390,430,520,730,740,820,840,980,1024,1366,1440]:fits(width,'home')
        page.emulate_media(reduced_motion='reduce')
        assert page.locator('.universe i').first.evaluate('e=>getComputedStyle(e).animationName')=='none'
        page.goto(static_url+'/?lang=zh');expect(page.locator('h1')).to_have_text('核对发票与付款')
        screenshot('home-zh')
        custom=page.locator('a.shortcut').get_attribute('href');assert custom=='inspector.html?lang=zh#custom'
        page.goto(static_url+'/'+custom);expect(page.locator('#hash')).to_be_visible();expect(page.locator('#lookup')).to_have_text('只读查询')
        assert not page.evaluate("document.body.hasAttribute('data-workspace')")
        page.click('#desk');expect(page.locator('h1')).to_have_text('核对发票与付款')
        lab=page.locator('.below a').get_attribute('href');page.goto(static_url+'/'+lab);expect(page.locator('#hold')).to_be_visible()
        expect(page.locator('html')).to_have_attribute('lang','zh-CN');page.click('#desk')
        expect(page.locator('h1')).to_have_text('核对发票与付款')
        reopen(case_path);expect(page.locator('#grid')).to_be_visible()
        for width in [320,390,740,1024,1440]:fits(width,'restore')
        click('run');expect(page.locator('.marked')).to_have_count(3);expect(page.locator('.outcome h1')).to_contain_text('重复引用')
        for width in [320,360,390,430,640,730,820,830,980,1024,1366,1440]:fits(width,'preview')
        click('list');page.select_option('#filter','pending');expect(page.locator('.listline')).to_have_count(3)
        for width in [320,390,730,830,1024,1440]:fits(width,'filter')
        click('lang');expect(page.locator('#filter')).to_have_value('pending')
        click('home');page.reload();click('sample');click('toggle');fits(390,'mobile')
        screenshot('mobile-map');click('mark-group');click('preview');expect(page.locator('#projection')).to_be_in_viewport()
        print('PASS: local to static case handoff, mobile preview, localized tools and return, layout 320–1440, reduced motion',flush=True)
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
