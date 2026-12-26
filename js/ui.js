/* ============================================================
 * ui.js -- presentation
 * ============================================================
 * On the handlebars: a number you grasp at a glance at 30 km/h
 * is worth more than five you would have to read. Hence one large
 * number, the group as a line, and nothing else.
 *
 * Colours are not chosen by anybody: you are red, everybody else is
 * ink. Who is who is said by the name next to the dot.
 * ============================================================ */

var UI = (function () {
    'use strict';

    function $(id) { return document.getElementById(id); }
    function kmh(ms) { return ms * 3.6; }

    /* ---------------- Icons: one line weight, no emoji ---------------- */
    var ICON = {
        halt:   'M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7zM8.5 12h7',
        wait:   'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
        flat:   'M15 3.5a5.5 5.5 0 0 0-5 7.6L3.5 17.6 6.4 20.5l6.5-6.5a5.5 5.5 0 0 0 7.6-5l-3.3 2.2-2.8-2.8z',
        danger: 'M12 4L3 20h18zM12 10v4.5M12 17v.01',
        coffee: 'M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.5h2a2 2 0 0 1 0 4.5h-2M8.5 3v2.5M12.5 3v2.5',
        slow:   'M4 7l8 6 8-6M4 13l8 6 8-6', fast: 'M4 17l8-6 8 6M4 11l8-6 8 6',
        ok:     'M5 12.5l4.5 4.5L19 7.5', off: 'M4 4l16 16M5 12.5a10 10 0 0 1 4-2.3M12 18v.01M8.5 15.5a5 5 0 0 1 5-1',
        arrow:  'M5 12h14M13 6l6 6-6 6', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14'
    };
    function icon(k) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[k] + '"/></svg>'; }

    /* ---------------- Numbers and words ---------------- */
    function fmtDur(ms) {
        var s = Math.round(ms / 1000);
        var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
        if (h) return h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
        return m + ':' + String(ss).padStart(2, '0');
    }
    function fmtDist(m) {
        var a = Math.abs(m);
        if (a < 1000) return Math.round(m) + ' m';
        return I18n.num(m / 1000, a < 10000 ? 1 : 0) + ' km';
    }
    /* Riding time in the numbers of a ride: "48:12", from an hour on "2:08 h" */
    function fmtHours(ms) { var m = Math.round(ms / 60000); return ms < 3600000 ? fmtDur(ms) : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' h'; }
    /* Kilometres of a ride, for the large number: "64", "6,4" */
    function km(m) { return I18n.num(m / 1000, m < 10000 ? 1 : 0); }
    function fmtSpeed(ms) { return String(Math.round(kmh(ms))); }
    /* How many rode: "allein", "zu zweit", "zu dritt" ... */
    function together(n) {
        return [T('allein'), T('zu zweit'), T('zu dritt'), T('zu viert'), T('zu fünft'), T('zu sechst'), T('zu siebt'), T('zu acht')][Math.max(1, n) - 1] || T('{n} Leute', { n: n });
    }
    /* "Heute", "Gestern", "20. Dezember" */
    function day(t) {
        var d = new Date(t), now = new Date(), n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
        if (n === 0) return T('Heute');
        if (n === 1) return T('Gestern');
        return d.toLocaleDateString(I18n.locale(), d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
    }

    /* ---------------- The large number ----------------
       Usually the speed; in a climb whose top is known the metres that are left. */
    function renderBig(o) {
        var el = $('mySpeed');
        el.textContent = o.big; $('mapSpeed').textContent = o.big;
        el.classList.toggle('stale', !!o.stale); el.classList.toggle('long', String(o.big).length > 2);
        $('bigUnit').textContent = o.unit;
        $('nowL').textContent = $('mapL').textContent = o.left || '';
        $('nowR').textContent = $('mapR').textContent = o.right || '';
        $('nowBar').hidden = o.part === null || o.part === undefined;
        $('nowFill').style.width = Math.round(Math.max(0, Math.min(1, o.part || 0)) * 100) + '%';
    }

    /* ---------------- The group ----------------
       One line in riding order, the leader on top. The spacing grows with the gap but never falls
       below one row, so it stays readable for two metres and for two hundred. Rows are kept per
       rider: that way they glide when somebody overtakes. */
    var ROW = 54, lineEl = null, rowEls = {}, touched = 0;

    function rowHtml(r) {
        var gap = '', word = false;
        if (r.stale) { gap = T('kein Signal'); word = true; }
        else if (r.me) gap = r.climb && r.speed !== null ? fmtSpeed(r.speed) + ' km/h' : '';
        else if (r.gapM === null) { gap = r.speed === null ? '' : T('noch ohne Abstand'); word = true; }
        else gap = Math.round(r.gapM) === 0 ? '0 m' : (r.gapM > 0 ? '+' : '−') + fmtDist(Math.abs(r.gapM));
        return '<span class="rdotl"></span><span class="rname">' + escapeHtml(r.me ? T('Du') : r.name) + '</span><span class="rgap num' + (word ? ' word' : '') + '">' + gap + '</span>';
    }

    function renderRiders(rows) {
        var box = $('riderList');
        if (!lineEl) {
            box.innerHTML = '<div class="gline"><div class="invite"><button data-share></button></div></div>';
            lineEl = box.firstChild;
            box.addEventListener('pointerdown', function () { touched = Date.now(); });
        }
        // Spacing by gap; if the group does not fit, the air goes first, then a little of the row height
        var air = rows.map(function (r, i) {
            if (!i) return 0;
            var prev = rows[i - 1].me ? 0 : rows[i - 1].gapM, cur = r.me ? 0 : r.gapM;
            return prev === null || cur === null ? 0 : Math.min(58, Math.max(0, prev - cur) * 0.95);
        });
        var free = box.clientHeight - 60, sum = air.reduce(function (a, b) { return a + b; }, 0);
        var row = Math.max(46, Math.min(ROW, free / Math.max(1, rows.length)));
        var f = sum > 0 ? Math.max(0, Math.min(1, (free - rows.length * row) / sum)) : 0;
        var y = 4, seen = {}, meY = null;
        rows.forEach(function (r, i) {
            if (i) y += row + air[i] * f;
            var el = rowEls[r.id], html = rowHtml(r), cls = 'rrow' + (r.me ? ' me' : '') + (r.ghost ? ' ghost' : '') + (r.stale ? ' gone' : '');
            if (!el) { el = rowEls[r.id] = document.createElement('div'); lineEl.appendChild(el); }
            if (el.className !== cls) el.className = cls;
            if (el._html !== html) { el.innerHTML = html; el._html = html; }
            var tr = 'translateY(' + Math.round(y) + 'px)';
            if (el.style.transform !== tr) el.style.transform = tr;
            seen[r.id] = true;
            if (r.me) meY = y;
        });
        Object.keys(rowEls).forEach(function (id) { if (!seen[id]) { rowEls[id].remove(); delete rowEls[id]; } });

        var alone = rows.length < 2, inv = lineEl.querySelector('.invite'), b = inv.firstChild, txt = alone ? T('Noch niemand da? Link senden') : T('Noch jemand dabei?');
        lineEl.classList.toggle('alone', alone);
        if (b._txt !== txt) { b.textContent = txt; b._txt = txt; }
        inv.style.top = Math.round(Math.max(y + (rows.length ? row : 0) + 6, box.clientHeight - 50)) + 'px';
        lineEl.style.height = Math.round(Math.max(box.clientHeight, y + row + 60)) + 'px';

        // Many riders: keep your own row in the middle, unless somebody is scrolling just now
        if (Date.now() - touched > 8000) box.scrollTop = meY !== null && y + row > box.clientHeight + 4 ? Math.max(0, meY + row / 2 - box.clientHeight / 2) : 0;
    }

    /* ---------------- Connection: only said when something is wrong ---------------- */
    function renderNet(state, txt) {
        var el = $('net');
        el.hidden = state === 'online' || state === 'off';
        el.className = state === 'err' ? 'err' : '';
        $('netTxt').textContent = txt;
    }

    /* Event in words (replay) */
    function eventText(an, e) {
        function nm(id) { var r = an.riders[id]; return escapeHtml((r && r.name) || id); }
        switch (e.type) {
            case 'pass':   return T('{a} überholt {b}', { a: nm(e.id), b: nm(e.over) });
            case 'attack': return T('{a} tritt an, {m} m gewonnen', { a: nm(e.id), m: e.gain });
            case 'drop':   return e.standing ? T('{a} steht', { a: nm(e.id) }) : T('{a} ist abgerissen', { a: nm(e.id) });
            case 'rejoin': return T('{a} ist wieder dran', { a: nm(e.id) });
            case 'lead':   return T('{a} übernimmt die Führung', { a: nm(e.id) });
            case 'msg':    return escapeHtml(e.name || nm(e.id)) + ': ' + escapeHtml(Msg.text(e.q));
            default:       return e.type;
        }
    }

    function escapeHtml(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    return {
        icon: icon, renderBig: renderBig, renderRiders: renderRiders, renderNet: renderNet,
        fmtDur: fmtDur, fmtHours: fmtHours, fmtDist: fmtDist, fmtSpeed: fmtSpeed, km: km, together: together, day: day,
        escapeHtml: escapeHtml, kmh: kmh, eventText: eventText
    };
})();
