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
    MAX_CANDIDATES: 5,
    RETRY_DELAY_MS: 1200,
    // How many times the whole ladder may be walked before a card gives up and keeps its tile.
    MAX_PASSES: 2,
    // The first attempt at a poster gets a long deadline: a slow host that is actually sending
    // must be allowed to finish. Only a retry after a failure gets a short one.
    DEADLINE_MS_DESKTOP: 20000,
    DEADLINE_MS_TV: 25000,
    RETRY_DEADLINE_MS: 6000,
    FALLBACK_DEADLINE_MS: 4500,
    DEAD_HOST_FAILS: 6,
    DEAD_HOST_MS: 120000,
    PANEL_FALLBACK_PROBE_LIMIT: 2,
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
    // Whether a host lets us read a poster's bytes (CORS): kept for diagnostics compatibility.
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
        if (job && job.isFallback) return this.FALLBACK_DEADLINE_MS;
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

    _hostKey(url) {
        const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ''));
        return m ? m[1].toLowerCase() : '';
    },

    _isBareIp(hostKey) {
        const host = String(hostKey || '').replace(/:\d+$/, '');
        return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
    },

    _path(url) {
        const m = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(String(url || ''));
        return m ? (m[1] || '/') : '';
    },

    _proxyBase() {
        try {
            const P = window.IPTV && window.IPTV.Platform;
            if (P && typeof P.isDesktop === 'function' && P.isDesktop()) {
                return '';
            }
            const TS = window.IPTV && window.IPTV.TvServer;
            if (TS && typeof TS.isRunning === 'function' && TS.isRunning()) {
                return 'http://127.0.0.1:8089/api/proxy?url=';
            }
            const loc = window.location || {};
            if (loc.protocol === 'http:' && loc.host && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(loc.host)) {
                return loc.origin + '/api/proxy?url=';
            }
        } catch (e) {}
        return '';
    },

    _clearReferrerPolicy(img) {
        try { img.referrerPolicy = ''; } catch (e) {}
        try { if (typeof img.removeAttribute === 'function') img.removeAttribute('referrerpolicy'); } catch (e) {}
    },

    _markPainted(img) {
        if (!img) return;
        img.__painted = true;
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'painted');
        try { img.style.display = ''; } catch (e) {}
        try { if (img.classList && img.classList.add) img.classList.add('is-loaded'); } catch (e) {}
    },

    /**
     * Ordered list of URLs to try for one artwork reference, best first.
     *
     * The first entry is the one that gets used almost always: the URL as the provider gave it,
     * or the scheme that already worked for that host. Everything after it exists only for the
     * case where that first attempt fails - the same path on the panel host, the other scheme,
     * and the local proxy when available.
     */
    candidates(url, conn) {
        const out = [];
        const push = (u) => {
            if (u && out.indexOf(u) === -1 && out.length < this.MAX_CANDIDATES) out.push(u);
        };

        let raw = String(url == null ? '' : url).trim().replace(/^['"]+|['"]+$/g, '');
        if (!raw || raw === 'null' || raw === 'undefined') return out;
        raw = raw.replace(/\\/g, '/').replace(/ /g, '%20');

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

        const rawHost = this._hostKey(raw);
        const panelHost = this._hostKey(panelOrigin);
        const known = rawHost ? this._scheme[rawHost] : '';
        if (known === 'https') push(raw.replace(/^http:/i, 'https:'));
        else if (known === 'http') push(raw.replace(/^https:/i, 'http:'));
        else if (panelHttps && /^http:\/\//i.test(raw) && rawHost && rawHost === panelHost) {
            push(raw.replace(/^http:/i, 'https:'));
        }
        push(raw);

        if (panelOrigin && panelOrigin !== this._origin(raw)) {
            const p = this._path(raw);
            if (p) push(panelOrigin + p);
        }
        if (/^http:\/\//i.test(raw) && !this._isBareIp(rawHost) && (!panelHttps || (rawHost && rawHost !== panelHost))) {
            push(raw.replace(/^http:/i, 'https:'));
        }
        const proxyBase = this._proxyBase();
        if (proxyBase && /^https?:\/\//i.test(raw) && raw.indexOf('/api/proxy') === -1) {
            push(proxyBase + encodeURIComponent(raw));
        }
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
        const host = this._hostKey(src);
        if (host && /^https:/i.test(src)) this._scheme[host] = 'https';
        else if (host) this._scheme[host] = 'http';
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
        const maxPasses = job.isFallback ? 1 : this.MAX_PASSES;
        if (job.passes <= maxPasses) {
            job.index = 0;
            job.retryTimer = setTimeout(() => {
                job.retryTimer = null;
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
        job._settled = false;
        const release = (ok) => {
            if (job._settled) return false;
            job._settled = true;
            job.inflight = false;
            if (job.timer) { clearTimeout(job.timer); job.timer = null; }
            this._inflight = Math.max(0, this._inflight - 1);
            if (ok) this._remember(job.url, src);
            if (job.sourceHostState && job.panelOrigin && this._origin(src) === job.panelOrigin) {
                if (ok) job.sourceHostState.panelFallbackOk++;
                else job.sourceHostState.panelFallbackFail++;
            }
            this._noteResult(ok);
            return true;
        };

        job.timer = setTimeout(() => {
            if (!release(false)) return;
            if (job.cancelled || img.isConnected === false) {
                this._pump();
                return;
            }
            this._advance(job);
        }, this.deadlineMs(job));

        img.onload = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(true)) return;
            job.done = true;
            this._stats.loaded++;
            this._markPainted(img);
            this._pump();
        };
        img.onerror = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(false)) return;
            if (job.cancelled || img.isConnected === false) {
                this._pump();
                return;
            }
            this._advance(job);
        };

        let loadSrc = src;
        if (job.passes === this.MAX_PASSES && job.passes > 1 && job.index === 0 && /^https?:/i.test(loadSrc)) {
            loadSrc += (loadSrc.indexOf('?') === -1 ? '?' : '&') + 'cb=' + Date.now();
        }
        this._clearReferrerPolicy(img);
        const diag = window.IPTV && window.IPTV.Diag;
        if (diag && diag.setUrl) diag.setUrl(img, loadSrc);
        if (diag && diag.note) diag.note(img, 'ladder');
        this._stats.requests++;
        try { img.src = loadSrc; } catch (e) {}
        try {
            if (img.complete && img.naturalWidth > 0 && typeof img.onload === 'function') {
                img.onload();
            }
        } catch (e) {}
    },

    /**
     * Per-host bookkeeping, keyed by origin.
     */
    _hostState(src) {
        const key = this._origin(src) || 'other';
        if (!this._hosts[key]) {
            this._hosts[key] = {
                inflight: 0,
                ok: 0,
                failed: 0,
                timeouts: 0,
                lastMs: 0,
                suspectUntil: 0,
                started: 0,
                consecFail: 0,
                deadUntil: 0,
                panelFallbackFail: 0,
                panelFallbackOk: 0
            };
        }
        return this._hosts[key];
    },

    directLimit() {
        return this._isTv() ? this.DIRECT_MAX_INFLIGHT_TV : this.DIRECT_MAX_INFLIGHT_DESKTOP;
    },

    /**
     * Fast path: sets img.src synchronously with zero JS queue or IndexedDB stall so the browser
     * can multiplex HTTP/2 requests and paint immediately. Only falls back to the retry ladder
     * when the direct load actually errors out.
     */
    direct(img, url, conn, onFail) {
        if (!img) {
            if (onFail) onFail();
            return;
        }
        this.cancel(img);
        const list = this.candidates(url, conn);
        if (!list.length) {
            if (onFail) onFail();
            return;
        }
        const src = this._cachedFor(url) || list[0];
        const hs = this._hostState(src);
        if (hs.ok === 0 && hs.deadUntil && Date.now() < hs.deadUntil) {
            this._stats.attached++;
            this._stats.failed++;
            const diagDead = window.IPTV && window.IPTV.Diag;
            if (diagDead && diagDead.setUrl) diagDead.setUrl(img, src);
            if (diagDead && diagDead.note) diagDead.note(img, 'dead-host', 'host unreachable');
            if (onFail) onFail();
            return;
        }

        this._stats.attached++;
        const raw = String(url == null ? '' : url).trim();
        if (src === raw) this._stats.panelUrls++; else this._stats.constructed++;
        this._clearReferrerPolicy(img);

        this._directInflight++;
        hs.inflight++;
        hs.started++;

        const job = {
            img: img, url: url, src: src, conn: conn,
            onFail: onFail, list: list, cancelled: false, active: true, _settled: false,
            _hs: hs, startedAt: Date.now()
        };
        img._directJob = job;

        const release = (ok) => {
            if (job._settled) return false;
            job._settled = true;
            job.active = false;
            this._directInflight = Math.max(0, this._directInflight - 1);
            hs.inflight = Math.max(0, hs.inflight - 1);
            if (ok) {
                hs.ok++;
                hs.timeouts = 0;
                hs.consecFail = 0;
                hs.deadUntil = 0;
                hs.lastMs = Date.now() - job.startedAt;
                this._remember(job.url, job.src);
            }
            this._noteResult(ok);
            return true;
        };

        img.onload = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(true)) return;
            this._stats.loaded++;
            this._markPainted(img);
        };
        img.onerror = () => {
            img.onload = null;
            img.onerror = null;
            if (!release(false)) return;
            this._stats.failed++;
            hs.failed++;
            hs.consecFail++;
            if (hs.ok === 0 && hs.consecFail >= this.DEAD_HOST_FAILS) {
                hs.deadUntil = Date.now() + this.DEAD_HOST_MS;
            }
            if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, 'error', 'img request failed');
            if (job.cancelled || img.isConnected === false) return;
            const panelOrigin = this._origin(this._panelBase(conn));
            const srcOrigin = this._origin(src);
            let rest = list.filter((u) => u !== src);
            if (panelOrigin && hs.panelFallbackOk === 0 && hs.panelFallbackFail >= this.PANEL_FALLBACK_PROBE_LIMIT) {
                rest = rest.filter((u) => !(srcOrigin !== panelOrigin && this._origin(u) === panelOrigin));
            }
            if (hs.ok === 0 && hs.deadUntil && Date.now() < hs.deadUntil && rest.length === 0) {
                if (onFail) onFail();
                return;
            }
            if (rest.length > 0) {
                this._attachList(img, url, rest, onFail, {
                    isFallback: true,
                    sourceHostState: hs,
                    panelOrigin: panelOrigin
                });
            } else if (onFail) {
                onFail();
            }
        };

        const diag = window.IPTV && window.IPTV.Diag;
        if (diag && diag.setUrl) diag.setUrl(img, src);
        if (diag && diag.note) diag.note(img, 'requesting');
        this._stats.requests++;
        try { img.src = src; } catch (e) {}
        try {
            if (img.complete && img.naturalWidth > 0 && typeof img.onload === 'function') {
                img.onload();
            }
        } catch (e) {}
    },

    _attachList(img, url, list, onFail, opts) {
        if (!img || !list || !list.length) {
            if (onFail) onFail();
            return;
        }
        this.cancel(img);
        this._stats.attached++;
        if (window.IPTV && window.IPTV.Diag) {
            window.IPTV.Diag.setUrl(img, list[0]);
            window.IPTV.Diag.note(img, 'ladder');
        }
        this._clearReferrerPolicy(img);
        const job = {
            img: img, url: String(url || ''), list: list.slice(), index: 0,
            passes: 1, cancelled: false, done: false, timer: null, retryTimer: null, onFail: onFail,
            createdAt: Date.now(), _settled: false,
            isFallback: Boolean(opts && opts.isFallback),
            sourceHostState: (opts && opts.sourceHostState) || null,
            panelOrigin: (opts && opts.panelOrigin) || ''
        };
        try { img.__imgJob = job; } catch (e) {}
        this._enqueue(job, false);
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
        const cached = this._cachedFor(url);
        if (cached && list.indexOf(cached) === -1) list.unshift(cached);
        this._attachList(img, url, list, onFail);
    },

    /** Stops work for an image that left the screen, so it does not hold a slot. */
    cancel(img) {
        if (!img) return false;
        let cancelledAny = false;

        let djob = null;
        try { djob = img._directJob; } catch (e) {}
        if (djob) {
            if (!djob.cancelled) cancelledAny = true;
            djob.cancelled = true;
            djob._settled = true;
            if (djob.active) {
                djob.active = false;
                this._directInflight = Math.max(0, this._directInflight - 1);
                if (djob._hs) djob._hs.inflight = Math.max(0, djob._hs.inflight - 1);
            }
            try { img._directJob = null; } catch (e) {}
            try { img.onload = null; } catch (e) {}
            try { img.onerror = null; } catch (e) {}
        }

        let job = null;
        try { job = img.__imgJob; } catch (e) {}
        if (job) {
            if (!job.done && !job.cancelled) cancelledAny = true;
            job.cancelled = true;
            job._settled = true;
            if (job.timer) { clearTimeout(job.timer); job.timer = null; }
            if (job.retryTimer) { clearTimeout(job.retryTimer); job.retryTimer = null; }
            const at = this._jobs.indexOf(job);
            if (at !== -1) this._jobs.splice(at, 1);
            try { img.__imgJob = null; } catch (e) {}
            try { img.onload = null; } catch (e) {}
            try { img.onerror = null; } catch (e) {}
            // Free the slot at once if it was the request in flight, so the next visible poster starts.
            if (job.inflight) {
                job.inflight = false;
                this._inflight = Math.max(0, this._inflight - 1);
            }
            this._pump();
        }

        return cancelledAny;
    },

    /** Cancels all pending/in-flight image jobs within a container subtree. */
    cancelSubtree(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return 0;
        let count = 0;
        try {
            const imgs = container.querySelectorAll('img');
            for (let i = 0; i < imgs.length; i++) {
                if (this.cancel(imgs[i])) count++;
            }
        } catch (e) {}
        return count;
    },

    /** Re-evaluates queued jobs after section changes or layout shifts. */
    reprioritize() {
        this._pump();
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
        this.cancel(img);
        let src = String(url).trim().replace(/^['"]+|['"]+$/g, '').replace(/\\/g, '/').replace(/ /g, '%20');
        if (!src) return false;
        if (/^\/\//.test(src)) {
            src = (this._pageIsSecure() ? 'https:' : 'http:') + src;
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) {
            const base = this._panelBase(null);
            if (!base) return false;
            src = /^\//.test(src) ? this._origin(base) + src : base + '/' + src.replace(/^\.?\/+/, '');
        }
        this._clearReferrerPolicy(img);
        if (bust) src += (src.indexOf('?') === -1 ? '?' : '&') + 'cb=' + Date.now();
        try {
            const self = this;
            img.onerror = null;
            img.onload = function () {
                img.onload = null;
                img.onerror = null;
                self._markPainted(img);
            };
        } catch (e) {}
        if (window.IPTV && window.IPTV.Diag) window.IPTV.Diag.note(img, bust ? 'plain+bust' : 'plain');
        try { img.src = src; } catch (e) { return false; }
        try {
            if (img.complete && img.naturalWidth > 0 && typeof img.onload === 'function') {
                img.onload();
            }
        } catch (e) {}
        return true;
    },

    /** For CSS backgrounds (the hero banner): the best single candidate. */
    backgroundUrl(url, conn) {
        const list = this.candidates(url, conn);
        return list.length ? list[0] : '';
    }
};
