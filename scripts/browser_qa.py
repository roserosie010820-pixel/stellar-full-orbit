# Optional local QA: use an existing Playwright + Edge, never install browsers.
import os, subprocess, json, tempfile, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

live = '--offline' not in sys.argv
root = Path(__file__).resolve().parents[1]
os.chdir(root)
local = root / '.local' / 'tmp'
local.mkdir(parents=True, exist_ok=True)
(root / 'evidence').mkdir(exist_ok=True)
os.environ.update(TEMP=str(local), TMP=str(local), TMPDIR=str(local))
tempfile.tempdir = str(local)
work = Path(tempfile.mkdtemp(dir=local))
screens = root/'evidence' if '--refresh-screens' in sys.argv else work
edge = os.environ.get('EDGE_PATH', r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
proof = json.loads((root / 'evidence' / 'a93b5640-e787-4059-8e83-ac6d4d483d19.json').read_text(encoding='utf-8-sig'))
order_dir = work / 'orders'
order_dir.mkdir()
(order_dir / f"{proof['analysis']['report']['id']}.json").write_text(json.dumps(proof), encoding='utf-8')
script = "import {createServer} from './server.mjs';import {workspace} from './src/workspace.mjs';const s=createServer(workspace(process.env.QA_ROOT));s.listen(0,'127.0.0.1',()=>console.log(`http://127.0.0.1:${s.address().port}`))"
service = subprocess.Popen(['node','--use-env-proxy','--input-type=module','-e',script], stdout=subprocess.PIPE, text=True, env={**os.environ,'QA_ROOT':str(work/'orders')})
try:
    url = service.stdout.readline().strip()
    assert url.startswith('http://127.0.0.1:')
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(work/'profile'), executable_path=edge, headless=True, downloads_path=str(work/'downloads'), args=['--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync'])
        page = ctx.pages[0]
        page.set_default_timeout(10000)
        errors=[]
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url+'/') or route.request.url == (root / 'receipt-lab.html').as_uri() else route.abort())
        def stop_settlement(route):
            errors.append('Unexpected settlement attempt')
            route.abort()
        page.route('**/api/settle',stop_settlement)
        page.set_viewport_size({'width':1440,'height':1000})
        # File-only exercise first, before requesting any local server assets.
        lab = root / 'receipt-lab.html'
        page.goto(lab.as_uri())
        expect(page.locator('#hold')).to_be_visible()
        page.locator('#hold').press('Enter')
        expect(page.locator('#response')).to_contain_text('Two errors cancel out')
        page.click('#next')
        expect(page.locator('#opid')).to_have_text('27258379311255555')
        page.click('#next')
        expect(page.locator('#over')).to_have_text('0.15')
        expect(page.locator('#under')).to_have_text('0.15')
        page.click('#language')
        expect(page.locator('#outcome')).to_have_text('存在重复项')
        page.click('#clean')
        expect(page.locator('#outcome')).to_have_text('三项全部匹配')
        for button, name in [('csv-a','A.csv'), ('csv-b','B.csv'), ('json','lab.json')]:
            with page.expect_download() as item:
                page.click('#'+button)
            item.value.save_as(work/name)
        page.goto(url+'/#batch')
        page.click('#batch-upload')
        page.locator('#batch-proofs').set_input_files(work/'lab.json')
        page.locator('#batch-bills').set_input_files([work/'A.csv', work/'B.csv'])
        page.click('#batch-run')
        expect(page.locator('.batch-files')).to_contain_text('A.csv')
        expect(page.locator('.batch-stats')).to_contain_text('All matched')
        print('PASS offline receipt lab: linked signature check, EN/ZH, split CSVs + proof imported into Batch')
        page.goto('about:blank')
        page.goto(url+'#review')
        page.locator('#settle').wait_for()
        assert 'Juniper' in page.inner_text('#report') and '$1,035' in page.inner_text('#report')
        assert '0.10 XLM' in page.inner_text('#budget') and 'Blocked' in page.inner_text('#budget')
        for width, height in [(1440,1000),(1024,900),(820,1050),(390,844),(320,765)]:
            page.set_viewport_size({'width': width, 'height':height})
            overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
            assert overflow <= 0, (width,overflow)
            if width in (1440,390): page.screenshot(path=str(screens / f'workspace-{width}.png'),full_page=True)
            print(f'PASS {width}px: no page overflow')
        page.set_viewport_size({'width':390,'height':844})
        page.click('#edit'); page.click('[data-cap="0.2999999"]'); page.click('#analyze')
        page.locator('.empty').wait_for()
        assert '0.1499999 XLM' in page.inner_text('.refund') and not page.locator('#report table').count() and page.locator('#meter tbody tr').count()==2
        page.click('#edit'); page.click('[data-cap="0.55"]'); page.click('#analyze')
        page.locator('details[open]').wait_for()
        assert '$1,043.75' in page.inner_text('#report')
        page.click('#settle'); page.locator('#review-only').wait_for(); assert not page.locator('#approve').count(); page.click('#dismiss')
        print('PASS narrow viewport: 1 stroop short, stress, payment review only (no funds moved)')
        page.click('#verify-tab'); page.click('#load-demo-proof')
        expect(page.locator('#chosen')).to_contain_text('public synthetic Testnet')
        page.click('#recheck')
        expect(page.locator('#verdict')).to_contain_text('Recalculation passed')
        expect(page.locator('#verdict')).to_contain_text('Ledger inclusion and fees not checked')
        if live:
            page.click('#onchain'); page.locator('.verdict b').wait_for(timeout=80000)
            assert 'Both transactions confirmed' in page.inner_text('#verdict')
            assert '0.30 XLM due' in page.inner_text('#verdict') and '0.10 unused' in page.inner_text('#verdict')
            print('PASS one-click public Testnet proof load and read-only Horizon recheck')
        page.click('#dismiss')
        page.set_viewport_size({'width':1280,'height':900})
        with page.expect_download() as download: page.click('#export')
        path = work/'report.json'; download.value.save_as(str(path))
        bundle=json.loads(path.read_text(encoding='utf8'))
        page.click('#verify-tab'); page.locator('#proof-picker').set_input_files(str(path)); expect(page.locator('#chosen')).to_contain_text('report.json'); page.click('#recheck')
        page.locator('.verdict').wait_for()
        assert 'Recalculation passed' in page.inner_text('#verdict')
        bundle['analysis']['report']['due']='0.01'
        altered=work/'altered.json'; altered.write_text(json.dumps(bundle),encoding='utf8')
        page.locator('#proof-picker').set_input_files(str(altered)); expect(page.locator('#chosen')).to_contain_text('altered.json'); page.click('#recheck'); page.locator('#error').wait_for()
        assert 'mismatch' in page.inner_text('#error')
        page.click('#dismiss'); page.reload(); page.locator('#settle').wait_for(); page.click('#history-tab'); page.locator('.past').first.click(); page.locator('details[open]').wait_for()
        print('PASS download, import, recompute, detect tampering, reopen history')
        with page.expect_download() as download: page.click('#template')
        f=work/'quotes.csv'; download.value.save_as(str(f))
        with page.expect_file_chooser() as picker: page.click('#import')
        picker.value.set_files(str(f)); expect(page.locator('#csv')).to_have_value(re.compile('Juniper'))
        page.fill('#csv',f.read_text(encoding='utf8').replace('100,10.20','101,10.20'))
        page.click('#analyze'); page.locator('#error').wait_for(); assert 'Quantities differ' in page.inner_text('#error')
        page.click('#load-example'); page.click('#analyze'); page.locator('#dialog').wait_for(state='hidden')
        assert not errors,errors
        print('PASS CSV upload, validation error and recovery. No page exceptions.')
        order_id = proof['analysis']['report']['id']
        page.click('#history-tab')
        page.locator(f'.past[data-id="{order_id}"]').click()
        expect(page.locator('#summary')).to_contain_text(order_id[:8].upper())
        page.locator('#summary .tag').wait_for()
        assert 'verify online' in page.inner_text('.tag').lower()
        if live:
            page.click('#settle')
            page.locator('.verdict b').wait_for(timeout=80000)
            assert 'Both transactions confirmed' in page.inner_text('.verdict')
            assert page.inner_text('.tag') == 'Confirmed now'
            print('PASS live Testnet receipt recheck from UI; proof changes to Confirmed now')
            page.click('#dismiss')
        page.click('#invoice-tab')
        page.mouse.move(1,1)
        expect(page.locator('.score')).to_contain_text('0.35 XLM')
        expect(page.locator('#invoice-status')).to_contain_text('Not checked online')
        assert page.locator('.bill-table .flag').count() == 2
        assert 'Duplicate' in page.inner_text('.bill-table') and 'Blocked by cap' in page.inner_text('.bill-table')
        for width,height in [(1440,1000),(1024,900),(820,1050),(390,844),(320,765)]:
            page.set_viewport_size({'width':width,'height':height})
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),width
            if width in (1440,390):
                page.screenshot(path=str(screens/f'invoice-{width}.png'), full_page=True)
        print('PASS invoice at five widths; saved ledger claims not trusted')
        page.click('#signed-review')
        expect(page.locator('.review-lead')).to_contain_text('Juniper')
        expect(page.locator('.digest-line')).to_have_text(proof['analysis']['fingerprint'])
        assert 'Not billed' in page.inner_text('.signed-calls')
        with page.expect_download() as signed: page.click('#signed-download')
        signed_path = work/'signed-proof.json'; signed.value.save_as(str(signed_path))
        assert json.loads(signed_path.read_text(encoding='utf8'))==proof
        page.click('#dismiss')
        page.click('#dispute-note')
        assert 'Payment not confirmed' in page.inner_text('.note-copy')
        with page.expect_download() as draft: page.click('#note-download')
        draft_path = work/'draft.txt'; draft.value.save_as(str(draft_path))
        note = draft_path.read_text(encoding='utf8')
        assert 'Row 5 / dedupe: Duplicate' in note and 'Row 6 / stress: Blocked by cap' in note
        assert 'Juniper' not in note and '0.35 XLM' in note and proof['plan']['close']['hash'] in note
        page.click('#dismiss')
        print('PASS exact signed review export + privacy-minimized human dispute note')
        page.click('[data-example="equal-total"]')
        expect(page.locator('.score')).to_contain_text('Totals agree, but the charges do not.')
        expect(page.locator('.bill-numbers')).to_contain_text('Underbilled')
        page.click('[data-example="corrected"]')
        expect(page.locator('.score')).to_contain_text('All line items match')
        assert page.locator('#dispute-note').count()==0
        page.click('#invoice-import')
        with page.expect_download() as template: page.click('#bill-template')
        expected=work/'expected.csv'; template.value.save_as(str(expected))
        assert expected.read_text(encoding='utf8') == (root/'examples'/'corrected.csv').read_text(encoding='utf8')
        page.locator('#invoice-proof').set_input_files(str(altered))
        page.locator('#bill-file').set_input_files(str(expected))
        page.click('#compare-bill'); page.locator('#error').wait_for()
        assert 'mismatch' in page.inner_text('#error')
        page.locator('#invoice-proof').set_input_files(str(root/'evidence'/f'{order_id}.json'))
        page.locator('#bill-file').set_input_files(str(root/'examples'/'overbill.csv'))
        page.click('#compare-bill'); expect(page.locator('.bill-table')).to_contain_text('Imported bill')
        expect(page.locator('.score')).to_contain_text('0.35 XLM')
        print('PASS equal-total dispute, correction, CSV template, proof mismatch and real file import')
        if live:
            page.click('#invoice-live')
            expect(page.locator('#invoice-status')).to_contain_text('Confirmed on Testnet',timeout=80000)
            assert '6343156 and 6343157' in page.inner_text('.bill-trace')
            assert 'Do not pay again' in page.inner_text('.bill-outcome')
            print('PASS live invoice -> both ledger records -> no second payment')
        with page.expect_download() as export: page.click('#invoice-export')
        out=work/'audit.json'; export.value.save_as(str(out)); text=out.read_text(encoding='utf8')
        audit=json.loads(text)
        assert audit['online'] == live and audit['excess']=='0.35' and not audit['matches']
        assert 'Juniper' not in text and 'envelope' not in text and 'vendor,line' not in text
        def fail_refresh(route):
            if route.request.post_data_json.get('online'):
                route.fulfill(status=502,json={'error':'QA: Horizon unavailable'})
            else: route.continue_()
        page.route('**/api/invoice',fail_refresh)
        page.click('#invoice-live')
        expect(page.locator('#invoice-error')).to_contain_text('QA: Horizon unavailable')
        expect(page.locator('#invoice-status')).to_contain_text('Not checked online')
        page.click('#review-tab'); page.click('#try-invoice'); page.reload()
        expect(page.locator('.score')).to_contain_text('0.35 XLM')
        assert not errors,errors
        page.goto('about:blank')
        page.goto(url+'#invoice')
        expect(page.locator('.bill-heading')).to_be_visible()
        expect(page.locator('.score')).to_contain_text('0.35 XLM')
        assert not errors,errors
        print('PASS minimal audit export, simulated 502 removes live state, invoice deep link, no payment request or JS errors')
        before=page.evaluate("fetch('/api/runs').then(r=>r.json())")
        page.click('#invoice-import');page.click('#usage-switch')
        page.locator('#order-file').set_input_files(str(root/'examples'/'order.json'))
        page.locator('#provider-file').set_input_files(str(root/'examples'/'provider.json'))
        page.fill('#trusted-key', proof['plan']['parties']['provider']);page.click('#usage-check')
        expect(page.locator('#error')).to_contain_text('expected public key')
        page.fill('#trusted-key','GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2')
        page.click('#usage-check');expect(page.locator('#usage-result')).to_contain_text('Disputed charges')
        assert page.locator('#usage-result .flag').count()==2
        page.click('#usage-revision');expect(page.locator('#usage-result')).to_contain_text('Charges match')
        with page.expect_download() as findings: page.click('#usage-export')
        f=work/'usage-findings.json';findings.value.save_as(str(f));data=json.loads(f.read_text(encoding='utf8'))
        assert data['matches'] and not data['authorization'] and not data['online'] and 'Juniper' not in str(data)
        assert not data['original']['matches']
        page.fill('#trusted-key','');expect(page.locator('#usage-result')).to_be_empty()
        page.click('#dismiss');assert page.evaluate("fetch('/api/runs').then(r=>r.json())")==before
        print('PASS separate buyer/provider uploads, mandatory signer pin, revision, minimal export, no history writes')
        page.click('#try-hold')
        expect(page.locator('#meter')).to_contain_text('Payment on hold')
        expect(page.locator('#settle')).to_be_disabled()
        assert 'Same total, wrong charges.' in page.inner_text('.meter-result')
        assert '0.05 XLM overbilled' in page.inner_text('.meter-result')
        assert page.locator('#meter .flag').count() == 2
        for width,height in [(1440,1000),(1024,900),(820,1050),(390,844),(320,765)]:
            page.set_viewport_size({'width':width,'height':height})
            page.evaluate('window.scrollTo(0,0)')
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),width
            assert page.locator('#meter table').evaluate('t=>t.offsetWidth <= t.parentElement.clientWidth + 1'),width
            if width in (1440,390): page.screenshot(path=str(screens/f'hold-{width}.png'),full_page=True,animations='disabled')
        page.set_viewport_size({'width':1280,'height':900})
        page.click('#meter-refs summary')
        with page.expect_download() as raw: page.click('#download-meter')
        provider_path = work/'provider.json'; raw.value.save_as(str(provider_path))
        provider_json = json.loads(provider_path.read_text(encoding='utf8'))
        assert len(provider_json['events']) == 3 and len(provider_json['statements']) == 2
        assert 'Juniper' not in str(provider_json)
        with page.expect_download() as request: page.click('#download-request')
        request_path = work/'request.json'; request.value.save_as(str(request_path))
        detached = subprocess.run(['node','scripts/usage.mjs',str(request_path),str(provider_path),provider_json['provider']],capture_output=True,timeout=12)
        assert detached.returncode==2 and json.loads(detached.stdout)['excess']=='0.05'
        page.click('#meter-refs summary')
        with page.expect_download() as held: page.click('#export')
        held_path = work/'held.json'; held.value.save_as(str(held_path))
        original = json.loads(held_path.read_text(encoding='utf8'))
        assert 'plan' not in original and 'gate' not in original
        assert original['analysis']['meter']['provider'] == provider_json['provider']
        page.click('#verify-tab'); page.click('#recheck')
        expect(page.locator('#verdict')).to_contain_text('payment on hold')
        expect(page.locator('#verdict')).to_contain_text('No buyer payment signed')
        expect(page.locator('#onchain')).to_be_disabled()
        changed = json.loads(held_path.read_text(encoding='utf8'))
        changed['analysis']['meter']['statements'][0]['charges'][0]['amount']='0.06'
        fake=work/'changed.json'; fake.write_text(json.dumps(changed),encoding='utf8')
        page.locator('#proof-picker').set_input_files(str(fake)); expect(page.locator('#chosen')).to_contain_text('changed.json')
        page.click('#recheck'); expect(page.locator('#error')).to_contain_text('Invalid provider signature')
        page.click('#dismiss');page.click('#correct-bill')
        expect(page.locator('#meter')).to_contain_text('Correction matched')
        expect(page.locator('#settle')).to_be_enabled()
        assert 'Not paid' in page.inner_text('.meter-result')
        with page.expect_download() as revised: page.click('#export')
        new_path=work/'corrected.json';revised.value.save_as(str(new_path))
        fixed=json.loads(new_path.read_text(encoding='utf8'))
        assert 'plan' not in fixed and 'receipts' not in fixed
        assert fixed['analysis']['meter']['active']==1
        assert fixed['analysis']['report']==original['analysis']['report']
        assert fixed['analysis']['meter']['statements']==original['analysis']['meter']['statements']
        assert fixed['analysis']['fingerprint']!=original['analysis']['fingerprint']
        page.click('#earlier summary'); assert page.locator('#earlier .flag').count()==2
        page.click('#settle'); expect(page.locator('#content')).to_contain_text(provider_json['provider']); expect(page.locator('#review-only')).to_contain_text('Settlement disabled'); page.click('#dismiss')
        page.reload(); page.click('#history-tab');page.locator('.past').first.click()
        expect(page.locator('.meter-result')).to_contain_text('Correction matched')
        page.click('#edit');page.select_option('#provider-mode','retry');page.click('#analyze')
        expect(page.locator('.meter-result')).to_contain_text('Payment on hold')
        assert '0.35 XLM' in page.inner_text('.meter-totals') and page.locator('#meter .flag').count()==1
        page.reload();expect(page.locator('#settle')).to_contain_text('Run metered review'); page.click('#settle')
        expect(page.locator('#meter')).to_contain_text('Charges matched')
        assert '0.30 XLM' in page.inner_text('.meter-totals') and not page.locator('#meter .flag').count()
        assert not errors,errors
        print('PASS provider subprocess -> signed, equal-total hold (5 widths), detached export, tamper rejection, linked correction, history, retry and clean run; no settlement request')
        start_history=page.evaluate("fetch('/api/runs').then(r=>r.json())")
        page.click('#invoice-tab');page.click('.batch-link')
        expect(page.locator('.batch-stats')).to_contain_text('3 shared operations')
        assert page.locator('.op-review').count()==3 and page.locator('.claim').count()==6
        assert page.inner_text('.batch-files').count('Matches on its own')==2
        page.mouse.move(1,1)
        for width,height in [(1440,1000),(1151,860),(1024,900),(971,860),(900,900),(821,910),(820,1050),(621,870),(491,844),(390,844),(320,765)]:
            page.set_viewport_size({'width':width,'height':height})
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),width
            assert page.evaluate("[...document.querySelectorAll('#batch-view button, nav button,.op-row,.claim,.file-line,.batch-stats')].every(e=>e.scrollWidth<=e.clientWidth+1)"),width
            if width in (1440,390): page.screenshot(path=str(screens/f'batch-{width}.png'),full_page=True)
        page.click('#verify-tab');expect(page.locator('#chosen')).to_contain_text('A93B5640');page.click('#dismiss')
        if live:
            page.click('[data-trace]')
            expect(page.locator('.op-live')).to_contain_text('6343157 · 5 operations confirmed',timeout=100000)
            assert page.locator('.op-id').count()==5 and page.locator('.op-row .op-id').count()==3
            assert page.locator('.op-row .op-id').first.inner_text().strip()=='27243651868426241'
            for width,height in [(1440,1000),(1024,900),(390,844),(320,765)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),width
                if width in (1440,390): page.screenshot(path=str(screens/f'trace-{width}.png'),full_page=True)
            print('PASS real Horizon close operation IDs: three tool charges, refund and account merge')
        page.route('**/api/trace',lambda route: route.fulfill(status=502,content_type='application/json',body='{"error":"Unavailable"}'))
        page.click('[data-trace]');expect(page.locator('.op-live')).to_contain_text('Not confirmed online')
        assert not page.locator('.op-id').count()
        page.unroute('**/api/trace')
        page.click('[data-batch="partial"]');expect(page.locator('.batch-stats')).to_contain_text('1 shared operation')
        assert not page.inner_text('.op-live')
        assert page.locator('.op-review').count()==1 and 'Rank delivered costs' in page.inner_text('.op-review')
        page.click('[data-batch="offset"]');expect(page.locator('.batch-heading')).to_contain_text('Same total. Different work.')
        assert page.locator('.batch-stats b').all_text_contents()==['2 shared operations','0.30 XLM','0.30 XLM','0.15 XLM','0.15 XLM']
        expect(page.locator('.op-row').last).to_contain_text('No claim')
        page.locator('#paid-replay').press('Enter')
        expect(page.locator('#paid-outcome')).to_contain_text('Bill still needs review.')
        expect(page.locator('#paid-outcome')).to_contain_text('0.01 Test XLM')
        page.locator('.paid-refs summary').press('Enter')
        expect(page.locator('.paid-refs')).to_contain_text('1e6c19bbf0579c60d28fb2b13252d5eb7d6e90fb4975ea49efe02dfd2c7029f2')
        for width in (320,390,620,820,821,1024,1440):
            page.set_viewport_size({'width':width,'height':950})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            assert page.locator('.paid-audit').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
            if width in (390,1440):
                page.locator('.paid-refs summary').click()
                page.mouse.move(0,0)
                page.evaluate("document.activeElement.blur(); window.scrollTo({top:0,behavior:'instant'})")
                page.wait_for_function("window.scrollY === 0")
                page.screenshot(path=str(screens/f'paid-audit-{width}.png'),full_page=True,animations='disabled')
                page.locator('.paid-refs summary').click()
        page.route('**/api/mpp-proof', lambda route: route.fulfill(status=500,json={'error':'Unavailable'}))
        page.click('#paid-replay')
        expect(page.locator('#paid-outcome')).to_contain_text('Not verified')
        expect(page.locator('.paid-refs')).to_have_count(0)
        page.unroute('**/api/mpp-proof')
        page.click('[data-file="1"]')
        expect(page.locator('.paid-audit')).to_have_count(0)
        page.goto(url+'/#paid-audit')
        expect(page.locator('#paid-replay')).to_be_visible()
        expect(page.locator('#paid-outcome')).to_be_empty()
        print('PASS MPP replay: keyboard, seven widths, matching fee, failure clears, exclusions hide, deep link, no payment')
        page.click('[data-batch="split"]');expect(page.locator('.batch-stats')).to_contain_text('All matched')
        assert page.locator('.op-review').count()==0
        expect(page.locator('.paid-audit')).to_have_count(0)
        page.click('[data-batch="reissue"]');expect(page.locator('.batch-stats')).to_contain_text('3 shared operations')
        page.click('[data-file="1"]');expect(page.locator('.batch-stats')).to_contain_text('All matched')
        assert page.locator('[data-file="0"]').is_disabled()
        expect(page.locator('.resolution')).to_contain_text('Originally 0.60')
        with page.expect_download() as review: page.click('#batch-export')
        decision=work/'batch.json';review.value.save_as(str(decision))
        raw=decision.read_text(encoding='utf8');result=json.loads(raw)
        assert not result['online'] and not result['authorization'] and result['summary']['matches']
        assert result==json.loads((root/'examples'/'review.json').read_text(encoding='utf8'))
        assert result['original']['overlaps']==3 and len(result['priorOperations'])==3
        assert not any(s in raw for s in ['.csv','Juniper','units,unit','envelope','Q-202'])
        with page.expect_download() as dl: page.click('#batch-csv')
        extract=work/'review.csv';dl.value.save_as(str(extract))
        assert 'excluded_file' in extract.read_text(encoding='utf8')
        page.click('[data-file="1"]');expect(page.locator('.batch-stats')).to_contain_text('3 shared operations')
        page.click('#batch-upload');page.locator('#batch-proofs').set_input_files(str(signed_path))
        bills=[str(root/'examples'/n) for n in ['reissued.csv','corrected.csv']]
        page.locator('#batch-bills').set_input_files(bills);page.click('#batch-run')
        expect(page.locator('.batch-files')).to_contain_text('Local files')
        page.click('#batch-replay');page.locator('#past-review').set_input_files(str(decision));page.click('#batch-run')
        expect(page.locator('.resolution')).to_contain_text('Review reproduced')
        expect(page.locator('.batch-stats')).to_contain_text('All matched')
        result['summary']['billed']='0.4'
        damaged=work/'bad-review.json';damaged.write_text(json.dumps(result),encoding='utf8')
        page.click('#batch-replay');page.locator('#past-review').set_input_files(str(damaged));page.click('#batch-run')
        expect(page.locator('#error')).to_contain_text('Replay mismatch');page.click('#dismiss')
        page.click('#batch-upload');page.locator('#batch-proofs').set_input_files(str(altered))
        page.locator('#batch-bills').set_input_files(bills);page.click('#batch-run')
        expect(page.locator('#error')).to_contain_text('intact, signed');page.click('#dismiss')
        page.reload();expect(page.locator('.batch-stats')).to_contain_text('3 shared operations')
        assert page.evaluate("fetch('/api/runs').then(r=>r.json())")==start_history
        assert not errors,errors
        print('PASS batch: 11 widths, overlapping / split / partial, exclude & undo, local import, private exports, replay in different order, altered proof and decision rejected; history unchanged')
        page.goto('about:blank');page.goto(url+'/#receipt')
        expect(page.locator('#receipt-state')).to_contain_text('Not checked online')
        expect(page.locator('#receipt-title')).to_contain_text('Two charges were wrong.')
        expect(page.locator('.receipt-truth')).to_contain_text('Synthetic work data')
        expect(page.locator('.receipt-actions .inspector')).to_have_css('color','rgb(255, 255, 255)')
        assert page.locator('.receipt-flow [data-step]').count()==3
        assert page.locator('#receipt-view tbody tr').count()==3
        assert page.locator('#receipt-view .changed').count()==2
        assert page.locator('#receipt-view .paid-phase').count()==2
        assert '0.30' in page.inner_text('#receipt-view tfoot')
        for width in [1440,1151,1024,971,900,821,820,621,491,390,320]:
            page.set_viewport_size({'width':width,'height':950});page.mouse.move(0,0)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            assert page.evaluate("[...document.querySelectorAll('#receipt-view button,nav,nav button,#receipt-view table,#receipt-view td')].every(e=>e.scrollWidth<=e.clientWidth+1)"),width
            if width in [1440,390]:page.screenshot(path=str(screens/f'receipt-{width}.png'),full_page=True,animations='disabled')
        page.emulate_media(reduced_motion='reduce')
        assert page.locator('.receipt-intro').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
        assert page.locator('.receipt-step').first.evaluate('(e)=>parseFloat(getComputedStyle(e).transitionDuration)<0.001')
        page.emulate_media(reduced_motion='no-preference')
        for i in [1,2,0]:
            step=page.locator(f'.receipt-flow [data-step="{i}"]');step.focus();page.keyboard.press('Enter')
            expect(step).to_have_attribute('aria-pressed','true')
            expect(page.locator(f'#receipt-view tbody tr:nth-child({i+1}) [data-step]')).to_have_attribute('aria-pressed','true')
            expect(page.locator('#step-proof a')).to_have_attribute('href','https://horizon-testnet.stellar.org/operations/'+str(27258379311255553+i))
        page.click('#binding summary')
        expect(page.locator('#binding')).to_contain_text('48b55ca725489610c2044c5b525ae948775c3b4993cea8123476f5be5f256dd3')
        assert page.locator('#binding dt').all_text_contents()[-2:] == ['Refund · 0.10 XLM', 'Account merge · 0.00 extra XLM']
        expect(page.locator('#binding dd a').last).to_have_attribute('href', 'https://horizon-testnet.stellar.org/operations/27258379311255557')
        assert page.locator('#binding a').count()==2
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.click('#binding summary');page.click('#verify-tab');expect(page.locator('#chosen')).to_contain_text('15B679AD');page.click('#dismiss')
        if live:
            page.click('#receipt-check');expect(page.locator('#receipt-state')).to_contain_text('2 transactions, 5 operations',timeout=100000)
        page.route('**/api/receipt/live',lambda route:route.fulfill(status=502,json={'error':'Unavailable'}))
        page.click('#receipt-check');expect(page.locator('#receipt-state')).to_contain_text('Not confirmed online')
        assert page.locator('#receipt-state.confirmed').count()==0
        page.unroute('**/api/receipt/live')
        with page.expect_download() as download:page.click('#receipt-save')
        downloaded=work/'corrected-v2.json';download.value.save_as(str(downloaded))
        assert json.loads(downloaded.read_text(encoding='utf8'))==json.loads((root/'evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json').read_text(encoding='utf8'))
        for label,expected_text in [('original','Totals agree'),('corrected','All line items match')]:
            page.click('#receipt-invoice');expect(page.locator('#proof-file')).to_contain_text('15B679AD')
            page.locator('#bill-file').set_input_files(str(root/'examples'/f'v2-{label}.csv'));page.click('#compare-bill')
            expect(page.locator('.score')).to_contain_text(expected_text);expect(page.locator('.bill-table')).to_contain_text('15B679AD')
            page.click('#signed-review');expect(page.locator('#content')).to_contain_text('provider bill and report');page.click('#dismiss')
            page.click('#receipt-tab');expect(page.locator('#receipt-state')).to_contain_text('Archive only')
        page.click('#receipt-batch');expect(page.locator('#claims-title')).to_have_text('No prior claims found')
        expect(page.locator('.batch-stats')).to_contain_text('All matched')
        expect(page.locator('#record-claims')).to_have_text('Record 3 fees')
        page.locator('#record-claims').press('Enter');expect(page.locator('#confirm-claims')).to_be_visible()
        page.locator('#confirm-claims').press('Enter')
        expect(page.locator('#claims-feedback')).to_contain_text('No payment was made')
        assert page.locator('#toast').is_hidden()
        expect(page.locator('#later-bill')).to_be_visible();page.click('#later-bill')
        expect(page.locator('#claims-title')).to_contain_text('3 fees already recorded')
        expect(page.locator('.batch-stats')).to_contain_text('Lines match here')
        page.click('[data-batch="repeat"]');expect(page.locator('.batch-stats')).to_contain_text('3 shared operations')
        expect(page.locator('.batch-files')).to_contain_text('v2-reissued.csv')
        assert page.locator('[data-trace]').count()==1
        page.click('[data-batch=separate]');expect(page.locator('.batch-stats')).to_contain_text('Check repeated work')
        expect(page.locator('.work-notice')).to_contain_text('Buyer accounts: 2 · Tool accounts: 2')
        for width in [1440,390]:
            page.set_viewport_size({'width':width,'height':960});page.mouse.move(1,1)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            page.screenshot(path=str(screens/f'work-{width}.png'), full_page=True)
        page.click('#work-note');expect(page.locator('#content')).to_contain_text('Was the repeat intentional?')
        with page.expect_download() as dl: page.click('#save-question')
        question=work/'question.txt';dl.value.save_as(str(question));text=question.read_text(encoding='utf8')
        assert all(k in text for k in [proof['plan']['close']['hash'],json.loads(downloaded.read_text(encoding='utf8'))['plan']['close']['hash']])
        assert not any(k in text for k in ['.csv','Juniper','envelope','unit_usd','Q-202'])
        page.click('#dismiss')
        with page.expect_download() as dl: page.click('#batch-export')
        advisory=work/'advisory.json';dl.value.save_as(str(advisory));report=json.loads(advisory.read_text(encoding='utf8'))
        assert report['summary']['matches'] and report['repeatedWork'][0]['buyers']==2 and not report['authorization']
        page.click('[data-file="0"]');expect(page.locator('.batch-stats')).to_contain_text('3 findings')
        expect(page.locator('.work-notice')).to_have_count(1)
        page.click('#batch-replay');page.locator('#past-review').set_input_files(str(advisory));page.click('#batch-run')
        expect(page.locator('.resolution')).to_contain_text('Review reproduced')
        expect(page.locator('.batch-stats')).to_contain_text('Check repeated work')
        print('PASS repeat-work advisory, sanitized question, exclusion and full review replay')
        expect(page.locator('[data-trace]')).to_have_count(2);expect(page.locator('.op-row')).to_have_count(6)
        page.click('#verify-tab');assert page.locator('[data-proof]').count()==2;page.click('[data-proof="1"]');expect(page.locator('#chosen')).to_contain_text('15B679AD');page.click('#dismiss')
        page.route('**/api/receipt',lambda route:route.fulfill(status=400,json={'error':'Bad file'}))
        page.click('#receipt-tab');page.wait_for_selector('#receipt-retry');assert page.locator('#receipt-save').count()==0
        page.unroute('**/api/receipt');page.click('#receipt-retry');expect(page.locator('#receipt-state')).to_contain_text('Archive only')
        assert page.evaluate("fetch('/api/runs').then(r=>r.json())")==start_history
        assert not errors,errors
        print('PASS v2 receipt: 11 widths, keyboard, 5 IDs, archive, offline recovery, proof export, two 0.60 batches, no history or settlement writes; live:',live)
        page.emulate_media(reduced_motion='reduce')
        for width in [1440,390]:
            page.set_viewport_size({'width':width,'height':900})
            page.mouse.move(0,0)
            page.goto('about:blank');page.goto(url+'/#receipt')
            expect(page.locator('#receipt-try')).to_be_visible()
            assert page.locator('#receipt-try').bounding_box()['y']<780
            page.locator('#receipt-try').focus();page.keyboard.press('Enter')
            expect(page.locator('#exercise')).to_be_focused()
            expect(page.locator('#meter')).to_contain_text('Payment on hold')
            expect(page.locator('#settle')).to_be_disabled()
            expect(page.locator('#correct-bill')).to_have_count(0)
            assert page.locator('#exercise').bounding_box()['y']>=page.locator('header').bounding_box()['height']
            def export_json(selector,name):
                with page.expect_download() as dl:page.click(selector)
                path=work/name;dl.value.save_as(str(path));return json.loads(path.read_text(encoding='utf8'))
            note=export_json('#dispute-note','dispute.json')
            assert len(note['findings'])==2 and not note['authorization'] and not any(s in str(note) for s in ['Juniper','unit_usd','outputHash','signature'])
            def review_widths(phase):
                for w in [1440,1151,1024,971,900,821,820,621,491,390,320]:
                    page.set_viewport_size({'width':w,'height':900})
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(phase,w)
                    assert page.evaluate("[...document.querySelectorAll('#meter button,#exercise li,header nav')].every(e=>e.scrollWidth<=e.clientWidth+1)"),(phase,w)
                page.set_viewport_size({'width':width,'height':900})
                page.mouse.move(0,0);page.evaluate('window.scrollTo(0,0)')
                if phase=='proposal':
                    expect(page.locator('#toast')).to_be_hidden(timeout=6000)
                    page.screenshot(path=str(screens/f'proposal-{width}.png'),full_page=True,animations='disabled')
            page.click('#meter-refs summary')
            first=export_json('#download-meter','signed-first.json')
            order=export_json('#download-request','buyer-request.json')
            page.click('#meter-refs summary')
            review_widths('held')
            held=export_json('#export','local-original.json')
            assert len(held['analysis']['meter']['statements'])==1 and 'dispute' not in held and 'gate' not in held
            assert note['original']==held['analysis']['fingerprint'] and note['order']==held['analysis']['report']['id']
            assert note['order']!='15b679ad-09ad-4890-99c6-a74d506dddbb'
            page.locator('#request-bill').focus();page.keyboard.press('Enter')
            expect(page.locator('#meter')).to_contain_text('Signed revision ready');expect(page.locator('#exercise')).to_be_focused()
            expect(page.locator('#summary .tag')).to_contain_text('On hold');expect(page.locator('#settle')).to_be_disabled()
            expect(page.locator('#meter-refs')).to_contain_text('Linked correction')
            page.click('#earlier summary');assert page.locator('#earlier .flag').count()==2
            review_widths('proposal')
            page.click('#verify-tab');page.click('#recheck');expect(page.locator('#verdict')).to_contain_text('payment on hold');page.click('#dismiss')
            page.locator('#correct-bill').focus();page.keyboard.press('Enter')
            expect(page.locator('#exercise')).to_contain_text('Corrected, not paid');expect(page.locator('#exercise')).to_be_focused()
            expect(page.locator('#settle')).to_be_disabled();expect(page.locator('#meter')).to_contain_text('Settlement disabled')
            review_widths('accepted')
            fixed=export_json('#export','local-accepted.json')
            assert fixed['analysis']['meter']['active']==1 and 'plan' not in fixed and 'receipts' not in fixed
            assert held['analysis']['meter']['statements'][0]==fixed['analysis']['meter']['statements'][0]
            assert held['analysis']['report']==fixed['analysis']['report'] and held['analysis']['meter']['provider']==fixed['analysis']['meter']['provider']
            page.click('#meter-refs summary')
            second=export_json('#download-reply','reply.json')
            assert first['statements']+[second]==fixed['analysis']['meter']['statements']
            assert order['id']==note['order']
            page.click('#open-archive');expect(page.locator('#receipt-check')).to_be_focused()
            expect(page.locator('#receipt-state')).to_contain_text('Archive only')
            assert '15B679AD' in page.inner_text('.receipt-kicker')
        saved=page.evaluate("fetch('/api/runs').then(r=>r.json())")
        page.click('#invoice-tab');page.click('#invoice-import');page.click('#usage-switch')
        expect(page.locator('#reply-drop')).not_to_be_visible()
        page.locator('#order-file').set_input_files(str(work/'buyer-request.json'))
        page.locator('#provider-file').set_input_files(str(work/'signed-first.json'))
        page.fill('#trusted-key',note['provider']);page.click('#usage-check')
        expect(page.locator('#usage-result')).to_contain_text('Disputed charges')
        expect(page.locator('#reply-drop')).to_be_visible()
        assert export_json('#usage-note','verified-dispute.json')==note
        page.locator('#reply-file').set_input_files(str(root/'examples/reply.json'))
        expect(page.locator('#error')).to_be_visible();expect(page.locator('#usage-result')).to_be_empty()
        page.locator('#reply-file').set_input_files(str(work/'reply.json'))
        expect(page.locator('#usage-result')).to_contain_text('Charges match')
        checked=export_json('#usage-export','reply-findings.json')
        assert checked['fingerprint']==fixed['analysis']['fingerprint'] and checked['original']['fingerprint']==note['original']
        assert not checked['authorization'] and not checked['online']
        page.fill('#trusted-key','');expect(page.locator('#usage-result')).to_be_empty();expect(page.locator('#reply-drop')).not_to_be_visible()
        page.click('#dismiss');assert page.evaluate("fetch('/api/runs').then(r=>r.json())")==saved
        print('PASS detached: original + later reply exported separately, alternate order refused, exact dispute and accepted digest reproduced, no history change')
        assert not errors,errors
        print('PASS guided keyboard: new hold -> JSON dispute -> linked proposal still held -> accepted but unpaid -> separate archive; 11 widths per state; local only')
        print('QA screens:',screens.name)
        ctx.close()
finally:
    service.terminate(); service.wait(timeout=8)
