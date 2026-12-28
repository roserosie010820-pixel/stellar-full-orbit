"""Offline UI acceptance: two independent participants, local files, no payment."""
import json
import os
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
temp = root / '.local' / 'tmp'
temp.mkdir(parents=True, exist_ok=True)
work = Path(tempfile.mkdtemp(dir=temp, prefix='workflow-'))
print('Local QA:', work.name, flush=True)
os.environ.update(TEMP=str(work), TMP=str(work), TMPDIR=str(work))
tempfile.tempdir = str(work)
edge = os.environ.get('EDGE_PATH', r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
screens = root / 'evidence' if '--refresh-screens' in sys.argv else work
url = (root / 'review.html').as_uri()
errors, network = [], []


def action(tab, name):
    return tab.locator(f'[data-act="{name}"]:visible').first


def click(tab, name):
    action(tab, name).click()


def save(tab, name, output):
    with tab.expect_download() as item:
        click(tab, name)
    path = work / output
    item.value.save_as(path)
    return json.loads(path.read_text(encoding='utf8'))


def fit(tab, stage, sizes=(320, 360, 390, 570, 730, 800, 825, 980, 1080, 1440)):
    for width in sizes:
        tab.set_viewport_size({'width': width, 'height': 900})
        over = tab.evaluate("""() => {
          const root = document.documentElement;
          const selectors = '.story,.story-grid,.story-title,.stage-rail,.stage-body,.stage,.stage-foot,.patch-pair,.revision,.ops-table,.case-entry,.queue-tabs,.historyrow,.bar,.dlgbody,.dlghead,.dialogacts,.form-pair,.columns,.diff-list,#casebar,.flow-actions,.toolhead,.story-metrics,.story-compare,.specimens,.crumb,.actions';
          const errors = [...document.querySelectorAll(selectors)].filter(el => el.clientWidth &&
            el.scrollWidth > el.clientWidth + 2).map(el => [el.className||el.id,el.scrollWidth,el.clientWidth]);
          if (root.scrollWidth > window.innerWidth) errors.push(['page',root.scrollWidth,window.innerWidth]);
          return errors;
        }""")
        assert not over, (stage, width, over)


def shot(tab, name):
    tab.screenshot(path=screens / ('review-desk-' + name + '.png'), full_page=not tab.locator('dialog').is_visible(), animations='disabled')
    print('SCREEN', name, flush=True)


def clean_page(context, address):
    tab = context.new_page()
    tab.set_default_timeout(6500)
    tab.on('pageerror', lambda exc: errors.append(str(exc)))
    tab.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file:')
              else (network.append(r.request.url), r.abort()))
    tab.goto(address)
    return tab


def restore(tab, file):
    with tab.expect_file_chooser() as picker:
        click(tab, 'restore')
    picker.value.set_files(work / file)
    expect(tab.locator('#saved-hint')).to_contain_text('replay')
    expect(tab.locator('#fetch')).not_to_be_checked()
    click(tab, 'run')
    expect(tab.locator('.outcome')).to_be_visible()


def capture_case(page, name):
    click(page, 'save-case')
    return save(page, 'download-case', name)


