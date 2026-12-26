"""Taps through the whole app like a phone: first start, demo, a real ride from the meeting point to
the page of the ride, two phones meeting each other, route and shadow, rides, profile, invitation.

Needs Playwright + Chrome; serves the repository itself (no server, no league API needed):
  python3 test/layout_check.py

The network channel is replaced by a direct wire between the pages (WIRE), so messages are really
encrypted, sent and received, just without a broker. Images end up in test/debug/layout-*.png.
"""
import os, sys, http.server, threading, functools, pathlib, math
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'test' / 'debug'
OUT.mkdir(parents=True, exist_ok=True)
ok = []
def check(name, cond, info=''):
    ok.append(bool(cond)); print(('OK    ' if cond else 'FAIL  '), name, '' if cond else info)

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(ROOT))); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/index.html' % srv.server_address[1]
KEY = 'nmh1dMJyXrgJ6qjxuvtrWd0cbYBrvRx1O-_gZf62tYk'

VIS = "s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }"
INSIDE = "s => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5; }"
WIRE = """() => { let on = null, up = false;
  Net.start = o => { on = o.onMessage; up = true; o.onState('online'); }; Net.stop = () => { up = false; }; Net.online = () => up;
  Net.publish = s => { if (up) wireOut(s); }; window.wireIn = s => { if (up) on(s); }; }"""
RIDE = """([d, km, name, seed]) => { const p = [], R = km * 1000 / 6.6, M = 111320, t0 = Date.now() - d * 864e5, n = Math.round(km * 120);
  for (let k = 0; k <= n; k++) { const a = k / n * 6.283, r = R * (1 + .2 * Math.sin(3 * a + seed)); p.push({ t: t0 + k * 1000, lat: 48.1 + (r * Math.cos(a) - R) / M, lon: 11.5 + r * Math.sin(a) / M * 1.49, ele: 500 + 60 * Math.sin(a * 2) }); }
  return Rides.save({ src: 'ride', pts: p, name }).ok; }"""
