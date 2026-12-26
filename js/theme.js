/* ============================================================
 * theme.js -- bright, dark or following the phone
 * ============================================================
 * Loaded in <head>, before the page is drawn, so that nothing flashes.
 * Stored is the choice: 'auto' | 'sun' | 'dark'. The page only ever sees
 * 'sun' or 'dark' (data-theme on <html>).
 * ============================================================ */

var Theme = (function () {
    'use strict';

    var CHOICES = ['auto', 'sun', 'dark'];
    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function choice() {
        var c = null;
        try { c = localStorage.getItem('theme'); } catch (e) {}
        return CHOICES.indexOf(c) < 0 ? 'auto' : c;
    }
    function resolved() {
        var c = choice();
        return c === 'auto' ? (mq && mq.matches ? 'dark' : 'sun') : c;
    }
    /* Colour of the phone's own status bar: that of the field at the top of the page */
    function chrome() {
        var mt = document.querySelector('meta[name=theme-color]');
        if (mt && document.body) mt.setAttribute('content', getComputedStyle(document.body).backgroundColor);
    }
    function apply() { document.documentElement.setAttribute('data-theme', resolved()); chrome(); }
    function set(c) {
        if (CHOICES.indexOf(c) < 0) return;
        try { localStorage.setItem('theme', c); } catch (e) {}
        apply();
    }

    apply();
    if (mq && mq.addEventListener) mq.addEventListener('change', apply);

    return { choice: choice, set: set, chrome: chrome };
})();