def extras(buyer, supplier):
    p, q = clean_page(buyer, url + '#plan'), clean_page(supplier, url + '#supplier')
    sample = (root / 'examples' / 'inspect-repeat.csv').read_text(encoding='utf8').splitlines()
    original = '\n'.join(sample[:4])
    second = '\n'.join([sample[0], *sample[4:]])
    to = sample[1].split(',')[4]
    buyer_key = json.loads((root/'evidence'/'15b679ad-09ad-4890-99c6-a74d506dddbb.json').read_text('utf8'))['plan']['parties']['buyer']
    click(p, 'plan-sample')
    expect(p.locator('dialog')).to_contain_text('Invoice needs review')
    fit(p, 'plan result')
    shot(p, 'plan')
    bundle = save(p, 'demo-bundle', 'bundle.json')
    assert bundle['schema'] == 'orbitpact-bundle/2'
    result = save(p, 'save-plan', 'result.json')
    assert result['ledger'] is None and not result['online'] and result['invoice']['summary']['reused'] == 3
    assert result['signedPlan']['signatureCount'] == 3 and 'envelope' not in json.dumps(result)
    p.reload()
    click(p, 'check-plan')
    expect(p.locator('#error')).to_contain_text('both public keys')
    p.set_input_files('#plan-bundle', work / 'bundle.json')
    p.set_input_files('#plan-csv', root / 'examples' / 'inspect-repeat.csv')
    p.fill('#plan-provider', to)
    p.fill('#plan-buyer', to)
    click(p, 'check-plan')
    expect(p.locator('#error')).to_contain_text('Not verified')
    p.fill('#plan-buyer', buyer_key)
    click(p, 'check-plan')
    expect(p.locator('dialog')).to_contain_text('Invoice needs review')
    click(p, 'close')
    click(p, 'paste')
    p.fill('#csv', original)
    p.fill('#pin', 'G'*56)
    expect(action(p, 'run')).to_be_disabled()
    p.fill('#pin', to)
    click(p, 'run')
    click(p, 'timeline')
    click(p, 'plan-case')
    p.set_input_files('#plan-bundle', work / 'bundle.json')
    p.fill('#plan-buyer', buyer_key)
    p.fill('#plan-provider', to)
    click(p, 'check-plan')
    expect(p.locator('dialog')).to_contain_text('Invoice matches the signed plan')
    linked = save(p, 'save-plan', 'linked.json')
    assert linked['referenceSource'] == 'archive' and linked['ledger'] == 6346586
    assert linked['operations'][1]['id'] == '27258379311255554'
    click(p, 'close')
    print('PASS: portable v2 plan, mismatched pin, no ledger implied by file, explicit archive binding and independent invoice.', flush=True)
    click(p, 'ask')
    expect(p.locator('#ask-why')).to_have_value('clarify')
    click(p, 'prepare-request')
    first = save(p, 'export-question', 'question1.json')
    click(p, 'cancel-ask')
    click(p, 'cancel-yes')
    expect(p.locator('.outcome')).to_contain_text('3 lines match')
    click(p, 'finish')
    click(p, 'finish-yes')
    completed = capture_case(p, 'first-complete.json')
    assert completed['closed'] and completed['steps'][0]['cancelled']
    click(p, 'home')
    click(p, 'paste')
    p.fill('#csv', second)
    click(p, 'run')
    expect(p.locator('.linked-banner')).to_contain_text('3 shared')
    click(p, 'pin-case')
    p.fill('#set-pin', 'G'*56)
    click(p, 'apply-pin')
    expect(p.locator('#error')).to_contain_text('checksum')
    p.fill('#set-pin', to)
    click(p, 'apply-pin')
    expect(p.locator('[data-act="finish"]')).to_have_count(0)
    click(p, 'links')
    expect(p.locator('dialog')).to_contain_text('cannot mark this case complete')
    expect(p.locator('.compare-stats')).to_contain_text('0.30 XLM')
    fit(p, 'prior completion')
    shot(p, 'cross-cases')
    click(p, 'pair')
    expect(p.locator('#saved-hint')).to_contain_text('Both cases kept')
    click(p, 'run')
    expect(p.locator('.outcome')).to_contain_text('3 shared')
    click(p, 'ask')
    p.select_option('#ask-id', 'INV-1043')
    click(p, 'prepare-request')
    click(p, 'close')
    click(p, 'history')
    expect(p.locator('.q-link b')).to_have_text('2')
    expect(p.locator('.q-clock b')).to_have_text('1')
    expect(p.locator('.q-good b')).to_have_text('1')
    fit(p, 'mixed cases')
    shot(p, 'queue')
    print('PASS: two separately matching CSVs share 3 references. Prior completion blocks second completion; joint review retained both originals.', flush=True)
    p.goto(url + '?lang=en')
    p.set_viewport_size({'width': 360, 'height': 780})
    q.set_viewport_size({'width': 360, 'height': 780})
    click(p, 'paste')
    p.fill('#csv', original.replace('0.05', '0.0500001'))
    click(p, 'run')
    click(p, 'budget')
    p.fill('#limit-val', '0.2999999')
    click(p, 'apply-limit')
    click(p, 'mark')
    for i in [2, 3, 4]:
        click(p, 'ask')
        expect(p.locator('#ask-why')).to_have_value('fields')
        click(p, 'prepare-request')
        req = save(p, 'export-question', 'question%d.json' % i)
        assert req['requestId'] != first['requestId']
        if i == 2:
            click(p, 'cancel-ask')
            click(p, 'cancel-yes')
            expect(p.locator('.marked')).to_have_count(1)
            continue
        click(p, 'close')
        q.reload()
        q.set_input_files('#issuer-request', work / ('question%d.json' % i))
        q.fill('#replacement-csv', original.replace(to,buyer_key) if i == 3 else original)
        answer = save(q, 'export-reply', 'answer%d.json' % i)
        click(p, 'reply')
        if i == 3:
            old = json.loads((work/'question2.json').read_text('utf8'))
            late = {**answer, 'requestId': old['requestId']}
            (work/'old.json').write_text(json.dumps(late),'utf8')
            p.set_input_files('#reply-json',work/'old.json')
            expect(p.locator('#error')).to_contain_text('Original kept')
        p.set_input_files('#reply-json', work / ('answer%d.json' % i))
        expect(p.locator('.change-warning')).to_contain_text('Recipient')
        expect(p.locator('#dialog')).to_contain_text('Replacement')
        expect(action(p,'use-reply')).to_be_disabled()
        p.check('#ack-reply')
        click(p, 'use-reply')
        if i == 3:
            expect(p.locator('.outcome')).to_contain_text('3 flagged')
            expect(p.locator('#detail')).to_contain_text('Wrong recipient')
        else:
            expect(p.locator('.outcome')).to_contain_text('3 lines match')
        expect(p.locator('[data-act="finish"]')).to_have_count(0)
    click(p, 'budget')
    expect(p.locator('#limit-live')).to_contain_text('Over budget by 0.0000001')
    p.fill('#limit-val', '0.30')
    click(p, 'apply-limit')
    click(p, 'pin-case')
    p.fill('#set-pin', to)
    click(p, 'apply-pin')
    click(p, 'finish')
    click(p, 'finish-yes')
    final = capture_case(p, 'final.json')
    assert final['closed'] and final['steps'][0]['cancelled'] and len(final['steps']) == 3
    assert final['base']['expectedRecipient'] == to and final['steps'][1]['reply']['action'] == 'replace'
    p.reload()
    restore(p, 'final.json')
    expect(p.locator('.wf-state')).to_contain_text('Completed')
    click(p, 'timeline')
    expect(p.locator('.events')).to_contain_text('Cancelled locally')
    expect(p.locator('[data-act="show-revision"]')).to_have_count(2)
    click(p, 'close')
    click(p, 'note')
    expect(p.locator('.memo')).to_contain_text('Cancelled locally')
    click(p, 'close')
    print('PASS: mobile, cancel and reissue, reject late reply, two full replacements, changed recipient warning, one stroop cap block, pin without losing history, replay.', flush=True)
    p.close()
    q.close()


