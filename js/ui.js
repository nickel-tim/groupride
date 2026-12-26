/* ============================================================
 * ui.js -- presentation
 * ============================================================
 * On the handlebars: a number you grasp at a glance at 30 km/h
 * is worth more than five you would have to read. Hence
 * large, tabular and without animation on the numbers.
 * ============================================================ */

var UI = (function () {
    'use strict';

    /* Rider colours = jerseys: distinguishable on both backgrounds and still separable with
       red-green colour blindness (brightness varies too). Only the INDEX goes over the wire,
       so the order must stay; older apps show a slightly different shade. */
    var COLORS = ['#ffd400', '#35b6ff', '#ff4b3e', '#2fbf71',
                  '#b58bff', '#25d3de', '#ff9ecf', '#ff8a1f'];

    /* Symbols to choose from. Only the NUMBER from this list goes over the wire (no text):
       that way nobody can smuggle in arbitrary content, and the report stays tiny. The list
       may only grow at the end -- otherwise older apps show a wrong symbol. All single
       emoji characters (no zero-width-joiner sequences) that are rendered the same everywhere. */
    var EMOJIS = ['🚴', '🦊', '🐻', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐺', '🦅', '🐝',
                  '🦉', '🐧', '🐢', '🐇', '🔥', '⚡', '⭐', '🍀', '🚀', '🍕', '☕', '🎸'];
    function emojiOf(i) { return (typeof i === 'number' && i >= 0 && i < EMOJIS.length && i % 1 === 0) ? EMOJIS[i] : ''; }
    function validEmoji(i) { return emojiOf(i) ? i : null; }

    function $(id) { return document.getElementById(id); }
    function kmh(ms) { return ms * 3.6; }

    function fmtDur(ms) {
        var s = Math.round(ms / 1000);
        var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
        if (h) return h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
        return m + ':' + String(ss).padStart(2, '0');
    }
    function fmtDist(m) {
        var a = Math.abs(m);
        if (a < 1000) return Math.round(m) + ' m';
        return I18n.num(m / 1000, a < 10000 ? 2 : 1) + ' km';
    }
    function clock(t) {
        var d = new Date(t);
        return String(d.getHours()).padStart(2, '0') + ':' +
               String(d.getMinutes()).padStart(2, '0');
    }

    /* ---------------- Jersey ----------------
       How a rider looks everywhere: a jersey in his colour, his symbol on the chest. */
    var JERSEY = 'M13 4 2 11l5 9 4-2v19h18V18l4 2 5-9-11-7c-2 4.5-12 4.5-14 0z';
    function jerseyInner(color, emoji, stroke) {
        return '<path d="' + JERSEY + '" fill="' + color + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="2.2" stroke-linejoin="round"' : '') + '/>' +
               (emoji ? Emo.svg(emoji, 20, 25, 15) : '');
    }
    function jersey(color, emoji) {
        return '<svg class="jersey" viewBox="0 0 40 40" aria-hidden="true">' + jerseyInner(color, emoji) + '</svg>';
    }
    /* The same as a group inside another SVG, with its own stroke colour */
    function jerseyAt(x, y, size, color, emoji, stroke) {
        return '<g transform="translate(' + x + ' ' + y + ') scale(' + (size / 40) + ')">' + jerseyInner(color, emoji, stroke) + '</g>';
    }

    /* Elevations -> outline of a hill as an SVG area, W x H with the ridge between top and base */
    function ridge(eles, W, H, top, base) {
        var e = eles.filter(function (v) { return v !== null && v !== undefined; });
        if (e.length < 2) return '';
        var lo = Math.min.apply(null, e), hi = Math.max.apply(null, e), span = Math.max(30, hi - lo), d = '';
        e.forEach(function (v, i) { d += (i ? 'L' : 'M') + (i / (e.length - 1) * W).toFixed(1) + ' ' + (base - (v - lo) / span * (base - top)).toFixed(1); });
        return d + 'L' + W + ' ' + H + 'L0 ' + H + 'Z';
    }

    /* Distance -> radius on the dial.
       Logarithmic, because the relevant distances range from 5 m (rear wheel)
       to 500 m (dropped). With a linear scale everything below 50 m
       would be one dot in the centre. */
    function radiusFor(d) {
        var R = 92, DMAX = 500, K = 30;
        var v = Math.log(1 + d / K) / Math.log(1 + DMAX / K);
        return Math.max(0, Math.min(1, v)) * R;
    }

    /* ---------------- Speedometer ---------------- */
    function renderSpeed(speed, fresh) {
        var el = $('mySpeed');
        if (speed === null) { el.textContent = '--'; el.classList.add('stale'); return; }
        var v = kmh(speed);
        el.textContent = v < 10 ? I18n.num(v, 1) : String(Math.round(v));
        el.classList.toggle('stale', !fresh);
    }

    function renderRank(pos, total) {
        $('myRank').textContent = pos ? pos + '.' : '–';
        $('myRankLbl').textContent = total > 1 ? T('von {n}', { n: total }) : T('Position');
    }

    /* ---------------- Compass ----------------
       Track-up: your own direction of travel always points up, the
       arrows of the others lie relative to it. That is right while
       riding -- a north-fixed rose would first have to be converted. */
    function renderCompass(me, peers, heading) {
        var g = $('cPeers');
        var parts = [];

        $('cCenter').textContent = heading === null ? T('kein Kurs') : T('DU');

        for (var i = 0; i < peers.length; i++) {
            var p = peers[i];
            if (p.dist === null || p.bearing === null) continue;

            // Without an own heading it can only be drawn north-fixed
            var rel = (heading === null) ? p.bearing : (p.bearing - heading);
            var a = (rel - 90) * Math.PI / 180;      // -90: 0 degrees = up
            var r = radiusFor(p.dist);
            var x = Math.cos(a) * r, y = Math.sin(a) * r;

            var op = p.stale ? 0.4 : 1;
            parts.push('<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) +
                       '" r="' + (p.emoji ? 8.5 : 7) + '" fill="' + p.color + '" opacity="' + op + '"></circle>');
            if (p.emoji) {
                // Symbol in the dot; front/back as a small triangle beside it so that it does not get lost
                parts.push('<g opacity="' + op + '">' + Emo.svg(p.emoji, x, y, 13) + '</g>');
                if (p.ahead !== null) {
                    parts.push('<text x="' + (x + 11.5).toFixed(1) + '" y="' + (y + 2.6).toFixed(1) +
                               '" text-anchor="middle" font-size="7" font-weight="700" fill="' + p.color +
                               '" opacity="' + op + '">' + (p.ahead ? '▲' : '▼') + '</text>');
                }
            }
            // Front/back comes from the arc length, not from the bearing --
            // in a bend somebody lies to the side and is still in front.
            else if (p.ahead !== null) {
                parts.push('<text x="' + x.toFixed(1) + '" y="' + (y + 2.6).toFixed(1) +
                           '" text-anchor="middle" font-size="8" font-weight="700" ' +
                           'fill="rgba(0,0,0,.72)">' + (p.ahead ? '▲' : '▼') +
                           '</text>');
            }
            parts.push('<text class="cname" x="' + x.toFixed(1) + '" y="' + (y - 10).toFixed(1) +
                       '" text-anchor="middle" opacity="' + op + '">' + escapeHtml(p.short) + '</text>');
        }
        g.innerHTML = parts.join('');
    }

    /* ---------------- Road ----------------
       The group in riding order on a strip of asphalt, the leader on top. On the compass riders
       close together cover each other; here everybody has a row. The spacing grows with the gap
       but never falls below one row, so the picture stays readable for two metres and for two
       hundred. Rows are kept per rider: that way they glide when somebody overtakes. */
    var ROW = 58, roadEl = null, laneRows = {}, roadTouch = 0;

    function roadHtml(r) {
        var tag = '';
        if (r.ghost) tag = '<span class="tag ghost">' + T('GHOST') + '</span>';
        else if (r.dropped) tag = '<span class="tag drop">' + T('ABGERISSEN') + '</span>';
        else if (r.stale) tag = '<span class="tag stale">' + T('KEIN SIGNAL') + '</span>';
        else if (r.me) tag = '<span class="tag">' + T('DU') + '</span>';

        var v = r.speed === null ? '--' : (kmh(r.speed) < 10 ? I18n.num(kmh(r.speed), 1) : String(Math.round(kmh(r.speed)))), gap;
        if (r.me) gap = '<b>' + v + '</b><i>km/h</i>';
        else if (r.gapM === null) gap = '<b>' + v + '</b><i>km/h, ' + T('ohne Bezug') + '</i>';
        else gap = '<b>' + (r.gapM > 0 ? '+' : '−') + fmtDist(Math.abs(r.gapM)) + '</b><i>' +
                   (r.gapS === null ? '' : Math.round(Math.abs(r.gapS)) + ' s, ') + v + ' km/h</i>';
        return '<div class="rname"><span>' + escapeHtml(r.name) + '</span>' + tag + '</div>' +
               jersey(r.color, r.emoji) + '<div class="rgap num">' + gap + '</div>';
    }

    function renderRiders(rows) {
        var box = $('riderList');
        if (!roadEl || roadEl.parentNode !== box) {
            box.innerHTML = '<div class="road"><div class="lane"></div><div class="invite"></div></div>';
            roadEl = box.firstChild; laneRows = {};
            box.addEventListener('pointerdown', function () { roadTouch = Date.now(); });
        }
        // Spacing by gap; if the group does not fit, the air goes first, then a little of the row height
        var air = rows.map(function (r, i) {
            if (!i) return 0;
            var prev = rows[i - 1].me ? 0 : rows[i - 1].gapM, cur = r.me ? 0 : r.gapM;
            return prev === null || cur === null ? 0 : Math.min(46, Math.max(0, prev - cur) * 0.5);
        });
        var free = box.clientHeight - 10, sum = air.reduce(function (a, b) { return a + b; }, 0);
        var row = Math.max(50, Math.min(ROW, free / Math.max(1, rows.length)));
        var f = sum > 0 ? Math.max(0, Math.min(1, (free - rows.length * row) / sum)) : 0;
        var y = 5, seen = {}, meY = null, moving = false;
        rows.forEach(function (r, i) {
            if (i) y += row + air[i] * f;
            var el = laneRows[r.id], html = roadHtml(r), cls = 'rrow' + (r.me ? ' me' : '') + (r.stale ? ' gone' : '');
            if (!el) { el = laneRows[r.id] = document.createElement('div'); roadEl.appendChild(el); }
            if (el.className !== cls) el.className = cls;
            if (el._html !== html) { el.innerHTML = html; el._html = html; }
            var tr = 'translateY(' + Math.round(y) + 'px)';
            if (el.style.transform !== tr) el.style.transform = tr;
            seen[r.id] = true;
            if (r.me) { meY = y; moving = r.speed !== null && r.speed > 1; }
        });
        Object.keys(laneRows).forEach(function (id) { if (!seen[id]) { laneRows[id].remove(); delete laneRows[id]; } });
        roadEl.classList.toggle('moving', moving);

        // Below the last rider: invite
        var inv = roadEl.querySelector('.invite');
        var ih = (rows.length ? '' : '<div class="empty">' + T('Noch niemand verbunden.') + '<br>' + T('Lade andere ein – wer den Link öffnet, erscheint hier.') + '</div>') +
                 '<button data-share="link">' + T('Einladen') + '</button><button data-share="qr">' + T('QR-Code') + '</button>';
        if (inv._html !== ih) { inv.innerHTML = ih; inv._html = ih; }
        inv.style.marginTop = (rows.length ? Math.max(y + row, box.clientHeight - 76) + 4 : 24) + 'px';

        // Many riders: keep your own row in the middle, unless somebody is scrolling just now
        if (Date.now() - roadTouch > 8000) {
            box.scrollTop = meY !== null && y + row > box.clientHeight + 4 ? Math.max(0, meY + row / 2 - box.clientHeight / 2) : 0;
        }
    }

    /* ---------------- Front work ---------------- */
    function renderFrontWork(rows) {
        if (!rows.length) { $('frontWork').innerHTML =
            '<div class="empty">' + T('Sobald gefahren wird, zählt hier mit, wer vorne war.') + '</div>';
            return; }
        var max = 0;
        rows.forEach(function (r) { if (r.frontMs > max) max = r.frontMs; });
        var out = rows.map(function (r) {
            var w = max ? (100 * r.frontMs / max) : 0;
            return '<div class="fw"><div><span>' + escapeHtml(r.name) + '</span>' +
                '<span class="num">' + Math.round(r.share * 100) + ' %<small>' + fmtDur(r.frontMs) + '</small></span></div>' +
              '<div class="bar"><i style="width:' + w.toFixed(0) +
                '%;background:' + r.color + '"></i></div></div>';
        });
        $('frontWork').innerHTML = out.join('');
    }

    /* ---------------- Events ---------------- */
    var ICONS = { pass: '⇄', attack: Emo.img('⚡'), drop: '✂',
                  rejoin: '↻', lead: '⚑', msg: '✉' };

    function renderEvents(evs) {
        if (!evs.length) { $('eventList').innerHTML =
            '<div class="empty">' + T('Überholvorgänge, Antritte und Abrisse erscheinen hier, sobald die Streckenachse steht (etwa 150 m nach dem Start).') + '</div>'; return; }
        var out = evs.slice().reverse().slice(0, 80).map(function (e) {
            return '<div class="ev ' + e.type + '">' +
                '<span class="tm num">' + clock(e.t) + '</span>' +
                '<span class="ic">' + (ICONS[e.type] || '•') + '</span>' +
                '<span>' + e.text + '</span></div>';
        });
        $('eventList').innerHTML = out.join('');
    }

    /* ---------------- Climbs ---------------- */
    function renderClimbs(climbs) {
        if (!climbs.length) { $('climbList').innerHTML =
            '<div class="empty">' + T('Noch kein Anstieg erkannt.') + '<br>' +
            T('Erkannt werden Rampen ab etwa 200 m Länge und 12 Höhenmetern – kürzere gibt die GPS-Höhe nicht her.') + '</div>'; return; }

        var out = climbs.map(function (c) {
            var rank = c.ranking.map(function (x, i) {
                return '<div class="crank' + (i === 0 ? ' win' : '') + '">' +
                    '<span class="pos num">' + (i + 1) + '.</span>' +
                    '<span class="nm"><span class="cdot" style="background:' + x.color + '"></span>' +
                    escapeHtml(x.name) + '</span>' +
                    '<span class="tme num">' + fmtDur(x.ms) + '</span>' +
                    '<span class="vam num">' + Math.round(x.vam) + ' ' + T('Hm/h') + '</span></div>';
            }).join('') || '<div class="empty" style="padding:4px 0">' + T('Noch niemand oben.') + '</div>';

            return '<div class="climb"><div class="hd">' +
                '<span class="ttl">' + T('Anstieg {n}', { n: c.no }) + '</span>' +
                '<span class="meta num">+' + c.gain.toFixed(0) + ' ' + T('Hm') + ' &middot; ' +
                fmtDist(c.len) + ' &middot; ' + I18n.num(c.grade * 100, 1) + ' %</span>' +
                '</div>' + rank + '</div>';
        });
        $('climbList').innerHTML = out.join('');
    }

    /* ---------------- Header / hints ---------------- */
    function renderNet(state, txt) {
        var d = $('netDot');
        d.className = state === 'online' ? 'on' : state === 'off' ? '' : state === 'err' ? 'err' : 'wait';
        $('netTxt').innerHTML = txt;
    }
    function renderHeadingSrc(h) {
        $('hdSrc').textContent = h.deg === null ? h.src
            : Math.round(h.deg) + '° ' + h.src;
    }

    function badge(id, n) {
        var el = $(id);
        el.hidden = !n;
        el.textContent = n;
    }

    /* Event in words. Takes the analysis along so that the same wording
       applies to the live ride and the replay. */
    function eventText(an, e) {
        function nm(id) { var r = an.riders[id]; return escapeHtml((r && r.name) || id); }
        switch (e.type) {
            case 'pass':   return T('{a} überholt {b}', { a: nm(e.id), b: nm(e.over) });
            case 'attack': return T('{a} tritt an – {m} m gewonnen', { a: nm(e.id), m: e.gain }) +
                                  (e.surge ? ' (+' + e.surge + ' km/h)' : '');
            case 'drop':   return (e.standing ? T('{a} steht', { a: nm(e.id) }) : T('{a} ist abgerissen', { a: nm(e.id) })) +
                                  (e.gap ? ' – ' + T('{d} zurück', { d: fmtDist(e.gap) }) : '');
            case 'rejoin': return T('{a} ist wieder dran', { a: nm(e.id) });
            case 'lead':   return e.from ? T('{a} übernimmt die Führung von {b}', { a: nm(e.id), b: nm(e.from) }) : T('{a} übernimmt die Führung', { a: nm(e.id) });
            case 'msg':    return escapeHtml(e.name || nm(e.id)) + ': ' + Msg.html(e.q);
            default:       return e.type;
        }
    }

    function escapeHtml(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    return {
        jersey: jersey, jerseyAt: jerseyAt, ridge: ridge,
        COLORS: COLORS, EMOJIS: EMOJIS, emojiOf: emojiOf, validEmoji: validEmoji,
        renderSpeed: renderSpeed, renderRank: renderRank,
        renderCompass: renderCompass, renderRiders: renderRiders,
        renderFrontWork: renderFrontWork, renderEvents: renderEvents,
        renderClimbs: renderClimbs, renderNet: renderNet,
        renderHeadingSrc: renderHeadingSrc, badge: badge,
        fmtDur: fmtDur, fmtDist: fmtDist, escapeHtml: escapeHtml, kmh: kmh, eventText: eventText
    };
})();
