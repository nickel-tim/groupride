/* node test/net_check.js -- does a phone find its way back to the group? With a pretend server and a fast clock. */
const fs = require('fs'), vm = require('vm'), path = require('path');
let now = 1e6, q = [], id = 0; const add = (f, ms, every) => { q.push({ at: now + (ms || 0), f, id: ++id, every }); return id; }, C = i => { q = q.filter(x => x.id !== i); };
async function run(ms) { const end = now + ms; for (;;) { for (let i = 0; i < 4; i++) await null; q.sort((a, b) => a.at - b.at || a.id - b.id); if (!q.length || q[0].at > end) break; const x = q.shift(); now = Math.max(now, x.at); if (x.every) q.push({ ...x, at: now + x.every }); x.f(); } now = end; }
let server = true, dials = 0, pings = 0; const all = [];
/* air: 'ok', 'off' (dialling fails at once), 'hole' (everything vanishes without a word, as on a mountain) */
function phone() {
    const air = { is: 'ok' }, got = [], win = {};
    class WS {
        constructor(url) { this.url = url; this.readyState = 0; this.air = air; all.push(this); dials++; add(() => { if (this.readyState) return; if (air.is === 'hole') return; if (air.is === 'ok' && server) { this.readyState = 1; this.onopen(); } else { this.readyState = 3; this.onerror(); this.onclose(); } }, 200); }
        send(d) { if (this.readyState !== 1) throw new Error('not open'); if (air.is !== 'ok' || !server) return; if (d === 'ping') { pings++; add(() => { if (this.readyState === 1 && air.is === 'ok') this.onmessage({ data: 'pong' }); }, 40); return; } all.forEach(o => { if (o !== this && o.readyState === 1 && o.air.is === 'ok' && o.url === this.url) o.onmessage({ data: d }); }); }
        close() { if (this.readyState > 1) return; this.readyState = 2; add(() => { this.readyState = 3; this.onclose(); }, air.is === 'hole' ? 90000 : 1); }
    }
    const D = class extends Date { static now() { return now; } }, ctx = vm.createContext({ window: { addEventListener: (n, f) => { win[n] = f; } }, WebSocket: WS, setTimeout: add, clearTimeout: C, setInterval: (f, ms) => add(f, ms, ms), clearInterval: C, Date: D, Math, encodeURIComponent });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/net.js'), 'utf8'), ctx); const Net = vm.runInContext('Net', ctx), states = [];
    const go = g => Net.start({ group: g || 'g', server: 'https://slopeday.test/', onMessage: m => got.push(m), onState: s => states.push(s) }); go();
    return { Net, air, got, go, win, states, open: () => all.filter(c => c.air === air && c.readyState < 2).length };
}
let bad = 0; const check = (n, ok, i) => { console.log(ok ? 'OK   ' : 'FAIL ', n, ok ? '' : i); if (!ok) bad++; };
const hear = async (a, b) => { a.got.length = b.got.length = 0; a.Net.publish('a'); b.Net.publish('b'); await run(50); return a.got.join() === 'b' && b.got.join() === 'a'; };
const kill = p => all.forEach(c => { if (c.air === p.air && c.readyState === 1) { c.readyState = 3; c.onclose(); } });
(async () => {
    const a = phone(), b = phone(); await run(1000); check('right address', all[0].url === 'wss://slopeday.test/api/live?g=g', all[0].url); check('two phones hear each other, once, and not themselves', await hear(a, b), a.got + '/' + b.got);
    await run(600000); check('ten quiet minutes: same line, a ping about every 30 s', dials === 2 && pings > 30 && pings < 45, dials + ' ' + pings);
    a.Net.calm(true); b.Net.calm(true); pings = 0; await run(600000); check('resting: half as many', pings > 14 && pings < 22, pings); a.Net.calm(false); b.Net.calm(false);
    a.air.is = 'off'; kill(a); await run(100); a.air.is = 'ok'; await run(2000); check('short break: back within two seconds', await hear(a, b));
    for (const s of [7, 23, 61, 200, 900]) { a.air.is = 'off'; kill(a); await run(s * 1000); check('out for ' + s + ' s: the app knows', !a.Net.online()); a.air.is = 'ok'; await run(25000); check('  back within 25 s, one line', await hear(a, b) && a.open() === 1, a.open()); }
    a.air.is = 'hole'; await run(50000); check('line dies without a word: noticed within 50 s', !a.Net.online()); a.air.is = 'ok'; await run(25000); check('  and back', await hear(a, b) && a.open() === 1, a.open());
    a.air.is = 'off'; kill(a); await run(600000); a.air.is = 'ok'; a.win.online(); await run(500); check('the phone says it has a net again: back at once', await hear(a, b));
    /* the timers sleep in a pocket, only positions come in */
    kill(a); const mine = q.filter(x => x.f.name === 'dial' || x.f.name === 'beat').map(x => x.id); q = q.filter(x => !(x.f.name === 'dial' && mine.includes(x.id))); for (let i = 0; i < 6; i++) { await run(1000); a.Net.poke(); } await run(500); check('timer lost, a position is enough to come back', await hear(a, b));
    now += 300000; a.Net.poke(); await run(3000); check('after five minutes of sleep a living line is kept', a.Net.online() && await hear(a, b));
    dials = 0; server = false; kill(a); kill(b); await run(3600000); check('server gone for an hour: a phone asks at most every 15 to 25 s', dials < 2 * 250 && dials > 2 * 130, dials); server = true; await run(25000); check('  then both are back', await hear(a, b));
    a.Net.stop(); await run(120000); check('stop closes the line for good', a.open() === 0 && !a.Net.online()); a.go('other'); await run(1000); b.Net.publish('x'); await run(50); check('another group hears nothing of it', a.got.indexOf('x') < 0); a.go('g'); await run(1000); check('and back in the first one', await hear(a, b) && a.open() === 1);
    console.log(bad ? bad + ' failed' : 'all good'); process.exit(bad ? 1 : 0);
})();