def practice_checks(context):
    tab = clean_page(context, url + '#challenge')
    expect(tab.locator('.outcome h1')).to_contain_text('2 shared payments')
    expect(tab.locator('.totals strong')).to_have_count(2)
    assert all('0.30' in el.inner_text() for el in tab.locator('.totals strong').all())
    fit(tab, 'same totals')
    shot(tab, 'challenge')
    click(tab, 'proof-here')
    expect(tab.locator('.pair-proof')).to_contain_text('3/3')
    click(tab, 'back-case')
    click(tab, 'practice-reply')
    expect(tab.locator('dialog')).to_contain_text('unsigned')
    click(tab, 'close')
    expect(tab.locator('.outcome')).to_contain_text('2 shared payments')
    click(tab, 'practice-reply')
    click(tab, 'apply-practice')
    expect(tab.locator('.outcome')).to_contain_text('3 lines match')
    expect(tab.locator('.practice')).to_contain_text('total stayed the same')
    click(tab, 'timeline')
    expect(tab.locator('.events')).to_contain_text('unsigned')
    click(tab, 'close')
    click(tab, 'lang')
    fit(tab, 'corrected practice case')
    tab.set_viewport_size({'width': 390, 'height': 844})
    shot(tab, 'fixed-mobile')
    tab.close()
    print('PASS: equal total practice case, independent signature replay, preview, cancel, apply and timeline.', flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=edge, headless=True, downloads_path=str(work / 'downloads'),
        args=['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'])
    try:
        config = dict(accept_downloads=True, viewport={'width': 1440, 'height': 900}, locale='en-US')
        buyer = browser.new_context(**config)
        supplier = browser.new_context(**config)
        p = clean_page(buyer, url + '#signed')
        q = clean_page(supplier, url + '#supplier')
        expect(p.locator('#stage-heading')).to_contain_text('Hold the bill')
        expect(p.locator('.revision .mismatch')).to_have_count(2)
        fit(p, 'signed')
        shot(p, 'signed')
        dispute = save(p, 'signed-question', 'dispute.json')
        assert not dispute['authorization'] and len(dispute['findings']) == 2
        assert 'quotes' not in json.dumps(dispute)
        p.locator('.stage-foot .primary').click()
        expect(p.locator('.revision .mismatch')).to_have_count(0)
        expect(p.locator('.lineage')).to_contain_text('48b55ca')
        fit(p, 'corrected')
        p.locator('.stage-foot .primary').click()
        expect(p.locator('.ops-table>div')).to_have_count(5)
        expect(p.locator('.ops-table')).to_contain_text('27258379311255555')
        expect(p.locator('#story-status')).to_contain_text('Archive only')
        fit(p, 'close')
        shot(p, 'settlement')
        click(p, 'live-story')
        expect(p.locator('dialog')).to_contain_text('1276e17a9f662e59')
        click(p, 'close')
        click(p, 'audit-proof')
        expect(p.locator('dialog')).to_contain_text('Payee signature on result verified')
        expect(p.locator('dialog')).to_contain_text('1e6c19bbf05')
        fit(p, 'MPP', (320, 390, 1440))
        click(p, 'close')
        click(p, 'cap-test')
        p.locator('[data-limit="0.2999999"]').click()
        expect(p.locator('#cap-output')).to_contain_text('0.15 / 0.1499999')
        expect(p.locator('#cap-output .orange')).to_have_count(1)
        p.locator('[data-limit="0.55"]').click()
        expect(p.locator('#cap-output')).to_contain_text('0.55 / 0.00')
        expect(p.locator('#cap-output .green')).to_have_count(4)
        fit(p, 'preflight', (320, 390, 1440))
        click(p, 'close')
        p.locator('.stage-foot .primary').click()
        fit(p, 'compare')
        p.locator('.stage-foot .primary').click()
        expect(p.locator('.outcome h1')).to_contain_text('3 shared')
        assert network == []
        print('PASS: self-contained signature verification, correction, MPP signature, cap boundaries, settlement, no live consent or network', flush=True)
        p.locator('.invline').last.click()
        click(p, 'mark-group')
        click(p, 'budget')
        p.fill('#limit-val', '0.40')
        expect(p.locator('#limit-live')).to_contain_text('Over budget by 0.20')
        click(p, 'apply-limit')
        expect(p.locator('.marked')).to_have_count(3)
        click(p, 'ask')
        expect(p.locator('#ask-id')).to_have_value('INV-1043')
        expect(p.locator('#ask-why')).to_have_value('reuse')
        fit(p, 'question')
        click(p, 'prepare-request')
        expect(p.locator('#dlgtitle')).to_contain_text('not sent')
        request = save(p, 'export-question', 'request.json')
        assert 'INV-1042' not in json.dumps(request) and 'budget' not in request and not request['authorization']
        p.locator('dialog [data-act="save-case"]').click()
        pending = save(p, 'download-case', 'pending.json')
        assert pending['steps'][0]['reply'] is None and pending['budget'] == '0.4'
        click(p, 'history')
        expect(p.locator('.historyrow')).to_contain_text('Awaiting reply')
        fit(p, 'queue')
        p.locator('[data-key="done"]').click()
        expect(p.locator('.historyrow')).to_have_count(0)
        p.locator('[data-key="waiting"]').click()
        expect(p.locator('.historyrow')).to_have_count(1)
        p.goto(url)
        restore(p, 'pending.json')
        expect(p.locator('.marked')).to_have_count(3)
        expect(p.locator('#casebar')).to_contain_text('Awaiting reply')
        q.set_input_files('#issuer-request', work / 'request.json')
        expect(q.locator('#dialog')).to_contain_text('INV-1043')
        expect(q.locator('#dialog')).not_to_contain_text('INV-1042')
        fit(q, 'supplier')
        q.fill('#replacement-csv', request['csv'].replace('1043', '1042'))
        click(q, 'export-reply')
        expect(q.locator('#error')).to_contain_text('same invoice')
        q.select_option('#reply-action', 'withdraw')
        reply = save(q, 'export-reply', 'reply.json')
        assert reply['requestId'] == request['requestId'] and not reply['authorization']
        assert reply['csv'] is None
        click(p, 'reply')
        wrong = {**reply, 'requestId': '1' * 64}
        (work / 'wrong.json').write_text(json.dumps(wrong), 'utf8')
        p.set_input_files('#reply-json', work / 'wrong.json')
        expect(p.locator('#error')).to_contain_text('Original kept')
        expect(p.locator('.outcome')).to_contain_text('3 shared')
        p.set_input_files('#reply-json', work / 'reply.json')
        expect(p.locator('.diff-list>div')).to_have_count(3)
        expect(p.locator('.compare-stats')).to_contain_text('3 / 0 / 0')
        expect(action(p, 'use-reply')).to_be_disabled()
        fit(p, 'revision')
        shot(p, 'reply')
        click(p, 'close')
        expect(p.locator('.outcome')).to_contain_text('3 shared')
        click(p, 'reply')
        p.set_input_files('#reply-json', work / 'reply.json')
        p.check('#ack-reply')
        click(p, 'use-reply')
        expect(p.locator('.outcome')).to_contain_text('3 lines match')
        expect(p.locator('#casebar')).to_contain_text('Within budget')
        expect(p.locator('.marked')).to_have_count(0)
        click(p, 'finish')
        click(p, 'finish-yes')
        expect(p.locator('.wf-state')).to_contain_text('Completed')
        click(p, 'timeline')
        expect(p.locator('.events')).to_contain_text('3 shared')
        fit(p, 'evidence')
        click(p, 'show-revision')
        expect(p.locator('.diff-list>div')).to_have_count(3)
        p.locator('dialog [data-act="timeline"]').click()
        click(p, 'proof-here')
        expect(p.locator('.ops-table')).to_contain_text('27258379311255555')
        click(p, 'back-case')
        click(p, 'save-case')
        complete = save(p, 'download-case', 'done.json')
        assert complete['closed'] and not complete['authorization'] and 'result' not in complete
        p.reload()
        restore(p, 'done.json')
        expect(p.locator('.wf-state')).to_contain_text('Completed')
        click(p, 'note')
        expect(p.locator('.memo')).to_contain_text('Manual import, unsigned')
        assert request['requestId'] in p.input_value('#note')
        p.pdf(path=str(work / 'revision.pdf'), format='A4', prefer_css_page_size=True)
        click(p, 'close')
        click(p, 'reopen')
        expect(p.locator('.wf-state')).to_contain_text('In review')
        print('PASS: two isolated contexts exchanged narrowly scoped files. Declined wrong request & bad invoice; explicit apply, withdrawal, budget, PDF, reopen and recompute.', flush=True)
        click(p, 'home')
        click(p, 'signed-files')
        click(p, 'signed-kit')
        for name in ['order', 'original', 'reply']:
            with p.expect_download() as item:
                p.locator(f'[data-act="kit-file"][data-key="{name}"]').click()
            item.value.save_as(work / ('usage-' + name + '.json'))
        pin = p.locator('#dialog code').text_content()
        p.locator('dialog [data-act="signed-files"]').click()
        fit(p, 'usage', (320, 390, 820, 1440))
        for i in [0, 1]:
            p.set_input_files('#order-json', work / 'usage-order.json')
            p.set_input_files('#original-json', work / 'usage-original.json')
            if i:
                p.set_input_files('#revision-json', work / 'usage-reply.json')
            p.fill('#usage-pin', 'G' * 56)
            click(p, 'check-usage')
            expect(p.locator('#error')).to_contain_text('Not verified')
            p.fill('#usage-pin', pin)
            click(p, 'check-usage')
            expect(p.locator('#dialog')).to_contain_text('Hold the original')
            expect(p.locator('#dialog .revision')).to_have_count(i + 1)
            if not i:
                p.locator('dialog [data-act="signed-files"]').click()
        expect(p.locator('#dialog')).to_contain_text('Linked correction verified')
        result = save(p, 'usage-summary', 'usage-report.json')
        assert result['corrected']['matches'] and not result['authorization'] and 'csv' not in result
        click(p, 'close')
        print('PASS: offline kit, wrong signer rejected, standalone hold and linked signed reply verified.', flush=True)
        raw = (root / 'examples' / 'inspect-repeat.csv').read_text(encoding='utf8').strip()
        header = 'BillNumber,Anchor,Ref,Source,Target,asset,Charge'
        table = header + '\n' + raw.split('\n', 1)[1]
        (work / 'custom.csv').write_text(table, encoding='utf8')
        for source in ['paste', 'file']:
            if source == 'paste':
                click(p, 'paste')
                p.fill('#csv', table)
                click(p, 'map-cols')
            else:
                p.set_input_files('#choose', work / 'custom.csv')
                click(p, 'map-file')
            expect(action(p, 'mapped')).to_be_disabled()
            for i in [0, 1, 2, 3, 4, 6]:
                p.select_option('#col-' + str(i), str(i))
            expect(action(p, 'mapped')).to_be_enabled()
            p.select_option('#col-4', '3')
            expect(action(p, 'mapped')).to_be_disabled()
            p.select_option('#col-4', '4')
            fit(p, 'columns')
            if source == 'paste':
                shot(p, 'mapping')
            click(p, 'mapped')
            expect(p.locator('#grid .gridrow')).to_have_count(6)
            expect(p.locator('#pin')).to_have_value('')
            click(p, 'run')
            expect(p.locator('.outcome')).to_contain_text('3 shared')
            click(p, 'home')
        click(p, 'fast-review')
        click(p, 'ask')
        p.select_option('#ask-id', 'INV-1043')
        click(p, 'prepare-request')
        click(p, 'close')
        click(p, 'reply')
        click(p, 'mock-reply')
        expect(p.locator('dialog')).to_contain_text('synthetic')
        p.check('#ack-reply')
        click(p, 'use-reply')
        expect(p.locator('.outcome')).to_contain_text('3 lines match')
        click(p, 'history')
        fit(p, 'queue-multi')
        click(p, 'lang')
        expect(p.locator('h1')).to_have_text('复核中心')
        fit(p, 'queue-zh')
        p.goto(url + '?lang=zh#signed')
        expect(p.locator('.revision .mismatch')).to_have_count(2)
        fit(p, '签名账单')
        p.set_viewport_size({'width': 390, 'height': 844})
        shot(p, 'signed-zh-mobile')
        for i in [1, 2, 3]:
            p.locator(f'.stage[data-i="{i}"]').click()
            fit(p, 'step-zh-' + str(i), (320, 390, 820, 1440))
        p.locator('.stage-foot .primary').click()
        click(p, 'ask')
        fit(p, '更正请求', (320, 390, 820, 1440))
        click(p, 'close')
        practice_checks(buyer)
        extras(buyer,supplier)
        assert not network and not errors, (network, errors)
        for page in (p, q):
            assert page.evaluate('localStorage.length + sessionStorage.length') == 0
        print('PASS: columns on file & paste, separate synthetic exercise, English & Chinese, 320–1440 px. No external requests or storage.', flush=True)
    finally:
        browser.close()
