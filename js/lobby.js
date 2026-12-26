/* ============================================================
 * lobby.js -- the meeting point: who is here before the start?
 * ============================================================
 * As soon as somebody opens the meeting point, his phone joins the group's channel and
 * says "I am here" every few seconds. The others appear in the list and on the map, with
 * their distance to you.
 *
 * On the wire:  { i, n, t, p: 1, pa: lat, po: lon }     p: 0 = has left
 * The position deliberately does not sit in la/lo: that is a report of somebody who RIDES.
 * Everything is encrypted like the positions (crypto.js).
 * ============================================================ */

var Lobby = (function () {
    'use strict';

    var EVERY_MS = 4000, LOST_MS = 16000, GONE_MS = 60000, NEAR_M = 150;
    var cfg = null, people = {}, timer = null, on = false, note = '';

    function $(id) { return document.getElementById(id); }

    function init(c) { cfg = c; }
    function open() {
        if (on) return;
        on = true; people = {}; note = '';
        timer = setInterval(function () { hello(); render(); }, EVERY_MS);
        hello(); render();
    }
    function close(leave) {
        if (!on) return Promise.resolve();
        on = false; clearInterval(timer);
        return leave ? Promise.resolve(cfg.send({ i: cfg.me().id, p: 0, t: Date.now() })) : Promise.resolve();
    }
    function hello() {
        var me = cfg.me(), p = cfg.pos(), m = { i: me.id, n: me.name, p: 1, t: Date.now() };
        if (p) { m.pa = +p.lat.toFixed(5); m.po = +p.lon.toFixed(5); }
        cfg.send(m);
    }

    /* m: a decrypted message, either "I am here" or the position of somebody already riding */
    function receive(m) {
        if (!on) return;
        var riding = typeof m.la === 'number', lat = riding ? m.la : m.pa, lon = riding ? m.lo : m.po, ok = typeof lat === 'number' && typeof lon === 'number';
        if (m.p === 0) { delete people[m.i]; render(); return; }
        var fresh = !people[m.i], was = people[m.i];
        people[m.i] = { name: typeof m.n === 'string' && m.n ? m.n.slice(0, 14) : T('Mitfahrer'), lat: ok ? lat : null, lon: ok ? lon : null, riding: riding, seen: Date.now() };
        if (fresh) hello();                                  // answer at once, so that the newcomer does not wait for the next beat
        if (riding && was && !was.riding && navigator.vibrate) { try { navigator.vibrate([90, 60, 90]); } catch (e) {} }
        render();
    }

    function setNote(t) { note = t || ''; if (on) render(); }

    function render() {
        var pos = cfg.pos(), me = cfg.me(), now = Date.now(), dots = [], rows = [], near = 1, riding = null, n = 1;
        Object.keys(people).forEach(function (id) { if (now - people[id].seen > GONE_MS) delete people[id]; });
        rows.push('<div class="lrow me"><i></i><span>' + T('Du') + '</span><b>' + (pos ? T('bereit') : note ? T('ohne Standort') : T('suche Standort')) + '</b></div>');
        Object.keys(people).sort(function (a, b) { return people[a].name.localeCompare(people[b].name); }).forEach(function (id) {
            var p = people[id], d = pos && p.lat !== null ? Geo.distance(pos.lat, pos.lon, p.lat, p.lon) : null, lost = now - p.seen > LOST_MS;
            var here = !lost && (d === null || d <= NEAR_M), txt = lost ? T('kein Signal') : p.riding ? T('fährt schon') : d === null ? T('dabei') : d <= NEAR_M ? T('bereit') : T('{d} entfernt', { d: UI.fmtDist(d) });
            n++; if (here) near++;
            if (p.riding) riding = p.name;
            rows.push('<div class="lrow' + (here ? ' here' : '') + '"><i></i><span>' + UI.escapeHtml(p.name) + '</span><b>' + txt + '</b></div>');
            if (p.lat !== null) dots.push({ lat: p.lat, lon: p.lon, label: p.name });
        });
        if (pos) dots.push({ lat: pos.lat, lon: pos.lon, cls: 'me' });
        $('lobbyTitle').textContent = riding ? T('{n} ist losgefahren', { n: riding }) : n === 1 ? T('Wer ist da?') : T('Ihr seid {n}', { n: UI.together(n) });
        $('lobbyList').innerHTML = rows.join('');
        RouteMap.draw($('lobbyMap'), { dots: dots, min: 260, pad: [40, 60, Tiles.on() ? 34 : 84], empty: note || T('Suche deinen Standort …') });
        return near;
    }

    return { init: init, open: open, close: close, receive: receive, render: render, setNote: setNote, isOpen: function () { return on; },
             _people: function () { return people; } };
})();
