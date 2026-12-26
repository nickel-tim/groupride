/* ============================================================
 * routemap.js -- a still map: ridden lines and a few dots
 * ============================================================
 * Used wherever a route is looked at and not steered by: home, meeting point,
 * page of a ride, all rides. The live map and the replay use MapCtl.
 *
 * The street map underneath is off until somebody switches it on (Tiles.ask):
 * whoever loads tiles shows the tile server his IP address and roughly where
 * he is looking. One yes counts for all maps of the app.
 * ============================================================ */

var Tiles = (function () {
    'use strict';
    var listeners = [];
    function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function write(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function on() { return read('tiles') === '1' && read('tilesOn') === '1'; }
    function set(v) { if (v) write('tiles', '1'); write('tilesOn', v ? '1' : '0'); listeners.forEach(function (f) { f(); }); }
    /* Ask once, then switch on */
    function ask() {
        if (read('tiles') !== '1' && !confirm(T('Straßenkarte einblenden?\n\nDein Handy lädt dafür Kartenbilder von openstreetmap.org. Der Anbieter sieht deine IP-Adresse und den ungefähren Ausschnitt, nicht deinen Namen und nicht deine Gruppe.'))) return false;
        set(true); return true;
    }
    return { on: on, set: set, ask: ask, onChange: function (f) { listeners.push(f); } };
})();

var RouteMap = (function () {
    'use strict';

    function f(n) { return n.toFixed(1); }

    /* o: { lines: [{ pts: [[lat, lon], ...], cls }], dots: [{ lat, lon, cls, label }],
            pad: [top, side, bottom], min: smallest extent in metres, empty: text without anything to draw }
       -> { xy(lat, lon) } or null */
    function draw(root, o) {
        root.classList.add('rm');
        var W = root.clientWidth, H = root.clientHeight, all = [];
        if (!W || !H) return null;
        (o.lines || []).forEach(function (l) { l.pts.forEach(function (p) { all.push(p); }); });
        (o.dots || []).forEach(function (d) { all.push([d.lat, d.lon]); });
        var svg = root.querySelector('.rmsvg');
        if (!svg) {
            root.innerHTML = '<svg class="mtiles" aria-hidden="true"></svg><svg class="rmsvg" aria-hidden="true"></svg><div class="rmempty" hidden></div>' +
                '<button class="mappill" data-tiles hidden></button><a class="mapattr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" hidden>© OpenStreetMap</a>';
            svg = root.querySelector('.rmsvg');
            root.querySelector('[data-tiles]').addEventListener('click', function (e) { e.stopPropagation(); Tiles.ask(); });
            root.querySelector('.mapattr').addEventListener('click', function (e) { e.stopPropagation(); });
        }
        var tsvg = root.querySelector('.mtiles'), pill = root.querySelector('[data-tiles]'), empty = root.querySelector('.rmempty'), tiles = Tiles.on() && all.length > 0;
        pill.textContent = T('Straßenkarte');
        pill.hidden = Tiles.on() || !all.length || !!o.quiet;
        root.querySelector('.mapattr').hidden = !tiles;
        empty.hidden = !!all.length; empty.textContent = o.empty || '';
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
        if (!all.length) { svg.innerHTML = ''; MapView.clearTiles(tsvg); return null; }

        var fr = Geo.frame(all[0][0], all[0][1]), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        all.forEach(function (p) { var q = fr.toXY(p[0], p[1]); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); });
        var pad = o.pad || [30, 34, 30], min = o.min || 60;
        var k = Math.min((W - 2 * pad[1]) / Math.max(min, x1 - x0), (H - pad[0] - pad[2]) / Math.max(min, y1 - y0));
        var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mx = W / 2, my = pad[0] + (H - pad[0] - pad[2]) / 2;
        function xy(lat, lon) { var q = fr.toXY(lat, lon); return { x: mx + (q.x - cx) * k, y: my - (q.y - cy) * k }; }

        if (tiles) MapView.drawTiles(tsvg, { W: W, H: H, k: k, tpl: MapView.tileUrl(), toScreen: xy,
            fromScreen: function (X, Y) { return fr.toLatLon(cx + (X - mx) / k, cy - (Y - my) / k); } });
        else MapView.clearTiles(tsvg);

        var parts = [], boxes = [];
        function path(pts) {
            var d = '', last = null;
            pts.forEach(function (p, i) { var q = xy(p[0], p[1]); if (last && i < pts.length - 1 && Math.hypot(q.x - last.x, q.y - last.y) < 1.5) return; d += (last ? 'L' : 'M') + f(q.x) + ' ' + f(q.y); last = q; });
            return d;
        }
        (o.lines || []).forEach(function (l) {
            var d = path(l.pts);
            if (l.halo) parts.push('<path class="rmcase" d="' + d + '"/>');
            parts.push('<path class="rmline ' + (l.cls || '') + '"' + (l.id ? ' data-id="' + l.id + '"' : '') + ' d="' + d + '"/>');
        });
        (o.dots || []).forEach(function (d) { d.q = xy(d.lat, d.lon); d.r = d.cls === 'me' ? 13 : 9; boxes.push({ x: d.q.x - d.r, y: d.q.y - d.r, w: 2 * d.r, h: 2 * d.r }); });
        (o.dots || []).forEach(function (d) {
            parts.push('<circle class="rmdot ' + (d.cls || '') + '" cx="' + f(d.q.x) + '" cy="' + f(d.q.y) + '" r="' + d.r + '"/>');
            if (!d.label) return;
            var w = d.label.length * 8.4, r = d.r;           // name left, right, above or below: wherever there is room
            var c = [[d.q.x - r - 7, d.q.y + 5, 'end', d.q.x - r - 7 - w], [d.q.x + r + 7, d.q.y + 5, 'start', d.q.x + r + 7],
                     [d.q.x, d.q.y - r - 9, 'middle', d.q.x - w / 2], [d.q.x, d.q.y + r + 20, 'middle', d.q.x - w / 2]];
            for (var i = 0; i < c.length; i++) {
                var b = { x: c[i][3], y: c[i][1] - 14, w: w, h: 18 };
                if (b.x < 4 || b.x + b.w > W - 4 || b.y < 2 || b.y + b.h > H - 2) continue;
                if (boxes.some(function (o2) { return b.x < o2.x + o2.w && b.x + b.w > o2.x && b.y < o2.y + o2.h && b.y + b.h > o2.y; })) continue;
                boxes.push(b);
                parts.push('<text class="rmtxt" x="' + f(c[i][0]) + '" y="' + f(c[i][1]) + '" text-anchor="' + c[i][2] + '">' + UI.escapeHtml(d.label) + '</text>');
                return;
            }
        });
        svg.innerHTML = parts.join('');
        return { xy: xy, svg: svg, path: path };
    }

    /* The shape of a route as a small sign, 64 x 64 */
    function glyph(pts) {
        if (!pts || pts.length < 2) return '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><path d="M8 50C22 44 20 30 32 28S46 22 56 10" stroke-dasharray="2 7"/></svg>';
        var fr = Geo.frame(pts[0][0], pts[0][1]), q = pts.map(function (p) { return fr.toXY(p[0], p[1]); });
        var xs = q.map(function (p) { return p.x; }), ys = q.map(function (p) { return p.y; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        var k = 52 / Math.max(30, x1 - x0, y1 - y0);
        return '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><path d="' + q.map(function (p, i) {
            return (i ? 'L' : 'M') + f(32 + (p.x - (x0 + x1) / 2) * k) + ' ' + f(32 - (p.y - (y0 + y1) / 2) * k); }).join('') + '"/></svg>';
    }

    return { draw: draw, glyph: glyph };
})();
