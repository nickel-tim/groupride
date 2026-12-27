/* live.js -- passes the encrypted reports of a group on to its members, right now or never
 *
 * GET /api/live?g=<group> as a WebSocket. Whatever one phone of the group sends, the others get.
 * The content is encrypted on the phones (js/crypto.js), the key never comes here. Nothing is stored or logged.
 *
 * One object for all groups, on purpose: on the free plan Cloudflare counts how long an object is awake
 * (13,000 GB-s a day), and a single one stays below that even if it never sleeps. It holds up to 32,768 phones.
 * It sleeps whenever nobody sends anything (hibernation); the connections stay open meanwhile.
 * 20 reports count as one of the 100,000 free requests a day.
 */
import { DurableObject } from 'cloudflare:workers';

const MAX_BYTES = 16384, MAX_GROUP = 100, BURST = 80, PER_SECOND = 5;
export const GROUP = /^[A-Za-z0-9_-]{16}$/;                              // what Crypt.roomId makes

export class Live extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env); this.left = new WeakMap();                      // only against floods, may be forgotten during sleep
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));       // answered without waking up
    }
    async fetch(request) {
        const g = new URL(request.url).searchParams.get('g') || '';
        if (!GROUP.test(g)) return new Response('Bad group', { status: 400 });
        if (this.ctx.getWebSockets(g).length >= MAX_GROUP) return new Response('Group is full', { status: 429 });
        const [phone, here] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(here, [g]);
        return new Response(null, { status: 101, webSocket: phone });
    }
    webSocketMessage(ws, data) {
        if (typeof data !== 'string' || data.length > MAX_BYTES) { ws.close(1009, 'too big'); return; }
        const t = Date.now(), b = this.left.get(ws) || { n: BURST, t }; b.n = Math.min(BURST, b.n + (t - b.t) / 1000 * PER_SECOND) - 1; b.t = t; this.left.set(ws, b);
        if (b.n < 0) { ws.close(1008, 'too many'); return; }
        const g = this.ctx.getTags(ws)[0];
        for (const o of this.ctx.getWebSockets(g)) if (o !== ws) try { o.send(data); } catch (e) { /* just leaving */ }
    }
    webSocketClose(ws, code) { try { code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? ws.close(code) : ws.close(); } catch (e) { /* already closed */ } }
    webSocketError() { /* the phone comes back by itself */ }
}

/* From the worker: only for the pages of the app itself (apps: further allowed origins), so that other websites cannot use up the free plan */
export function live(request, env, apps) {
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket only', { status: 426 });
    const o = request.headers.get('origin'); if (o && !apps.includes(o) && o !== new URL(request.url).origin) return new Response('Not from here', { status: 403 });
    if (!GROUP.test(new URL(request.url).searchParams.get('g') || '')) return new Response('Bad group', { status: 400 });
    if (!env.LIVE) return new Response('Not set up', { status: 503 });
    const ns = env.LOCAL === '1' ? env.LIVE : env.LIVE.jurisdiction('eu');
    return ns.get(ns.idFromName('all')).fetch(request);
}
