/* ============================================================
   IPTV Player - Artwork URL resolution
   Poster, logo and episode-thumbnail URLs come straight from the
   provider and are not always usable as they arrive: relative
   paths, protocol-relative paths, padding whitespace, a plain
   http host while the panel and the packaged app are secure.
   Every image therefore gets a short ladder of candidate URLs
   instead of one src, and a card that runs out of candidates
   falls back to a tile with the item's name instead of staying
   blank.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Images = {
    MAX_CANDIDATES: 4,
    RETRY_DELAY_MS: 1200,
    // A poster request has no browser-level deadline: a host that accepts the connection and
    // then never answers used to hold the image, and its slot, forever. The card stayed blank,
    // the ladder never advanced and no fallback tile ever appeared. Time each candidate out and
    // move on. TVs get longer: their JS engine and network stack are slower than a desktop's.
    DEADLINE_MS_DESKTOP: 8000,
    DEADLINE_MS_TV: 10000,
    // Posters are decoration: they must never crowd out the catalog or a playing stream. Cap how
    // many are in flight at once and queue the rest.
    MAX_INFLIGHT_DESKTOP: 12,
    MAX_INFLIGHT_TV: 6,

    _inflight: 0,
    _waiters: [],

    _isTv() {
        const P = window.IPTV && window.IPTV.Platform;
        try {
            return Boolean(P && ((typeof P.isWebOS === 'function' && P.isWebOS()) || (typeof P.isTizen === 'function' && P.isTizen())));
        } catch (e) {
            return false;
        }
    },

    deadlineMs() {
        return this._isTv() ? this.DEADLINE_MS_TV : this.DEADLINE_MS_DESKTOP;
    },

    maxInflight() {
        return this._isTv() ? this.MAX_INFLIGHT_TV : this.MAX_INFLIGHT_DESKTOP;
    },

    /** Runs fn when a poster slot is free. */
    _slot(fn) {
        if (this._inflight < this.maxInflight()) {
            this._inflight++;
            fn();
            return;
        }
        this._waiters.push(fn);
    },

    _free() {
        this._inflight = Math.max(0, this._inflight - 1);
        const next = this._waiters.shift();
        if (next) {
            this._inflight++;
            next();
        }
    },

    inflight() {
        return this._inflight;
    },

    _pageIsSecure() {
        try {
            const proto = (window.location && window.location.protocol) || '';
            return proto === 'https:' || proto === 'file:' || proto === 'app:' || proto === 'ms-appx:';
        } catch (e) {
            return true;
        }
    },

    _connection(conn) {
        if (conn) return conn;
        const store = window.IPTV && window.IPTV.CatalogStore;
        if (store && typeof store.getConnection === 'function') {
            return store.getConnection();
        }
        return null;
    },

    _panelBase(conn) {
        const c = this._connection(conn);
        const raw = (c && (c.server || c.url)) || '';
        return String(raw).trim().replace(/\/+$/, '');
    },

    _origin(url) {
        const m = /^(https?:)\/\/([^/?#]+)/i.exec(String(url || ''));
        return m ? m[1].toLowerCase() + '//' + m[2] : '';
    },

    _path(url) {
        const m = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(String(url || ''));
        return m ? (m[1] || '/') : '';
    },

    /**
     * Ordered list of URLs to try for one artwork reference, best first.
     * 1. the same URL with https when the app itself runs from a secure origin,
     * 2. the URL exactly as the provider gave it,
     * 3. the same path on the panel host, for panels that hand out a CDN host the TV cannot reach.
     */
    candidates(url, conn) {
        const out = [];
        const push = (u) => {
            if (u && out.indexOf(u) === -1 && out.length < this.MAX_CANDIDATES) out.push(u);
        };

        let raw = String(url == null ? '' : url).trim().replace(/^['"]+|['"]+$/g, '');
        if (!raw || raw === 'null' || raw === 'undefined') return out;

        const base = this._panelBase(conn);
        const panelOrigin = this._origin(base);
        const secure = this._pageIsSecure() || /^https:/i.test(panelOrigin);

        if (/^\/\//.test(raw)) {
            raw = (secure ? 'https:' : 'http:') + raw;
        } else if (/^\//.test(raw) && panelOrigin) {
            raw = panelOrigin + raw;
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && panelOrigin) {
            raw = panelOrigin + '/' + raw.replace(/^\.?\/+/, '');
        }
        if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) return out;

        if (secure && /^http:\/\//i.test(raw)) push(raw.replace(/^http:/i, 'https:'));
        push(raw);

        if (panelOrigin && panelOrigin !== this._origin(raw)) {
            const p = this._path(raw);
            if (p) push(panelOrigin + p);
        }
        return out;
    },

    /**
     * Sets the best candidate on an <img>, walks the ladder, then calls onFail exactly once.
     * Each candidate gets a deadline, and only a capped number of posters load at a time.
     */
    attach(img, url, conn, onFail) {
        if (!img) {
            if (onFail) onFail();
            return;
        }
        const list = this.candidates(url, conn);
        if (!list.length) {
            if (onFail) onFail();
            return;
        }
        const diag = window.IPTV && window.IPTV.Diag;
        const deadline = this.deadlineMs();
        let index = 0;
        let retried = false;
        let done = false;
        try { img.referrerPolicy = 'no-referrer'; } catch (e) {}

        const finish = () => {
            if (done) return;
            done = true;
            try { img.onerror = null; } catch (e) {}
            try { img.onload = null; } catch (e) {}
            if (onFail) onFail();
        };

        const step = () => {
            if (done) return;
            if (index >= list.length) {
                if (!retried) {
                    retried = true;
                    index = 0;
                    setTimeout(() => {
                        if (done) return;
                        if (img.isConnected === false) return;
                        step();
                    }, this.RETRY_DELAY_MS);
                    return;
                }
                finish();
                return;
            }
            const src = list[index++];
            this._slot(() => {
                if (done) {
                    this._free();
                    return;
                }
                let settled = false;
                let timer = null;
                const release = () => {
                    if (settled) return false;
                    settled = true;
                    if (timer) clearTimeout(timer);
                    this._free();
                    return true;
                };
                timer = setTimeout(() => {
                    if (!release()) return;
                    step();
                }, deadline);
                img.onload = () => { release(); };
                img.onerror = () => { if (!release()) return; step(); };
                img.src = src;
                if (diag && diag.setUrl) diag.setUrl(img, src);
            });
        };

        step();
    },

    /** For CSS backgrounds (the hero banner): the best single candidate. */
    backgroundUrl(url, conn) {
        const list = this.candidates(url, conn);
        return list.length ? list[0] : '';
    }
};
