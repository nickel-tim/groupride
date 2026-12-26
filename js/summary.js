/* ============================================================
 * summary.js -- the page of a ride, and its image to share
 * ============================================================
 * Computed from the saved ride -- not from the live state. The ride runs through once with
 * the same analysis as in the replay; on the way sixty samples are taken of how far everybody
 * was behind the leader. That gives the chart "who was where", front work and climbs. Your
 * own numbers (distance, speed, elevation gain) come from your track, freed from GPS noise.
 *
 * The slider moves through the ride: your dot runs along the map, and the line below says
 * at which kilometre you were in which position.
 *
 * The image is an SVG that is painted onto a canvas and shared as a PNG (Web Share with file,
 * otherwise download). It contains no map in the background, only the ridden line -- so it
 * reveals nothing about the place except the shape of the route.
 * ============================================================ */

var Summary = (function () {
    'use strict';

    var N = 60;                      // samples over the whole ride

    /* Gap in metres -> height in the chart, 0 (front) to 1. Compressed, so that ten metres in the
       bunch stay visible even when somebody is a kilometre behind. */
    function depth(g, max) { return Math.log(1 + Math.max(0, g) / 15) / Math.log(1 + max / 15); }

    function esc(s) { return UI.escapeHtml(s); }
    function kmhOf(ms) { return I18n.num(ms * 3.6, 1); }

    /* ---------- compute ---------- */
    function forRide(rideId, onProgress) {
        var rec = Rides.get(rideId);
        if (!rec) return Promise.reject(new Error(T('Ausfahrt nicht gefunden.')));
        return forData(rec, Rides.getGroup(rideId), onProgress);
    }

    /* rec: a ride as Rides.make returns it, group: Recorder.pack() or null */
    function forData(rec, g, onProgress) {
        var data = g ? Recorder.unpack(g) : null, pts = Rides.unpack(rec);
        if (!data) data = { me: 'me', riders: { me: { name: T('Du'), pts: pts } } };
        var meId = data.me, sess = new Session(data), snaps = [], span = sess.t1 - sess.t0;

        function sample(i) {
            if (i > N) return Promise.resolve();
            return sess.workAsync(sess.t0 + span * i / N, 3000).then(function () {
                var ord = sess.an.order(), gaps = {}, rank = 0;
                ord.forEach(function (r, k) { if (!sess.an.isStale(r)) gaps[r.id] = ord[0].s - r.s; if (r.id === meId) rank = k + 1; });
                snaps.push({ t: sess.t0 + span * i / N, gaps: gaps, rank: rank, n: Object.keys(gaps).length, long: sess.route.length() > 150 });
                if (onProgress) onProgress(i / N);
                return sample(i + 1);
            });
        }
        return sample(0).then(function () {
            var an = sess.an;
            an.scanClimbs();
            var ord = an.order(), own = Track.stats(pts), soft = Track.smooth(pts, 4), cum = Track.cumulative(pts), whole = cum[cum.length - 1] || 1;

            var total = 0; ord.forEach(function (r) { total += r.frontMs; });
            var riders = ord.map(function (r, i) {
                return { id: r.id, name: r.name || r.id, me: r.id === meId, rank: i + 1, frontMs: r.frontMs, share: total ? r.frontMs / total : 0, max: r.maxSpeed || 0 };
            });
            var big = null; an.events.forEach(function (e) { if (e.type === 'attack' && (!big || e.gain > big.gain)) big = e; });
            function nm(id) { if (id === meId) return T('Du'); var r = an.riders[id]; return (r && r.name) || id; }

            // Climbs: your time and place, otherwise that of the fastest
            var climbs = an.climbs.map(function (c) {
                var rank = an.climbRanking(c), k = -1;
                rank.forEach(function (x, i) { if (x.id === meId) k = i; });
                return { no: c.no, len: c.len, grade: c.grade, place: k + 1, ms: k >= 0 ? rank[k].ms : null, first: rank.length ? { name: nm(rank[0].id), ms: rank[0].ms } : null };
            });

            // Best times and records of this ride (from storage, not recomputed)
            Segments.use('real');
            var efforts = [];
            Segments.list().forEach(function (seg) {
                var e = seg.efforts.filter(function (x) { return x.ride === rec.id; })[0];
                if (!e) return;
                var best = Segments.bestOf(seg);
                efforts.push({ name: seg.name, ms: e.ms, isPB: best && best.ride === rec.id, rank: seg.efforts.filter(function (x) { return x.ms < e.ms; }).length + 1, of: seg.efforts.length });
            });
            var recs = [], st = Segments.bests();
            Segments.RECORDS.forEach(function (R) { if (st[R.key] && st[R.key].ride === rec.id) recs.push(R.label); });

            // Your place on the map and your distance at every sample
            var way = snaps.map(function (x) {
                var p = Track.atTime(soft, Math.max(pts[0].t, Math.min(pts[pts.length - 1].t, x.t)));    // others may have started earlier
                return { lat: p.lat, lon: p.lon, ele: p.ele, i: p.i, m: cum[p.i] / whole * own.dist };
            });
            return {
                rideId: rec.id, name: rec.name, src: rec.src, start: rec.start, own: own, group: riders.length > 1, riders: riders, snaps: snaps, way: way,
                attack: big ? { name: nm(big.id), gain: big.gain } : null,
                top: riders.reduce(function (a, r) { return r.max > a.v ? { v: r.max, name: nm(r.id) } : a; }, { v: 0, name: '' }),
                climbs: climbs, efforts: efforts, records: recs, line: soft.map(function (p) { return [p.lat, p.lon]; })
            };
        });
    }

    /* The ride in one sentence. Only says what the order of the samples really shows. */
    function story(d) {
        if (!d.group) return T('Dein Höhenprofil');
        var s = d.snaps.filter(function (x) { return x.rank && x.long && x.n > 1; });
        if (s.length < 4) return T('Wer wo war');
        var a = s[0].rank, z = s[s.length - 1].rank, n = d.riders.length;
        if (z === 1 && s.every(function (x) { return x.rank === 1; })) return T('Du warst von Anfang bis Ende vorn.');
        if (z === 1 && a === n && n > 2) return T('Du hast dich vom Ende an die Spitze gefahren.');
        if (z === 1) return T('Am Ende warst du vorn.');
        if (z < a) return T('Du hast dich von Platz {a} auf Platz {b} gefahren.', { a: a, b: z });
        return T('Du bist als {n}. angekommen.', { n: z });
    }

    /* ---------- Display (HTML) ---------- */
    var W = 300, H = 170;
    function chart(d) {
        var out = '', ends = [];
        function line(vals, max) {                 // null = no value: the line pauses
            var p = '', pen = false;
            vals.forEach(function (v, i) { if (v === null) { pen = false; return; } p += (pen ? 'L' : 'M') + (i / N * W).toFixed(1) + ' ' + (8 + Math.min(1, v / max) * (H - 16)).toFixed(1); pen = true; });
            return p;
        }
        if (d.group) {
            var max = 40;
            d.snaps.forEach(function (x) { if (x.long) for (var id in x.gaps) max = Math.max(max, x.gaps[id]); });
            d.riders.slice(0, 9).sort(function (a, b) { return (a.me ? 1 : 0) - (b.me ? 1 : 0); }).forEach(function (r) {
                var v = d.snaps.map(function (x) { return x.long && x.gaps[r.id] !== undefined ? depth(x.gaps[r.id], max) : null; }), last = null;
                v.forEach(function (x) { if (x !== null) last = x; });
                if (last === null) return;
                out += '<path class="gapl' + (r.me ? ' me' : '') + '" d="' + line(v, 1) + '"/>';
                ends.push({ y: 8 + last * (H - 16), t: r.me ? T('Du') : r.name.slice(0, 8), me: r.me });
            });
            ends.sort(function (a, b) { return a.y - b.y || (a.me ? -1 : 1); });
            for (var i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 18);
            out += ends.map(function (e) { return '<text' + (e.me ? ' class="me"' : '') + ' x="' + (W + 10) + '" y="' + (e.y + 5).toFixed(0) + '">' + esc(e.t) + '</text>'; }).join('');
        } else {
            var el = d.way.map(function (p) { return p.ele; }), ok = el.filter(function (v) { return v !== null && v !== undefined; });
            if (ok.length < 5) return '';
            var hi = Math.max.apply(null, ok), span = Math.max(30, hi - Math.min.apply(null, ok));
            out = '<path class="gapl me" d="' + line(el.map(function (v) { return v === null || v === undefined ? null : hi - v; }), span) + '"/>';
        }
        return '<svg class="gapsvg" viewBox="0 0 366 ' + Math.max(H, Math.ceil(ends.length ? ends[ends.length - 1].y + 12 : 0)) + '" role="img" aria-label="' + esc(story(d)) + '">' + out + '<path class="gapc" id="sumCur" d=""/></svg>';
    }

    function tile(v, l) { return '<div class="sumtile"><b class="num">' + v + '</b><span>' + l + '</span></div>'; }
    function srow(a, b, v, w, best) { return '<div class="srow"><span><b>' + a + '</b>' + (b ? '<small>' + b + '</small>' : '') + '</span><div><b class="num">' + v + '</b>' + (w ? '<small' + (best ? ' class="best"' : '') + '>' + w + '</small>' : '') + '</div></div>'; }

    function html(d) {
        var o = d.own, k = UI.km(o.dist), out = [], c = chart(d);
        out.push('<div class="sumbig"><b class="num' + (k.length > 2 ? ' long' : '') + '">' + k + '</b><span>' + T('Kilometer') + '</span></div>');
        out.push('<div class="sumwhen">' + esc(d.name) + ' <span>' + esc(d.src === 'sim' ? '' : UI.day(d.start) + (d.group ? ' ' + UI.together(d.riders.length) : '')) + '</span></div>');
        out.push('<div class="sumgrid">' + tile(UI.fmtHours(o.moving || o.dur), T('Fahrzeit')) + tile(kmhOf(o.avg), T('Ø km/h')) + tile(String(Math.round(o.gain)), T('Höhenmeter')) + '</div>');
        out.push('<div class="sumkeep" id="sumKeep" hidden></div>');                      // where the ride is stored (app.js)
        out.push('<div class="summap" id="sumMap"></div>');
        out.push('<div class="sumgap">' + (c ? '<h2>' + story(d) + '</h2>' + c : '') +
                 '<div style="width:' + ((W + 28) / 366 * 100).toFixed(2) + '%;margin-left:-14px"><input type="range" id="sumPos" min="0" max="' + N + '" value="' + N + '" aria-label="' + esc(T('Durch die Fahrt schieben')) + '"></div>' +
                 '<div class="gapinfo num"><span id="sumKm"></span><span id="sumPlace"></span></div></div>');

        if (d.climbs.length) {
            out.push('<h2>' + T('Anstiege') + '</h2>');
            d.climbs.forEach(function (x) {
                var t = x.ms !== null ? x.ms : x.first ? x.first.ms : null;
                out.push(srow(T('Anstieg {n}', { n: x.no }), UI.fmtDist(x.len) + ', ' + I18n.num(x.grade * 100, 1) + ' %', t === null ? '–' : UI.fmtDur(t),
                    !d.group ? '' : x.place === 1 ? T('Am schnellsten oben') : x.place ? T('{n}. in der Gruppe', { n: x.place }) : x.first ? esc(x.first.name) : '', x.place === 1));
            });
        }
        if (d.efforts.length || d.records.length) {
            out.push('<h2>' + T('Bestzeiten und Rekorde') + '</h2>');
            d.efforts.forEach(function (e) { out.push(srow(esc(e.name), '', UI.fmtDur(e.ms), e.isPB ? T('Bestzeit') : T('Platz {r} von {n}', { r: e.rank, n: e.of }), e.isPB)); });
            if (d.records.length) out.push('<div class="srow"><span><b>' + d.records.map(function (r) { return esc(T(r)); }).join(', ') + '</b><small class="best">' + T('Neuer Rekord') + '</small></span></div>');
        }
        if (d.group) {
            out.push('<h2>' + T('Vorn im Wind') + '</h2>');
            var max = Math.max.apply(null, d.riders.map(function (r) { return r.share; })) || 1;
            d.riders.filter(function (r) { return r.share >= 0.005; }).sort(function (a, b) { return b.share - a.share; }).forEach(function (r) {
                out.push('<div class="wind' + (r.me ? ' me' : '') + '"><span>' + esc(r.me ? T('Du') : r.name) + '</span><i style="width:' + Math.round(100 * r.share / max) + '%"></i><span class="num">' + Math.round(r.share * 100) + ' %</span></div>');
            });
            if (d.attack || d.top.v) out.push('<h2>' + T('Und sonst') + '</h2>');
            if (d.attack) out.push(srow(T('Stärkster Antritt'), esc(d.attack.name), '+' + d.attack.gain + ' m'));
            if (d.top.v) out.push(srow(T('Höchstes Tempo'), esc(d.top.name), kmhOf(d.top.v) + ' km/h'));
        }
        return out.join('');
    }

    /* Bring the page to life: map, slider. Called again when the size or the street map changes. */
    function mount(d) {
        var sl = document.getElementById('sumPos'), box = document.getElementById('sumMap');
        if (!sl || !box) return;
        var m = null;
        function show() {
            var i = +sl.value, p = d.way[i], x = d.snaps[i];
            m = RouteMap.draw(box, { pad: [36, 40, 36], lines: [{ pts: d.line, halo: true }, { pts: d.line.slice(0, Math.max(1, p.i + 1)).concat([[p.lat, p.lon]]), cls: 'me' }], dots: [{ lat: p.lat, lon: p.lon, cls: 'me' }], quiet: d.src === 'sim' });
            var cur = document.getElementById('sumCur'), X = (i / N * W).toFixed(1);
            if (cur) cur.setAttribute('d', 'M' + X + ' 0V' + H);
            document.getElementById('sumKm').textContent = T('Kilometer {n}', { n: I18n.num(p.m / 1000, d.own.dist < 10000 ? 1 : 0) });
            document.getElementById('sumPlace').textContent = d.group ? (!x.rank || !x.long || x.n < 2 ? '' : x.rank === 1 ? T('Du führst') : T('Du bist {n}.', { n: x.rank }))
                : p.ele === null || p.ele === undefined ? '' : Math.round(p.ele) + ' m';
        }
        sl.oninput = show; show();
        return m;
    }

    /* ---------- Image (SVG -> PNG) ---------- */
    function cardSvg(d) {
        var CW = 720, CH = 1080, o = d.own, k = UI.km(o.dist), p = [], INK = '#0b0d0f', MUT = '#5a6165', RED = '#f2263f';
        var FONT = "Helvetica Neue, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif";
        function txt(x, y, t, size, fill, w, extra) { return '<text x="' + x + '" y="' + y + '" font-family="' + FONT + '" font-size="' + size + '" fill="' + fill + '" font-weight="' + (w || 400) + '" ' + (extra || '') + '>' + esc(t) + '</text>'; }
        p.push(txt(44, 262, k, 270, INK, 400, 'letter-spacing="-16"'));
        p.push(txt(676, 262, T('Kilometer'), 28, MUT, 400, 'text-anchor="end"'));
        p.push(txt(52, 332, d.name, 34, INK, 600));
        p.push(txt(52, 374, UI.day(d.start) + (d.group ? ' ' + UI.together(d.riders.length) : ''), 26, MUT));
        // your line, fitted into the middle
        var fr = Geo.frame(d.line[0][0], d.line[0][1]), q = d.line.map(function (a) { return fr.toXY(a[0], a[1]); });
        var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        q.forEach(function (a) { x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x); y0 = Math.min(y0, a.y); y1 = Math.max(y1, a.y); });
        var s = Math.min(560 / Math.max(40, x1 - x0), 420 / Math.max(40, y1 - y0)), step = Math.max(1, Math.floor(q.length / 600));
        function at(a) { return (360 + (a.x - (x0 + x1) / 2) * s).toFixed(1) + ' ' + (640 - (a.y - (y0 + y1) / 2) * s).toFixed(1); }
        p.push('<path d="' + q.filter(function (a, i) { return i % step === 0 || i === q.length - 1; }).map(function (a, i) { return (i ? 'L' : 'M') + at(a); }).join('') + '" fill="none" stroke="' + RED + '" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>');
        [[UI.fmtHours(o.moving || o.dur), T('Fahrzeit')], [kmhOf(o.avg), T('Ø km/h')], [String(Math.round(o.gain)), T('Höhenmeter')]].forEach(function (t, i) {
            p.push(txt(52 + i * 216, 960, t[0], 50, INK, 500, 'letter-spacing="-2"')); p.push(txt(52 + i * 216, 996, t[1], 24, MUT));
        });
        p.push(txt(52, 1048, 'Gruppenausfahrt', 22, MUT));
        return { W: CW, H: CH, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + CW + '" height="' + CH + '" viewBox="0 0 ' + CW + ' ' + CH + '"><rect width="' + CW + '" height="' + CH + '" fill="#f3f4f4"/>' + p.join('') + '</svg>' };
    }

    function toPng(card) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () {
                var c = document.createElement('canvas'), s = 2;
                c.width = card.W * s; c.height = card.H * s;
                var x = c.getContext('2d'); x.scale(s, s); x.drawImage(img, 0, 0);
                c.toBlob(function (b) { b ? resolve(b) : reject(new Error(T('Bild konnte nicht erzeugt werden.'))); }, 'image/png');
            };
            img.onerror = function () { reject(new Error(T('Bild konnte nicht erzeugt werden.'))); };
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(card.svg);
        });
    }

    /* Share: Web Share with file (phone), otherwise download. */
    function share(d) {
        return toPng(cardSvg(d)).then(function (blob) {
            var name = 'ausfahrt_' + new Date(d.start).toISOString().slice(0, 10) + '.png';
            var file = new File([blob], name, { type: 'image/png' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                return navigator.share({ files: [file], title: d.name }).catch(function (e) { if (e && e.name !== 'AbortError') throw e; });
            }
            var a = document.createElement('a'), u = URL.createObjectURL(blob);
            a.href = u; a.download = name; document.body.appendChild(a); a.click();
            setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 1500);
        });
    }

    return { forRide: forRide, forData: forData, html: html, mount: mount, story: story, cardSvg: cardSvg, toPng: toPng, share: share };
})();