CONTRAST = """() => { const c = s => { const m = s.match(/[\\d.]+/g).map(Number); return m; }, L = m => { const f = m.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const bad = []; document.querySelectorAll('body *').forEach(e => { if (e.closest('svg') || ![...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) return; const r = e.getBoundingClientRect(); if (!r.width || r.top < 0 || r.bottom > innerHeight || !e.checkVisibility()) return;
    if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== e) return; let b = e, bg = null; while (b) { const x = c(getComputedStyle(b).backgroundColor); if (x.length < 4 || x[3] > .9) { bg = x; break; } b = b.parentElement; }
    if (!bg) return; const cs = getComputedStyle(e), a = L(c(cs.color)), z = L(bg), q = (Math.max(a, z) + .05) / (Math.min(a, z) + .05), big = parseFloat(cs.fontSize) >= 24; if (q < (big ? 3 : 4.4)) bad.push(e.textContent.trim().slice(0, 24) + ' ' + q.toFixed(1)); }); return bad; }"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    errs, dialogs, wire = [], [], []
    def phone(w=390, h_=844, place=(48.1, 11.5), **kw):
        ctx = b.new_context(viewport={'width': w, 'height': h_}, device_scale_factor=2, has_touch=True, locale='de-DE',
                            permissions=['geolocation'], geolocation={'latitude': place[0], 'longitude': place[1]}, **kw)
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load' not in m.text else None)
        pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        wire.append(pg)
        pg.expose_function('wireOut', lambda s, me=pg: out.append((me, s)))
        return ctx, pg
    out = []
    def pump(ms=600):                              # deliver what was sent, to every other phone
        for _ in range(max(1, ms // 100)):
            wire[0].wait_for_timeout(100)
            while out:
                me, s = out.pop(0)
                for q in wire:
                    if q is not me and not q.is_closed(): q.evaluate("s => window.wireIn && wireIn(s)", s)
    def load(pg, url=BASE): pg.goto(url); pg.wait_for_timeout(500); pg.evaluate(WIRE)
    def vis(pg, s): return pg.evaluate(VIS, s)
    def txt(pg, s): return pg.inner_text(s)
    def shot(pg, n): pg.wait_for_timeout(200); pg.screenshot(path=str(OUT / ('layout-%s.png' % n)))
    def move(ctx, lat, lon): ctx.set_geolocation({'latitude': lat, 'longitude': lon})

    print('--- First start')
    ctx, pg = phone(); load(pg)
    check('empty app: explains itself, one main button, no demo', vis(pg, '#homeFirst') and vis(pg, '#homeFirst [data-start]') and pg.locator('#homeFirst .btn').count() == 1 and 'Demo' not in txt(pg, '#homeFirst') and not vis(pg, '#home'))
    check('no tab bar, no invitation screen, no connection line', pg.locator('nav').count() == 0 and not vis(pg, '#joinView') and not vis(pg, '#net'))
    check('everything is in the first screen', pg.evaluate(INSIDE, '#homeFirst [data-start]') and pg.evaluate(INSIDE, '#firstLogin')); shot(pg, 'first')

    print('--- Demo')
    pg.click('#homeFirst [data-go="more"]'); check('the demo is in the profile, under help', vis(pg, '#btnSim')); pg.click('#btnSim'); pg.wait_for_timeout(1500)
    check('live screen with demo bar', vis(pg, '#rideLive') and vis(pg, '#simbar'))
    rows = pg.evaluate("[...document.querySelectorAll('.rrow')].map(e => [+/([\\d.]+)px/.exec(e.style.transform)[1], e.querySelector('.rname').textContent]).sort((a, b) => a[0] - b[0])")
    check('the group as a line: five riders, you are "Du", nobody covers another', len(rows) == 5 and 'Du' in [r[1] for r in rows] and all(rows[i + 1][0] - rows[i][0] >= 45 for i in range(4)), rows)
    check('only your dot is red', pg.evaluate("(() => { const c = s => getComputedStyle(document.querySelector(s)).backgroundColor; return c('.rrow.me .rdotl') === 'rgb(242, 38, 63)' && c('.rrow:not(.me) .rdotl') === 'rgb(11, 13, 15)'; })()"))
    check('rolling: speed and the next climb', txt(pg, '#bigUnit') == 'km/h' and 'Nächster Anstieg' in txt(pg, '#nowL'), txt(pg, '#nowRow')); shot(pg, 'live')
    pg.click('[data-warp="20"]')
    pg.wait_for_function("document.querySelector('#rideLive').classList.contains('climb')", timeout=20000); pg.click('[data-warp="1"]'); pg.wait_for_timeout(1000)
    a = int(txt(pg, '#mySpeed')); pg.wait_for_timeout(3500); z = int(txt(pg, '#mySpeed'))
    check('climbing: red screen, the number counts down to the top', txt(pg, '#bigUnit') == 'm' and 'bis oben' in txt(pg, '#nowL') and z < a and pg.evaluate("getComputedStyle(document.querySelector('#rideLive')).backgroundColor") == 'rgb(242, 38, 63)', (a, z)); shot(pg, 'climb')
    check('climbing: everything stays readable', not pg.evaluate(CONTRAST), pg.evaluate(CONTRAST))
    pg.click('[data-lv="map"]'); pg.wait_for_timeout(400)
    check('the map is one tap away and shows the riders and the route', vis(pg, '#mapSvg') and pg.locator('#mapSvg .mdot').count() >= 4 and pg.locator('#mapSvg .mplan').count() == 1 and not vis(pg, '#riderList'))
    check('... with the large number still on it', txt(pg, '#mapSpeed') == txt(pg, '#mapSpeed') and vis(pg, '.mapcard'))
    pg.click('#mapFit'); check('whole route and back', txt(pg, '#mapFit') == 'Zur Gruppe'); shot(pg, 'map'); pg.click('#mapFit')
    pg.click('[data-lv="group"]')
    pg.click('#btnHalt'); pg.wait_for_timeout(200); check('Halt: one tap, answered on screen', 'Halt' in txt(pg, '#msgBanner'))
    pg.wait_for_timeout(2600); pg.click('#btnMsg'); check('messages: six large tiles', pg.locator('#msgGrid button').count() == 6); shot(pg, 'msg')
    pg.click('[data-msg="help"]'); check('help needs a second tap', vis(pg, '#msgPanel') and 'Nochmal' in txt(pg, '[data-msg="help"]'))
    pg.click('[data-msg="help"]'); check('then it says that nobody has called an ambulance', vis(pg, '#msgFull') and 'Rettungswagen' in txt(pg, '#mfText')); pg.click('[data-mf="close"]')
    pg.evaluate("Msg.receive({ i: 'sim-dirk', n: '<b>Dirk</b>', q: 'flat', mid: 'x', t: Date.now() })")
    check('an urgent message takes the whole screen, name as plain text', vis(pg, '#msgFull') and txt(pg, '#mfTitle') == 'Panne' and '<b>Dirk</b>' in txt(pg, '#mfText') and 'hinter dir' in txt(pg, '#mfText'), txt(pg, '#mfText')); shot(pg, 'panne')
    pg.click('[data-mf="map"]'); check('... and leads to the map', vis(pg, '#mapSvg') and not vis(pg, '#msgFull'))
    pg.click('#btnStop'); pg.wait_for_selector('.sumbig', timeout=30000)
    check('after the demo: the page of the ride, ready for a real one', 'Demo' in txt(pg, '.sumwhen') and vis(pg, '[data-act="real"]')); shot(pg, 'demo-end')
    pg.click('#sumClose'); check('nothing of the demo is stored', pg.evaluate("Rides.list().length") == 0 and vis(pg, '#homeFirst'))

    print('--- Two phones: meeting point, ride, end')
    # Tim opens the meeting point, Ben opens the link
    pg.click('#homeFirst [data-go="more"]'); pg.fill('#inName', 'Tim'); pg.press('#inName', 'Tab'); pg.click('#v-more .x')
    pg.click('[data-start]:visible'); pump()
    check('meeting point: you are there, the others are missing', vis(pg, '#v-lobby') and 'Wer ist da' in txt(pg, '#lobbyTitle') and pg.locator('.lrow').count() == 1)
    link = pg.evaluate("document.querySelector('#linkNote code').textContent")
    check('link carries the key and your name behind the #', '#k=' in link and link.endswith('&n=Tim'), link)
    ctxB, pb = phone(place=(48.1005, 11.5)); load(pb, link)
    check('Ben sees who is waiting for him', vis(pb, '#joinView') and txt(pb, '#joinTitle') == 'Tim wartet auf dich.'); shot(pb, 'join')
    pb.fill('#joinName', 'Ben'); pb.click('#btnJoin'); pump(1200)
    check('one tap: Ben is at the meeting point, both see each other', 'zu zweit' in txt(pg, '#lobbyTitle') and 'Ben' in txt(pg, '#lobbyList') and 'Tim' in txt(pb, '#lobbyList'), (txt(pg, '#lobbyList'), txt(pb, '#lobbyList')))
    check('Ben is near: ready', 'bereit' in txt(pg, '#lobbyList .lrow:nth-child(2)') and pg.locator('#lobbyMap .rmdot').count() == 2)
    ctxC, pc = phone(place=(48.111, 11.5)); load(pc, link); pc.fill('#joinName', 'Carla'); pc.click('#btnJoin'); pump(1200)
    check('Carla is still 1.2 km away', '1,2 km entfernt' in txt(pg, '#lobbyList') and 'zu dritt' in txt(pg, '#lobbyTitle'), txt(pg, '#lobbyList')); shot(pg, 'lobby')
    pc.click('#v-lobby .x'); pump(); check('closing the meeting point: she disappears at once', 'Carla' not in txt(pg, '#lobbyList')); ctxC.close()
    pb.click('#btnStart'); 
    M = 111320.0
    def ride(sec, v=8.0):
        for k in range(sec):
            ride.d += v
            move(ctx, 48.1 + ride.d / M, 11.5); move(ctxB, 48.1 + (ride.d + 55) / M, 11.5); pump(120)
    ride.d = 0; ride(3)
    check('Ben starts first: the meeting point says so', 'Ben ist losgefahren' in txt(pg, '#lobbyTitle'), txt(pg, '#lobbyTitle'))
    pg.click('#btnStart'); ride(30); pump(400)
    r = pg.evaluate("[...document.querySelectorAll('.rrow')].map(e => e.innerText.replace(/\\n/g, ' '))")
    check('riding: Ben is ahead of Tim, with the gap', any('Ben' in x and '+' in x for x in r) and len(r) == 2, r); shot(pg, 'real')
    pb.click('#btnHalt'); pump(400); check('Ben\'s Halt fills Tim\'s screen', vis(pg, '#msgFull') and txt(pg, '#mfTitle') == 'Halt' and 'Ben' in txt(pg, '#mfText'))
    pg.click('[data-mf="waiting"]'); pump(400); check('"Ich warte" goes back to Ben', 'Ich warte' in txt(pb, '#msgBanner'), txt(pb, '#msgBanner'))
    pg.go_back(); pg.wait_for_timeout(300); check('the back button does not end the ride, it asks', vis(pg, '#endOverlay') and vis(pg, '#rideLive'))
    pg.click('#endNo'); check('continue riding', not vis(pg, '#endOverlay') and vis(pg, '#rideLive'))
    pg.evaluate("Rides.MIN_POINTS = 10"); pg.click('#btnStop'); pg.click('#endYes'); pg.wait_for_timeout(500)
    check('ended: home again', not vis(pg, '#rideLive') and vis(pg, '#v-ride')); ctxB.close()

    print('--- With a history')
    for a in ([1, 30, 'Morgenrunde', 1], [6, 12, 'Hausberg', 2], [40, 20, 'Seerunde', 3]): pg.evaluate(RIDE, a)
    pg.evaluate("Rides.save({ src: 'sim', name: 'Alte Simulation', pts: Rides.unpack(Rides.get(Rides.list()[0].id)) })")
    move(ctx, 48.1, 11.5); load(pg)
    check('home: last ride with its line, league, all rides, one button', txt(pg, '#homeTitle') == 'Morgenrunde' and 'Gestern allein' in txt(pg, '#homeSub') and pg.locator('#homeMap .rmline.me').count() == 1 and vis(pg, '#btnNew') and vis(pg, '[data-go="liga"]'), txt(pg, '#homeSub')); shot(pg, 'home')
    pg.click('#homeMap .mappill'); pg.wait_for_timeout(300)
    check('street map: asks once, then all maps have it', any('openstreetmap' in d for d in dialogs) and pg.locator('#homeMap .mtiles image').count() > 0 and vis(pg, '#homeMap .mapattr') and not vis(pg, '#sumOverlay'))
    pg.click('.home [data-go="rides"]'); pg.wait_for_timeout(300)
    check('all rides: old simulations are not among them', pg.locator('.ride').count() == 3 and 'Simulation' not in txt(pg, '#rideList') and pg.locator('#ridesMap .rmline').count() == 3); shot(pg, 'rides')
    pg.click('[data-sub="seg"]'); check('segments', vis(pg, '#segPane') and not vis(pg, '#rideList')); pg.click('[data-sub="rec"]'); check('records', vis(pg, '#recPane')); pg.click('[data-sub="rides"]')
    pg.click('.ride'); pg.wait_for_selector('.sumbig', timeout=30000); pg.wait_for_timeout(200)
    km = txt(pg, '.sumbig b'); check('page of a ride: same distance as the list', km in txt(pg, '.ride .rk'), (km, txt(pg, '.ride .rk')))
    d0 = pg.evaluate("document.querySelector('#sumMap .rmdot').getAttribute('cx')"); pg.evaluate("(() => { const s = document.getElementById('sumPos'); s.value = 20; s.dispatchEvent(new Event('input')); })()")
    check('the slider moves you along the map', pg.evaluate("document.querySelector('#sumMap .rmdot').getAttribute('cx')") != d0 and 'Kilometer 1' in txt(pg, '#sumKm'), txt(pg, '#sumKm'))
    check('all actions in one place', pg.evaluate("[...document.querySelectorAll('#sumActs [data-act]')].map(b => b.dataset.act).join()") == 'share,again,replay,gpx,del'); shot(pg, 'ride')
    pg.click('[data-act="replay"]'); pg.wait_for_timeout(600); check('replay opens', vis(pg, '#replay')); shot(pg, 'replay'); pg.click('#rpClose')
    pg.click('[data-act="again"]'); pump(300)
    check('ride it again: meeting point with this route', vis(pg, '#v-lobby') and 'Morgenrunde' in txt(pg, '#routeName'))
    pg.click('#v-lobby [data-go="route"]'); check('route: free, or one of your rides', pg.locator('.rpick').count() == 4 and pg.locator('.rpick[aria-pressed="true"]').count() == 1)
    pg.click('#btnRace'); check('race yourself: one switch, pace appears', pg.get_attribute('#btnRace', 'aria-pressed') == 'true' and vis(pg, '#ghostPace')); shot(pg, 'route')
    la, lo = pg.evaluate("(() => { const q = Rides.get(localStorage.getItem('plan')).p[0]; return [q[1], q[2]]; })()")
    pg.click('#v-route .btn.go'); pg.click('#btnStart')
    for k in range(8): move(ctx, la + 0.00001 * k, lo); pg.wait_for_timeout(350)
    check('the shadow rolls along', pg.locator('.rrow.ghost').count() == 1 and 'Schatten' in txt(pg, '#riderList'), txt(pg, '#riderList'))
    pg.click('#btnStop'); pg.click('#endYes'); pg.wait_for_timeout(300)
    n = len(dialogs); pg.click('#homeMap'); pg.wait_for_selector('.sumbig'); pg.click('[data-act="del"]'); pg.wait_for_timeout(200)
    check('deleting asks first, then the next ride is on the home page', any('löschen' in d for d in dialogs[n:]) and txt(pg, '#homeTitle') == 'Hausberg')
    pg.click('.home [data-go="rides"]'); pg.go_back(); pg.wait_for_timeout(200); check('back button closes a page', vis(pg, '#home') and not vis(pg, '#v-rides'))

    print('--- Profile')
    pg.click('#btnMe'); check('name, look, language, street map', all(vis(pg, s) for s in ('#inName', '#btnTheme', '#btnLang', '#btnTiles'))); shot(pg, 'profile')
    check('the demo lives under help', pg.evaluate("document.querySelector('#btnSim').previousElementSibling.previousElementSibling.textContent") == 'Hilfe')
    pg.click('summary:text-is("Daten")'); pg.click('#btnOldSims'); check('old simulations can be deleted, rides stay', pg.evaluate("Rides.list().map(r => r.src).join()") == 'ride,ride' and not vis(pg, '#btnOldSims'))
    pg.click('#btnTiles'); check('street map can be switched off again', pg.get_attribute('#btnTiles', 'aria-pressed') == 'false')
    for th in ('dark', 'sun'):
        pg.click('[data-th="%s"]' % th); check('theme ' + th, pg.evaluate('document.documentElement.dataset.theme') == th and not pg.evaluate(CONTRAST), pg.evaluate(CONTRAST))
    pg.click('summary:has-text("Gruppenlink")'); pg.click('#btnNewRoom'); pg.wait_for_timeout(1500)
    check('a group of your own shows no invitation', not vis(pg, '#joinView') and KEY not in pg.evaluate('location.hash')); ctx.close()

    print('--- Invitation, once more')
    ctx4, pi = phone(); load(pi, BASE + '#k=' + KEY + '&n=%3Cb%3EBen%3C%2Fb%3E')
    check('the inviter\'s name is plain text and leaves the address', '<b>Ben</b>' in txt(pi, '#joinTitle') and 'n=' not in pi.evaluate('location.hash') and KEY in pi.evaluate('location.hash'))
    pi.fill('#joinName', 'Zoë'); pi.click('#btnJoin'); pi.reload(); pi.wait_for_timeout(500); check('a reload does not ask again', not vis(pi, '#joinView')); ctx4.close()

    print('--- Small phone (360 x 640), dark, no location')
    ctx3 = b.new_context(viewport={'width': 360, 'height': 640}, has_touch=True, locale='de-DE', color_scheme='dark'); ps = ctx3.new_page(); ps.on('pageerror', lambda e: errs.append(str(e))); ps.expose_function('wireOut', lambda s: None)
    load(ps, BASE + '#k=' + KEY + '&n=Ben')
    check('invitation: the button is in the first screen', ps.evaluate(INSIDE, '#btnJoin')); shot(ps, 'small-join')
    check('auto follows the phone: dark', ps.evaluate('document.documentElement.dataset.theme') == 'dark')
    ps.click('#btnJoin'); ps.wait_for_timeout(600); check('without location the meeting point still works and says so', vis(ps, '#btnStart') and 'ohne Standort' in txt(ps, '#lobbyList'), txt(ps, '#lobbyList')); shot(ps, 'small-lobby')
    ps.click('#v-lobby .x'); check('first start: everything in the first screen', ps.evaluate(INSIDE, '#homeFirst [data-start]') and ps.evaluate(INSIDE, '#firstLogin')); shot(ps, 'small-first')
    ps.click('#homeFirst [data-go="more"]'); ps.click('#btnSim'); ps.wait_for_timeout(1200)
    for lv in ('group', 'map'):
        ps.click('[data-lv="%s"]' % lv); ps.wait_for_timeout(300); check('live / %s: Halt, message and end inside the screen, no sideways scrolling' % lv, all(ps.evaluate(INSIDE, s) for s in ('#btnHalt', '#btnMsg', '#btnStop')) and ps.evaluate("document.documentElement.scrollWidth <= innerWidth")); shot(ps, 'small-' + lv)
    check('dark: everything stays readable', not ps.evaluate(CONTRAST), ps.evaluate(CONTRAST)); ctx3.close()

    print('--- Errors')
    check('no JavaScript errors', not errs, errs[:4])
    b.close()

print('\n%d of %d checks passed' % (sum(ok), len(ok)))
sys.exit(0 if all(ok) else 1)
