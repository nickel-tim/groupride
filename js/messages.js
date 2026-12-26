/* ============================================================
 * messages.js -- short messages by one tap, without typing
 * ============================================================
 * Nobody types on the bike. "Halt" is always on the live screen, everything else is one tap
 * further, on six large tiles. At the receiver an ordinary message is a note at the top; an
 * urgent one takes the whole screen, because nobody reads a note at 35 km/h.
 *
 * On the wire there is only a CODE ("flat"), no text: sender and receiver map it themselves.
 * That keeps the message small, it cannot be abused for nonsense, and unknown codes are simply
 * discarded. It goes through the same encrypted channel as the positions.
 *
 * Reliability: the channel is "send once, no confirmation" (QoS 0). A lost "Halt" would be bad,
 * so every message is sent once more after 1.5 s; a message ID makes sure it only counts once.
 *
 * Protection against mis-operation: 2.5 s pause after sending; "help" needs two taps.
 * ============================================================ */

var Msg = (function () {
    'use strict';

    var CODES = {
        stop:    { i: 'halt',   t: 'Halt',      urgent: true },
        flat:    { i: 'flat',   t: 'Panne',     urgent: true },
        danger:  { i: 'danger', t: 'Vorsicht',  urgent: true },
        help:    { i: 'danger', t: 'Hilfe',     urgent: true, confirm: true },
        wait:    { i: 'wait',   t: 'Warten' },
        slow:    { i: 'slow',   t: 'Langsamer' },
        coffee:  { i: 'coffee', t: 'Kaffee?' },
        waiting: { i: 'ok',     t: 'Ich warte' },
        fast:    { i: 'fast',   t: 'Schneller' },       // no longer offered, still understood
        ok:      { i: 'ok',     t: 'Alles klar' }
    };
    var GRID = ['flat', 'danger', 'wait', 'slow', 'coffee', 'help'];

    var COOLDOWN_MS = 2500, ARM_MS = 3000, MAX_AGE_MS = 90000, SHOW_MS = 6000, FULL_MS = 25000;

    var cfg = null, seen = {}, lastFrom = {}, cooldownUntil = 0, armed = null, armTimer = null, fullTimer = null, fullFrom = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) { return UI.escapeHtml(s); }
    function known(code) { return Object.prototype.hasOwnProperty.call(CODES, code); }
    function text(code) { return known(code) ? T(CODES[code].t) : code; }

    /* ---------------- Note at the top ---------------- */
    function banner(who, what, ic) {
        var box = $('msgBanner'), el = document.createElement('div');
        el.className = 'msgi'; el.setAttribute('role', 'alert');
        el.innerHTML = UI.icon(ic) + '<span><b>' + esc(who) + '</b><span>' + esc(what) + '</span></span>';
        function close() { if (el.parentNode) el.parentNode.removeChild(el); }
        el.addEventListener('click', close);
        box.appendChild(el);
        while (box.children.length > 2) box.removeChild(box.firstChild);
        setTimeout(close, SHOW_MS);
    }

    /* ---------------- Whole screen ---------------- */
    function hideFull() { $('msgFull').hidden = true; clearTimeout(fullTimer); fullFrom = null; }
    function full(code, title, txt, acts, ms) {
        $('mfIcon').innerHTML = UI.icon(CODES[code].i); $('mfTitle').textContent = title; $('mfText').innerHTML = txt; $('mfActs').innerHTML = acts;
        $('msgPanel').hidden = true; $('msgFull').hidden = false;
        clearTimeout(fullTimer); if (ms) fullTimer = setTimeout(hideFull, ms);
    }
    function whereText(name, id) {
        var g = cfg.gap ? cfg.gap(id) : null;
        return esc(name) + (g === null ? '' : Math.abs(g) < 8 ? '<br>' + T('direkt bei dir') : '<br>' + (g > 0 ? T('{d} vor dir', { d: UI.fmtDist(g) }) : T('{d} hinter dir', { d: UI.fmtDist(-g) })));
    }

    /* ---------------- Receiving ---------------- */
    /* m: { i, n, q, mid, t } from the decrypted channel */
    function receive(m) {
        if (!m || !known(m.q) || !m.i) return false;
        var now = Date.now();
        if (typeof m.t === 'number' && Math.abs(now - m.t) > MAX_AGE_MS) return false;    // old (repetition, clock wrong)
        if (m.mid) { if (seen[m.mid]) return false; seen[m.mid] = now; }                   // repetition of the same message
        // do not show the same message from the same sender continuously (wild tapping)
        var k = m.i + '|' + m.q;
        if (lastFrom[k] && now - lastFrom[k] < 4000) return false;
        lastFrom[k] = now;
        var keys = Object.keys(seen);
        if (keys.length > 200) keys.slice(0, 100).forEach(function (x) { delete seen[x]; });

        var c = CODES[m.q], name = (typeof m.n === 'string' && m.n) ? m.n.slice(0, 14) : T('Mitfahrer');
        if (c.urgent) {
            fullFrom = m.i;
            full(m.q, text(m.q), whereText(name, m.i),
                 '<button class="btn go mid" data-mf="' + (m.q === 'danger' ? 'close' : 'waiting') + '">' + (m.q === 'danger' ? T('Verstanden') : T('Ich warte')) + '</button>' +
                 (m.q === 'danger' ? '' : '<button class="btn line" data-mf="map">' + T('Auf der Karte zeigen') + '</button>'), FULL_MS);
        } else banner(name, text(m.q), c.i);
        if (cfg && cfg.log) cfg.log(m.i, name, m.q, now);
        if (navigator.vibrate) { try { navigator.vibrate(c.urgent ? [200, 80, 200, 80, 200] : [90]); } catch (x) {} }
        return true;
    }

    /* ---------------- Sending ---------------- */
    function newMid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

    function disarm() { if (armed === null) return; armed = null; clearTimeout(armTimer); renderButtons(); }

    function send(code) {
        if (!known(code)) return;
        var c = CODES[code], now = Date.now();
        if (now < cooldownUntil) return;
        if (c.confirm && armed !== code) {                       // first tap: only arm it
            disarm(); armed = code; renderButtons();
            armTimer = setTimeout(disarm, ARM_MS);
            return;
        }
        disarm();
        cooldownUntil = now + COOLDOWN_MS;
        var res = cfg.send(code, newMid());                      // 'sent' | 'sim' | 'offline'
        $('msgPanel').hidden = true;
        if (code === 'help') {                                   // the group knows; an ambulance does not
            full('help', T('Hilfe'), res === 'offline' ? T('Kein Netz: Die Gruppe hat nichts bekommen.') : T('Deine Gruppe weiß Bescheid. Einen Rettungswagen rufst du selbst.'),
                 (res === 'sim' ? '' : '<a class="btn go mid" href="tel:112">' + T('112 anrufen') + '</a>') + '<button class="btn line" data-mf="close">' + T('Schließen') + '</button>', 0);
        } else if (res === 'offline') banner(T('Nicht gesendet'), T('Kein Netz'), 'off');
        else banner(res === 'sim' ? T('In der Demo geht nichts raus') : T('An alle gesendet'), text(code), c.i);
        if (res !== 'offline' && cfg.log) cfg.log(cfg.meId(), cfg.meName(), code, now);
    }

    /* ---------------- Tiles ---------------- */
    function renderButtons() {
        $('msgGrid').innerHTML = GRID.map(function (k) {
            var c = CODES[k], on = armed === k;
            return '<button data-msg="' + k + '" class="' + (k === 'flat' || k === 'danger' ? 'urg' : '') + (on ? ' armed' : '') + '">' +
                   (k === 'help' ? '<span class="sos">SOS</span>' : UI.icon(c.i)) + '<span>' + esc(on ? T('Nochmal tippen') : k === 'help' ? T('Hilfe!') : T(c.t)) + '</span></button>';
        }).join('');
    }

    /* c: { send, meId, meName, log, gap(id) -> metres ahead (+) or behind (-) of you, showMap() } */
    function init(c) {
        cfg = c;
        renderButtons();
        document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-msg]'); if (b) send(b.dataset.msg); });
        $('btnMsg').addEventListener('click', function () { $('msgPanel').hidden = false; });
        $('msgClose').addEventListener('click', function () { $('msgPanel').hidden = true; disarm(); });
        $('mfActs').addEventListener('click', function (e) {
            var b = e.target.closest('[data-mf]'); if (!b) return;
            hideFull();
            if (b.dataset.mf === 'waiting') { cooldownUntil = 0; send('waiting'); }
            if (b.dataset.mf === 'map' && cfg.showMap) cfg.showMap();
        });
    }

    /* Take away what is still on screen (the ride is over) */
    function clear() { $('msgBanner').innerHTML = ''; hideFull(); $('msgPanel').hidden = true; }

    return { clear: clear, init: init, render: renderButtons, send: send, receive: receive, text: text, CODES: CODES,
             _reset: function () { seen = {}; lastFrom = {}; cooldownUntil = 0; disarm(); } };
})();
