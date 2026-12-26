"""End-to-end test of the account and the backup in a real Chrome against a running worker.

  Terminal 1:  npx wrangler d1 migrations apply groupride --local -c liga/wrangler.dev.jsonc
               npx wrangler dev -c liga/wrangler.dev.jsonc
  Terminal 2:  python3 liga/test/backup_check.py        (needs Playwright + Chrome)

One rider with an old and a new phone: sign in from the page of a ride, back up, bring the rides back,
delete, no network, full memory, switch off. Images end up in test/debug/konto-*.png.
"""
import os, sys, time, random
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://127.0.0.1:8787')
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'test', 'debug'); os.makedirs(OUT, exist_ok=True)
ok = []
def check(name, cond, info=''): ok.append(bool(cond)); print('OK   ' if cond else 'FAIL ', name, '' if cond else info)
def shot(pg, n): pg.wait_for_timeout(250); pg.screenshot(path=os.path.join(OUT, 'konto-%s.png' % n))

# loop ride d days ago, km long
MKRIDE = '''([d, km, name, src]) => { const p = [], b = [], R = km * 1000 / 6.283, M = 111320, t0 = Math.round(Date.now() - d * 864e5), n = Math.round(km * 125);
  for (let k = 0; k <= n; k++) { const a = k / n * 6.283; p.push({ t: t0 + k * 1000, lat: 48.1 + d / 50 + R * Math.cos(a) / M, lon: 11.5 + R * Math.sin(a) / M * 1.49, ele: 500 + 60 * Math.sin(a * 2) }); }
  const r = Rides.save({ src: src || 'ride', pts: p, name }); if (!r.ok) return 'ERR ' + r.err; const ridesReady = Segments.processRide(r.rec); return ridesReady.then(() => r.rec.id); }'''
