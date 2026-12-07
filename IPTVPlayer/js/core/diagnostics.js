/* ============================================================
   IPTV Player — artwork diagnostics overlay
   Ctrl+Shift+D on desktop, or press 0 three times quickly on a TV remote.
   Everything on screen is meant to be readable in a photograph of the TV: large type, one
   value per line, and a probe that tests the panel's own poster URL four different ways so a
   single photo answers "is it the network, the referrer, CORS, or a bad URL".
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Diag = {
    shown: false,
    el: null,
    t0: 0,
    firstScreenMs: null,
    _cards: 0,
    _timer: null,
    _inited: false,
    probe: null,
    _probing: false,
    _catalog: null,
    _catalogAt: 0,

    init() {
        const self = this;
        if (this._inited) return;
        this._inited = true;
        this.t0 = Date.now();
        document.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
                e.preventDefault();
                self.toggle();
            }
        }, true);
        let zeros = 0;
        let last = 0;
        document.addEventListener('keydown', function (e) {
            if (e.key !== '0') return;
            const now = Date.now();
            zeros = (now - last < 1200) ? zeros + 1 : 1;
            last = now;
            if (zeros >= 3) { zeros = 0; self.toggle(); }
        }, true);
    },

    toggle() {
        this.shown = !this.shown;
        if (!this.el) this._build();
        if (this.el) this.el.style.display = this.shown ? 'block' : 'none';
        if (this.shown) {
            const self = this;
            if (!this._timer) {
                this._timer = setInterval(function () { self.sample(); }, 250);
            }
            this.render();
            // One probe per open: a photo of the overlay then carries the answer with it.
            this.startProbe();
        } else if (this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
    },

    _build() {
        if (this.el) return;
        const el = document.createElement('div');
        el.id = 'iptv-diagnostics';
        el.style.cssText = 'position:fixed;left:14px;top:14px;z-index:2147483000;display:none;' +
            'background:rgba(0,0,0,.96);color:#fff;border:3px solid #4ade80;border-radius:10px;' +
            'padding:16px 20px;font:700 27px/1.38 monospace;white-space:pre;max-width:1780px;' +
            'text-shadow:none;direction:ltr;text-align:left';
        document.body.appendChild(el);
        this.el = el;
    },

    /** Records the address a card asked for, before anything has been requested. */
    setUrl(img, url) {
        if (!img) return;
        try { img.__diag = { url: String(url || ''), phase: 'attached', err: '' }; } catch (e) {}
    },

    /** Records how far a card's poster got: queued, requesting, painted, error, disk. */
    note(img, phase, err) {
        try {
            if (!img) return;
            if (!img.__diag) img.__diag = { url: '', phase: '', err: '' };
            img.__diag.phase = phase;
            if (err) img.__diag.err = String(err).slice(0, 44);
        } catch (e) {}
    },

    _cardsNow() {
        try { return document.querySelectorAll('.card').length; } catch (e) { return 0; }
    },

    sample() {
        const n = this._cardsNow();
        if (this._cards === 0 && n > 0) { this.t0 = Date.now(); this.firstScreenMs = null; }
        this._cards = n;
        if (this.firstScreenMs === null && n >= 6) {
            let painted = 0;
            try {
                const cards = document.querySelectorAll('.card');
                for (let i = 0; i < Math.min(6, cards.length); i++) {
                    const img = cards[i].querySelector('img.card-poster');
                    if (img && img.naturalWidth > 0) painted++;
                }
            } catch (e) {}
            if (painted === 6) this.firstScreenMs = Date.now() - this.t0;
        }
        if (this.shown) this.render();
    },

    /** Shape of the artwork URLs in the loaded catalog: absolute, relative, empty. */
    _catalogInfo() {
        const now = Date.now();
        if (this._catalog && (now - this._catalogAt) < 5000) return this._catalog;
        const out = { total: 0, abs: 0, rel: 0, empty: 0, sample: '', hosts: '' };
        try {
            const CS = window.IPTV && window.IPTV.CatalogStore;
            if (CS) {
                const lists = [CS.getLive(), CS.getMovies(), CS.getSeries()];
                const hosts = {};
                for (let i = 0; i < lists.length; i++) {
                    const arr = lists[i] || [];
                    for (let j = 0; j < arr.length; j++) {
                        const it = arr[j] || {};
                        const u = String(it.poster || it.logo || it.stream_icon || it.cover || it.icon || '').trim();
                        out.total++;
                        if (!u) { out.empty++; continue; }
                        if (/^\/\//.test(u)) out.rel++;
                        else if (/^[a-z][a-z0-9+.-]*:/i.test(u)) {
                            out.abs++;
                            const m = /^(https?):\/\/([^/?#]+)/i.exec(u);
                            if (m) hosts[m[1].toLowerCase() + '://' + m[2]] = 1;
                        } else out.rel++;
                        if (!out.sample) out.sample = u;
                    }
                }
                out.hosts = Object.keys(hosts).slice(0, 3).join(' ');
            }
        } catch (e) {}
        this._catalog = out;
        this._catalogAt = now;
        return out;
    },

    _firstCardUrl() {
        try {
            const cards = document.querySelectorAll('.card');
            for (let i = 0; i < cards.length; i++) {
                const img = cards[i].querySelector('img.card-poster');
                if (img && img.__diag && img.__diag.url) return img.__diag.url;
            }
            const c = this._catalogInfo();
            if (c.sample) {
                const Img = window.IPTV.Images;
                const list = Img && Img.candidates ? Img.candidates(c.sample, null) : [];
                if (list.length) return list[0];
            }
        } catch (e) {}
        return '';
    },

    /**
     * Tests one poster URL four ways, because they fail differently:
     *   img (default referrer)  ok  -> the network and the URL are fine
     *   img (no-referrer)       ok  -> a hotlink rule is not the problem
     *   XHR status 200          ok  -> the bytes are readable, so CORS is not the problem
     *   fetch                   fail -> CORS blocks reading, which only affects the cache path
     */
    startProbe() {
        if (this._probing) return;
        const url = this._firstCardUrl();
        if (!url) return;
        this._probing = true;
        const res = { url: url, img: 'waiting', imgNoRef: 'waiting', xhr: 'waiting', fetch: 'waiting' };
        this.probe = res;
        const t0 = Date.now();
        const ms = () => (Date.now() - t0) + 'ms';

        try {
            const i1 = new Image();
            i1.onload = function () { res.img = 'OK ' + ms() + ' ' + i1.naturalWidth + 'px'; };
            i1.onerror = function () { res.img = 'ERROR ' + ms(); };
            i1.src = url;
        } catch (e) { res.img = 'throw ' + e.message; }

        try {
            const i2 = new Image();
            try { i2.referrerPolicy = 'no-referrer'; } catch (e) {}
            i2.onload = function () { res.imgNoRef = 'OK ' + ms() + ' ' + i2.naturalWidth + 'px'; };
            i2.onerror = function () { res.imgNoRef = 'ERROR ' + ms(); };
            i2.src = url;
        } catch (e) { res.imgNoRef = 'throw ' + e.message; }

        try {
            const x = new XMLHttpRequest();
            x.open('GET', url, true);
            x.timeout = 9000;
            x.onload = function () { res.xhr = 'status ' + x.status + ' ' + ms(); };
            x.onerror = function () { res.xhr = 'network error ' + ms(); };
            x.ontimeout = function () { res.xhr = 'timeout ' + ms(); };
            x.send();
        } catch (e) { res.xhr = 'throw ' + e.message; }

        if (typeof fetch === 'function') {
            fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (r) {
                res.fetch = 'status ' + r.status + ' ' + ms();
            }).catch(function (e) {
                res.fetch = 'FAIL ' + ((e && e.message) || e) + ' ' + ms();
            });
        } else {
            res.fetch = 'not available on this engine';
        }

        setTimeout(() => { this._probing = false; }, 10000);
    },

    _imgLine(img, i) {
        const d = (img && img.__diag) || {};
        const url = String(d.url || (img && img.currentSrc) || '').replace(/^https?:\/\//, '');
        const short = url.length > 54 ? url.slice(0, 54) + '…' : url;
        const painted = img && img.naturalWidth > 0;
        const state = painted ? ('OK ' + img.naturalWidth + 'px') : (d.phase || 'none');
        return (i + 1) + ' ' + state + ' | ' + short + (!painted && d.err ? ' | ' + d.err : '');
    },

    render() {
        if (!this.el) return;
        const Img = window.IPTV.Images;
        const s = (Img && typeof Img.stats === 'function') ? Img.stats() : {};
        const cat = this._catalogInfo();
        const conn = (window.IPTV.CatalogStore && window.IPTV.CatalogStore.getConnection && window.IPTV.CatalogStore.getConnection()) || {};
        const server = String(conn.server || conn.url || 'none');
        let origin = 'n/a';
        try { origin = location.protocol + '//' + (location.host || '(no host)'); } catch (e) {}
        let ua = 'n/a';
        try { ua = String(navigator.userAgent || '').slice(0, 78); } catch (e) {}
        const idb = (function () { try { return (window.indexedDB || window.webkitIndexedDB) ? 'yes' : 'no'; } catch (e) { return 'no'; } })();
        const fetchOk = (typeof fetch === 'function') ? 'yes' : 'no';
        const cors = (Img && Img._cors) ? Object.keys(Img._cors).map(function (h) { return h.replace(/^https?:\/\//, '') + '=' + Img._cors[h]; }).join(' ') : '';

        let cards = '(none mounted)';
        try {
            const imgs = [];
            const cardsEls = document.querySelectorAll('.card');
            for (let i = 0; i < cardsEls.length && imgs.length < 4; i++) {
                const img = cardsEls[i].querySelector('img.card-poster');
                if (img) imgs.push(img);
            }
            if (imgs.length) cards = imgs.map(this._imgLine).join('\n');
        } catch (e) {}

        // Per artwork host: in flight, answered, errors, timeouts, last response. One slow or
        // dead host used to be invisible here, and it was the reason the grid stayed blank.
        let hostLine = 'hosts              : (none yet)';
        try {
            const hosts = (Img && Img._hosts) || {};
            const keys = Object.keys(hosts);
            if (keys.length) {
                const parts = keys.slice(0, 3).map(function (k) {
                    const h = hosts[k];
                    return k.replace(/^https?:\/\//, '') + ' ' + h.inflight + 'in/' + h.ok + 'ok/' +
                        h.failed + 'err/' + h.timeouts + 'to' + (h.lastMs ? '/' + h.lastMs + 'ms' : '');
                });
                hostLine = 'hosts              : ' + parts.join('   ');
            }
        } catch (e) {}

        // How much of the first screen has artwork: the number that decides whether the screen
        // looks broken, rather than the total across rows the viewer cannot see.
        let firstScreen = 'first screen       : (no cards)';
        try {
            const cards = document.querySelectorAll('.card');
            let total = 0;
            let painted = 0;
            const vh = window.innerHeight || 1080;
            for (let i = 0; i < cards.length && total < 24; i++) {
                const r = cards[i].getBoundingClientRect();
                if (!(r.bottom > 0 && r.top < vh)) continue;
                total++;
                const im = cards[i].querySelector('img.card-poster');
                if (im && im.naturalWidth > 0) painted++;
            }
            firstScreen = 'first screen       : ' + painted + ' of ' + total + ' visible cards painted';
        } catch (e) {}

        const p = this.probe || {};
        const probeLines = p.url
            ? [
                'probe url          : ' + String(p.url).replace(/^https?:\/\//, '').slice(0, 62),
                '  img default ref  : ' + p.img,
                '  img no-referrer  : ' + p.imgNoRef,
                '  xhr              : ' + p.xhr,
                '  fetch (cors)     : ' + p.fetch
            ]
            : ['probe              : (no poster url yet)'];

        const lines = [
            'ARTWORK DIAGNOSTICS  ' + new Date().toLocaleTimeString() + '  v' + ((window.IPTV_BUILD && window.IPTV_BUILD.version) || '?'),
            'page origin        : ' + origin,
            'secure context     : ' + (window.isSecureContext === true ? 'yes' : 'no') + '   fetch: ' + fetchOk + '   indexedDB: ' + idb,
            'panel server       : ' + server.replace(/^https?:\/\//, '').slice(0, 58),
            'catalog items      : ' + cat.total + '  absolute ' + cat.abs + '  relative ' + cat.rel + '  empty ' + cat.empty,
            'artwork hosts      : ' + (cat.hosts || '(none)'),
            'first raw url      : ' + String(cat.sample || '(none)').replace(/^https?:\/\//, '').slice(0, 58),
            'cards mounted      : ' + this._cardsNow() + '   attached ' + (s.attached || 0) + '   requests ' + (s.requests || 0),
            'loaded             : ' + (s.loaded || 0) + '   failed ' + (s.failed || 0) + '   from disk ' + (s.fromDisk || 0),
            'in flight          : ' + (s.directInflight || 0) + ' direct / ' + (s.inflight || 0) + ' ladder   queued ' + (s.directQueued || 0),
            'cors memory        : ' + (cors || '(untested)'),
            hostLine,
            firstScreen,
            'user agent         : ' + ua,
            '--- first cards (phase | painted | url) ---',
            cards,
            '--- probe ---'
        ].concat(probeLines);

        this.el.textContent = lines.join('\n');
    }
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { window.IPTV.Diag.init(); });
} else {
    window.IPTV.Diag.init();
}
