/* ============================================================
   IPTV Player — persistent poster cache
   Keeps poster bytes in IndexedDB, keyed by the URL the panel gave, so a
   poster is downloaded once and then painted from disk on every later launch.
   The provider's own Cache-Control decides how long an entry is kept; a
   no-store/no-cache answer is not persisted at all.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.PosterCache = {
    DB: 'iptv-posters',
    STORE: 'posters',
    VERSION: 1,
    DEFAULT_TTL: 7 * 24 * 3600 * 1000,
    LIMIT: 800,
    _db: null,
    _ready: null,
    _puts: 0,

    _open() {
        if (this._ready) return this._ready;
        const self = this;
        this._ready = new Promise((resolve) => {
            try {
                const idb = window.indexedDB || window.webkitIndexedDB;
                if (!idb) return resolve(null);
                const req = idb.open(self.DB, self.VERSION);
                req.onupgradeneeded = function () {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(self.STORE)) db.createObjectStore(self.STORE);
                };
                req.onsuccess = function () { self._db = req.result; resolve(self._db); };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
        return this._ready;
    },

    _store(mode) {
        return this._db.transaction(this.STORE, mode).objectStore(this.STORE);
    },

    /** A still-fresh copy of this poster, or null. */
    async get(url) {
        const db = await this._open();
        if (!db || !url) return null;
        const self = this;
        return new Promise((resolve) => {
            try {
                const req = self._store('readonly').get(url);
                req.onsuccess = function () {
                    const rec = req.result;
                    if (!rec || !rec.blob) return resolve(null);
                    if (rec.blob.type && !/^image\//i.test(rec.blob.type)) return resolve(null);
                    const ttl = (typeof rec.maxAge === 'number') ? rec.maxAge : self.DEFAULT_TTL;
                    if (!(ttl > 0) || (Date.now() - rec.at) > ttl) return resolve(null);
                    resolve(rec.blob);
                };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    },

    /** Stores the bytes. maxAge is milliseconds, or null for the default. */
    async put(url, blob, maxAge) {
        const db = await this._open();
        if (!db || !url || !blob || !(blob.size > 0)) return false;
        if (blob.type && !/^image\//i.test(blob.type)) return false;
        try {
            this._store('readwrite').put({ blob: blob, at: Date.now(), maxAge: maxAge }, url);
            this._puts++;
            if (this._puts % 100 === 0) this._trim();
            return true;
        } catch (e) { return false; }
    },

    /** Keeps the store bounded: oldest entries go first. */
    _trim() {
        try {
            const store = this._store('readwrite');
            const countReq = store.count();
            countReq.onsuccess = function () {
                let over = countReq.result - window.IPTV.PosterCache.LIMIT;
                if (over <= 0) return;
                const cur = store.openCursor();
                cur.onsuccess = function () {
                    const c = cur.result;
                    if (!c || over <= 0) return;
                    c.delete();
                    over--;
                    c.continue();
                };
            };
        } catch (e) {}
    },

    /** Cache-Control -> milliseconds, or 0 when the answer must not be stored. */
    ttlFromHeaders(headers) {
        let cc = '';
        try { cc = (headers && headers.get && headers.get('cache-control')) || ''; } catch (e) { cc = ''; }
        if (/no-store|no-cache/i.test(cc)) return 0;
        const m = /max-age\s*=\s*(\d+)/i.exec(cc);
        if (m) return Math.max(0, parseInt(m[1], 10)) * 1000;
        return null;
    }
};
