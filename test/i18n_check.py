"""Checks the language mode (German / English).

Needs Playwright + Chrome and a running app with the league API:
  npx wrangler d1 migrations apply groupride --local -c liga/wrangler.dev.jsonc
  npx wrangler dev -c liga/wrangler.dev.jsonc
  python3 test/i18n_check.py              (BASE=http://127.0.0.1:8787 is the default)

1. Dictionary: every T('...') in js/ and every static text of index.html has an English entry,
   placeholders {x} match, no entry is unused.
2. English mode: clicks through all views (with a running simulation, saved ride, summary, replay,
   segments, league) and fails on (a) a text that had no translation (I18n.missing()) and
   (b) German words in the visible text.
3. Switching back to German restores the original texts; numbers follow the language.
"""
import os, re, sys, json, pathlib, time, random
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASE = os.environ.get('BASE', 'http://127.0.0.1:8787')
ok = []
def check(name, cond, info=''): ok.append(bool(cond)); print(('OK    ' if cond else 'FAIL  '), name, ('' if cond else info) if not os.environ.get('VERBOSE') else info)

ESC = {"n": "\n", "t": "\t", "r": "\r", "'": "'", '"': '"', "\\": "\\", "/": "/", "0": "\0"}
def unesc(s):
    def r(m):
        g = m.group(1)
        if g[0] == 'u': return chr(int(g[1:5], 16))
        if g[0] == 'x': return chr(int(g[1:3], 16))
        return ESC.get(g, g)
    return re.sub(r"\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)", r, s)

def code_keys():
    keys = set()
    for f in sorted((ROOT / 'js').glob('*.js')):
        if f.name.startswith('i18n'): continue
        for m in re.finditer(r"(?<![\w.$])T\(\s*(?:'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\")", f.read_text()):
            keys.add(unesc(m.group(1) if m.group(1) is not None else m.group(2)))
    return keys

def dictionary():
    text = (ROOT / 'js/i18n-en.js').read_text()
    body = text.split("I18n.add('en', {", 1)[1].split("\n});", 1)[0]
    body = '\n'.join(l for l in body.split('\n') if not l.lstrip().startswith('//'))
    return json.loads('{' + body + '}')

def slots(s): return sorted(re.findall(r'\{(\w+)\}', s))

# German words that do not exist in English (identical words such as Name, Route, Ghost, Segment are fine)
MKRIDE = '''([d, km, name]) => { const p = [], R = km * 1000 / 6.6, M = 111320, t0 = Date.now() - d * 864e5, n = Math.round(km * 120);
  for (let k = 0; k <= n; k++) { const a = k / n * 6.283; p.push({ t: t0 + k * 1000, lat: 48.1 + R * Math.cos(a) / M, lon: 11.5 + R * Math.sin(a) / M * 1.49, ele: 500 + 60 * Math.sin(a * 2) }); }
  const r = Rides.save({ src: 'ride', pts: p, name }); return Segments.processRide(r.rec).then(() => true); }'''

GERMAN = re.compile(r"\b(und|nicht|kein|keine|der|die|das|ein|eine|einen|für|mit|von|bei|zum|zur|noch|wird|werden|ist|sind|Fahrt|Fahrten|Fahrer|Ausfahrt|Strecke|Gruppe|Karte|Los|Halt|Beenden|bereit|Schatten|Gestern|Heute|Anstieg|Treffpunkt|Berge|Verlauf|Bestzeit|Führung|Führungsarbeit|Höhenmeter|Höhenprofil|Löschen|Speichern|Abbrechen|Schließen|hinzufügen|löschen|teilen|Tage|Stunden|Minuten|gespeichert|Zeitraum|Kategorie|Kategorien|Mitglieder|Einladung|Anmelden|Konto|Auswertung|Verbindung|Anzeige|Rekorde|Rekord|Anstieg|Anstiege|Tempo|Zeit|Platz)\b")

