/* ============================================================
   IPTV Player — artwork diagnostics overlay
   Ctrl+Shift+D on desktop, or press 0 three times quickly on a TV remote.
   Everything on screen is meant to be readable in a screenshot.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Diag = {
    shown: false,
    el: null,
    t0: 0,
    firstScreenMs: null,
    _cards: 0,
    _timer: null,
    _failures: [],
    _cache: null,

    init() {
        const self = this;
        if (this._timer) return;
        this.t0 = Date.now();
        document.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
                e.preventDefault();
                self.toggle();
            }
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'X' || e.key === 'x')) {
                e.preventDefault();
                self.clearCache();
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
        this._timer = setInterval(function () { self.sample(); }, 250);
    },

    toggle() {
        this.shown = !this.shown;
        if (!this.el) this._build();
        if (this.el) this.el.style.display = this.shown ? 'block' : 'none';
        if (this.shown) { this._refreshCache().then(() => this.render()); this.render(); }
    },

    _build() {
        if (this.el) return;
        const el = document.createElement('div');
        el.id = 'iptv-diagnostics';
        el.style.cssText = 'position:fixed;left:18px;top:18px;z-index:2147483000;display:none;' +
            'background:rgba(0,0,0,.9);color:#fff;border:2px solid #4ade80;border-radius:10px;' +
            'padding:14px 18px;font:600 21px/1.45 monospace;white-space:pre;max-width:1180px;' +
            'text-shadow:none;direction:ltr;text-align:left';
        document.body.appendChild(el);
        this.el = el;
    },

    /** Remembers the last few posters that failed, so the overlay can name them. */
    noteFailure(src) {
        try {
            const name = String(src || '').replace(/^poster:.*u=/, '');
            this._failures.push(name.slice(0, 110));
            if (this._failures.length > 3) this._failures.shift();
        } catch (e) {}
    },

    async clearCache() {
        const desk = window.electronDesktop && window.electronDesktop.posterCache;
        if (desk && typeof desk.clear === 'function') {
            this._cache = await desk.clear();
            this.shown = true;
            if (!this.el) this._build();
            if (this.el) this.el.style.display = 'block';
            this.render();
        }
    },

    async _refreshCache() {
        const desk = window.electronDesktop && window.electronDesktop.posterCache;
        if (!desk || typeof desk.stats !== 'function') return;
        try { this._cache = await desk.stats(); } catch (e) {}
    },

    _playback() {
        try {
            const v = document.querySelector('video');
            if (!v) return 'no video element';
            let host = '';
            try { host = new URL(v.currentSrc || v.src || '').host; } catch (e) { host = ''; }
            const err = v.error ? ('error ' + v.error.code) : 'no error';
            return 'ready ' + v.readyState + ', ' + err + (host ? ', ' + host : '');
        } catch (e) { return 'unknown'; }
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

    _firstPosters(limit) {
        const out = [];
        try {
            const entries = performance.getEntriesByType('resource') || [];
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                if (!/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(e.name)) continue;
                // The app's own icons are not posters: skip anything served from the app itself.
                try {
                    const proto = location.protocol;
                    if ((proto === 'http:' || proto === 'https:') && e.name.indexOf(location.origin) === 0) continue;
                } catch (err) {}
                const bytes = (typeof e.encodedBodySize === 'number' && e.encodedBodySize > 0)
                    ? e.encodedBodySize : (e.transferSize || 0);
                out.push({ name: e.name, bytes: bytes });
                if (out.length >= limit) break;
            }
        } catch (e) {}
        return out;
    },

    render() {
        if (!this.el) return;
        const Img = window.IPTV.Images;
        const s = (Img && typeof Img.stats === 'function') ? Img.stats() : {};
        const items = this._cardsNow();
        const first = this._firstPosters(3);
        const sizes = first.length
            ? first.map(function (f, i) {
                const name = String(f.name).split('/').pop().split('?')[0];
                return (i + 1) + ') ' + (f.bytes ? Math.round(f.bytes / 1024) + ' KB' : 'unknown') + '  ' + name.slice(0, 28);
            }).join('\n')
            : '(none yet)';
        const lines = [
            'ARTWORK DIAGNOSTICS   ' + new Date().toLocaleTimeString(),
            'items on screen    : ' + items,
            'urls from panel    : ' + (s.panelUrls || 0),
            'urls built/guessed : ' + (s.constructed || 0),
            'posters started    : ' + (s.requests || 0),
            'failed loads       : ' + (s.failed || 0),
            'painted from disk  : ' + (s.fromDisk || 0),
            'first screen full* : ' + (this.firstScreenMs === null ? 'not yet' : this.firstScreenMs + ' ms'),
            'first 3 posters    :',
            sizes,
            'disk cache         : ' + (this._cache ? (this._cache.count + ' posters, ' + Math.round((this._cache.bytes || 0) / 1048576) + ' MB') : (window.electronDesktop ? 'reading...' : 'browser HTTP cache only')),
            'last failed poster : ' + (this._failures.length ? this._failures[this._failures.length - 1] : 'none'),
            'playback           : ' + this._playback()
        ];
        this.el.textContent = lines.join('\n');
    }
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { window.IPTV.Diag.init(); });
} else {
    window.IPTV.Diag.init();
}
