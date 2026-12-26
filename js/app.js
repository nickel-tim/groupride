/* ============================================================
 * app.js -- wiring
 * ============================================================
 * One property is important to understand: there is NO server
 * that knows the truth. Every phone builds its own route axis
 * and computes on its own. The absolute arc lengths therefore differ
 * from device to device (each axis starts where this phone saw
 * its first position) -- the DIFFERENCES, and with them
 * order, gaps and climb times, are the same on all devices.
 *
 * The price: with radio gaps two phones may briefly show
 * different states. The gain: no backend, no
 * registration, no data leakage.
 * ============================================================ */

(function () {
    'use strict';

    var SEND_MS   = 2000;     // Send interval: nobody needs it more often, and the
                              // public broker should not suffer
    var RENDER_MS = 200;

    var route = new Route();
    var an    = new Analytics(route);

    var me = { id: null, name: null };
    var secret = null, key = null, topic = null;
    var running = false;
    var lastSend = 0;
    var myFix = null;         // last own position
    var myTrack = [];         // own track of this ride
    var coffeeStamps = [];    // times of own coffee messages in this ride (league category)
    var relayUrl = null;
    var liveMap = null;       // map (MapCtl), built on load
    var lastMap = null;       // last state for the drawing loop

    // Planned route: a saved ride/GPX track as a line on the map
    //   { id, name, route (Route), overlay {name,len,pts,route}, climbs, gain }
    var plan = null;
    var planHint = {};        // last position per rider on the route

    // Demo: own state, it replaces GPS and network completely. Nothing of it is stored.
    var sim = null, simTimer = null, simWarp = 1, simHeading = null, simKept = null;

    // Ghost: the time of the chosen route as a virtual fellow rider (see ghost.js)
    //   state: 'armed' waits for the start, 'running' rides, afterwards it drops away
    var ghost = null;
    var GHOST_START_M = 40;       // you have to be this close to the ghost start for it to set off

    function $(id) { return document.getElementById(id); }
    function isLive() { return running || !!sim; }
    function store(k, v) { try { if (v === undefined) return localStorage.getItem(k);
                                 localStorage.setItem(k, v); } catch (e) { return null; } }

    /* ---------------- Identity ---------------- */
    function initIdentity() {
        me.id = store('rid');
        if (!me.id) { me.id = Math.random().toString(36).slice(2, 10); store('rid', me.id); }
        me.name = store('rname') || T('Fahrer {id}', { id: me.id.slice(0, 3) });
        $('inName').value = me.name;
    }
    function syncMe() {
        $('meTitle').textContent = me.name;
        $('btnMe').textContent = me.name.trim().charAt(0).toUpperCase() || '?';
    }

    /* ---------------- Room from the URL fragment ----------------
       The fragment (after the #) is NOT sent to servers by the browser.
       The key therefore stays between the phones. */
    async function initRoom() {
        var frag = new URLSearchParams(location.hash.replace(/^#/, ''));
        secret = frag.get('k');
        var inviter = (frag.get('n') || '').trim().slice(0, 14), invited = !!secret && secret.length >= 20;
        if (!secret || secret.length < 20) {
            secret = Crypt.newSecret();
            frag.set('k', secret);
            history.replaceState(null, '', location.pathname + location.search +
                                 '#' + frag.toString());
        }
        var q = new URLSearchParams(location.search);
        relayUrl = q.get('relay') || store('relay') || null;
        if (relayUrl) $('inRelay').value = relayUrl;

        if (frag.has('n')) {                     // the inviter's name has done its job; it must not end up in your own link
            frag.delete('n');
            history.replaceState(null, '', location.pathname + location.search + '#' + frag.toString());
        }

        var room = await Crypt.roomId(secret);
        topic = 'groupride/v1/' + room;
        key   = await Crypt.aesKey(secret);
        renderLinkNote();
        renderNetNote();
        // Opened somebody's invitation? Then say who is waiting; one tap leads to the meeting point.
        var own = knownRoom(room) && inviter === store('rname');
        if (invited && !own && (inviter || (!knownRoom(room) && !store('rname'))) && !LigaUI.hasInvite()) showJoin(inviter, room);
        else rememberRoom(room);
    }

    /* Groups this phone has been in before (only their hashed IDs, never the key) */
    function rooms() { try { return JSON.parse(store('rooms') || '[]'); } catch (e) { return []; } }
    function knownRoom(id) { return rooms().indexOf(id) >= 0; }
    function rememberRoom(id) {
        if (knownRoom(id)) return;
        store('rooms', JSON.stringify([id].concat(rooms()).slice(0, 40)));
    }

    /* ---------------- Invitation ---------------- */
    var joinRoom = null, joinFrom = '';
    function drawJoin() {
        var n = $('joinName').value.trim().slice(0, 14) || T('Du'), H = Math.max(150, $('joinArt').clientHeight), y = H - 90, up = joinFrom ? y - 78 : 0;
        $('joinArt').innerHTML = '<svg aria-hidden="true"><path class="dline" d="M36 0V' + (y - 12) + '"/><path class="dline" stroke-dasharray="3 9" d="M36 ' + (y + 22) + 'V' + H + '"/>' +
            (up > 20 ? '<circle class="ddot" cx="36" cy="' + up + '" r="11"/><text x="74" y="' + (up + 9) + '">' + UI.escapeHtml(joinFrom) + '</text>' : '') +
            '<circle class="dme" cx="36" cy="' + y + '" r="18"/><text class="me" x="74" y="' + (y + 10) + '">' + UI.escapeHtml(n) + '</text></svg>';
    }
    function joinTexts() { $('joinTitle').textContent = joinFrom ? T('{name} wartet auf dich.', { name: joinFrom }) : T('Du bist eingeladen.'); }
    function showJoin(inviter, room) {
        joinRoom = room; joinFrom = inviter;
        $('joinName').value = store('rname') || '';
        joinTexts();
        $('joinView').hidden = false;
        drawJoin();
    }
    function doJoin() {
        var n = $('joinName').value.trim().slice(0, 14);
        if (n) setName(n);
        if (joinRoom) rememberRoom(joinRoom);
        $('joinView').hidden = true;
        showView('lobby');
    }

    function setName(n) {
        me.name = n || me.name;
        $('inName').value = me.name;
        store('rname', me.name);
        if (an.riders[me.id]) an.riders[me.id].name = me.name;
        syncMe(); renderLinkNote();
        sendMine();
        LigaUI.profileChanged();
    }

    /* The relay MUST be in the shared link: whoever ends up on the public
       broker while others use their own relay sees
       nobody -- the two ways are separate worlds. */
    function shareLink() {
        var q = new URLSearchParams(location.search);
        if (relayUrl) q.set('relay', relayUrl); else q.delete('relay');
        q.delete('sim');
        q.delete('lang');                  // the language is each person's own choice, not part of the link
        var qs = q.toString();
        // Your name travels along so that the other side sees who invites. Behind the #, so no server gets it.
        var n = store('rname');
        return location.origin + location.pathname + (qs ? '?' + qs : '') + '#k=' + secret + (n ? '&n=' + encodeURIComponent(n) : '');
    }

    function renderLinkNote() {
        $('linkNote').innerHTML =
            T('Wer diesen Link öffnet, ist in der Gruppe – ohne Installation, ohne Konto.') +
            '<br><br><code>' + UI.escapeHtml(shareLink()) + '</code>';
    }

    function renderNetNote() {
        var m = Net.mode();
        $('netNote').innerHTML = m === 'relay'
            ? T('Eigener Relay:') + ' <code>' + UI.escapeHtml(relayUrl) + '</code>'
            : T('Öffentlicher MQTT-Broker. Kein Konto nötig, aber auch keine Verfügbarkeitsgarantie. Fällt einer aus, wird automatisch der nächste probiert.');
        $('privacyNote').innerHTML = T('<b>Wer sieht dich?</b> Nur deine Gruppe, und nur vom Treffpunkt bis zum Ende der Fahrt. Positionen verlassen das Handy nur verschlüsselt (AES-GCM). Der Schlüssel steht hinter dem <code>#</code> des Gruppenlinks und geht nie an einen Server. Wer den Link hat, ist allerdings auch dabei.<br><br><b>Straßenkarte:</b> Nur wenn du sie einschaltest, lädt dein Handy Kartenbilder von openstreetmap.org. Der Anbieter sieht dann IP-Adresse und ungefähren Ausschnitt, nichts von der Gruppe.<br><br><b>Konto (freiwillig):</b> Nur wenn du dich anmeldest und „Fahrten sichern“ einschaltest oder in einer Liga mitfährst, liegen deine Fahrten samt Strecke auf dem Server. Die Strecken sieht nur du, die Linien der anderen werden nie hochgeladen.');
    }

    /* ---------------- Network ---------------- */
    /* Status line in the header: remember it, so that a language switch can write it again */
    var lastNet = null;
    function netStatus(state, key, vars) { lastNet = { s: state, k: key, v: vars }; UI.renderNet(state, T(key, vars)); }

    /* The channel opens at the meeting point and stays open into the ride */
    var netOn = false;
    function stopNet() { netOn = false; Net.stop(); }
    function startNet() {
        if (netOn || !key) return;
        netOn = true;
        Net.start({
            topic: topic,
            relayUrl: relayUrl,
            onMessage: onWire,
            onState: function (s, detail) {
                if (s === 'online')      { netStatus('online', 'verbunden'); }
                else if (s === 'loading')  netStatus('wait', 'lade Netzwerkteil …');
                else if (s === 'connecting')netStatus('wait', 'verbinde …');
                else if (s === 'retry')    netStatus('wait', 'nächster Broker …');
                else if (s === 'error')  { lastNet = null; UI.renderNet('err', detail || T('Fehler')); }
            }
        });
    }

    async function onWire(str) {
        var m = await Crypt.open(key, str);
        // null = foreign group or corrupted. Discard, do not report.
        if (!m || !m.i || m.i === me.id) return;
        if (m.q) { Msg.receive(m); return; }                      // short message instead of a position
        if (!running) { Lobby.receive(m); return; }               // meeting point: who is here, who is already riding
        if (typeof m.la !== 'number' || typeof m.lo !== 'number') return;

        Recorder.add(m.i, typeof m.n === 'string' ? m.n.slice(0, 14) : null, null,
                     (typeof m.t === 'number') ? m.t : Date.now(), m.la, m.lo, (typeof m.e === 'number') ? m.e : null);
        an.ingest(m.i, {
            lat: m.la, lon: m.lo,
            ele: (typeof m.e === 'number') ? m.e : null,
            speed: (typeof m.v === 'number') ? m.v : 0,
            heading: (typeof m.h === 'number') ? m.h : null,
            acc: (typeof m.a === 'number') ? m.a : null,
            t: (typeof m.t === 'number') ? m.t : Date.now(),
            name: typeof m.n === 'string' ? m.n.slice(0, 14) : null
        });
    }

    /* Send a short message: 'sent' | 'sim' | 'offline'. The channel is "send once, no
       confirmation" -- a lost "Stop!" would be bad, so once more after 1.5 s;
       the message ID makes sure it only counts once at the receiver. */
    function sendMsgWire(code, mid) {
        if (sim) return 'sim';                                     // in the demo nothing goes out
        if (!key || !running || !Net.online()) return 'offline';
        var payload = { i: me.id, n: me.name, t: Date.now(), q: code, mid: mid };
        Crypt.seal(key, payload).then(Net.publish);
        setTimeout(function () { Crypt.seal(key, payload).then(Net.publish); }, 1500);
        return 'sent';
    }

    function sendMine() {
        if (!running || !myFix || !key) return;
        var c = myFix.coords;
        var h = Sensors.heading();
        var pkt = {
            i: me.id, n: me.name,
            la: +c.latitude.toFixed(6), lo: +c.longitude.toFixed(6),
            e: (c.altitude !== null && !isNaN(c.altitude)) ? Math.round(c.altitude) : null,
            v: Math.round((c.speed || 0) * 100) / 100,
            h: h.deg === null ? null : Math.round(h.deg),
            a: c.accuracy !== null ? Math.round(c.accuracy) : null,
            t: myFix.timestamp || Date.now()
        };
        Crypt.seal(key, pkt).then(Net.publish);
    }

    /* ---------------- GPS ---------------- */
    var gpsBad = false;
    function onFix(pos) {
        myFix = pos;
        if (gpsBad) { gpsBad = false; if (lastNet) UI.renderNet(lastNet.s, T(lastNet.k, lastNet.v)); }      // the signal is back: take the warning away
        if (!running) { Lobby.setNote(''); return; }          // meeting point: only the place counts
        var c = pos.coords, ele = (c.altitude !== null && !isNaN(c.altitude)) ? c.altitude : null, t = pos.timestamp || Date.now();

        an.ingest(me.id, {
            lat: c.latitude, lon: c.longitude, ele: ele,
            speed: (c.speed !== null && !isNaN(c.speed) && c.speed > 0) ? c.speed : 0,
            heading: Sensors.heading().deg, acc: c.accuracy, t: t, name: me.name
        });
        an.riders[me.id].self = true;

        SegUI.feed({ lat: c.latitude, lon: c.longitude, t: t });
        Recorder.add(me.id, me.name, null, t, c.latitude, c.longitude, ele);
        var last = myTrack[myTrack.length - 1];
        if (!last || (t - last.t) > 1500) myTrack.push({ lat: c.latitude, lon: c.longitude, ele: ele, t: t });

        var now = Date.now();
        if (now - lastSend >= SEND_MS) { lastSend = now; sendMine(); }
    }
    function onGpsError(msg) { gpsBad = true; if (running) UI.renderNet('err', msg); else Lobby.setNote(msg); }

    /* ---------------- Render loop ---------------- */
    function render() {
        if (!isLive()) return;
        var ord = an.tick(sim ? sim.now() : undefined);
        var mine = an.riders[me.id];
        lastMap = { ord: ord, heading: sim ? simHeading : Sensors.heading().deg };
        renderNow(mine, ord);
        if (isPane('map')) liveMap.ensureLoop();

        // The gap is always relative to YOU: that is the number you want to know while riding
        if (isPane('group')) UI.renderRiders(ord.map(function (r) {
            return { id: r.id, name: r.name || r.id, me: r.id === me.id, ghost: !!r.ghost, climb: climbing, speed: r.lat === null ? null : r.speed,
                     gapM: mine && mine.s !== null && r.s !== null && r.id !== me.id ? r.s - mine.s : null, stale: r.ghost ? false : an.isStale(r) };
        }));
        if (running && !Net.online()) netStatus('wait', 'kein Netz, nur eigene Daten');
    }

    /* The large number and the line below it.
       Rolling: your speed, and how far the next climb is.
       Climbing: the screen turns red. With a route the number counts down the metres to the top;
       without one nobody knows where the top is, so it stays the speed. */
    var climbing = false;
    function renderNow(mine, ord) {
        var ok = mine && mine.lat !== null, o = { big: ok ? UI.fmtSpeed(mine.speed) : '0', unit: 'km/h', stale: !ok || an.isStale(mine), part: null };
        var inp = profileInput(), c = inp.meS === null ? null : Profile.nextClimb(inp.climbs, inp.meS), known = false, was = climbing;
        if (c && c.inside) {
            known = !!plan || inp.route.length() - (inp.meS + c.left) > 80;         // the leader is already over the top
            climbing = c.left > (was ? 15 : 60) || !known;
        } else climbing = false;
        if (climbing) {
            o.right = T('{p} % steil', { p: I18n.num(c.grade * 100, 0) });
            if (known) { o.big = String(Math.round(c.left)); o.unit = 'm'; o.left = T('bis oben'); o.part = 1 - c.left / Math.max(1, c.len); }
            else o.left = T('Anstieg');
        } else if (plan && inp.meS !== null) {
            var len = plan.route.length();
            o.part = inp.meS / len;
            if (c && !c.inside) { o.left = T('Nächster Anstieg'); o.right = T('in {d}', { d: UI.fmtDist(c.dist) }); }
            else { o.left = T('Bis zum Ziel'); o.right = UI.fmtDist(Math.max(0, len - inp.meS)); }
        } else {
            o.left = ghost && ghost.state === 'armed' ? T('Dein Schatten wartet am Start') : T('Gefahren');
            o.right = UI.fmtDist(ridden());
        }
        UI.renderBig(o);
        if (was !== climbing) { $('rideLive').classList.toggle('climb', climbing); syncChrome(); }
    }
    /* Distance so far; counting the whole track five times a second would be a waste */
    var rid = { n: 0, d: 0 };
    function ridden() {
        if (myTrack.length < rid.n) rid = { n: 0, d: 0 };
        for (var i = Math.max(1, rid.n); i < myTrack.length; i++) { var a = myTrack[i - 1], b = myTrack[i], d = Geo.distance(a.lat, a.lon, b.lat, b.lon); if (d < 300) rid.d += d; }
        rid.n = myTrack.length;
        return rid.d;
    }

    /* ---------------- Invite ---------------- */
    function qrInto(id) {
        try { $(id).innerHTML = QR.svg(shareLink()); }
        catch (e) { $(id).innerHTML = '<div class="empty">' + T('Der Link ist zu lang für einen QR-Code.') + '</div>'; }      // relay address with a huge path
    }
    async function shareInvite(btn) {
        var url = shareLink();
        try { if (navigator.share) { await navigator.share({ title: 'Gruppenausfahrt', url: url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
        try {
            await navigator.clipboard.writeText(url);
            btn.textContent = T('Link kopiert'); btn._txt = null;
            setTimeout(function () { if (btn.id === 'btnShare') btn.textContent = T('Link senden'); }, 1800);
        } catch (e) { prompt(T('Diesen Link weitergeben:'), url); }
    }

    /* ---------------- Demo ---------------- */
    function simStart() {
        if (running) { alert(T('Erst die laufende Ausfahrt beenden.')); return; }
        Lobby.close(true); stopNet(); Sensors.stopGps();
        simKept = { plan: plan, ghost: ghost }; ghost = null;
        plan = makePlan('demo', T('Demo-Runde'), SimMode.track()); planHint = {};
        fresh();
        sim = SimMode.create({ meId: me.id, meName: me.name });
        simWarp = 1;
        $('simbar').hidden = false;
        /* Lead-in: only from ~150 m of route axis are order and gaps
           reliable. Without it everybody would stand at "0 m" at the start. */
        simAdvance(25);
        setLive(); showView('ride'); syncSimBar();
        simTimer = setInterval(function () { if (!sim) return; simAdvance(simWarp); syncSimBar(); if (sim.done) simStop(); }, 1000);
        render();
    }

    function simStop() {
        clearInterval(simTimer); simTimer = null;
        var rec = sim && myTrack.length >= Rides.MIN_POINTS ? Rides.make({ src: 'sim', name: T('Demo-Fahrt'), pts: myTrack }) : null, g = rec && Recorder.pack();
        sim = null; simHeading = null;
        plan = simKept.plan; ghost = simKept.ghost; simKept = null; planHint = {};
        $('simbar').hidden = true;
        Msg.clear(); fresh(); setLive(); netStatus('off', 'bereit zum Start'); showView('ride');
        if (rec) openSummary(rec, g);
    }

    /* Every wall-clock second: warp simulated seconds. One report per
       simulated second (1 Hz like real GPS), so that the analysis
       in time lapse does not compute differently than in real time. */
    function simAdvance(n) {
        for (var i = 0; i < n && !sim.done; i++) {
            sim.step().forEach(function (m) {
                an.ingest(m.id, { lat: m.lat, lon: m.lon, ele: m.ele, speed: m.speed, heading: m.heading, acc: m.acc, t: m.t, name: m.name });
                Recorder.add(m.id, m.name, null, m.t, m.lat, m.lon, m.ele);
                if (m.me) { an.riders[m.id].self = true; simHeading = m.heading; myTrack.push({ lat: m.lat, lon: m.lon, ele: m.ele, t: m.t }); }
            });
            an.tick(sim.now());
            sim.dueMessages().forEach(function (m) { Msg.receive(m); });
        }
    }
    function syncSimBar() {
        if (!sim) return;
        $('btnSimAttack').classList.toggle('on', sim.boosting());
        document.querySelectorAll('#simbar [data-warp]').forEach(function (b) { b.classList.toggle('on', +b.dataset.warp === simWarp); });
    }

    /* ---------------- A ride from start to end ---------------- */
    /* Every ride begins with an empty analysis: neither the last one nor a demo may leak into it */
    function fresh() {
        route = new Route(); an = new Analytics(route); lastMap = null; planHint = {};
        myTrack = []; coffeeStamps = []; Recorder.reset(me.id);
        climbing = false; $('rideLive').classList.remove('climb');
    }

    /* Start MUST come from a user gesture: iOS only releases the
       compass that way, and Wake Lock as well. */
    async function startRide() {
        if (running || sim) return;
        Lobby.close(false);
        fresh(); running = true;
        SegUI.startLive('real'); armGhostAgain();
        if (myFix && Date.now() - (myFix.timestamp || 0) < 15000) onFix(myFix);
        setLive(); showView('ride'); render();
        await Sensors.startCompass();
        Sensors.keepAwake(true);
        if (!Sensors.startGps(onFix, onGpsError)) netStatus('err', 'Kein GPS verfügbar');
        startNet();
    }
    function stopRide() {
        running = false;
        Sensors.stopGps(); Sensors.keepAwake(false); stopNet();
        finishRecording();
        SegUI.stopLive(); armGhostAgain(); Msg.clear();
        setLive(); netStatus('off', 'gestoppt'); showView('ride');
    }

    /* Meeting point: from here on the group sees you */
    function openLobby() {
        qrInto('btnQr'); renderRouteUi();
        startNet(); Lobby.open();
        if (!Sensors.startGps(onFix, onGpsError)) Lobby.setNote(T('Dieser Browser hat keine Geolocation-API.'));
        Lobby.render();
    }
    function leaveLobby() {
        if (!Lobby.isOpen()) return;
        Lobby.close(true).then(function () { setTimeout(function () { if (!running && !Lobby.isOpen()) { stopNet(); Sensors.stopGps(); netStatus('off', 'bereit zum Start'); } }, 400); });
    }

    /* ---------------- Recording ---------------- */
    function setRideMsg(t) { $('rideMsg').textContent = t || ''; $('routeMsg').textContent = t || ''; }

    function finishRecording() {
        if (myTrack.length < Rides.MIN_POINTS) { Rides.clearDraft(); return; }
        var cof = LigaMetrics.countCoffee(coffeeStamps);
        var o = { src: 'ride', pts: myTrack, group: Recorder.riderCount() >= 2 ? Recorder.pack() : null, x: cof ? { coffee: cof } : null }, r = Rides.save(o);
        while (!r.ok && Backup.makeRoom()) r = Rides.save(o);             // memory full: rides from the account give way, they can be fetched again
        Rides.clearDraft();
        setRideMsg(r.ok ? '' : r.err);
        ridesChanged();
        if (!r.ok) { alert(r.err); return; }
        LigaSync.rideSaved(r.rec);
        analyseRide(r.rec, true);
    }

    /* After the ride: find segments, update best times and records. Runs in small
       chunks in the background (a few seconds for long rides). */
    function analyseRide(rec, show) {
        return Segments.processRide(rec).then(function (rep) {
            if (rep) SegUI.setReport(rep);
            SegUI.refresh();
            if (show && rec.dur > 120000 && rec.dist > 500) openSummary(rec.id);
        }, function (e) { setRideMsg(T('Auswertung fehlgeschlagen: {e}', { e: e && e.message || e })); });
    }

    /* ---------------- Page of a ride ---------------- */
    var sumData = null, sumId = null, sumRec = null;
    /* what: ID of a saved ride, or (demo, ride from the account) the record itself with its group */
    function openSummary(what, group) {
        var rec = typeof what === 'string' ? Rides.get(what) : what;
        if (!rec) return typeof what === 'string' && Backup.find(what) ? openAway(what) : undefined;
        sumId = rec.id; sumRec = rec; sumData = null;
        $('sumOverlay').hidden = false; $('sumOverlay').scrollTop = 0; $('sumBusy').hidden = false; $('sumBody').innerHTML = ''; $('sumActs').innerHTML = ''; $('sumMsg').textContent = '';
        Msg.clear(); syncChrome(); nav('page');
        Summary.forData(rec, typeof what === 'string' ? Rides.getGroup(what) : group, function (f) { $('sumBusy').textContent = T('Wird ausgewertet … {p} %', { p: Math.round(f * 100) }); }).then(function (d) {
            if (sumId !== rec.id) return;
            sumData = d;
            $('sumBusy').hidden = true;
            drawSummary();
        }, function (e) { $('sumBusy').hidden = true; $('sumBody').textContent = T('Auswertung fehlgeschlagen: {e}', { e: e && e.message || e }); });
    }
    /* A ride that is only in the account: fetch it, then show it like any other */
    function openAway(sid) {
        sumId = sid; sumRec = null; sumData = null;
        $('sumOverlay').hidden = false; $('sumBusy').hidden = false; $('sumBusy').textContent = T('Wird aus deinem Konto geholt …'); $('sumBody').innerHTML = ''; $('sumActs').innerHTML = ''; $('sumMsg').textContent = '';
        syncChrome(); nav('page');
        Backup.fetchRide(sid).then(function (rec) { if (sumId === sid) openSummary(rec); },
            function () { if (sumId === sid) $('sumBusy').textContent = T('Diese Fahrt liegt in deinem Konto. Zum Öffnen brauchst du Netz.'); });
    }
    /* Where is this ride stored? One calm line, and the way to change it */
    function drawKeep() {
        var el = $('sumKeep'), r = sumRec, s, txt, act = false;
        if (!el || !r) return;
        s = LigaSync.status(r.id);
        if (r.src !== 'ride' && r.src !== 'gpx') { el.hidden = true; return; }
        if (LigaApi.account() && Backup.has(r.id)) txt = T('In deinem Konto gesichert');
        else if (LigaApi.account() && s && s.state === 'wait') txt = navigator.onLine === false ? T('Wird gesichert, sobald du Netz hast') : T('Wird gesichert …');
        else if (LigaApi.account() && s && s.state === 'rej') txt = T('Nicht gesichert: {r}', { r: T(s.reason || '') });
        else if (!LigaSync.eligible(r)) { el.hidden = true; return; }
        else { txt = T('Nur in diesem Browser'); act = true; }
        el.hidden = false;
        el.innerHTML = '<span>' + UI.escapeHtml(txt) + '</span>' + (act ? '<button class="lg-mini" data-act="keep">' + T('Fahrt sichern') + '</button>' : '');
    }
    function keepRide() {
        if (!LigaApi.account()) { closeSummary(); showView('konto', false, true); return; }
        LigaSync.setUp(sumId, null); LigaSync.enqueue(sumId); drawKeep();
        LigaSync.flush();
    }
    function drawSummary() {
        if (!sumData) return;
        var d = sumData, r = sumRec, row = function (act, txt, cls) { return '<button class="row ' + (cls || '') + '" data-act="' + act + '"><span>' + txt + '</span></button>'; };
        $('sumBody').innerHTML = Summary.html(d); Summary.mount(d); drawKeep();
        if (r.src === 'sim') { $('sumActs').innerHTML = '<button class="btn go" data-act="real"><span>' + T('Neue Ausfahrt') + '</span>' + UI.icon('arrow') + '</button><button class="btn line" data-act="demo">' + T('Demo nochmal ansehen') + '</button>'; return; }
        var up = LigaSync.eligible(r) && LigaApi.account() && LigaSync.leagues().length && Rides.get(r.id);
        $('sumActs').innerHTML = '<button class="btn go" data-act="share"><span>' + T('Teilen') + '</span>' + UI.icon('arrow') + '</button><button class="btn line" data-act="again">' + T('Nochmal fahren') + '</button><div class="rows">' +
            row('replay', T('Replay ansehen')) + row('gpx', T('Als GPX sichern')) + (up ? row('liga', T('In der Liga teilen')) : '') + row('del', T('Löschen'), 'del') + '</div>';
    }
    function closeSummary() { $('sumOverlay').hidden = true; sumId = null; syncChrome(); }
    function sumAct(act) {
        var id = sumId; if (!id) return;
        if (act === 'share') {
            if (!sumData) return;
            $('sumMsg').textContent = T('Bild wird erzeugt …');
            Summary.share(sumData).then(function () { $('sumMsg').textContent = ''; }, function (e) { $('sumMsg').textContent = T('Teilen nicht möglich: {e}', { e: e && e.message || e }); });
        }
        else if ((act === 'again' || act === 'replay') && !Rides.get(id) && !Backup.keep(sumRec)) $('sumMsg').textContent = T('Speicher voll – alte Ausfahrten löschen oder als GPX sichern.');
        else if (act === 'again') { closeSummary(); setPlan(id); showView('lobby'); }
        else if (act === 'real') { closeSummary(); showView('lobby'); }
        else if (act === 'demo') { closeSummary(); simStart(); }
        else if (act === 'replay') ReplayUI.open(id);
        else if (act === 'gpx') exportRide(id, sumRec);
        else if (act === 'liga') { closeSummary(); LigaUI.showRide(id); showView('liga'); }
        else if (act === 'del') {
            if (!confirm(!LigaApi.account() || !Backup.has(id) ? T('Diese Ausfahrt löschen?') : LigaSync.leagues().length ? T('Diese Ausfahrt löschen? Sie verschwindet auch aus deinem Konto und zählt in keiner Liga mehr.') : T('Diese Ausfahrt löschen? Sie verschwindet auch aus deinem Konto.'))) return;
            if (plan && plan.id === id) clearPlan();
            var src = sumRec.src;
            Backup.remove(id); Rides.remove(id); delete shapes[id]; Segments.forgetRide(id, src);
            closeSummary(); SegUI.refresh(); ridesChanged();
        }
    }

    /* Draft every 60 s: if the battery dies during the ride or the
       browser crashes, the ride is not gone the next time it is opened. */
    function saveDraftNow() { if (running && myTrack.length) Rides.saveDraft('ride', myTrack); }
    function recoverDraft() {
        var d = Rides.draft();
        if (!d) return;
        Rides.clearDraft();
        var pts = Rides.unpack(d);
        if (pts.length < Rides.MIN_POINTS || d.src === 'sim') return;
        var r = Rides.save({ src: d.src || 'ride', pts: pts });
        setRideMsg(r.ok ? T('Eine nicht beendete Fahrt wurde wiederhergestellt.') : r.err);
    }

    /* ---------------- Ghost: your own time rides along as a shadow ---------------- */
    function ghostFactor() { return parseFloat($('ghostPace').value) || 1; }

    function armGhost(id) {
        var rec = Rides.get(id);
        dropGhostRider();
        ghost = rec ? { rec: rec, g: Ghost.make(rec, ghostFactor()), state: 'armed', t0: null } : null;
    }
    // When a new ride starts, the ghost waits at the start again
    function armGhostAgain() { if (ghost) armGhost(ghost.rec.id); }
    function dropGhost() { dropGhostRider(); ghost = null; }
    function dropGhostRider() { if (an && an.riders && an.riders.ghost) delete an.riders.ghost; }

    /* One step in real time */
    function ghostStep(now) {
        if (!ghost || ghost.state === 'done') return;
        if (ghost.state === 'armed') {
            var mine = an.riders[me.id];
            if (!mine || mine.lat === null) return;
            if (Geo.distance(mine.lat, mine.lon, ghost.g.start.lat, ghost.g.start.lon) > GHOST_START_M) return;
            ghost.state = 'running'; ghost.t0 = now;
        }
        var r = ghost.g.at((now - ghost.t0) / 1000);
        if (r.done) { ghost.state = 'done'; dropGhostRider(); return; }
        an.ingest('ghost', { lat: r.lat, lon: r.lon, ele: r.ele, speed: r.speed, heading: r.heading, acc: 5, t: now, name: T('Schatten') });
        an.riders.ghost.ghost = true;
    }

    /* Language switch: draw again what scripts have written into the page */
    function relang() {
        renderLinkNote(); renderNetNote();
        if (lastNet) UI.renderNet(lastNet.s, T(lastNet.k, lastNet.v));
        renderRouteUi(); syncMe(); syncOldSims();
        Msg.render(); liveMap.relabel(); SegUI.refresh(); LigaUI.relang(); ReplayUI.relang();
        if (Lobby.isOpen()) Lobby.render();
        if (!$('sumOverlay').hidden) drawSummary();
        if (!$('joinView').hidden) { joinTexts(); drawJoin(); }
        ridesChanged(); render();
    }

    /* ---------------- Route ----------------
       Every saved track -- own ride, GPX import, training plan -- can be the route. There is no
       warning on deviation: the line is a signpost, not a rule. With a route the app also knows
       what lies AHEAD of the leader (the live axis ends at him, after all): the next climb. */
    function makePlan(id, name, all) {
        var pts = Track.thin(all, 8), rt = Route.fromPoints(pts, 10);
        rt.smoothElevation();
        return { id: id, name: name, route: rt, climbs: new Analytics(rt).scanClimbs(), gain: Track.gain(pts),
                 overlay: { name: name, len: rt.length(), route: rt, pts: rt.pts.map(function (p) { return { lat: p.lat, lon: p.lon, ele: p.ele, s: p.s }; }) } };
    }
    function setPlan(id) {
        var rec = Rides.get(id);
        if (!rec) { clearPlan(); return; }
        plan = makePlan(id, rec.name, Rides.unpack(rec));
        store('plan', id); planHint = {};
        syncRace(); renderRouteUi();
    }
    function clearPlan() { plan = null; store('plan', ''); planHint = {}; syncRace(); renderRouteUi(); }

    /* "Race yourself": one switch, remembered, belongs to the chosen route */
    function wantsRace() { return store('race') === '1'; }
    function syncRace() { if (plan && wantsRace()) armGhost(plan.id); else dropGhost(); }

    function renderRouteUi() {
        $('routeName').textContent = plan ? plan.name + ', ' + UI.fmtDist(plan.route.length()) : T('Frei fahren');
        if (!isView('route')) return;
        var l = shownRides();
        function pick(id, glyph, name, sub) {
            return '<button class="rpick" data-id="' + id + '" aria-pressed="' + ((plan ? plan.id : '') === id) + '">' + glyph + '<span><b>' + UI.escapeHtml(name) + '</b><small>' + sub + '</small></span><i></i></button>';
        }
        $('routeList').innerHTML = pick('', RouteMap.glyph(null), T('Frei fahren'), T('einfach los, ohne Linie')) +
            l.map(function (r) { return pick(r.id, RouteMap.glyph(shape(r.id).pts), r.name, UI.day(r.start) + ', ' + UI.fmtDist(r.dist)); }).join('');
        $('raceCard').hidden = !plan;
        if (!plan) return;
        var src = (l.filter(function (r) { return r.id === plan.id; })[0] || {}).src, own = src === 'ride' || src === 'gpx';
        $('raceTitle').textContent = own ? T('Gegen dich selbst fahren') : T('Gegen diese Zeit fahren');
        $('raceNote').textContent = T('Die gespeicherte Fahrt rollt als Schatten mit.');
        $('btnRace').setAttribute('aria-pressed', wantsRace() ? 'true' : 'false');
        $('racePace').hidden = !wantsRace();
    }

    function planS(r) {
        var rt = plan.route, pr = rt.project(r.fLat, r.fLon, planHint[r.id]);
        if (!pr || pr.offset > 150) return null;            // far off the route: do not point at it
        /* project() prefers the piece that fits the previous position. That is right where the road
           meets itself again, but at walking pace the metres to the top would stand still at every
           corner point. So take the really nearest point in the immediate surroundings. */
        var xy = rt.frame.toXY(r.fLat, r.fLon), best = pr.s, bd = Infinity;
        for (var i = Math.max(0, rt._idxAtS(Math.max(0, pr.s - 45))); i < rt.pts.length - 1 && rt.pts[i].s < pr.s + 45; i++) {
            var p = rt.pts[i], q = rt.pts[i + 1], c = Geo.projectOnSegment(xy.x, xy.y, p.x, p.y, q.x, q.y);
            if (!q.gap && c.dist < bd) { bd = c.dist; best = p.s + Math.max(0, Math.min(1, c.t)) * (q.s - p.s); }
        }
        planHint[r.id] = best;
        return Math.max(0, Math.min(rt.length(), best));
    }

    function profileInput() {
        var ord = lastMap ? lastMap.ord : [], meS = null;
        ord.forEach(function (r) { if (r.id === me.id && r.fLat !== null) meS = plan ? planS(r) : r.s; });
        return { route: plan ? plan.route : route, climbs: plan ? plan.climbs : an.climbs, meS: meS };
    }

    /* ---------------- Rides ---------------- */
    /* Old simulations stay in the storage until they are deleted (More > Data), but are not shown */
    function shownRides() { return Rides.list().filter(function (r) { return r.src !== 'sim'; }); }

    /* Shape and number of riders of a ride. Unpacking takes time, so this is done once per ride. */
    var shapes = {};
    function shape(id) {
        if (!shapes[id]) {
            var rec = Rides.get(id), g = Rides.getGroup(id), p = rec ? Track.smooth(Rides.unpack(rec), 4) : [], step = Math.max(1, Math.floor(p.length / 220));
            // 0: brought back from the account, nobody knows who else was there
            shapes[id] = { n: g ? g.riders.length : rec && rec.x && rec.x.away ? 0 : 1, pts: p.filter(function (x, i) { return i % step === 0 || i === p.length - 1; }).map(function (x) { return [x.lat, x.lon]; }) };
        }
        return shapes[id];
    }
    function when(r) { var n = r.away || r.src === 'plan' ? 0 : shape(r.id).n; return UI.day(r.start) + (n ? ' ' + UI.together(n) : ''); }
    function shapeOf(r) { return r.away ? r.g : shape(r.id).pts; }
    /* Rides on this phone and those that are only in the account, newest first */
    function allRides() { return shownRides().concat(Backup.away()).sort(function (a, b) { return b.start - a.start; }); }

    function ridesChanged() { if (isView('rides')) renderRides(); if (isView('route')) renderRouteUi(); renderHome(); }

    function renderHome() {
        if (!isView('ride') || isLive()) return;
        var l = shownRides(), r = l.filter(function (x) { return x.src === 'ride' || x.src === 'gpx'; })[0] || l[0];
        $('homeFirst').hidden = !!r; $('home').hidden = !r;
        if (!r) { drawFirst(); return; }
        $('homeTitle').textContent = r.name;
        $('homeSub').textContent = when(r) + ', ' + UI.fmtDist(r.dist);
        $('homeRides').textContent = allRides().length;
        $('homeMap').dataset.id = r.id;
        RouteMap.draw($('homeMap'), { pad: [34, 40, 34], lines: [{ pts: shape(r.id).pts, cls: 'me', halo: true }] });
        var s = LigaUI.homeLine();
        $('homeLiga').textContent = s.name; $('homeLigaV').textContent = s.value;
    }
    function drawFirst() {
        var H = Math.max(120, $('firstArt').clientHeight), y = [0.14, 0.32, 0.47].map(function (f) { return Math.round(H * f); }), m = Math.round(H * 0.66), e = Math.round(H * 0.94);
        $('firstArt').innerHTML = '<svg aria-hidden="true"><path class="dline" d="M36 0V' + H + '"/>' + y.concat([e]).map(function (v) { return '<circle class="ddot" cx="36" cy="' + v + '" r="11"/>'; }).join('') + '<circle class="dme" cx="36" cy="' + m + '" r="18"/></svg>';
    }

    function upChip(r) {
        if (!LigaApi.account()) return '';
        var s = r.away ? { state: 'away' } : LigaSync.status(r.id), t = { away: T('im Konto'), wait: T('noch nicht gesichert'), rej: T('nicht gesichert') };
        return s && t[s.state] ? '<small class="rchip">' + t[s.state] + '</small>' : '';                                   // backed up is the normal case and needs no words
    }

    function renderRides() {
        var l = allRides(), now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), sum = 0;
        l.forEach(function (r) { if (r.start >= m0 && r.src !== 'plan') sum += r.dist; });
        $('ridesTitle').textContent = I18n.num(sum / 1000, sum && sum < 10000 ? 1 : 0) + ' km';
        $('ridesSub').textContent = T('im {m}', { m: now.toLocaleDateString(I18n.locale(), { month: 'long' }) }) + ', ' + (l.length === 1 ? T('1 Fahrt insgesamt') : T('{n} Fahrten insgesamt', { n: l.length }));
        $('rideList').innerHTML = l.map(function (r) {
            return '<button class="ride" data-id="' + r.id + '">' + RouteMap.glyph(shapeOf(r)) + '<span class="rt"><b>' + UI.escapeHtml(r.name) + '</b><small>' + when(r) + '</small>' + upChip(r) + '</span>' +
                   '<span class="rk num">' + UI.km(r.dist) + '<small> km</small></span></button>';
        }).join('') || '<div class="empty">' + T('Noch nichts gefahren. Jede beendete Ausfahrt landet hier.') + '</div>';
        drawRidesMap();
        syncOldSims();
    }
    /* All routes on one map. A holiday far away must not shrink home to a dot: the map shows the
       region where most rides started. */
    function drawRidesMap() {
        var l = allRides().slice(0, 60).map(shapeOf).filter(function (p) { return p.length > 1; });
        var best = [];
        l.forEach(function (a) { var near = l.filter(function (b) { return Geo.distance(a[0][0], a[0][1], b[0][0], b[0][1]) < 40000; }); if (near.length > best.length) best = near; });
        $('ridesMap').hidden = !best.length;
        if (best.length) RouteMap.draw($('ridesMap'), { pad: [22, 26, 22], lines: best.map(function (p) { return { pts: p, cls: 'all' }; }) });
    }
    function oldSims() { return Rides.list().filter(function (r) { return r.src === 'sim'; }); }
    function syncOldSims() { var n = oldSims().length; $('btnOldSims').hidden = !n; $('btnOldSims').textContent = T('Alte Simulationen löschen ({n})', { n: n }); }

    function exportRide(id, away) {
        var rec = Rides.get(id) || away;
        if (!rec) return;
        download(rec.name.replace(/[^\w\-]+/g, '_') + '.gpx', Rides.gpx(rec.name, Rides.unpack(rec)), 'application/gpx+xml');
    }

    /* Import: GPX (with or without time) or a training plan as JSON. */
    async function importFile(file) {
        var text = await file.text(), res;
        try {
            if (/\.json$/i.test(file.name)) {
                var plan = Rides.parsePlan(text), route;
                if (typeof plan.gpx === 'string') {
                    route = Rides.parseGpx(plan.gpx).pts;
                } else {
                    var last = shownRides()[0];
                    if (!last) throw new Error(T('Der Plan hat keine Strecke. Erst eine GPX-Route importieren oder eine Fahrt aufzeichnen.'));
                    if (!confirm(T('Der Plan enthält keine Strecke. Als Strecke wird „{name}“ verwendet. Weiter?', { name: last.name }))) return;
                    route = Rides.unpack(Rides.get(last.id));
                }
                var pts = Rides.fromPlan(route, plan.segments);
                res = Rides.save({ src: 'plan', pts: pts, name: plan.name || file.name.replace(/\.json$/i, '') });
            } else {
                var g = Rides.parseGpx(text), name = g.name || file.name.replace(/\.gpx$/i, '');
                var use = g.pts;
                if (g.timed) {
                    use = g.pts.filter(function (q) { return q.t !== null; });
                } else {
                    var v = parseFloat((prompt(T('Die Datei hat keine Zeitstempel. Mit welchem Tempo (km/h) willst du sie fahren?'), '25') || '').replace(',', '.'));
                    if (!(v > 0)) return;
                    use = Rides.withPace(g.pts, v);
                    name += ' @ ' + v + ' km/h';
                }
                res = Rides.save({ src: 'gpx', pts: use, name: name });
            }
        } catch (e) { setRideMsg(e.message || String(e)); return; }
        setRideMsg(res.ok ? T('„{name}“ geladen, {d}.', { name: res.rec.name, d: UI.fmtDist(res.rec.dist) }) : res.err);
        if (res.ok && isView('route')) setPlan(res.rec.id);          // loaded while choosing a route: then it is meant
        ridesChanged();
        if (res.ok && res.rec.src === 'gpx') { analyseRide(res.rec); LigaSync.rideSaved(res.rec); }   // segments/records and league from old rides
    }

    /* ---------------- Pages ----------------
       There is no tab bar: home is the start, every other page is opened from there and closed
       again. The phone's back button does the same; during a ride it asks before ending. */
    var VIEWS = ['ride', 'lobby', 'route', 'rides', 'liga', 'konto', 'more'], kontoFrom = 'ride';
    function isView(v) { return $('v-' + v).classList.contains('active'); }
    function isPane(p) { return isView('ride') && isLive() && $('lv-' + p).classList.contains('active'); }

    /* back: do not add a history entry; keep: account page opened by "Fahrt sichern" */
    function showView(v, back, keep) {
        if (v === 'konto' && !isView('konto')) kontoFrom = isView('more') ? 'more' : isView('rides') ? 'rides' : 'ride';
        VIEWS.forEach(function (x) { $('v-' + x).classList.toggle('active', x === v); });
        $('v-' + v).scrollTop = 0; document.body.dataset.view = v;
        if (v !== 'lobby' && v !== 'route') leaveLobby();
        setRideMsg(''); syncChrome();
        if (v === 'ride')  { if (!isLive()) renderHome(); LigaUI.tachoTick(); }
        if (v === 'lobby') openLobby();
        if (v === 'route') renderRouteUi();
        if (v === 'rides') { showSub('rides'); renderRides(); SegUI.refresh(); }
        if (v === 'liga')  LigaUI.opened();
        if (v === 'konto') LigaUI.accountOpened(keep);
        if (v === 'more')  $('meKonto').textContent = LigaUI.accountLine();
        if (!back) nav(v === 'ride' && !isLive() ? 'home' : 'page');
    }

    /* One extra entry in the history while anything but home is open: back closes it */
    function nav(where) {
        var deep = !!(history.state && history.state.gr);
        if (where === 'page' && !deep) history.pushState({ gr: 1 }, '');
    }
    window.addEventListener('popstate', function () {
        if (history.state && history.state.gr) return;
        if (!$('replay').hidden) { ReplayUI.close(); nav('page'); return; }
        if (!$('msgPanel').hidden) { $('msgPanel').hidden = true; nav('page'); return; }
        if (!$('sumOverlay').hidden) { closeSummary(); if (!isView('ride')) nav('page'); return; }
        if (isLive() && isView('ride')) { nav('page'); $('btnStop').click(); return; }
        if (isView('route')) { showView('lobby', true); nav('page'); return; }
        if (isView('konto') && kontoFrom !== 'ride') { showView(kontoFrom, true); nav('page'); return; }
        showView('ride', true);
    });

    /* Live screen: group or map */
    function showPane(name) {
        name = name === 'map' ? 'map' : 'group';
        ['group', 'map'].forEach(function (x) { $('lv-' + x).classList.toggle('active', x === name); });
        document.querySelectorAll('[data-lv]').forEach(function (b) { var on = b.dataset.lv === name; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        render();
        if (name === 'map') { liveMap.sync(); liveMap.ensureLoop(); }
    }
    function setLive() {
        $('v-ride').classList.toggle('is-live', isLive());
        document.body.classList.toggle('riding', isLive());
        if (isLive()) showPane('group');
        syncChrome();
    }
    /* The phone's own status bar takes the colour of the page */
    function syncChrome() {
        document.body.classList.toggle('climb', climbing && isLive());
        Theme.chrome(climbing && isView('ride') && $('sumOverlay').hidden ? '#f2263f' : null);
    }

    /* Sub-pages of "Rides": rides / segments / records */
    function showSub(name) {
        ['rides', 'seg', 'rec'].forEach(function (x) { $('sub-' + x).hidden = x !== name; });
        document.querySelectorAll('[data-sub]').forEach(function (b) { b.classList.toggle('on', b.dataset.sub === name); });
        if (name !== 'rides') SegUI.refresh();
    }

    function download(name, text, mime) {
        var b = new Blob([text], { type: mime || 'application/octet-stream' });
        var u = URL.createObjectURL(b);
        var a = document.createElement('a');
        a.href = u; a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 1500);
    }

    /* ---------------- Controls ---------------- */
    function wire() {
        document.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('[data-go],[data-start],[data-import],[data-lv],[data-sub],[data-share]');
            if (!b) return;
            if (b.hasAttribute('data-start')) showView('lobby');
            else if (b.hasAttribute('data-import')) $('fileImport').click();
            else if (b.hasAttribute('data-share')) shareInvite(b);
            else if (b.dataset.go) showView(b.dataset.go);
            else if (b.dataset.lv) showPane(b.dataset.lv);
            else showSub(b.dataset.sub);
        });

        // Home, invitation
        function openHomeRide() { if ($('homeMap').dataset.id) openSummary($('homeMap').dataset.id); }
        $('homeMap').addEventListener('click', openHomeRide);
        $('homeMap').addEventListener('keydown', function (e) { if (e.key === 'Enter') openHomeRide(); });
        $('btnJoin').addEventListener('click', doJoin);
        $('joinName').addEventListener('input', drawJoin);
        $('joinName').addEventListener('keydown', function (e) { if (e.key === 'Enter') doJoin(); });

        // Meeting point, route
        $('btnStart').addEventListener('click', startRide);
        $('btnShare').addEventListener('click', function () { shareInvite(this); });
        $('btnQr').addEventListener('click', function () { qrInto('qrBox'); $('qrOverlay').hidden = false; });
        $('btnQrClose').addEventListener('click', function () { $('qrOverlay').hidden = true; });
        $('routeList').addEventListener('click', function (e) { var b = e.target.closest('.rpick'); if (!b) return; var y = this.scrollTop; if (b.dataset.id) setPlan(b.dataset.id); else clearPlan(); this.scrollTop = y; });
        $('btnRace').addEventListener('click', function () { store('race', wantsRace() ? '0' : '1'); syncRace(); renderRouteUi(); });
        $('ghostPace').addEventListener('change', function () { store('gpace', this.value); syncRace(); });

        // Live
        $('btnStop').addEventListener('click', function () { if (sim) simStop(); else $('endOverlay').hidden = false; });
        $('endYes').addEventListener('click', function () { $('endOverlay').hidden = true; if (running) stopRide(); });
        $('endNo').addEventListener('click', function () { $('endOverlay').hidden = true; });
        ['endOverlay', 'qrOverlay'].forEach(function (id) { $(id).addEventListener('click', function (e) { if (e.target === this) this.hidden = true; }); });
        $('btnSim').addEventListener('click', simStart);
        $('kontoClose').addEventListener('click', function () { showView(kontoFrom); });
        $('sumBody').addEventListener('click', function (e) { if (e.target.closest('[data-act="keep"]')) keepRide(); });
        $('btnSimAttack').addEventListener('click', function () { if (sim) { sim.attack(); syncSimBar(); } });
        document.querySelectorAll('#simbar [data-warp]').forEach(function (b) { b.addEventListener('click', function () { simWarp = +b.dataset.warp; syncSimBar(); }); });

        ReplayUI.wire(); SegUI.init();
        LigaUI.init({
            me: function () { return { name: me.name, emoji: null, color: null }; },
            live: function () { return running && myTrack.length > 1 ? { dist: Rides.distanceOf(myTrack), moving: Track.movingMs(myTrack) } : null; },
            showView: showView, ridesChanged: ridesChanged, homeChanged: renderHome,
            adoptName: function (n) { if (store('rname') || !n) return false; setName(n); return true; },
            accountChanged: function () { $('meKonto').textContent = LigaUI.accountLine(); $('firstLogin').hidden = !!LigaApi.account(); if (!$('sumOverlay').hidden) drawKeep(); }
        });
        Backup.init({ busy: isLive });
        Backup.onChange(function () { ridesChanged(); if (isView('rides')) SegUI.refresh(); });
        Lobby.init({
            me: function () { return me; },
            pos: function () { return myFix ? { lat: myFix.coords.latitude, lon: myFix.coords.longitude } : null; },
            send: function (m) { return key ? Crypt.seal(key, m).then(Net.publish) : null; }
        });
        Msg.init({
            send: sendMsgWire,
            meId: function () { return me.id; }, meName: function () { return me.name; },
            gap: function (id) { var a = an.riders[id], b = an.riders[me.id]; return a && b && a.s !== null && b.s !== null ? a.s - b.s : null; },
            showMap: function () { if (isLive()) { showView('ride'); showPane('map'); } },
            log: function (id, name, code, t) {
                an._event(t, 'msg', { id: id, q: code, name: name });
                if (id === me.id && code === 'coffee' && running) coffeeStamps.push(t);
            }
        });

        // Rides, page of a ride
        $('rideList').addEventListener('click', function (e) { var r = e.target.closest('.ride'); if (r) openSummary(r.dataset.id); });
        $('sumClose').addEventListener('click', closeSummary);
        $('sumActs').addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b) sumAct(b.dataset.act); });
        $('fileImport').addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if (f) importFile(f); });

        // Profile
        $('inName').addEventListener('change', function () { setName((this.value || '').trim().slice(0, 14)); });
        function sync() {
            document.querySelectorAll('[data-th]').forEach(function (b) { b.classList.toggle('on', b.dataset.th === Theme.choice()); });
            document.querySelectorAll('[data-lang]').forEach(function (b) { b.classList.toggle('on', b.dataset.lang === I18n.lang()); });
            $('btnTiles').setAttribute('aria-pressed', Tiles.on() ? 'true' : 'false');
        }
        $('btnTheme').addEventListener('click', function (e) { var b = e.target.closest('[data-th]'); if (b) { Theme.set(b.dataset.th); sync(); } });
        $('btnLang').addEventListener('click', function (e) { var b = e.target.closest('[data-lang]'); if (b) I18n.set(b.dataset.lang); });
        $('btnTiles').addEventListener('click', function () { if (Tiles.on()) Tiles.set(false); else Tiles.ask(); });
        I18n.onChange(function () { sync(); relang(); });
        Tiles.onChange(function () { sync(); redraw(); });
        sync();

        $('btnNewRoom').addEventListener('click', function () {
            if (!confirm(T('Neue Gruppe öffnen? Der alte Link gilt dann nicht mehr für dich.'))) return;
            var k = Crypt.newSecret();
            Crypt.roomId(k).then(function (id) { rememberRoom(id); location.hash = 'k=' + k; location.reload(); });     // your own group: no invitation screen
        });
        $('btnExport').addEventListener('click', function () {
            var s = an.summary(); s.myId = me.id;
            download('gruppenausfahrt_' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.json', JSON.stringify(s, null, 2), 'application/json');
        });
        $('btnOldSims').addEventListener('click', function () {
            if (!confirm(T('Alle gespeicherten Simulationen löschen? Deine Fahrten bleiben.'))) return;
            oldSims().forEach(function (r) { Rides.remove(r.id); Segments.forgetRide(r.id, 'sim'); });
            syncOldSims();
        });
        $('btnRelay').addEventListener('click', function () {
            var v = ($('inRelay').value || '').trim();
            if (v && !/^wss:\/\//.test(v)) { alert(T('Der Relay muss mit wss:// beginnen (verschlüsseltes WebSocket).')); return; }
            if (v) store('relay', v); else { try { localStorage.removeItem('relay'); } catch (e) {} }
            location.reload();
        });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('qrOverlay').hidden = true; $('msgPanel').hidden = true; } });
        window.addEventListener('resize', redraw);
    }

    /* Size or street map changed: draw the still maps again */
    function redraw() {
        renderHome();
        if (isView('rides')) drawRidesMap();
        if (Lobby.isOpen()) Lobby.render();
        if (!$('sumOverlay').hidden && sumData) Summary.mount(sumData);
        if (!$('joinView').hidden) drawJoin();
    }

    /* ---------------- Start ---------------- */
    window.addEventListener('load', async function () {
        if (history.state && history.state.gr) history.replaceState(null, '');       // reloaded on a page: begin at home
        initIdentity();
        liveMap = MapCtl.mount($('liveMap'), {
            prefix: 'map', simple: true, padTop: 170, padBot: 100, padX: 70,
            isActive: function () { return isPane('map'); },
            hasRoute: function () { return !!plan; },
            getData: function () {
                if (!lastMap) return null;
                return { route: route, riders: lastMap.ord, meId: me.id, climbs: an.climbs, heading: lastMap.heading, overlay: plan ? plan.overlay : null };
            }
        });
        wire();
        var gp = store('gpace'); if (gp) $('ghostPace').value = gp;
        recoverDraft();
        try { await initRoom(); }
        catch (e) { netStatus('err', 'Verschlüsselung nicht verfügbar. Ist die Seite über https:// geladen?'); }
        var pid = store('plan');
        if (pid && Rides.get(pid)) setPlan(pid); else renderRouteUi();
        syncMe(); liveMap.sync();
        setInterval(function () { if (running) ghostStep(Date.now()); }, 1000);
        setInterval(saveDraftNow, 60000);
        window.addEventListener('pagehide', saveDraftNow);
        showView(LigaUI.hasInvite() ? 'liga' : 'ride', !LigaUI.hasInvite());
        setInterval(render, RENDER_MS);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
        if (new URLSearchParams(location.search).has('sim')) simStart();
    });
})();