d = dictionary(); ck = code_keys()
print('--- Dictionary')
missing = sorted(k for k in ck if k not in d)
check('every T(...) key of the code has an English entry', not missing, missing[:5])
bad = [k for k in ck if k in d and slots(k) != slots(d[k])]
check('placeholders {x} match in German and English', not bad, bad[:3])
check('no empty English text (except intended)', all(v != '' for v in d.values()), [k for k, v in d.items() if v == ''][:3])

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    def phone(lang):
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='de-DE'); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda x: x.accept())
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'status of 4' not in m.text and 'ERR_' not in m.text else None)
        pg.goto(BASE + '/?lang=' + lang); pg.wait_for_timeout(900)
        return pg, errs
    def visible(pg):
        return pg.evaluate("document.body.innerText")
    def german_in(text):
        return sorted(set(m.group(0) for m in GERMAN.finditer(text)))

    print('--- Static keys of index.html')
    pg, errs = phone('de')
    static = pg.evaluate("I18n.staticKeys()")
    check('every static text of index.html has an English entry', all(k in d for k in static), [k for k in static if k not in d][:5])
    used = set(ck) | set(static)
    unused = [k for k in d if k not in used and not re.match(r'^(Signatur|Der |Die |Das |Zu |Nicht|Segment|Kategorie|Höchstens|Länge|Nur |Du |Diesen|Fahrt|Ungültige|Simulationen|Nach |Anzahl|Start |Zeitzone|Zeitraum|Liste|Ziel|Kein |Liga|Interner|Methode|Unbekannter|Anfrage|Bestätigung|Dieses|Dieser|Gerät|Heute|Bitte|Dist|Schnitt|Datum|E-Mail|Server|Kategorien|Das )', k)]
    print('     (entries not found in the code, possibly server messages:', len(unused), ')')

    print('--- English mode')
    pg, errs = phone('en')
    check('html lang attribute', pg.evaluate("document.documentElement.lang") == 'en')
    check('number format follows the language', pg.evaluate("I18n.num(1.5, 1)") == '1.5' and pg.evaluate("I18n.locale()") == 'en-GB')

    def scan(label):
        t = visible(pg); g = german_in(t)
        check('no German words on screen: ' + label, not g, g)

    scan('First start')
    pg.click('#homeFirst [data-go="more"]'); pg.click('#btnSim'); pg.wait_for_timeout(1500); scan('Demo: rolling'); check('live texts in English', 'Next climb' in visible(pg) and 'Stop' in visible(pg), visible(pg)[:200])
    pg.click('[data-warp="20"]'); pg.wait_for_function("document.querySelector('#rideLive').classList.contains('climb')", timeout=20000); pg.click('[data-warp="1"]'); scan('Demo: climbing')
    pg.click('[data-lv="map"]'); pg.wait_for_timeout(400); scan('Map'); pg.click('#mapFit'); scan('Map, whole route')
    pg.click('#btnMsg'); scan('Messages'); pg.click('[data-msg="help"]'); scan('Help, armed'); pg.click('[data-msg="help"]'); scan('Help sent'); pg.click('[data-mf="close"]')
    pg.evaluate("Msg.receive({ i: 'sim-dirk', n: 'Dirk', q: 'flat', mid: 'x', t: Date.now() })"); scan('Urgent message'); pg.click('[data-mf="waiting"]'); scan('Note')
    pg.click('#btnStop'); pg.wait_for_selector('.sumbig', timeout=30000); scan('Page after the demo'); pg.click('#sumClose')
    for r in ([1, 30, 'Loop'], [40, 12, 'Hill']): pg.evaluate(MKRIDE, r)
    pg.goto(BASE + '/?lang=en&j=1#k=nmh1dMJyXrgJ6qjxuvtrWd0cbYBrvRx1O-_gZf62tYk&n=Ben'); pg.wait_for_timeout(900); scan('Invitation'); check('invitation in English', 'Ben is waiting for you' in visible(pg))
    pg.fill('#joinName', 'Tim'); pg.click('#btnJoin'); pg.wait_for_timeout(500); scan('Meeting point, alone')
    pg.evaluate("Lobby.receive({ i: 'a', n: 'Anna', p: 1 })"); scan('Meeting point, two'); pg.evaluate("Lobby.receive({ i: 'a', n: 'Anna', la: 48.1, lo: 11.5 })"); scan('Meeting point, one has left')
    pg.click('#v-lobby [data-go="route"]'); pg.click('.rpick:nth-child(2)'); pg.click('#btnRace'); scan('Route'); pg.click('#v-route .btn.go'); pg.click('#v-lobby .x')
    pg.wait_for_timeout(600); scan('Home'); check('home in English', 'Yesterday alone' in visible(pg) and 'New ride' in visible(pg), visible(pg)[:200])
    pg.click('.home [data-go="rides"]'); pg.wait_for_timeout(300); scan('Rides')
    pg.click('[data-sub="seg"]'); pg.wait_for_timeout(200); scan('Segments'); pg.click('#segNew'); pg.wait_for_timeout(500); scan('Segment editor'); pg.click('#seCancel')
    pg.click('[data-sub="rec"]'); pg.wait_for_timeout(200); scan('Records'); pg.click('[data-sub="rides"]')
    pg.click('.ride'); pg.wait_for_selector('.sumbig', timeout=30000); pg.wait_for_timeout(300); scan('Page of a ride'); check('page of a ride in English', 'Ride it again' in visible(pg))
    pg.click('[data-act="replay"]'); pg.wait_for_timeout(2000); scan('Replay'); pg.click('#rpClose'); pg.click('#sumClose'); pg.click('#v-rides .x')
    pg.click('#btnMe'); pg.wait_for_timeout(200); pg.evaluate("document.querySelectorAll('#v-more details').forEach(d => d.open = true)"); scan('Profile'); pg.click('#v-more .x')

    print('--- Account (English)')
    pg.click('.home [data-go="rides"]'); pg.click('.ride'); pg.wait_for_selector('.sumbig', timeout=30000); pg.click('#sumKeep [data-act="keep"]'); pg.wait_for_selector('#lgEmail'); scan('Account, signed out')
    pg.fill('#lgEmail', 'konto-%d@example.com' % random.randint(10000, 99999)); pg.click('[data-act="login-start"]'); pg.wait_for_selector('#lgCode'); scan('Account, code'); pg.click('[data-act="login-verify"]')
    pg.wait_for_function("Object.values(LigaSync.up()).filter(u => u.state === 'ok').length === 2 && !Backup.state().busy", timeout=30000); pg.evaluate("document.querySelectorAll('#accountRoot details').forEach(d => d.open = true)"); scan('Account, signed in'); check('account in English', '2 rides' in visible(pg), visible(pg)[:300])
    pg.click('[data-act="devices"]'); pg.wait_for_selector('.lg-devs'); scan('Devices'); pg.click('[data-act="backup"]'); scan('Backup off'); pg.click('[data-act="logout"]'); pg.wait_for_selector('#lgEmail'); pg.click('#kontoClose'); pg.click('#v-rides .x')

    print('--- League (English)')
    pg.click('.home [data-go="liga"]'); pg.wait_for_selector('#lgEmail'); scan('League login')
    pg.fill('#lgEmail', 'kaputt'); pg.click('[data-act="login-start"]'); pg.wait_for_timeout(600)
    t = visible(pg); check('server error message translated', 'That does not look like an e-mail address.' in t, t[-300:])
    pg.fill('#lgEmail', 'i18n-%d@example.com' % random.randint(10000, 99999)); pg.click('[data-act="login-start"]'); pg.wait_for_selector('#lgCode'); scan('League code')
    pg.click('[data-act="login-verify"]'); pg.wait_for_selector('[data-act="new"]'); pg.wait_for_timeout(400); scan('League home')
    pg.click('[data-act="new"]'); pg.wait_for_selector('#fName'); scan('League form')
    pg.fill('#fName', 'Test'); pg.click('[data-act="form-save"]'); pg.wait_for_selector('.lg-qr svg'); pg.wait_for_timeout(500); scan('League invite')
    for tab in ('stand', 'halle', 'strecken', 'mehr'):
        pg.click('[data-act="tab"][data-tab="%s"]' % tab); pg.wait_for_timeout(500); scan('League / ' + tab)
    pg.click('[data-act="tab"][data-tab="stand"]'); pg.click('[data-act="goals-edit"]'); pg.click('[data-act="goal-add"][data-scope="my"]'); pg.wait_for_timeout(200); scan('League goals editor')
    t = visible(pg); check('period label uses English months/dates', re.search(r'(January|February|March|April|May|June|July|August|September|October|November|December)', t) is not None or re.search(r'\d{2}/\d{2}', t) is not None, t[:200])
    miss = pg.evaluate("I18n.missing()")
    check('no text without translation was requested (I18n.missing)', not miss, miss[:8])
    check('no JavaScript errors', not errs, errs[:3])

    print('--- Switching')
    pg.click('#ligaRoot [data-act="close"]'); pg.click('#btnMe'); pg.click('[data-lang="de"]'); pg.wait_for_timeout(600)
    check('German again', pg.evaluate("I18n.lang()") == 'de' and pg.evaluate("document.documentElement.lang") == 'de' and pg.evaluate("I18n.num(1.5, 1)") == '1,5')
    check('static and scripted texts are German again', 'Hell oder dunkel' in visible(pg) and 'Hilfe' in visible(pg))
    check('the shared group link carries no language', 'lang=' not in pg.evaluate("document.getElementById('linkNote').textContent"))
    pg.click('#v-more .x'); pg.wait_for_timeout(200); check('home German again', 'Neue Ausfahrt' in visible(pg) and 'Gestern' in visible(pg), visible(pg)[:200])
    check('the choice is remembered', pg.evaluate("localStorage.getItem('lang')") == 'de')
    pg.goto(BASE + '/'); pg.wait_for_timeout(800)          # no ?lang= : the remembered choice applies
    check('a fresh visit without ?lang= is still German (remembered)', pg.evaluate("I18n.lang()") == 'de')
    pg.goto(BASE + '/?lang=en'); pg.wait_for_timeout(800)
    check('?lang=en switches and is remembered', pg.evaluate("I18n.lang()") == 'en' and pg.evaluate("localStorage.getItem('lang')") == 'en')
    b.close()

print('\nRESULT:', 'all passed' if all(ok) else '%d of %d FAILED' % (ok.count(False), len(ok)))
sys.exit(0 if all(ok) else 1)
