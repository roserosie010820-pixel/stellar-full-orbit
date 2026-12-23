import os, sys, tempfile, subprocess, json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parents[1]
os.chdir(root)
local=root/'.local'/'tmp'; local.mkdir(parents=True,exist_ok=True)
os.environ.update(TEMP=str(local),TMP=str(local),TMPDIR=str(local))
tempfile.tempdir=str(local)
run=Path(tempfile.mkdtemp(dir=local,prefix='inspector-'))
print('Screens:',run.name,flush=True)
edge=os.environ.get('EDGE_PATH',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
cmd="import {createServer} from './server.mjs'; import {workspace} from './src/workspace.mjs'; const s=createServer(workspace(process.env.QA_ROOT));s.listen(0,'127.0.0.1',()=>console.log(`http://127.0.0.1:${s.address().port}`))"
service=subprocess.Popen(['node','--use-env-proxy','--input-type=module','-e',cmd],env={**os.environ,'QA_ROOT':str(run/'orders')},stdout=subprocess.PIPE,text=True)
try:
    url=service.stdout.readline().strip()
    assert url.startswith('http://127.0.0.1:')
    with sync_playwright() as p:
        ctx=p.chromium.launch_persistent_context(str(run/'profile'),executable_path=edge,headless=True,downloads_path=str(run),args=['--no-first-run','--disable-sync','--disable-background-networking','--disable-component-update'])
        page=ctx.pages[0]; page.set_default_timeout(7000)
        errors=[];requests=[]
        page.on('pageerror',lambda e: (print('Error',e),errors.append(str(e))))
        page.on('console',lambda m: print(m.text[:200]) if m.type=='error' else None)
        portable=(root/'inspector.html').as_uri()
        def protect(route):
            req=route.request
            if req.method=='POST':
                assert req.url==url+'/api/inspect' and list(req.post_data_json)==['hash']
                requests.append(req.post_data_json)
            if req.url==portable or req.url.startswith(url+'/'):
                route.continue_()
            else:
                errors.append('unexpected request'); route.abort()
        page.route('**/*',protect)
        def layout(state):
            for w in [1440,1100,990,865,801,800,700,520,421,390,360,320]:
                page.set_viewport_size({'width':w,'height':900})
                bad=page.evaluate('''() => [...document.querySelectorAll('button, .metrics, .target, .slip, .pair, .audit, .bar, .intro, .ref, .record, .group, .card, .outcome, .map, .line, .tag, .split, .brand, .case-panel, .wrap, body')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.id,n.scrollWidth,n.clientWidth])''')
                assert not bad,(state,w,bad)
                if w in (1440,390):page.screenshot(path=str(run/f'{state}-{w}.png'),full_page=True,animations='disabled')
            page.set_viewport_size({'width':1280,'height':900})
        page.goto(portable); expect(page.locator('.outcome h2')).to_contain_text('One payout')
        page.emulate_media(reduced_motion='reduce')
        assert page.locator('.signal').evaluate('e=>getComputedStyle(e).animationName')=='none'
        layout('inspect');page.locator('[data-line="5"]').press('Enter');expect(page.locator('#detail')).to_contain_text('INV-1043')
        page.locator('#next').press('Enter');expect(page.locator('.outcome')).to_contain_text('Two payouts')
        assert page.locator('.target').count()==2
        layout('distinct');page.click('#language');expect(page.locator('.outcome')).to_contain_text('两笔独立结算');layout('zh')
        page.click('#language');page.click('#next');page.click('#offline');page.click('#compare');expect(page.locator('#review-head')).to_contain_text('fields match')
        page.click('#nudge');expect(page.locator('#detail')).to_contain_text('0.0500001');layout('stroop')
        for button,name in [('report-json','report.json'),('memo','memo.txt'),('export','lines.csv'),('template','reference.csv')]:
            with page.expect_download() as item: page.click('#'+button)
            item.value.save_as(run/name)
        report=json.loads((run/'report.json').read_text('utf8'))
        assert report['summary']['exceptions']==1 and not report['authorization'] and report['checkedAt'] is None
        assert 'Amount differs' in (run/'memo.txt').read_text('utf8') and 'id:27258379311255553' in (run/'lines.csv').read_text('utf8')
        page.click('#missing');expect(page.locator('.results')).to_contain_text('Payments without a line');expect(page.locator('.results')).to_contain_text('0.15 / Paid to recipient 0.30');layout('missing')
        page.uncheck('#complete');expect(page.locator('#report')).to_be_hidden();page.click('#compare');expect(page.locator('.results')).to_contain_text('2/2')
        page.click('#different');expect(page.locator('.results')).to_contain_text('went elsewhere');layout('recipient')
        page.fill('#pin','');expect(page.locator('#report')).to_be_hidden();page.click('#compare');expect(page.locator('.results')).to_contain_text('3/3')
        page.locator('#file').set_input_files(run/'reference.csv');expect(page.locator('#csv')).to_have_value((run/'reference.csv').read_text('utf8'));page.click('#compare');expect(page.locator('.results')).to_contain_text('Reference, not an invoice')
        page.locator('#file').set_input_files(root/'examples'/'inspect-repeat.csv');expect(page.locator('#report')).to_be_hidden();page.click('#compare');expect(page.locator('.results')).to_contain_text('0/6');expect(page.locator('#nudge')).to_be_hidden()
        page.fill('#csv','bad');expect(page.locator('#result')).to_be_empty();page.click('#compare');expect(page.locator('#error')).to_contain_text('Expected seven')
        page.fill('#hash','bad');page.click('#lookup');expect(page.locator('#current')).to_contain_text('Not verified');expect(page.locator('#bill')).to_be_hidden()
        assert not requests and not errors,(requests,errors)
        print('PASS portable, 12 widths, keyboard, EN/ZH, CSV import, 4 downloads, one stroop, full vs scoped coverage, independent recipient, reference guard, invalidation; no lookup',flush=True)
        page.goto(url+'/#receipt');page.click('.inspector');expect(page.locator('.outcome')).to_contain_text('One payout')
        page.click('#bring');page.click('#paste-example')
        if '--live' in sys.argv:
            page.click('#lookup');expect(page.locator('#current')).to_contain_text('Horizon + envelope',timeout=45000);page.click('#load-example');page.click('#compare');expect(page.locator('.results')).to_contain_text('3/3')
            assert len(requests)==1
            layout('live');print('PASS read-only Testnet hash, envelope, 3 synthetic invoice lines',flush=True)
        page.route('**/api/inspect',lambda route:route.fulfill(status=502,body='{}'))
        page.click('#lookup');expect(page.locator('#current')).to_contain_text('Not verified');expect(page.locator('#report')).to_be_hidden();expect(page.locator('#loaded')).to_be_empty();expect(page.locator('#bill')).to_be_hidden()
        assert not errors,errors
        assert page.evaluate("fetch('/api/runs').then(r=>r.json())")==[]
        print('PASS local route, lookup failure clears prior evidence, no order or payment created',flush=True)
        ctx.close()
finally:
    service.terminate();service.wait(timeout=10)
