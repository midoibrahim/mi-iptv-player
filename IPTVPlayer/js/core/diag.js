/* ============================================================
   IPTV Player - Artwork diagnostics (temporary, branch diag/artwork)
   Answers one question with evidence instead of theory: for every
   poster the app tries, what exact URL did it use, and what did the
   request actually do - load, error, or nothing at all? It also counts
   catalog items whose provider image field is empty, because an empty
   field is not a loader bug.

   Read-only instrumentation: it never changes which URL the app tries
   or when it gives up. F9 hides/shows the panel.
   ============================================================ */

window.IPTV = window.IPTV || {};

(function () {
    var MAX_ROWS = 6;
    var WATCH_MS = 10000;
    var RENDER_MS = 700;

    var s = {
        cards: 0, withUrl: 0, noUrl: 0,
        loaded: 0, error: 0, silent: 0,
        attempts: [],
        probes: {},
        probeCount: 0,
        started: false,
        visible: true
    };

    var el = null;
    var catalogCache = { at: 0, text: '' };

    function conn() {
        try {
            var store = window.IPTV.CatalogStore;
            return (store && typeof store.getConnection === 'function') ? store.getConnection() : null;
        } catch (e) { return null; }
    }

    /* ---- credential masking -------------------------------------------------
       This panel exists to be screenshotted and sent, so no username, password
       or token may ever reach the screen. The host, the path, the parameter
       names, the status, the timings and whether a poster loaded all stay. */

    var SECRET_PARAM = /^(user|user_?name|login|pass|pass_?word|pwd|pin|token|access_?token|refresh_?token|auth|authorization|api_?key|apikey|key|secret|client_?secret|sig|signature|session|session_?id|code)$/i;
    var STREAM_KIND = /^(movie|series|live|timeshift|play|hls|stream|vod)$/i;
    var URL_RE = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()]+/gi;
    var USERINFO_RE = /(^|[\s"'=(])([^\s"'\/@:=]+):([^\s"'\/@]+)@(?=[^\s"'\/@]+)/g;
    var secrets = {};

    function remember(v) {
        v = (v == null) ? '' : String(v);
        if (v.length >= 3 && v !== 'null' && v !== 'undefined') secrets[v] = true;
    }

    function rememberConnection() {
        var c = conn() || {};
        remember(c.username);
        remember(c.password);
        var srv = String(c.server || c.url || '');
        var m = /^[a-z][a-z0-9+.-]*:\/\/([^@\/]+)@/i.exec(srv);
        if (m) {
            var bits = m[1].split(':');
            remember(bits[0]);
            if (bits[1]) { try { remember(decodeURIComponent(bits[1])); } catch (e) { remember(bits[1]); } }
        }
    }

    /* Mask the credential parts of one URL and remember them for later text. */
    function maskUrl(u) {
        var str = String(u);
        var m = /^([a-z][a-z0-9+.-]*:\/\/)([^\/?#]*)([^?#]*)(\?[^#]*)?(#[\s\S]*)?$/i.exec(str);
        if (!m) return str;
        var scheme = m[1], authority = m[2], path = m[3] || '', query = m[4] || '', hash = m[5] || '';
        var at = authority.indexOf('@');
        if (at >= 0) {
            var userinfo = authority.slice(0, at).split(':');
            remember(userinfo[0]);
            if (userinfo[1]) remember(userinfo[1]);
            authority = '***:***@' + authority.slice(at + 1);
        }
        var segs = path.split('/');
        for (var i = 0; i < segs.length; i++) {
            if (!STREAM_KIND.test(segs[i])) continue;
            for (var k = i + 1; k <= i + 2 && k < segs.length; k++) {
                if (!segs[k] || /\.[a-z0-9]{2,5}$/i.test(segs[k])) continue;
                remember(segs[k]);
                segs[k] = '***';
            }
            break;
        }
        for (var j = 0; j < segs.length; j++) {
            if (segs[j].length >= 24 && /^[A-Za-z0-9._~-]+$/.test(segs[j]) && !/\.[a-z0-9]{2,5}$/i.test(segs[j])) {
                remember(segs[j]);
                segs[j] = '***';
            }
        }
        path = segs.join('/');
        if (query) {
            query = query.replace(/([?&])([^=&#]+)=([^&#]*)/g, function (all, sep, name, val) {
                var plain = name;
                try { plain = decodeURIComponent(name); } catch (e) {}
                if (SECRET_PARAM.test(plain)) {
                    try { remember(decodeURIComponent(val)); } catch (e) { remember(val); }
                    return sep + name + '=***';
                }
                return sep + name + '=' + val;
            });
        }
        return scheme + authority + path + query + hash;
    }

    /* Mask every URL and every known secret value in a piece of text. */
    function maskText(t) {
        if (t == null) return '';
        var out = String(t);
        rememberConnection();
        out = out.replace(URL_RE, function (u) { return maskUrl(u); });
        out = out.replace(USERINFO_RE, '$1***:***@');
        for (var k in secrets) {
            if (!secrets.hasOwnProperty(k)) continue;
            out = out.split(k).join('***');
        }
        return out;
    }

    function sourceLine() {
        var c = conn() || {};
        var host = String(c.server || c.url || '').replace(/\/+$/, '');
        var kind = c.type || (c.username ? 'xtream' : '') || 'unknown';
        return kind + (host ? ' @ ' + maskText(host) : ' (no connection stored)') + '   (credentials hidden as ***)';
    }

    function hasImage(item) {
        var v = item && (item.poster || item.logo);
        v = v == null ? '' : String(v).trim();
        return !!(v && v !== 'null' && v !== 'undefined');
    }

    function catalogLine() {
        var now = Date.now();
        if (now - catalogCache.at < 5000) return catalogCache.text;
        var store = window.IPTV.CatalogStore;
        var out = [];
        try {
            if (store) {
                var groups = [['movies', 'getMovies'], ['series', 'getSeries'], ['live', 'getLive']];
                for (var i = 0; i < groups.length; i++) {
                    var fn = store[groups[i][1]];
                    var list = (typeof fn === 'function') ? (fn.call(store) || []) : [];
                    var withImg = 0;
                    for (var j = 0; j < list.length; j++) if (hasImage(list[j])) withImg++;
                    out.push(groups[i][0] + ' ' + list.length + ' | image field ' + withImg + ' | empty ' + (list.length - withImg));
                }
            }
        } catch (e) { out.push('catalog: ' + e.message); }
        catalogCache = { at: now, text: out.join('\n') };
        return catalogCache.text;
    }

    function attemptFor(img) { return img && img.__diagAttempt; }

    /* DNS / TCP / TLS / TTFB / total for this URL, from the browser's own resource timing. */
    function resourceTiming(url) {
        try {
            var list = performance.getEntriesByName(url);
            var e = list && list.length ? list[list.length - 1] : null;
            if (!e) return '';
            var dns = Math.round(e.domainLookupEnd - e.domainLookupStart);
            var tcp = Math.round(e.connectEnd - e.connectStart);
            var tls = e.secureConnectionStart ? Math.round(e.connectEnd - e.secureConnectionStart) : 0;
            var ttfb = Math.round(e.responseStart - e.requestStart);
            var total = Math.round(e.responseEnd - e.startTime);
            return 'dns ' + dns + 'ms | tcp ' + tcp + 'ms | tls ' + tls + 'ms | ttfb ' + ttfb + 'ms | total ' + total + 'ms';
        } catch (e) { return ''; }
    }

    /* One repeat request for the same URL, to separate a cold host from a slow one. */
    function repeatTiming(url, obj) {
        if (obj.state !== 'http') return;
        var t0 = Date.now();
        try {
            fetch(url, { cache: 'reload' }).then(function (r) {
                obj.repeat = Date.now() - t0;
                try { r.body && r.body.cancel && r.body.cancel(); } catch (e) {}
            }, function () { obj.repeat = -1; });
        } catch (e) { obj.repeat = -1; }
    }

    function probe(url) {
        if (s.probes[url]) return;
        var t0 = Date.now();
        s.probes[url] = { state: 'probing' };
        var done = function (obj) {
            obj.ms = Date.now() - t0;
            obj.timing = resourceTiming(url);
            s.probes[url] = obj;
            repeatTiming(url, obj);
        };
        try {
            fetch(url, { cache: 'no-store' }).then(function (r) {
                var ct = '';
                try { ct = r.headers.get('content-type') || ''; } catch (e) {}
                var len = '';
                try { len = r.headers.get('content-length') || ''; } catch (e) {}
                done({ state: 'http', status: r.status, text: r.statusText || '', ct: ct, len: len });
                try { r.body && r.body.cancel && r.body.cancel(); } catch (e) {}
            }, function (e) {
                done({ state: 'failed', err: (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : String(e)) });
            });
        } catch (e) {
            done({ state: 'failed', err: 'threw: ' + e.message });
        }
        setTimeout(function () {
            if (s.probes[url] && s.probes[url].state === 'probing') done({ state: 'timeout' });
        }, WATCH_MS);
    }

    function setUrl(img, url) {
        var a = {
            name: (img && img.dataset && img.dataset.diagName) || '(unnamed)',
            raw: (img && img.dataset && img.dataset.diagRaw) || '',
            url: url,
            img: img || null,
            t0: Date.now(),
            state: 'pending',
            note: '',
            ms: 0
        };
        s.attempts.push(a);
        if (s.attempts.length > 60) s.attempts.shift();
        if (s.probeCount < 12 && !s.probes[url]) { s.probeCount++; probe(url); }
        return a;
    }

    /* Kept so images.js can call it; outcomes come from the probe, not img events. */
    function bind() {}

    function card(item, type, src) {
        s.cards++;
        if (src) { s.withUrl++; return; }
        s.noUrl++;
        if (s.attempts.length < 60) {
            s.attempts.push({
                name: (item && item.name) || '(unnamed)',
                raw: 'poster=' + JSON.stringify(item && item.poster) + ' logo=' + JSON.stringify(item && item.logo),
                url: '(no image field, so no request was made)',
                t0: Date.now(), state: 'no-url', note: type || '', ms: 0
            });
        }
    }

    function describe(a) {
        var lines = [];
        var pr = s.probes[a.url];
        var dims = '';
        try {
            if (a.img && a.img.naturalWidth) dims = a.img.naturalWidth + 'x' + a.img.naturalHeight + ' px';
        } catch (e) {}
        var state = a.state === 'no-url' ? 'NO IMAGE FIELD' : (dims ? 'LOADED' : 'NO PIXELS');
        lines.push('[' + state + (dims ? ' ' + dims : '') + '] ' + a.name);
        if (a.state === 'no-url') lines.push('   field: ' + maskText(a.raw));
        else lines.push('   field: ' + (a.raw ? maskText(a.raw) : '(empty)'));
        lines.push('   url:   ' + maskText(a.url));
        if (pr && pr.state === 'http') lines.push('   http:  ' + pr.status + ' ' + pr.text + ' ' + pr.ct + (pr.len ? ' ' + pr.len + ' bytes' : '') + ' in ' + pr.ms + 'ms');
        else if (pr && pr.state === 'failed') lines.push('   http:  request failed - ' + maskText(pr.err) + ' after ' + pr.ms + 'ms');
        else if (pr && pr.state === 'timeout') lines.push('   http:  no reply in ' + (WATCH_MS / 1000) + 's');
        else if (pr) lines.push('   http:  probing...');
        if (pr && pr.timing) lines.push('   time:  ' + pr.timing);
        if (pr && typeof pr.repeat === 'number') lines.push('   again: ' + (pr.repeat < 0 ? 'failed' : pr.repeat + 'ms'));
        return lines.join('\n');
    }

    function badCount() {
        var n = 0;
        for (var k in s.probes) {
            if (!s.probes.hasOwnProperty(k)) continue;
            var p = s.probes[k];
            if (p && (p.state === 'failed' || p.state === 'timeout' || (p.state === 'http' && p.status >= 400))) n++;
        }
        return n;
    }

    function report() {
        var rows = s.attempts.slice(-MAX_ROWS);
        var head = [
            'ARTWORK DIAGNOSTICS   (F9 hides this panel)',
            'source: ' + sourceLine(),
            catalogLine(),
            'cards built ' + s.cards + ' | no image field ' + s.noUrl + ' | with image field ' + s.withUrl,
            'urls probed ' + s.probeCount + ' | not loading ' + badCount() + ' of ' + s.probeCount
        ].join('\n');
        var body = rows.map(describe).join('\n');
        return head + '\n\nLAST ' + rows.length + ' ATTEMPTS\n' + (body || '(none yet)');
    }

    function ensure() {
        if (el || !document.body) return;
        el = document.createElement('pre');
        el.id = 'artwork-diag';
        el.style.cssText = [
            'position:fixed', 'left:0', 'top:0', 'z-index:2147483000',
            'max-width:1180px', 'max-height:100vh', 'overflow:hidden',
            'margin:0', 'padding:10px 14px',
            'background:rgba(0,0,0,0.93)', 'color:#7CFC9A',
            'font:12px/1.35 Consolas,monospace', 'white-space:pre-wrap',
            'word-break:break-all', 'border:1px solid #2f6', 'pointer-events:none'
        ].join(';');
        document.body.appendChild(el);
    }

    function render() {
        if (!s.started) return;
        ensure();
        if (!el) return;
        el.style.display = s.visible ? 'block' : 'none';
        if (s.visible) el.textContent = report();
    }

    function start() {
        if (s.started) return;
        s.started = true;
        ensure();
        setInterval(render, RENDER_MS);
        render();
        document.addEventListener('keydown', function (e) {
            if (e.key === 'F9') { s.visible = !s.visible; render(); e.preventDefault(); }
        }, true);
        try { console.log('[Diag] artwork diagnostics on'); } catch (e) {}
    }

    window.IPTV.Diag = { start: start, card: card, bind: bind, setUrl: setUrl, report: report, mask: maskText, stats: s };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
