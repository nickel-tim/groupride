/* ============================================================
 * net.js -- the line to the group
 * ============================================================
 * A WebSocket to our own relay (api/live.js). What goes over it is already encrypted (crypto.js):
 * the relay knows a random group number and passes sealed packets on, it cannot read them.
 *
 * Fire and forget: a position is only interesting for seconds. A lost report is not sent again,
 * the next one is already on its way, and nothing is kept for those who come later.
 *
 * On the mountain the line breaks all the time. Two things matter:
 *   noticing it    a ping every 30 s (resting: 60 s); no sign of life for 10 s after it means the line is dead
 *   coming back    quickly at first, then ever slower. The timers sleep while the phone is in a pocket,
 *                  so poke(), called with every position, does the same work.
 * ============================================================ */

var Net = (function () {
    'use strict';

    var WAIT = [800, 2500, 4000, 6000, 10000], LONG = 20000;             // LONG: after two minutes without success
    var url = '', onMsg = null, onState = null, closed = true;
    var ws = null, up = false, began = 0;                                // the line, is it open, when did we dial
    var tries = 0, due = 0, timer = 0, pulse = 0;                        // when to dial again
    var heard = 0, asked = 0, beatAt = 0, calmed = false;                // last sign of life, open ping, last beat

    function state(s) { if (onState) onState(s); }

    function dial() {
        clearTimeout(timer); if (closed || ws) return; var c, over = false; state('connecting'); began = Date.now();
        function gone() {
            if (over) return; over = true; if (ws !== c) return;
            var was = up; ws = null; up = false; if (closed) return;
            if (was) tries = 0; var w = tries < WAIT.length ? WAIT[tries] : tries < 16 ? WAIT[WAIT.length - 1] : LONG; tries++;
            w = Math.round(w * (0.85 + Math.random() * 0.3));             // not everybody at the same moment
            due = Date.now() + w; state('retry'); timer = setTimeout(dial, w);
        }
        try { c = ws = new WebSocket(url); } catch (e) { c = ws = null; gone(); return; }
        c.bye = function () { gone(); try { c.close(); } catch (e) {} };  // a dead line can take minutes to say so
        c.onopen = function () { if (ws !== c) { try { c.close(); } catch (e) {} return; } up = true; heard = beatAt = Date.now(); asked = 0; state('online'); };
        c.onmessage = function (ev) { if (ws !== c) return; heard = Date.now(); asked = 0; if (ev.data !== 'pong' && onMsg) onMsg(String(ev.data)); };
        c.onclose = gone; c.onerror = function () { c.bye(); };
    }
    /* Is the line alive? Also dials when it is time to. */
    function beat() {
        if (closed) return; var t = Date.now(), slept = t - beatAt > 15000; beatAt = t;
        if (!ws) { if (t >= due) dial(); return; }
        if (!up) { if (t - began > 8000) ws.bye(); return; }
        if (asked && slept) asked = 0;                                   // the phone was asleep, the answer may be waiting: ask again
        if (asked) { if (t - asked > 10000) ws.bye(); return; }
        if (t - heard >= (calmed ? 60000 : 30000)) { asked = t; try { ws.send('ping'); } catch (e) {} }
    }

    /* ---------------- interface ---------------- */
    function start(o) {
        stop(); closed = false; calmed = false; tries = 0; due = 0; asked = 0; beatAt = Date.now(); onMsg = o.onMessage; onState = o.onState;
        url = o.server.replace(/^http/, 'ws').replace(/\/$/, '') + '/api/live?g=' + encodeURIComponent(o.group);
        dial(); pulse = setInterval(beat, 5000);
    }
    function stop() { closed = true; clearTimeout(timer); clearInterval(pulse); var c = ws; ws = null; up = false; if (c) try { c.close(1000); } catch (e) {} }
    function publish(s) { if (online()) try { ws.send(s); } catch (e) { /* the next report comes right away */ } }
    function online() { return !!(ws && up && ws.readyState === 1); }
    function calm(on) { calmed = !!on; }
    if (window.addEventListener) window.addEventListener('online', function () { due = 0; if (!closed && !ws) dial(); else beat(); });

    return { start: start, stop: stop, publish: publish, online: online, calm: calm, poke: beat };
})();
