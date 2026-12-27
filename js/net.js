/* ============================================================
 * net.js -- transport: public MQTT broker OR own relay
 * ============================================================
 * Two ways, same interface:
 *
 *   mqtt   Public broker over WSS. No account, no deploy.
 *          Payload is encrypted (crypto.js), the broker sees
 *          only random bytes. No availability guarantee.
 *
 *   relay  Own Cloudflare Worker (worker/relay.js), plain
 *          WebSocket. More stable and under your own control.
 *          Enabled via ?relay=wss://...
 *
 * Both deliberately "fire and forget": positions are only interesting
 * for seconds. A lost report is not resent, the next one is already
 * on its way. That is why MQTT QoS 0 and no retain --
 * retain would even be harmful, because new participants would then
 * be shown stale positions as current.
 * ============================================================ */

var Net = (function () {
    'use strict';

    var BROKERS = [
        'wss://broker.emqx.io:8084/mqtt',
        'wss://broker.hivemq.com:8884/mqtt',
        'wss://test.mosquitto.org:8081/'
    ];
    var MQTT_LIB = 'https://cdn.jsdelivr.net/npm/mqtt@5.16.0/dist/mqtt.min.js';

    var mode = 'mqtt';
    var client = null, ws = null;
    var topic = null;
    var onMsg = null, onState = null;
    var brokerIdx = 0;
    var relayUrl = null;
    var closed = false;

    function state(s, detail) { if (onState) onState(s, detail); }

    function loadScript(src) {
        return new Promise(function (res, rej) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = res;
            s.onerror = function () { rej(new Error(T('Skript nicht ladbar: {src}', { src: src }))); };
            document.head.appendChild(s);
        });
    }

    /* ---------------- MQTT ---------------- */
    var run = 0;                     // counts the starts: a late answer to an older one must not connect twice
    async function connectMqtt() {
        var my = ++run;
        if (typeof window.mqtt === 'undefined') {
            state('loading');
            try {
                await loadScript(MQTT_LIB);
            } catch (e) {
                if (closed || my !== run) return;
                state('error', T('Kein Netz. Du siehst nur dich selbst.'));
                setTimeout(function () { if (!closed && my === run) connectMqtt(); }, 6000);      // started in a dead spot: keep trying
                return;
            }
        }
        if (my === run) openBroker();
    }

    /* Everybody has to be on the same server to see each other. So the first one is home: after every break it is
       tried first, the others only stand in while it does not answer, and from there everybody goes back home. */
    function dial(i, up, down) {
        var c = null, was = false, over = false;
        function gone() { if (over) return; over = true; down(was); }
        try { c = window.mqtt.connect(BROKERS[i], { clientId: 'gr_' + Math.random().toString(36).slice(2, 10), keepalive: calmed ? 60 : 30, reconnectPeriod: 0, connectTimeout: 8000, clean: true }); }      // own order of servers
        catch (e) { setTimeout(gone, 0); return null; }
        c.on('connect', function () { was = true; c.subscribe(topic, { qos: 0 }); up(c); });
        c.on('message', function (t, payload) { if (c === client && onMsg) onMsg(payload.toString()); });
        c.on('error', function () { try { c.end(true); } catch (e) {} }); c.on('close', gone);
        return c;
    }
    function openBroker() {
        if (closed || client) return;
        var i = brokerIdx, my = run; state('connecting', BROKERS[i]); clearTimeout(retry);
        var c = client = dial(i, function () { if (client !== c) return; state('online', BROKERS[i]); since = Date.now(); if (i) { looked = 0; goHome(); } }, function (was) {
            if (client !== c) return; client = null; if (closed || my !== run) return;
            brokerIdx = was ? 0 : (i + 1) % BROKERS.length;               // lost: home first. Not reached: the next one
            state('retry', BROKERS[brokerIdx]); retry = setTimeout(openBroker, was ? 800 : 2500);
        });
        if (!c) client = null;
    }
    /* On a stand-in: does the first server answer again? Then move there without a gap */
    var retry = 0, since = 0, looked = 0, home = null, homeT = 0;
    function goHome() {
        clearTimeout(homeT); if (closed || !brokerIdx || mode !== 'mqtt') return; homeT = setTimeout(goHome, 30000);
        if (home || !online() || Date.now() - looked < 25000 || Date.now() - since < 1500) { if (Date.now() - since < 1500) { clearTimeout(homeT); homeT = setTimeout(goHome, 2000); } return; }
        looked = Date.now(); var my = run, h = home = dial(0, function () {
            if (closed || my !== run) { h.end(true); return; }
            var old = client; home = null; brokerIdx = 0; client = h; clearTimeout(homeT); clearTimeout(retry); try { if (old) old.end(true); } catch (e) {} state('online', BROKERS[0]);
        }, function () { if (home === h) { home = null; return; } if (client === h) { client = null; if (closed || my !== run) return; brokerIdx = 0; state('retry', BROKERS[0]); retry = setTimeout(openBroker, 800); } });
    }
    /* Resting: a sign of life to the server every minute is enough */
    var calmed = false;
    function calm(on) { if (calmed === !!on) return; calmed = !!on; try { if (client && client.setKeepalive) client.setKeepalive(calmed ? 60 : 30); } catch (e) {} }

    /* ---------------- own relay ---------------- */
    function connectRelay() {
        if (closed) return;
        var url = relayUrl + (relayUrl.indexOf('?') >= 0 ? '&' : '?') +
                  'room=' + encodeURIComponent(topic);
        state('connecting', url);
        try {
            ws = new WebSocket(url);
        } catch (e) {
            state('error', T('Relay-Adresse ungültig'));
            return;
        }
        ws.onopen    = function () { state('online', url); };
        ws.onmessage = function (ev) { if (onMsg) onMsg(String(ev.data)); };
        ws.onclose   = function () {
            ws = null;
            if (closed) return;
            state('retry', url);
            setTimeout(function () { if (!ws) connectRelay(); }, 2500);
        };
        ws.onerror   = function () { try { ws.close(); } catch (e) {} };
    }

    /* ---------------- interface ---------------- */
    function start(opts) {
        closed = false; brokerIdx = 0; calmed = false;
        topic  = opts.topic;
        onMsg  = opts.onMessage;
        onState= opts.onState;
        relayUrl = opts.relayUrl || null;
        mode = relayUrl ? 'relay' : 'mqtt';
        if (mode === 'relay') connectRelay(); else connectMqtt();
    }

    function publish(payloadStr) {
        try {
            if (mode === 'relay') {
                if (ws && ws.readyState === 1) ws.send(payloadStr);
            } else if (client && client.connected) {
                client.publish(topic, payloadStr, { qos: 0, retain: false });
            }
        } catch (e) { /* silent: the next report comes right away */ }
    }

    function stop() {
        closed = true; run++; clearTimeout(retry); clearTimeout(homeT);
        try { if (home) home.end(true); } catch (e) {} home = null;
        try { if (client) client.end(true); } catch (e) {}
        try { if (ws) ws.close(); } catch (e) {}
        client = null; ws = null;
    }

    /* Timers sleep while the phone is in a pocket, positions do not: use them to get back into the net */
    var poked = 0;
    function poke() { if (!closed && online() && brokerIdx) goHome(); if (closed || online() || Date.now() - poked < 12000) return; poked = Date.now(); if (mode === 'relay') { if (!ws) connectRelay(); } else if (!client) { if (window.mqtt) openBroker(); else connectMqtt(); } }

    function online() {
        return mode === 'relay' ? !!(ws && ws.readyState === 1)
                                : !!(client && client.connected);
    }

    return { start: start, poke: poke, calm: calm, publish: publish, stop: stop, online: online,
             mode: function () { return mode; } };
})();
