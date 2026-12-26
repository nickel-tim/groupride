/* ============================================================
 * backup.js -- the rides of the account: bring them back, delete them
 * ============================================================
 * Uploading is the job of liga-sync.js (a ride is uploaded once and serves both the backup and the
 * league). This file does the way back:
 *
 *   - sync() fetches the list of rides in the account. Rides this phone does not know are fetched
 *     one after another; they count for segments and records, and the newest are stored on the phone.
 *   - The browser only has room for a few hours of riding (localStorage, about 5 MB). That is why
 *     only a part is stored; older rides stay in the list ("im Konto") and are fetched when opened.
 *   - A ride deleted on the phone is deleted in the account too, later if there is no network.
 *
 * Only your own track is in the account. The recording of the group contains the positions of
 * others and never leaves the phone; a ride that was brought back therefore shows only you.
 *
 * liga:cloud  [{ sid, name, src, start, dur, dist, n, got, g }]  got: evaluated here, g: rough shape
 * liga:del    [sid]  still to be deleted in the account
 * ============================================================ */

var Backup = (function () {
    'use strict';

    var K_LIST = 'liga:cloud', K_DEL = 'liga:del';
    var BUDGET = 3000;                 // KB as Rides.usage() counts them; the rest of the memory is for new rides
    var SHAPE = 28;                    // points of the rough shape
    var MIN_PAUSE = 60000;
    var cfg = { busy: function () { return false; }, onRide: null }, listeners = [], running = null, lastAt = 0, lastErr = null;

    function read(k, d) { var v = LigaApi.read(k); return v === null || v === undefined ? d : v; }
    function write(k, v) { LigaApi.write(k, v); }
    function init(c) { for (var k in c) cfg[k] = c[k]; }
    function onChange(f) { listeners.push(f); }
    function changed() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }

    function list() { return LigaApi.account() ? read(K_LIST, []) : []; }
    function find(sid) { return list().filter(function (e) { return e.sid === sid; })[0] || null; }
    function same(a, b) { return Math.abs(a - b) < 1500; }

    /* Rides that are in the account but not on this phone, in the form of Rides.list() */
    function away() {
        var up = LigaSync.up(), here = {}, starts = Rides.list().map(function (r) { here[r.id] = 1; return r.start; });
        for (var id in up) if (up[id].sid && here[id]) here[up[id].sid] = 1;
        return list().filter(function (e) { return !here[e.sid] && !starts.some(function (s) { return same(s, e.start); }); })
            .map(function (e) { return { id: e.sid, name: e.name, src: e.src, start: e.start, dur: e.dur, dist: e.dist, n: e.n, away: true, g: e.g || [] }; });
    }

    /* ---- Fetch one ride -> record as Rides.make() returns it ---- */
    function fetchRide(sid) {
        var e = find(sid);
        return LigaApi.call('GET', '/api/rides/' + sid + '/track').then(function (r) {
            if (r.status !== 200) { var x = new Error(r.error || ''); x.status = r.status; throw x; }
            return LigaCodec.decode(r.track);
        }).then(function (tr) {
            return Rides.make({ id: sid, src: e ? e.src : 'ride', name: e ? e.name : '', pts: tr.pts, x: { away: 1 } });
        });
    }
    /* Put a fetched ride on the phone (for replay, as a route ...) -> true if it is there now */
    function keep(rec) {
        if (Rides.get(rec.id)) return true;
        var r = Rides.save(rec);
        while (!r.ok && makeRoom(rec.id)) r = Rides.save(rec);
        if (r.ok) LigaSync.setUp(rec.id, { state: 'ok', sid: rec.id });
        return r.ok;
    }
    /* Memory full: remove the oldest ride that came from the account. Nothing is lost, it can be fetched again. */
    function makeRoom(not) {
        var up = LigaSync.up(), l = Rides.list().filter(function (r) { return r.id !== not && find(r.id) && up[r.id] && up[r.id].state === 'ok' && !r.g; });
        if (!l.length || !LigaApi.account()) return false;
        Rides.remove(l[l.length - 1].id);
        return true;
    }

    function shapeOf(pts) {
        var step = Math.max(1, (pts.length - 1) / (SHAPE - 1)), out = [];
        for (var i = 0; i < pts.length - 1 && out.length < SHAPE - 1; i += step) { var p = pts[Math.round(i)]; out.push([+p.lat.toFixed(4), +p.lon.toFixed(4)]); }
        var z = pts[pts.length - 1]; out.push([+z.lat.toFixed(4), +z.lon.toFixed(4)]);
        return out;
    }

    /* ---- Compare with the account. force: also shortly after the last time ---- */
    function sync(force) {
        if (running) return running;
        if (!LigaApi.account() || cfg.busy() || (!force && Date.now() - lastAt < MIN_PAUSE)) return Promise.resolve(null);
        running = flushDeletes().then(function () { return LigaApi.call('GET', '/api/rides'); }).then(function (r) {
            lastErr = r.status === 200 ? null : r.error;
            if (r.status !== 200) return null;
            lastAt = Date.now();
            var old = {}, gone = {}, up = LigaSync.up(), on = {};
            list().forEach(function (e) { old[e.sid] = e; });
            read(K_DEL, []).forEach(function (s) { gone[s] = 1; });
            var l = r.rides.filter(function (x) { return !gone[x.id]; }).map(function (x) {
                var o = old[x.id] || {};
                on[x.id] = 1;
                return { sid: x.id, name: x.name, src: x.src, start: x.start_ts, dur: x.end_ts - x.start_ts, dist: x.dist_m, n: x.n_points, got: o.got, g: o.g };
            });
            write(K_LIST, l);
            // Rides on this phone that the account already has: remember which one it is
            Rides.list().forEach(function (q) {
                var s = up[q.id], e = l.filter(function (x) { return (q.src === 'ride' || q.src === 'gpx') && same(x.start, q.start); })[0];
                if (e && (!s || s.state !== 'ok')) LigaSync.setUp(q.id, { state: 'ok', sid: e.sid });
                else if (!e && s && s.state === 'ok' && !on[s.sid] && r.rides.length < 500) LigaSync.setUp(q.id, { state: 'off' });      // deleted on another device
            });
            changed();
            return fetchMissing().then(function (n) { return { total: l.length, fetched: n }; });
        }).then(function (x) { running = null; changed(); return x; }, function () { running = null; return null; });
        return running;
    }

    function fetchMissing() {
        var todo = away().map(function (r) { return r.id; }).filter(function (id) { return !find(id).got; }), n = 0;       // newest first
        function next() {
            var sid = todo.shift();
            if (!sid || cfg.busy() || !LigaApi.account()) return Promise.resolve(n);
            return fetchRide(sid).then(function (rec) {
                if (!LigaApi.account()) return n;
                if (Rides.usage() < BUDGET) { if (Rides.save(rec).ok) LigaSync.setUp(sid, { state: 'ok', sid: sid }); }
                return Segments.processRide(rec).catch(function () {}).then(function () {
                    write(K_LIST, list().map(function (e) { if (e.sid === sid) { e.got = 1; e.g = shapeOf(Rides.unpack(rec)); } return e; }));
                    n++; changed();
                    return next();
                });
            }, function (e) { return e && e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 401 ? next() : n; });    // no network: go on next time
        }
        return next();
    }

    /* ---- Delete ---- */
    /* Ride ID (phone or account) -> deleted in the account, now or as soon as there is a network */
    function remove(id) {
        var s = LigaSync.status(id), sid = s && s.state === 'ok' ? s.sid : find(id) ? id : null;
        LigaSync.setUp(id, null);
        return sid ? removeSid(sid) : Promise.resolve();
    }
    function removeSid(sid) {
        var d = read(K_DEL, []); if (d.indexOf(sid) < 0) d.push(sid);
        write(K_DEL, d); write(K_LIST, list().filter(function (e) { return e.sid !== sid; }));
        changed();
        return flushDeletes();
    }
    function flushDeletes() {
        var d = read(K_DEL, []);
        function next() {
            var sid = d.shift();
            if (!sid || !LigaApi.account()) return Promise.resolve();
            return LigaApi.call('DELETE', '/api/rides/' + sid).then(function (r) {
                if (r.status !== 200 && r.status !== 404) return;
                write(K_DEL, read(K_DEL, []).filter(function (x) { return x !== sid; }));
                return next();
            });
        }
        return next();
    }
    function has(id) { var s = LigaSync.status(id); return !!(s && s.state === 'ok') || !!find(id); }

    /* For the account page */
    function state() {
        var up = LigaSync.up(), o = { saved: list().length, wait: 0, rej: [], none: 0, left: list().filter(function (e) { return !e.got; }).length, busy: !!running, err: lastErr };
        Rides.list().filter(function (r) { return r.src === 'ride' || r.src === 'gpx'; }).forEach(function (r) {
            var s = up[r.id];
            if (s && s.state === 'wait') o.wait++;
            else if (s && s.state === 'rej') o.rej.push({ name: r.name, start: r.start, reason: s.reason });
            else if (!s || s.state === 'off') { if (LigaSync.eligible(r)) o.none++; }
            else if (!find(s.sid)) o.saved++;                     // just uploaded, not in the list yet
        });
        return o;
    }

    return { init: init, onChange: onChange, sync: sync, away: away, find: find, fetchRide: fetchRide, keep: keep, makeRoom: makeRoom, remove: remove, removeSid: removeSid, has: has, state: state };
})();
