"""The group's line against the real relay: first the relay itself, then two real app pages.

  python3 test/live_check.py                      starts the server on this computer (WRANGLER=path/to/wrangler)
  python3 test/live_check.py https://address      a published version, e.g. the preview of a branch
"""
import os, pathlib, shutil, signal, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]; FAR = sys.argv[1].rstrip('/') if len(sys.argv) > 1 else None; URL = FAR or 'http://127.0.0.1:8792'; ok = []
def check(n, c, info=''): ok.append(bool(c)); print('OK   ' if c else 'FAIL ', n, '' if c else info, flush=True)
def serve():
    if FAR: return None
    s = subprocess.Popen([os.environ.get('WRANGLER', 'wrangler'), 'dev', '-c', str(ROOT / 'liga/wrangler.dev.jsonc'), '--port', '8792', '--ip', '127.0.0.1', '--persist-to', '/tmp/groupride-live'], stdout=open('/tmp/groupride-live.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(90):
        try: urllib.request.build_opener(urllib.request.ProxyHandler({})).open(URL + '/api/health', timeout=2).read(); return s
        except Exception: time.sleep(1)
    raise SystemExit('wrangler does not start, see /tmp/groupride-live.log')
def halt(s):
    if s: os.killpg(s.pid, signal.SIGTERM); s.wait(20)
if not FAR: shutil.rmtree('/tmp/groupride-live', ignore_errors=True)
srv = serve(); ws = URL.replace('http', 'ws', 1)
try:
    print('--- The relay', flush=True); check('the relay passes', subprocess.run(['node', str(ROOT / 'test/live.mjs'), ws] + ([ws] if FAR else [])).returncode == 0)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox', '--proxy-bypass-list=127.0.0.1']); errs = []; at = (48.1, 11.5)
        def move(c, dy): c.set_geolocation({'latitude': at[0] + dy, 'longitude': at[1], 'accuracy': 5})
        def phone(url, dy=0):
            c = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, locale='de-DE', permissions=['geolocation'], geolocation={'latitude': at[0] + dy, 'longitude': at[1], 'accuracy': 5}); pg = c.new_page(); pg.set_default_timeout(9000)
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept()); pg.goto(url); pg.wait_for_timeout(900); return c, pg
        def until(pg, js, s=20):
            t = time.time()
            while time.time() - t < s:
                if pg.evaluate(js): return max(.1, round(time.time() - t, 1))
                pg.wait_for_timeout(200)
            return False
        has = lambda s, w: "document.querySelector('%s').innerText.includes('%s')" % (s, w)
        print('--- Two phones'); ca, A = phone(URL + '/?relay=wss://old.example'); A.evaluate("localStorage.setItem('rname', 'Tim')"); A.reload(); A.wait_for_timeout(900); key = A.evaluate("location.hash")
        A.click('[data-start]:visible'); A.wait_for_timeout(900); link = A.evaluate("document.querySelector('#linkNote code').textContent"); check('an old relay address is dropped from the link', 'relay' not in link and '#k=' in link, link)
        cb, B = phone(link, .0002); B.fill('#joinName', 'Ben'); B.click('#btnJoin'); check('both see each other at the meeting point', until(A, has('#lobbyList', 'Ben')) and until(B, has('#lobbyList', 'Tim')), A.inner_text('#lobbyList'))
        cc, C = phone(URL); C.click('[data-start]:visible'); C.wait_for_timeout(5000); check('another group sees neither', 'Ben' not in C.inner_text('#v-lobby') and 'Tim' not in C.inner_text('#v-lobby')); cc.close()
        A.click('#btnStart'); B.click('#btnStart')
        for i in range(14): move(ca, i * .00008); move(cb, .0002 + i * .00008); A.wait_for_timeout(500)
        seen = "[...document.querySelectorAll('.rname')].some(e => e.textContent.includes('%s'))"; check('during the ride as well', until(A, seen % 'Ben') and until(B, seen % 'Tim'))
        check('nobody is told that there is no net', 'kein Netz' not in A.inner_text('body') and 'verbinde' not in A.inner_text('body'))
        if not FAR:
            print('--- The server goes away and comes back'); halt(srv); check('the phones notice', until(A, '!Net.online()', 60) and until(B, '!Net.online()', 60)); srv = serve()
            t = until(A, 'Net.online()', 30); check('both come back by themselves', t and until(B, 'Net.online()', 30), t)
        check('no JavaScript errors', not errs, errs[:3]); b.close()
finally: halt(srv)
print('\n%d of %d checks passed' % (sum(ok), len(ok))); sys.exit(0 if all(ok) else 1)
