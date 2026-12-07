/* ============================================================
   IPTV Player - Artwork loading

   Poster, logo and episode-thumbnail URLs come straight from the
   provider and are not always usable as they arrive: relative
   paths, protocol-relative paths, padding whitespace, a plain
   http host while the packaged app runs from a secure origin.

   Rules that keep a weak panel usable:

   * Few requests at a time. A provider that dies under a burst of
     image requests showed an empty grid: every poster failed and
     the whole screen stayed blank. Only a handful of posters are
     in flight; the rest wait their turn.
   * Visible first. When a slot frees up, the next poster to load
     is one the viewer can actually see, not one queued earlier
     from a row that has already scrolled away.
   * Remember what worked. The winning URL for a poster, and the
     scheme that worked for a panel host, are remembered, so the
     second grid does not repeat the same failed attempts.
   * Fail fast, retry once. Each candidate gets a deadline and a
     single retry; a card that runs out falls back to a tile with
     the item's name instead of staying blank.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Images = {
    MAX_CANDIDATES: 4,
    RETRY_DELAY_MS: 1200,
    // How many times the whole ladder may be walked before a card gives up and keeps its tile.
    // One retry was not enough: a panel that refuses the first burst (a connection limit, a
    // moment of load) then answers normally, and those cards stayed blank for good.
    MAX_PASSES: 3,
    // The first attempt at a poster gets a long deadline: a slow host that is actually sending
    // must be allowed to finish. Only a retry after a failure gets a short one.
    DEADLINE_MS_DESKTOP: 20000,
    DEADLINE_MS_TV: 25000,
    RETRY_DEADLINE_MS: 6000,
    // How long a card may wait for the poster cache before the network is used anyway. An old
    // TV's IndexedDB can be slow, or never call back at all, and the first paint must not wait.
    CACHE_WAIT_MS: 300,
    // If nothing has painted a card this long after it was attached, one direct request is
    // forced. A poster must never be left silently blank by a dropped job.
    WATCHDOG_MS: 2500,
    // How many posters may be requested at once. Eight is above what a browser opens per host
    // (six), so the queue never becomes the bottleneck; the panel's own limit still rules.
    MAX_INFLIGHT_DESKTOP: 8,
    MAX_INFLIGHT_TV: 6,
    // The cap may fall when a panel refuses requests, but never below this: a low cap turns the
    // grid into one poster at a time, which is slower than the burst it was protecting against.
    MIN_INFLIGHT: 4,
    // Remembered results: the URL that worked for a poster, and the scheme that worked for a
    // panel host. Small on purpose - TVs have little memory to spare.
    CACHE_LIMIT: 240,

    _inflight: 0,
    // Effective cap. It drops when the panel starts refusing requests and recovers slowly, so a
    // provider that cannot take the burst ends up with a steady trickle instead of all failures.
    _limit: 0,
    _errors: 0,
    _okRun: 0,
    _jobs: [],
    _resolved: {},
    _resolvedKeys: [],
    _scheme: {},
    _stats: { attached: 0, loaded: 0, failed: 0, requests: 0, panelUrls: 0, constructed: 0, fromDisk: 0, fromNetwork: 0 },
    // Posters painted straight from the panel. They get their own cap: the ladder's cap never
    // applied to this path, which is how one grid asked the panel for forty posters at once.
    // Artwork usually lives on a different host from the panel, and often on several: a poster
    // host that answers slowly must not hold the slots of a host that answers at once. The global
    // cap is only the outer bound; the real limit is per host, below.
    DIRECT_MAX_INFLIGHT_DESKTOP: 18,
    DIRECT_MAX_INFLIGHT_TV: 12,
    // Browsers open six connections per host anyway, so asking for more than six in flight per
    // host only builds a queue inside the browser where this app cannot see or reprioritise it.
    HOST_MAX: 6,
    // A host that has timed out three times without ever answering gets two slots and a short
    // deadline, so the rest of the grid fills from the hosts that do work.
    HOST_MAX_SUSPECT: 2,
    BACKLOG_DEADLINE_MS: 6000,
    SUSPECT_DEADLINE_MS: 5000,
    SUSPECT_MS: 120000,
    _directInflight: 0,
    _directJobs: [],
    // Whether a host lets us read a poster's bytes (CORS): true means one fetch per poster that
    // is both the paint and the cache entry, false means the <img> path and no second download.
    _cors: {},
    // Per artwork host: in flight, answered, failed, timed out, last response time. One hanging
    // host used to consume every slot in a single global pool and leave the whole grid blank.
    _hosts: {},

    _isTv() {
        const P = window.IPTV && window.IPTV.Platform;
        try {
            return Boolean(P && ((typeof P.isWebOS === 'function' && P.isWebOS()) || (typeof P.isTizen === 'function' && P.isTizen())));
        } catch (e) {
            return false;
        }
    },

    /** The first attempt at a poster is patient; a retry after a failure is not. */
    deadlineMs(job) {
        const first = !job || !job.index;
        if (first) return this._isTv() ? this.DEADLINE_MS_TV : this.DEADLINE_MS_DESKTOP;
        return this.RETRY_DEADLINE_MS;
    },

    maxInflight() {
        return this._isTv() ? this.MAX_INFLIGHT_TV : this.MAX_INFLIGHT_DESKTOP;
    },

    /** The cap actually in use: starts at maxInflight() and adapts to the panel's answers. */
    limit() {
        const max = this.maxInflight();
        if (!this._limit || this._limit > max) this._limit = max;
        return this._limit;
    },

    _noteResult(ok) {
        const max = this.maxInflight();
        if (ok) {
            this._errors = 0;
            this._okRun++;
            if (this._okRun >= 4) {
                this._okRun = 0;
                if (this._limit < max) this._limit++;
            }
            return;
        }
        this._okRun = 0;
        this._errors++;
        if (this._errors >= 6) {
            this._errors = 0;
            this._limit = Math.max(Math.min(this.MIN_INFLIGHT, max), this.limit() - 1);
        }
    },

    inflight() {
        return this._inflight;
    },

    queued() {
        return this._jobs.length;
    },

    /** Counters for the diagnostics panel. */
    stats() {
        return {
            attached: this._stats.attached,
            loaded: this._stats.loaded,
            failed: this._stats.failed,
            requests: this._stats.requests,
            panelUrls: this._stats.panelUrls,
            constructed: this._stats.constructed,
            fromDisk: this._stats.fromDisk,
            fromNetwork: this._stats.fromNetwork,
            inflight: this._inflight,
            directInflight: this._directInflight,
            directQueued: this._directJobs.length,
            queued: this._jobs.length
        };
    },

    resetStats() {
        this._stats = { attached: 0, loaded: 0, failed: 0, requests: 0, panelUrls: 0, constructed: 0, fromDisk: 0, fromNetwork: 0 };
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
     *
     * The first entry is the one that gets used almost always: the URL as the provider gave it,
     * or the scheme that already worked for that host. Everything after it exists only for the
     * case where that first attempt fails - the same path on the panel host, and the other
     * scheme. Guessing https up front on a plain-http panel cost a failed request per poster and
     * is what made a slow grid crawl.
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
        const panelHttps = /^https:/i.test(panelOrigin);
        const secure = this._pageIsSecure() || panelHttps;

        if (/^\/\//.test(raw)) {
            raw = (secure ? 'https:' : 'http:') + raw;
        } else if (/^\//.test(raw) && panelOrigin) {
            raw = panelOrigin + raw;
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && panelOrigin) {
            raw = panelOrigin + '/' + raw.replace(/^\.?\/+/, '');
        }
        if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) return out;

        const known = this._scheme[this._origin(raw)];
        if (known === 'https') push(raw.replace(/^http:/i, 'https:'));
        else if (known === 'http') push(raw.replace(/^https:/i, 'http:'));
        else if (panelHttps && /^http:\/\//i.test(raw)) push(raw.replace(/^http:/i, 'https:'));
        push(raw);

        if (panelOrigin && panelOrigin !== this._origin(raw)) {
            const p = this._path(raw);
            if (p) push(panelOrigin + p);
        }
        if (/^http:\/\//i.test(raw) && !panelHttps) push(raw.replace(/^http:/i, 'https:'));
        return out;
    },

    _remember(url, src) {
        if (!url || !src) return;
        if (!this._resolved[url]) {
            this._resolvedKeys.push(url);
            if (this._resolvedKeys.length > this.CACHE_LIMIT) {
                const old = this._resolvedKeys.shift();
                delete this._resolved[old];
            }
        }
        this._resolved[url] = src;
        const origin = this._origin(src);
        if (origin && /^https:/i.test(src)) this._scheme[origin] = 'https';
        else if (origin) this._scheme[origin] = 'http';
    },

    _cachedFor(url) {
        return (url && this._resolved[url]) || '';
    },

    _isVisible(img) {
        try {
            if (!img || typeof img.getBoundingClientRect !== 'function') return false;
            // A card that is not in the document yet has no position worth trusting.
            if (img.isConnected === false) return false;
            const r = img.getBoundingClientRect();
            // A card in a hidden view has a zero-size box: it is not on screen, whatever its
            // coordinates say. Without this, posters for a hidden row win every slot.
            if (!(r.width > 1 && r.height > 1)) return false;
            const h = (window.innerHeight || 720);
            return r.bottom > -240 && r.top < h + 480;
        } catch (e) {
            return false;
        }
    },

    /** Next job: something the viewer can see, else the oldest waiting one. */
    _nextJob() {
        const now = Date.now();
        for (let i = 0; i < this._jobs.length; i++) {
            const job = this._jobs[i];
            if (job.cancelled) { this._jobs.splice(i, 1); i--; continue; }
            // A card that was built and then thrown away by a re-render must not hold up the
            // posters the viewer is looking at. A card is inserted within a frame or two of being
            // built, so anything still out of the document after a moment is dead weight.
            if (job.img && job.img.isConnected === false && (now - job.createdAt) > 1200) {
                job.cancelled = true;
                this._jobs.splice(i, 1);
                i--;
                continue;
            }
            if (this._isVisible(job.img)) {
                this._jobs.splice(i, 1);
                return job;
            }
        }
        const job = this._jobs.shift() || null;
        return job;
    },

    _enqueue(job, front) {
        if (front) this._jobs.unshift(job);
        else this._jobs.push(job);
        this._pump();
    },

    _pump() {
        const cap = this.limit();
        while (this._inflight < cap && this._jobs.length) {
            const job = this._nextJob();
            if (!job) break;
            if (job.cancelled || job.done) continue;
            this._start(job);
        }
    },

    _finish(job) {
        if (job.done) return;
        job.done = true;
        job.cancelled = true;
        const img = job.img;
        try { img.onload = null; } catch (e) {}
        try { img.onerror = null; } catch (e) {}
        this._stats.failed++;
        if (job.onFail) job.onFail();
    },

    _advance(job) {
        if (job.cancelled || job.done) return;
        job.index++;
        if (job.index < job.list.length) {
            this._enqueue(job, true);
            return;
        }
        job.passes = (job.passes || 1) + 1;
        if (job.passes <= this.MAX_PASSES) {
            job.index = 0;
            setTimeout(() => {
                if (job.cancelled || job.done) return;
                this._enqueue(job, true);
            }, this.RETRY_DELAY_MS * (job.passes - 1));
            return;
        }
        this._finish(job);
    },

    _start(job) {
        const img = job.img;
        if (job.cancelled || job.done || !img) return;
        const src = job.list[job.index];
        if (!src) { this._advance(job); return; }

        this._inflight++;
        job.inflight = true;
        let settled = false;
        const release = (ok) => {
            if (settled) return false;
            settled = true;
            job.inflight = false;
            if (job.timer) { clearTimeout(job.timer); job.timer = null; }
            this._inflight = Math.max(0, this._inflight - 1);
            if (ok) this._remember(job.url, src);
            this._noteResult(ok);
            return true;
        };

        job.timer = setTimeout(() => {
            if (!release(false)) return;
            this._advance(job);
        }, this.deadlineMs(job));

        img.onload = () => {
            if (!release(true)) return;
            job.done = true;
            img.__painted = true;
            this._stats.loaded++;
            if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'painted');
            // A card that failed once must not stay hidden when a later attempt succeeds.
            try { img.style.display = ''; } catch (e) {}
            try { if (img.classList && img.classList.add) img.classList.add('is-loaded'); } catch (e) {}
            this._pump();
        };
        img.onerror = () => {
            if (!release(false)) return;
            this._advance(job);
        };
        try { img.src = src; } catch (e) {}
        this._stats.requests++;
        // A poster we already have on disk replaces the network image the moment it is read, so
        // a relaunch paints from disk instead of downloading the same artwork again.
        const PC = window.IPTV && window.IPTV.PosterCache;
        if (PC && /^https?:/i.test(src)) {
            PC.get(src).then((blob) => {
                if (!blob || img.isConnected === false) return;
                try {
                    if (img.__diskUrl) URL.revokeObjectURL(img.__diskUrl);
                    img.__diskUrl = URL.createObjectURL(blob);
                    this._stats.fromDisk++;
                    img.src = img.__diskUrl;
                } catch (e) {}
            }).catch(() => {});
        }
        const diag = window.IPTV && window.IPTV.Diag;
        if (diag && diag.setUrl) diag.setUrl(img, src);
    },

    /** Stores the bytes of a poster that just loaded, honouring the provider's cache headers. */
    _keepOnDisk(src, img) {
        const PC = window.IPTV && window.IPTV.PosterCache;
        if (!PC || !/^https?:/i.test(src) || img.__stored || img.__diskUrl) return;
        img.__stored = true;
        if (typeof fetch !== 'function') return;
        fetch(src, { cache: 'default', credentials: 'omit' }).then((res) => {
            if (!res || !res.ok) return null;
            const maxAge = PC.ttlFromHeaders(res.headers);
            if (maxAge === 0) return null;
            return res.blob().then((blob) => PC.put(src, blob, maxAge));
        }).catch(() => {});
    },

    /**
     * The v1.0.0 path, restored: the URL the panel gave, handed straight to the browser.
     * No queue, no deadline, no second guess about the scheme - the browser's own connection
     * pool decides how many run at once, exactly as it did before 1.1.0. The ladder in
     * attach() only takes over for a poster whose first load actually fails.
     */
    /** Per-host bookkeeping, keyed by origin. */
    _hostState(src) {
        const key = this._origin(src) || 'other';
        if (!this._hosts[key]) {
            this._hosts[key] = { inflight: 0, ok: 0, failed: 0, timeouts: 0, lastMs: 0, suspectUntil: 0, started: 0 };
        }
        return this._hosts[key];
    },

    _hostFree(src) {
        const h = this._hostState(src);
        const max = h.suspectUntil > Date.now() ? this.HOST_MAX_SUSPECT : this.HOST_MAX;
        return h.inflight < max;
    },

    _hostSuspect(src) {
        const h = this._hostState(src);
        return h.suspectUntil > Date.now();
    },

    /** 0 = on the first screen, 1 = just below it, 2 = further down, 3 = not worth a slot yet. */
    _priorityOf(job) {
        if (!job || !job.img) return 3;
        if (this._hostSuspect(job.src)) return 3;
        try {
            const r = job.img.getBoundingClientRect();
            if (!(r.width > 1 && r.height > 1)) return 2;
            const h = window.innerHeight || 720;
            if (r.bottom > 0 && r.top < h) return 0;
            if (r.top < h * 2.2) return 1;
            if (r.bottom > -400 && r.top < h + 700) return 2;
            return 3;
        } catch (e) {
            return 2;
        }
    },

    /** With a backlog behind it, no single poster may hold its slot for the patient deadline. */
    _deadlineFor(job) {
        if (this._hostSuspect(job.src)) return this.SUSPECT_DEADLINE_MS;
        if (this._directJobs.length > this.limit()) return this.BACKLOG_DEADLINE_MS;
        return this.deadlineMs({ index: 0 });
    },

    directLimit() {
        return this._isTv() ? this.DIRECT_MAX_INFLIGHT_TV : this.DIRECT_MAX_INFLIGHT_DESKTOP;
    },

    direct(img, url, conn, onFail) {
        if (!img) {
            if (onFail) onFail();
            return;
        }
        const list = this.candidates(url, conn);
        if (!list.length) {
            if (onFail) onFail();
            return;
        }
        const src = this._cachedFor(url) || list[0];
        this._stats.attached++;
        // Where the poster address came from: the panel's own string, or something we built.
        const raw = String(url == null ? '' : url).trim();
        if (src === raw) this._stats.panelUrls++; else this._stats.constructed++;
        try { img.referrerPolicy = 'no-referrer'; } catch (e) {}

        const job = {
            img: img, url: url, src: src, conn: conn,
            onFail: onFail, createdAt: Date.now(), cancelled: false
        };
        img._directJob = job;

        const diag = window.IPTV && window.IPTV.Diag;
        if (diag && diag.setUrl) diag.setUrl(img, src);

        // Cache first, but never at the cost of the first paint. The old order asked the panel
        // first and swapped to the stored blob afterwards, so every launch re-downloaded every
        // poster and the cache saved nothing; the fix then made the paint wait on the cache,
        // which on a TV with a slow or dead IndexedDB means a poster that is never requested.
        // Now a hit still saves the download, and a miss or a slow cache falls through to the
        // network within CACHE_WAIT_MS.
        const PC = window.IPTV && window.IPTV.PosterCache;
        if (PC && /^https?:/i.test(src)) {
            let settled = false;
            const goNetwork = () => {
                if (settled || job.cancelled) return;
                settled = true;
                if (job.cacheTimer) { clearTimeout(job.cacheTimer); job.cacheTimer = null; }
                this._enqueueDirect(job);
            };
            job.cacheTimer = setTimeout(goNetwork, this.CACHE_WAIT_MS);
            PC.get(src).then((blob) => {
                if (settled || job.cancelled) return;
                if (!blob) { goNetwork(); return; }
                settled = true;
                if (job.cacheTimer) { clearTimeout(job.cacheTimer); job.cacheTimer = null; }
                this._paintFromDisk(job, blob);
            }).catch(goNetwork);
        } else {
            this._enqueueDirect(job);
        }

        // Last resort: a card must never stay blank. If nothing has painted it shortly after it
        // was attached, one direct request is forced, whatever the queue or the cache did.
        if (job.watchdog) clearTimeout(job.watchdog);
        job.watchdog = setTimeout(() => {
            job.watchdog = null;
            if (job.cancelled || !job.img) return;
            if (job.img.__painted) return;
            if (job.img.complete && job.img.naturalWidth > 0) return;
            this._enqueueDirect(job);
        }, this.WATCHDOG_MS);
    },

    /** A stored poster: painted from its bytes, never from the panel. */
    _paintFromDisk(job, blob) {
        const img = job.img;
        let url = null;
        try {
            if (img.__diskUrl) URL.revokeObjectURL(img.__diskUrl);
            url = URL.createObjectURL(blob);
            img.__diskUrl = url;
        } catch (e) {
            this._enqueueDirect(job);
            return;
        }
        img.onload = () => {
            img.onload = null;
            img.onerror = null;
            img.__painted = true;
            this._stats.loaded++;
            try { img.style.display = ''; } catch (e) {}
            try { if (img.classList && img.classList.add) img.classList.add('is-loaded'); } catch (e) {}
        };
        img.onerror = () => {
            img.onload = null;
            img.onerror = null;
            try { if (img.__diskUrl) URL.revokeObjectURL(img.__diskUrl); } catch (e) {}
            img.__diskUrl = null;
            this._enqueueDirect(job);
        };
        this._stats.fromDisk++;
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'from disk');
        this._remember(job.url, job.src);
        try { img.src = url; } catch (e) { this._enqueueDirect(job); }
    },

    _enqueueDirect(job) {
        if (!job || job.cancelled || !job.img) return;
        if (job.queued || job.active) return;
        job.queued = true;
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(job.img, 'queued');
        this._directJobs.push(job);
        this._pumpDirect();
    },

    /**
     * Starts posters up to the cap: the first screen first, then what is just below it, and
     * only from hosts that have room. A host at its own cap is skipped, not queued behind.
     */
    _pumpDirect() {
        const cap = this.directLimit();
        while (this._directInflight < cap && this._directJobs.length) {
            let pick = -1;
            let best = 99;
            for (let i = 0; i < this._directJobs.length; i++) {
                const j = this._directJobs[i];
                if (!j || j.cancelled || !j.img || j.img.isConnected === false) {
                    this._directJobs.splice(i, 1);
                    i--;
                    continue;
                }
                if (!this._hostFree(j.src)) continue;
                const p = this._priorityOf(j);
                if (p < best) { best = p; pick = i; if (p === 0) break; }
            }
            if (pick === -1) break;
            const job = this._directJobs.splice(pick, 1)[0];
            if (!job || job.cancelled || !job.img || job.img.isConnected === false) continue;
            this._startDirect(job);
        }
    },

    _startDirect(job) {
        const img = job.img;
        job.queued = false;
        job.active = true;
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'requesting');
        this._directInflight++;
        const hs = this._hostState(job.src);
        hs.inflight++;
        hs.started++;
        job.startedAt = Date.now();
        let settled = false;
        const release = (ok) => {
            if (settled) return false;
            settled = true;
            job.active = false;
            if (job.watchdog) { clearTimeout(job.watchdog); job.watchdog = null; }
            if (job.timer) { clearTimeout(job.timer); job.timer = null; }
            this._directInflight = Math.max(0, this._directInflight - 1);
            hs.inflight = Math.max(0, hs.inflight - 1);
            if (ok) {
                hs.ok++;
                hs.timeouts = 0;
                hs.lastMs = Date.now() - job.startedAt;
                this._remember(job.url, job.src);
            }
            this._noteResult(ok);
            this._pumpDirect();
            return true;
        };

        // A poster that never answers must not hold a slot for ever: it drops to the ladder,
        // which retries and finally leaves the card with its named tile.
        job.timer = setTimeout(() => {
            if (!release(false)) return;
            hs.timeouts++;
            // Three timeouts and not one answer: this host is not coming back soon. Two slots
            // and a short deadline from now on, so the rest of the grid is not starved.
            if (hs.timeouts >= 3 && hs.ok === 0) hs.suspectUntil = Date.now() + this.SUSPECT_MS;
            if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'timeout', 'no answer');
            this.attach(img, job.url, job.conn, job.onFail);
        }, this._deadlineFor(job));

        img.onload = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(true)) return;
            img.__painted = true;
            this._stats.loaded++;
            try { img.style.display = ''; } catch (e) {}
            try { if (img.classList && img.classList.add) img.classList.add('is-loaded'); } catch (e) {}
        };
        img.onerror = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(false)) return;
            this._stats.failed++;
            hs.failed++;
            if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'error', 'img request failed');
            this.attach(img, job.url, job.conn, job.onFail);
        };

        const host = this._origin(job.src);
        // One download per poster. Where the host allows a cross-origin read, the single fetch
        // is both the paint and the cache entry; where it does not, the <img> path is used and
        // no second request is spent on a cache entry that could never be written.
        if (this._cors[host] === false || typeof fetch !== 'function') {
            this._stats.requests++;
            try { img.src = job.src; } catch (e) {}
            return;
        }
        this._stats.requests++;
        fetch(job.src, { cache: 'default', credentials: 'omit' }).then((res) => {
            if (!res || !res.ok) throw new Error('http ' + (res && res.status));
            const PC = window.IPTV && window.IPTV.PosterCache;
            const ttl = PC ? PC.ttlFromHeaders(res.headers) : null;
            return res.blob().then((blob) => {
                this._cors[host] = true;
                if (PC && ttl !== 0) PC.put(job.src, blob, ttl);
                return blob;
            });
        }).then((blob) => {
            if (job.cancelled || img.isConnected === false) return;
            let url = null;
            try { url = URL.createObjectURL(blob); } catch (e) { url = null; }
            if (!url) { img.src = job.src; return; }
            img.__diskUrl = url;
            this._stats.fromNetwork++;
            img.src = url;
        }).catch(() => {
            if (job.cancelled) return;
            // Not readable cross-origin (or the fetch failed): use the <img> path from now on.
            this._cors[host] = false;
            if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'fetch blocked', 'no cors read');
            this._stats.requests++;
            try { img.src = job.src; } catch (e) {}
        });
    },

    _keepOnDisk(src, img) {
        const PC = window.IPTV && window.IPTV.PosterCache;
        if (!PC || !/^https?:/i.test(src) || img.__stored || img.__diskUrl) return;
        img.__stored = true;
        if (typeof fetch !== 'function') return;
        fetch(src, { cache: 'default', credentials: 'omit' }).then((res) => {
            if (!res || !res.ok) return null;
            const maxAge = PC.ttlFromHeaders(res.headers);
            if (maxAge === 0) return null;
            return res.blob().then((blob) => PC.put(src, blob, maxAge));
        }).catch(() => {});
    },

    /**
     * Sets the best candidate on an <img>, walks the ladder, then calls onFail exactly once.
     * Queued behind the in-flight cap; the remembered URL for this poster is tried first.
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
        this._stats.attached++;
        if (window.IPTV && window.IPTV.Diag) {
            window.IPTV.Diag.setUrl(img, list[0]);
            window.IPTV.Diag.note(img, 'ladder');
        }
        const cached = this._cachedFor(url);
        if (cached && list.indexOf(cached) === -1) list.unshift(cached);
        try { img.referrerPolicy = 'no-referrer'; } catch (e) {}
        const job = {
            img: img, url: String(url || ''), list: list, index: 0,
            passes: 1, cancelled: false, done: false, timer: null, onFail: onFail,
            createdAt: Date.now()
        };
        try { img.__imgJob = job; } catch (e) {}
        this._enqueue(job, false);
    },

    /** Stops work for an image that left the screen, so it does not hold a slot. */
    cancel(img) {
        let job = null;
        try { job = img && img.__imgJob; } catch (e) {}
        if (!job || job.done) return false;
        job.cancelled = true;
        if (job.timer) { clearTimeout(job.timer); job.timer = null; }
        const at = this._jobs.indexOf(job);
        if (at !== -1) this._jobs.splice(at, 1);
        try { img.onload = null; } catch (e) {}
        try { img.onerror = null; } catch (e) {}
        // Free the slot at once if it was the request in flight, so the next visible poster starts.
        if (job.inflight) {
            job.inflight = false;
            this._inflight = Math.max(0, this._inflight - 1);
        }
        this._pump();
        return true;
    },

    /**
     * The plain request: one <img src>, nothing else. No cache, no fetch, no queue, no referrer
     * policy, and no modern API. This is the path that works on every webOS and Tizen build, so
     * it is the one a card falls back to when the clever path has had its chance and the card is
     * still a named tile. With `bust`, the URL carries a cache-buster, which also clears a bad
     * entry the TV remembered for that poster.
     */
    plain(img, url, bust) {
        if (!img || !url) return false;
        let src = String(url).trim();
        if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) {
            const base = this._panelBase(null);
            if (!base) return false;
            src = /^\//.test(src) ? this._origin(base) + src : base + '/' + src.replace(/^\.?\/+/, '');
        }
        try { img.referrerPolicy = 'default'; } catch (e) {}
        if (bust) src += (src.indexOf('?') === -1 ? '?' : '&') + 'cb=' + Date.now();
        try {
            img.onerror = null;
            img.onload = function () {
                try {
                    img.style.display = '';
                    if (img.classList && img.classList.add) img.classList.add('is-loaded');
                } catch (e) {}
            };
        } catch (e) {}
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, bust ? 'plain+bust' : 'plain');
        try { img.src = src; } catch (e) { return false; }
        return true;
    },

    /** For CSS backgrounds (the hero banner): the best single candidate. */
    backgroundUrl(url, conn) {
        const list = this.candidates(url, conn);
        return list.length ? list[0] : '';
    }
};
