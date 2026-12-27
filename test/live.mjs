/* The relay itself (api/live.js), called by test/live_check.py: node test/live.mjs ws://127.0.0.1:8791
   With a second address it checks the published server, briefly: node test/live.mjs wss://groupride.nickeltim.de wss://groupride.nickeltim.de */
import http from 'node:http'; import https from 'node:https';
const other = process.argv[3], base = process.argv[2] + '/api/live?g=', run = other ? Math.random().toString(36).slice(2, 8) : 'group', g = n => (run + n).padEnd(16, 'x'), wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0;
const check = (n, ok, i = '') => { console.log(ok ? 'OK   ' : 'FAIL ', n, ok ? '' : i); if (!ok) bad++; };
const open = (n, at) => new Promise((ok, no) => { const w = new WebSocket((at ? at + '/api/live?g=' : base) + n); w.got = []; w.onmessage = e => w.got.push(e.data); w.onopen = () => ok(w); w.onerror = no; w.onclose = e => { w.code = e.code; }; });
const status = (group, headers) => new Promise(ok => { const u = new URL(base.replace('ws', 'http') + group), r = (other ? https : http).get(u, { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } }, x => { x.resume(); ok(x.statusCode); }); r.on('upgrade', (x, s) => { s.destroy(); ok(101); }); });

const [a, b, c, d] = await Promise.all([open(g(1)), open(g(1), other), open(g(1)), open(g(2))]);
a.send('hello'); await wait(other ? 1000 : 300); check('the group gets it, once; the sender and other groups do not', b.got.join() === 'hello' && c.got.join() === 'hello' && !a.got.length && !d.got.length, JSON.stringify([a.got, b.got, c.got, d.got]));
a.send('ping'); await wait(other ? 1000 : 200); check('a ping is answered and goes to nobody', a.got.join() === 'pong' && b.got.length === 1);
check('strange group names are refused', await status('x') === 400 && await status('a'.repeat(17)) === 400 && await status('%27'.repeat(16)) === 400);
check('other websites are refused, the own page is not', await status(g(1), { origin: 'https://evil.example' }) === 403 && await status(g(1), { origin: process.argv[2].replace('ws', 'http') }) === 101);
check('no web page here', await fetch(base.replace('ws', 'http') + g(1)).then(r => r.status) === 426);
c.send('x'.repeat(20000)); for (let i = 0; i < 50 && !c.code; i++) await wait(100); check('far too big a packet: line closed, nobody gets it', c.code === 1009 && b.got.length === 1, c.code);
for (let i = 0; i < 200; i++) if (d.readyState === 1) d.send('flood'); await wait(1000); check('a flood is cut off, the others go on', d.code === 1008 && (a.send('still'), await wait(other ? 1000 : 200), b.got.at(-1) === 'still'), d.code);
if (other) { const t = []; for (let i = 0; i < 20; i++) { const s = Date.now(), n = b.got.length; a.send('t' + i); while (b.got.length === n && Date.now() - s < 3000) await wait(2); t.push(Date.now() - s); await wait(250); } t.sort((x, y) => x - y); check('20 reports from phone to phone', t[19] < 1500, t.join()); console.log('       median', t[10], 'ms, slowest', t[19], 'ms'); await wait(75000); a.send('later'); await wait(800); check('after 75 quiet seconds the lines still stand', b.got.at(-1) === 'later'); process.exit(bad ? 1 : 0); }
const full = await Promise.all(Array.from({ length: 100 }, () => open(g(3)))); check('group number 101 does not fit, 100 do', await status(g(3)) === 429); full.forEach(w => w.close()); await wait(500); check('and there is room again when they are gone', await status(g(3)) === 101);

const N = 600, all = []; for (let i = 0; i < N; i += 50) all.push(...await Promise.all(Array.from({ length: 50 }, (_, j) => open(g(100 + Math.floor((i + j) / 6))))));
const late = []; let sent = 0; all.forEach(w => { w.onmessage = e => late.push(Date.now() - +e.data.slice(0, 13)); });
for (let s = 0; s < 10; s++) { for (let k = 0; k < 10; k++) { for (let i = k + s % 5 * 0; i < N; i += 50) { all[i].send(String(Date.now()) + 'y'.repeat(300)); sent++; } await wait(100); } } await wait(1000);
late.sort((x, y) => x - y); check(N + ' phones in 100 groups: every report arrives, 99 % within 300 ms', late.length === sent * 5 && late[Math.floor(late.length * .99)] < 300, late.length + '/' + sent * 5 + ' ' + late[Math.floor(late.length * .99)] + ' ms');
console.log('      ', sent, 'sent,', late.length, 'delivered, median', late[late.length >> 1], 'ms'); process.exit(bad ? 1 : 0);