UPDONE = "n => Object.values(LigaSync.up()).filter(u => u.state === 'ok').length === n && !LigaSync.pending()"
SERVER = "LigaApi.call('GET', '/api/rides').then(r => r.rides.map(x => x.name))"
IDLE = "!Backup.state().busy && !Backup.state().left"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    said = []
    def phone(**kw):
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='de-DE', **kw); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: (said.append(d.message), d.accept()))
        pg.goto(BASE + '/'); pg.wait_for_timeout(800)
        return ctx, pg, errs
    def txt(pg, s): return pg.inner_text(s)
    def code(pg, mail):
        pg.fill('#lgEmail', mail); pg.click('[data-act="login-start"]'); pg.wait_for_selector('#lgCode'); shot(pg, 'code'); pg.click('[data-act="login-verify"]'); pg.wait_for_selector('[data-act="backup"]')
    MAIL = 'tim-%d@example.com' % random.randint(100000, 999999)

    print('--- Old phone: without an account nothing changes')
    c1, A, e1 = phone()
    check('start page: no demo, one main button', A.locator('#homeFirst .btn').count() == 1 and 'Demo' not in txt(A, '#homeFirst')); shot(A, 'start')
    A.click('#homeFirst [data-go="more"]'); check('the demo is in the profile', A.locator('#btnSim').is_visible() and 'Demo' in txt(A, '#btnSim'))
    A.fill('#inName', 'Tim'); A.press('#inName', 'Tab'); A.click('#v-more .x')
    ids = [A.evaluate(MKRIDE, [d, km, n, 'ride']) for d, km, n in ((9, 24, 'Seerunde'), (4, 12, 'Feierabend'), (1, 30, 'Morgenrunde'))]
    A.evaluate("Rides.save({ src: 'plan', name: 'Plan', pts: Rides.unpack(Rides.get(Rides.list()[0].id)) })")
    A.reload(); A.wait_for_timeout(700)
    calls = []; A.on('request', lambda r: calls.append(r.url) if '/api/' in r.url else None)
    A.click('#homeMap'); A.wait_for_selector('.sumbig', timeout=30000)
    check('page of a ride: says where it is stored and offers to back it up', 'Nur in diesem Browser' in txt(A, '#sumKeep') and 'Fahrt sichern' in txt(A, '#sumKeep')); shot(A, 'fahrt')
    check('nothing was sent to the server', not calls, calls)

    print('--- Sign in from the page of the ride')
    A.click('#sumKeep [data-act="keep"]'); A.wait_for_selector('#lgEmail')
    check('account page, the switch is already on', A.locator('#v-konto.active').count() == 1 and A.get_attribute('[data-act="login-keep"]', 'aria-pressed') == 'true'); shot(A, 'anmelden')
    A.fill('#lgEmail', 'x@y.de'); A.click('[data-act="login-keep"]'); check('switching keeps what has been typed', A.input_value('#lgEmail') == 'x@y.de' and A.get_attribute('[data-act="login-keep"]', 'aria-pressed') == 'false'); A.click('[data-act="login-keep"]')
    code(A, MAIL); A.wait_for_function(UPDONE, arg=3, timeout=30000); A.wait_for_function(IDLE); A.wait_for_timeout(300)
    check('all three rides are in the account, the plan is not', sorted(A.evaluate(SERVER)) == ['Feierabend', 'Morgenrunde', 'Seerunde'], A.evaluate(SERVER))
    check('account page: name, switch on, three rides', 'Tim' in txt(A, '#accountRoot') and A.get_attribute('[data-act="backup"]', 'aria-pressed') == 'true' and '3 Fahrten' in txt(A, '#kontoState'), txt(A, '#accountRoot')); shot(A, 'konto')
    A.click('#kontoClose'); A.click('#btnMe'); check('the profile says so in one line', '3 Fahrten gesichert' in txt(A, '#meKonto')); shot(A, 'profil')
    A.click('#v-more [data-go="konto"]'); A.go_back(); A.wait_for_timeout(200); check('back button: account -> profile', A.locator('#v-more.active').count() == 1); A.click('#v-more .x')
    A.click('#homeMap'); A.wait_for_selector('.sumbig', timeout=30000); check('page of the ride: backed up', 'In deinem Konto gesichert' in txt(A, '#sumKeep'))
    check('no league: nothing about a league on the page', 'Liga' not in txt(A, '#sumActs')); A.click('#sumClose')

    print('--- No network after a ride')
    c1.set_offline(True); A.evaluate(MKRIDE, [0.5, 8, 'Offline', 'ride']); A.evaluate("LigaSync.rideSaved(Rides.list()[0])"); A.wait_for_timeout(400)
    A.evaluate("document.querySelector('#v-ride').click()"); A.click('.home [data-go="rides"]'); check('the list says: not backed up yet', 'noch nicht gesichert' in txt(A, '#rideList'), txt(A, '#rideList')); A.click('#v-rides .x')
    c1.set_offline(False); A.wait_for_function(UPDONE, arg=4, timeout=30000); check('sent as soon as the network is back', len(A.evaluate(SERVER)) == 4)

    print('--- New phone')
    c2, B, e2 = phone(); B.click('#firstLogin'); check('from the profile the switch is off at first', B.get_attribute('[data-act="login-keep"]', 'aria-pressed') == 'false')
    code(B, MAIL); B.wait_for_function(IDLE, timeout=30000); B.wait_for_timeout(500)
    check('all four rides are back', '4 Fahrten sind wieder da' in txt(B, '#accountRoot'), txt(B, '#accountRoot')); shot(B, 'neu')
    check('... the backup goes on, and the name came along', B.evaluate("LigaSync.auto()") and B.evaluate("localStorage.getItem('rname')") == 'Tim' and B.evaluate("LigaApi.account().name") == 'Tim')
    same = "Rides.list().filter(r => r.src === 'ride').map(r => [r.name, Math.round(r.dist / 50), r.start]).sort()"
    check('same names, distances and times as on the old phone', A.evaluate(same) == B.evaluate(same), (A.evaluate(same), B.evaluate(same)))
    check('records are back too', A.evaluate("Object.keys(Segments.bests()).sort().join()") == B.evaluate("Object.keys(Segments.bests()).sort().join()") != '', (A.evaluate("Object.keys(Segments.bests())"), B.evaluate("Object.keys(Segments.bests())")))
    B.click('#kontoClose'); B.wait_for_timeout(300); check('home shows the last ride and does not claim you rode alone', B.locator('#home').is_visible() and 'allein' not in txt(B, '#homeSub'), txt(B, '#homeSub')); shot(B, 'neu-start')
    B.reload(); B.wait_for_timeout(1500); check('nothing is fetched or uploaded twice', B.evaluate("Rides.list().length") == 4 and len(B.evaluate(SERVER)) == 4)

    print('--- Delete')
    n0 = len(said); B.click('#homeMap'); B.wait_for_selector('.sumbig', timeout=30000); B.click('#sumActs [data-act="del"]'); B.wait_for_timeout(800)
    check('deleting says that the account is meant too', 'auch aus deinem Konto' in said[n0], said[n0:]); check('... and does it', 'Offline' not in B.evaluate(SERVER) and B.evaluate("Rides.list().length") == 3, B.evaluate(SERVER))
    B.evaluate("Backup.sync(true)"); B.wait_for_timeout(600); check('it does not come back', B.evaluate("Rides.list().length") == 3)
    A.evaluate("Backup.sync(true)"); A.wait_for_timeout(800); check('old phone keeps its copy and says so honestly', A.evaluate("Rides.list().filter(r => r.name === 'Offline').length") == 1 and A.evaluate("LigaSync.status(Rides.list().filter(r => r.name === 'Offline')[0].id).state") == 'off')
    A.evaluate("LigaSync.backfill()"); check('... and does not upload it again by itself', A.evaluate("LigaSync.pending()") == 0)
    A.click('#homeMap'); A.wait_for_selector('.sumbig', timeout=30000); check('... but one tap does', 'Nur in diesem Browser' in txt(A, '#sumKeep')); A.click('#sumKeep [data-act="keep"]')
    A.wait_for_function("document.querySelector('#sumKeep').innerText.includes('gesichert') && LigaSync.pending() === 0", timeout=20000); check('ride is back in the account', 'Offline' in A.evaluate(SERVER)); A.click('#sumClose')
    c1.set_offline(True); A.click('#homeMap'); A.wait_for_selector('.sumbig', timeout=30000); A.click('#sumActs [data-act="del"]'); A.wait_for_timeout(300); c1.set_offline(False); A.evaluate("Backup.sync(true)"); A.wait_for_timeout(900)
    check('deleted without network: deleted in the account afterwards', 'Offline' not in A.evaluate(SERVER) and A.evaluate("Rides.list().filter(r => r.name === 'Offline').length") == 0)

    print('--- More rides than fit on the phone')
    for i in range(3): A.evaluate(MKRIDE, [20 + i, 100, 'Lang %d' % i, 'gpx'])
    A.evaluate("LigaSync.backfill()"); A.evaluate("LigaSync.flush()"); A.wait_for_function(UPDONE, arg=6, timeout=60000)
    c3, C, e3 = phone(); C.evaluate("Rides.usage = (u => () => u() + 2000)(Rides.usage)")          # as if the memory were nearly used up
    C.click('#firstLogin'); code(C, MAIL); C.wait_for_function(IDLE, timeout=60000); C.wait_for_timeout(400)
    local, away = C.evaluate("Rides.list().length"), C.evaluate("Backup.away().length"); check('the newest are on the phone, the others only in the account', local >= 3 and away >= 1 and local + away == 6, (local, away))
    C.click('#kontoClose'); C.wait_for_timeout(300); check('all rides are counted', txt(C, '#homeRides') == '6'); C.click('.home [data-go="rides"]'); C.wait_for_timeout(400)
    check('the list shows all of them, with their shape', C.locator('#rideList .ride').count() == 6 and C.locator('#rideList .rchip', has_text='im Konto').count() == away and C.locator('#rideList .ride:last-child svg').count() == 1); shot(C, 'liste')
    C.locator('#rideList .ride').last.click(); C.wait_for_selector('.sumbig', timeout=40000); check('one tap opens such a ride', txt(C, '.sumbig b') in ('99', '100', '101') and 'In deinem Konto gesichert' in txt(C, '#sumKeep'), txt(C, '.sumbig')); shot(C, 'aus-konto')
    C.click('#sumActs [data-act="again"]'); C.wait_for_timeout(500); check('... and it can be the route', C.locator('#v-lobby.active').count() == 1 and 'Lang' in txt(C, '#routeName'), txt(C, '#routeName')); C.click('#v-lobby .x')
    C.click('.home [data-go="rides"]'); away2 = C.locator('#rideList .rchip', has_text='im Konto')
    if away2.count():
        c3.set_offline(True); away2.first.locator('xpath=ancestor::button').click(); C.wait_for_timeout(900); check('without network it explains itself', 'brauchst du Netz' in txt(C, '#sumBusy'), txt(C, '#sumBusy')); C.click('#sumClose'); c3.set_offline(False)
    room = C.evaluate("(() => { const n = Rides.list().length; const r = Backup.makeRoom(); return [r, n - Rides.list().length, Backup.away().length]; })()"); check('full memory: a ride from the account gives way and stays in the list', room[0] and room[1] == 1, room)

    print('--- Switch off, sign out, delete the account')
    A.click('#btnMe'); A.click('#v-more [data-go="konto"]'); A.click('[data-act="backup"]'); check('switched off, said what that means', A.get_attribute('[data-act="backup"]', 'aria-pressed') == 'false' and 'nur in diesem Browser' in txt(A, '[data-act="backup"]')); shot(A, 'aus')
    A.evaluate(MKRIDE, [0.2, 6, 'Geheim', 'ride']); A.evaluate("LigaSync.rideSaved(Rides.list()[0])"); A.wait_for_timeout(600); check('new rides stay on the phone', 'Geheim' not in A.evaluate(SERVER))
    A.click('[data-act="devices"]'); A.wait_for_selector('.lg-devs'); check('three devices', A.locator('.lg-devs .lg-row').count() == 3); shot(A, 'geraete')
    n = B.evaluate("Rides.list().length"); B.click('#btnMe'); B.click('#v-more [data-go="konto"]'); B.wait_for_timeout(1200); n = B.evaluate("Rides.list().length"); B.click('[data-act="logout"]'); B.wait_for_selector('#lgEmail')
    check('signed out: rides stay on the phone, nothing of the account does', B.evaluate("Rides.list().length") == n > 0 and B.evaluate("Object.keys(localStorage).filter(k => k.startsWith('liga:') && k !== 'liga:base').length") == 0, B.evaluate("Object.keys(localStorage)"))
    n = A.evaluate("Rides.list().length"); A.click('[data-act="delete-account"]'); A.wait_for_selector('#lgEmail'); check('account deleted, rides on this phone stay', A.evaluate("Rides.list().length") == n and A.evaluate("LigaApi.account()") is None)
    C.reload(); C.wait_for_timeout(1500); check('the other phone notices', C.evaluate("LigaApi.account()") is None and C.evaluate("Backup.away().length") == 0)

    check('no JavaScript errors', not e1 + e2 + e3, (e1 + e2 + e3)[:4]); b.close()
print('\n%d of %d checks passed' % (sum(ok), len(ok))); sys.exit(0 if all(ok) else 1)
