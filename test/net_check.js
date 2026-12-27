/* node test/net_check.js -- do phones find each other again after a dead spot? With three pretend servers and a fast clock. */
const fs = require('fs'), vm = require('vm'), path = require('path');
let now = 0, q = [], id = 0; const T = (f, ms) => { q.push({ at: now + ms, f, id: ++id }); return id; }, C = i => { q = q.filter(x => x.id !== i); };
async function run(ms) { const end = now + ms; for (;;) { for (let i = 0; i < 4; i++) await null; q.sort((a, b) => a.at - b.at || a.id - b.id); if (!q.length || q[0].at > end) break; const x = q.shift(); now = x.at; x.f(); } now = end; }
const up = [true, true, true], all = [];
function phone(name) {
    const air = { ok: true }, got = [];
    const mqtt = { connect(url) {
        const i = /emqx/.test(url) ? 0 : /hivemq/.test(url) ? 1 : 2, h = {}, c = { i, connected: false, dead: false, on(e, f) { (h[e] = h[e] || []).push(f); }, emit(e, ...a) { (h[e] || []).forEach(f => f(...a)); }, subscribe() { c.sub = true; }, setKeepalive() {}, publish(t, p) { if (air.ok) all.forEach(o => { if (o !== c && o.i === i && o.connected && o.sub && o.air.ok) o.emit('message', t, p); }); }, end() { if (!c.dead) { c.dead = true; c.connected = false; T(() => c.emit('close'), 1); } }, air };
        all.push(c); T(() => { if (c.dead) return; if (air.ok && up[i]) { c.connected = true; c.emit('connect'); } else c.end(); }, 300); return c; } };
    const D = class extends Date { static now() { return now; } }, ctx = vm.createContext({ window: { mqtt }, document: {}, setTimeout: T, clearTimeout: C, Date: D, Math, Promise, encodeURIComponent, T: s => s });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/net.js'), 'utf8'), ctx); const Net = vm.runInContext('Net', ctx);
    Net.start({ topic: 't', onMessage: m => got.push(m), onState() {} });
    return { Net, air, got, cut() { air.ok = false; all.filter(c => c.air === air).forEach(c => c.end()); }, back() { air.ok = true; }, on: () => all.filter(c => c.air === air && c.connected).map(c => c.i).join() };
}
let bad = 0; const check = (n, ok, i) => { console.log(ok ? 'OK   ' : 'FAIL ', n, ok ? '' : i); if (!ok) bad++; };
const hear = async (a, b) => { a.got.length = b.got.length = 0; a.Net.publish('a'); b.Net.publish('b'); await run(50); return a.got.join() === 'b' && b.got.join() === 'a'; };
(async () => {
    const a = phone('a'), b = phone('b'); await run(1000); check('both on the first server, hear each other once', await hear(a, b), a.on() + '/' + b.on());
    a.cut(); await run(100); a.back(); await run(3000); check('a short break: back within three seconds', await hear(a, b), a.on() + '/' + b.on());
    for (const s of [7, 23, 61, 200]) { a.cut(); await run(s * 1000); a.back(); await run(40000); check('dead spot of ' + s + ' s: together again', await hear(a, b), a.on() + '/' + b.on()); check('  and only one connection is left', a.on() === '0', a.on()); }
    up[0] = false; all.filter(c => c.i === 0).forEach(c => c.end()); await run(15000); check('first server down: both meet on the second', await hear(a, b), a.on() + '/' + b.on());
    a.cut(); await run(9000); a.back(); await run(20000); check('dead spot meanwhile: together on the second', await hear(a, b), a.on() + '/' + b.on());
    up[0] = true; await run(65000); check('first server is back: both go home', await hear(a, b) && a.on() === '0' && b.on() === '0', a.on() + '/' + b.on());
    a.Net.stop(); await run(60000); check('stop closes everything', a.on() === '' && !a.Net.online(), a.on()); a.Net.start({ topic: 't', onMessage: m => a.got.push(m), onState() {} }); await run(2000); check('and it can start again', await hear(a, b), a.on());
    console.log(bad ? bad + ' failed' : 'all good'); process.exit(bad ? 1 : 0);
})();
