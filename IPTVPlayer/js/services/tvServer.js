/* ============================================================
   IPTV Player - Companion Setup Server Client & Launcher
   Manages the bundled webOS JS service (com.miiptv.player.service)
   and HTTP communication (/api/info, /api/credentials) across
   webOS TV, Electron Desktop, and Browser runtimes.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.TvServer = {
    SERVICE_URI: 'luna://com.miiptv.player.service',
    _promise: null,
    _request: null,
    _running: false,
    _apiBase: null,
    info: null,

    isWebOS() {
        // The vendored webOSTV.js exposes window.webOS.service on every platform, so ask the
        // platform adapter (user agent plus webOS-only globals) rather than the global. Without
        // this the Windows build tried to start the Luna service and waited 8 seconds for it.
        if (window.IPTV && window.IPTV.Platform && typeof window.IPTV.Platform.isWebOS === 'function') {
            return window.IPTV.Platform.isWebOS();
        }
        return !!(window.webOS && window.webOS.service && typeof window.webOS.service.request === 'function');
    },

    isRunning() {
        return !!this._running;
    },

    /**
     * Starts the on-TV HTTP server on port 8089 for QR code phone setup.
     * Resolves with { ip, port, setupUrl } once listening, or null on failure.
     */
    ensureStarted() {
        if (this._promise) return this._promise;
        if (!this.isWebOS()) {
            this._promise = Promise.resolve(null);
            return this._promise;
        }

        this._promise = new Promise((resolve) => {
            let settled = false;
            const done = (val) => {
                if (settled) return;
                settled = true;
                resolve(val);
            };
            const timer = setTimeout(() => {
                console.warn('[TvServer] service start timed out');
                done(null);
            }, 8000);

            this._request = window.webOS.service.request(this.SERVICE_URI, {
                method: 'start',
                parameters: { subscribe: true },
                subscribe: true,
                resubscribe: false,
                onSuccess: (res) => {
                    clearTimeout(timer);
                    this._running = true;
                    this.info = { ip: res.ip, port: res.port, setupUrl: res.setupUrl };
                    console.log('[TvServer] running at ' + res.setupUrl);
                    done(this.info);
                },
                onFailure: (err) => {
                    clearTimeout(timer);
                    this._running = false;
                    console.warn('[TvServer] failed to start: ' + (err && (err.errorText || err.errorCode)));
                    done(null);
                }
            });
        });

        this._promise.then((info) => { if (!info) this._promise = null; });
        return this._promise;
    },

    /**
     * Candidate LAN origins for the companion server, in probe order.
     */
    _candidateBases() {
        const bases = [];
        const loc = window.location || {};
        if (loc.protocol && loc.protocol.startsWith('http') && loc.origin && loc.origin !== 'null') {
            bases.push(loc.origin);
        }
        bases.push('http://127.0.0.1:8089');
        bases.push('http://localhost:8089');
        return bases;
    },

    /**
     * Base for relative calls: '' when the app itself is served over HTTP (the service serves the
     * app too), the loopback origin otherwise. One definition, because three callers need it.
     */
    _fallbackBase() {
        const loc = window.location || {};
        const servedFromHttp = !!(loc.protocol && loc.protocol.startsWith('http') && loc.host);
        return servedFromHttp ? '' : 'http://127.0.0.1:8089';
    },

    /**
     * GET <base>/api/info with a short probe deadline. Resolves with the parsed body (possibly
     * empty when it is not JSON), or null when the base does not answer.
     */
    async _fetchInfo(base) {
        const res = await window.IPTV.Http.fetchWithTimeout(`${base}/api/info`, 1200);
        if (!res || !res.ok) return null;
        try {
            return await res.json();
        } catch (e) {
            return {};
        }
    },

    /**
     * Probes local companion HTTP server candidates and caches the active base URL + info.
     */
    async resolveApiBase() {
        if (this._apiBase) return this._apiBase;

        const candidates = this._candidateBases();
        for (let i = 0; i < candidates.length; i++) {
            const base = candidates[i];
            try {
                const data = await this._fetchInfo(base);
                if (data) {
                    this._apiBase = base;
                    if (data.setupUrl) this.info = data;
                    return base;
                }
            } catch (e) {}
        }
        return null;
    },

    /**
     * Starts the companion server (if on webOS) and returns { setupUrl, apiBase }.
     */
    async getSetupInfo(isStillActive) {
        await this.ensureStarted();
        if (typeof isStillActive === 'function' && !isStillActive()) {
            this.stop();
            return null;
        }

        if (this.info && this.info.setupUrl) {
            return { setupUrl: this.info.setupUrl, apiBase: this._apiBase || 'http://127.0.0.1:8089' };
        }

        const apiBase = await this.resolveApiBase();
        if (typeof isStillActive === 'function' && !isStillActive()) {
            this.stop();
            return null;
        }

        if (this.info && this.info.setupUrl) {
            return { setupUrl: this.info.setupUrl, apiBase };
        }

        if (apiBase) {
            try {
                const data = await this._fetchInfo(apiBase);
                if (data && data.setupUrl) {
                    this.info = data;
                    return { setupUrl: data.setupUrl, apiBase };
                }
            } catch (e) {
                console.warn('API info fetch error:', e);
            }
        }

        const fallbackBase = this._fallbackBase();
        const fallbackUrl = `${fallbackBase || window.location.origin}/setup.html`;

        return { setupUrl: fallbackUrl, apiBase };
    },

    /**
     * Polls the companion server for credentials submitted from the phone web UI.
     */
    async pollCredentials() {
        const apiBase = (await this.resolveApiBase()) || this._fallbackBase();
        const res = await fetch(`${apiBase}/api/credentials`);
        if (!res || !res.ok) return null;
        const data = await res.json();
        if (data && data.status === 'available' && data.credentials) {
            return data.credentials;
        }
        return null;
    },

    /**
     * Immediately stops the HTTP server on port 8089 and cancels the Luna subscription
     * when the user leaves the QR code setup screen.
     */
    stop() {
        this._running = false;
        this._promise = null;
        this._apiBase = null;
        this.info = null;

        if (this._request && typeof this._request.cancel === 'function') {
            try { this._request.cancel(); } catch (e) {}
        }
        this._request = null;

        if (this.isWebOS()) {
            try {
                window.webOS.service.request(this.SERVICE_URI, {
                    method: 'stop',
                    parameters: {},
                    onSuccess: () => console.log('[TvServer] stopped'),
                    onFailure: () => {}
                });
            } catch (e) {}
        }
    }
};
