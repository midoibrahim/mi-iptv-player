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

    /** Sets the best candidate on an <img>, walks the ladder, then calls onFail exactly once. */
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
        if (diag) diag.bind(img);
        let index = 0;
        let retried = false;
        try { img.referrerPolicy = 'no-referrer'; } catch (e) {}
        const advance = () => {
            if (index < list.length) {
                img.src = list[index];
                if (diag) diag.setUrl(img, list[index]);
                index++;
                return;
            }
            if (!retried) {
                retried = true;
                index = 0;
                setTimeout(() => {
                    if (img.isConnected === false) return;
                    advance();
                }, this.RETRY_DELAY_MS);
                return;
            }
            img.onerror = null;
            if (onFail) onFail();
        };
        img.onerror = advance;
        advance();
    },

    /** For CSS backgrounds (the hero banner): the best single candidate. */
    backgroundUrl(url, conn) {
        const list = this.candidates(url, conn);
        return list.length ? list[0] : '';
    }
};
