/* ============================================================
   IPTV Player — Shared HTTP client
   One deadline-aware fetch used by every service: the Xtream
   loader, the M3U loader and the companion setup server client.
   fetch() alone never rejects when a host accepts the connection
   and then stalls, which used to leave "Connecting..." forever.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Http = {
    // Deadlines are deliberately generous: a slow line or a slow panel must not look like a
    // broken one. Waiting with a spinner beats giving up on something that was still arriving.
    REQUEST_TIMEOUT_MS: 60000,
    PLAYLIST_TIMEOUT_MS: 180000,
    // The whole-catalog lists (get_live_streams, get_vod_streams, get_series) and
    // get_series_info are the tens-of-megabytes case even on the Xtream API: a large panel
    // builds the entire JSON before it answers.
    CATALOG_TIMEOUT_MS: 180000,

    fetchWithTimeout(url, timeoutMs) {
        const ms = timeoutMs || this.REQUEST_TIMEOUT_MS;
        return new Promise((resolve, reject) => {
            let settled = false;
            let timer = null;
            let controller = null;
            const finish = (fn, value) => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                fn(value);
            };
            if (typeof AbortController === 'function') {
                controller = new AbortController();
            }
            timer = setTimeout(() => {
                if (settled) return;
                if (controller) { try { controller.abort(); } catch (e) {} }
                finish(reject, new Error(`Request timed out after ${Math.round(ms / 1000)}s`));
            }, ms);
            const opts = controller ? { signal: controller.signal } : undefined;
            fetch(url, opts).then(
                (resp) => finish(resolve, resp),
                (err) => finish(reject, err)
            );
        });
    },

    async fetchJson(url, timeoutMs) {
        const resp = await this.fetchWithTimeout(url, timeoutMs);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
    },

    async fetchText(url, timeoutMs) {
        const resp = await this.fetchWithTimeout(url, timeoutMs);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.text();
    },

    /**
     * Yields to the main thread so a long parse does not freeze the UI on a TV.
     * Shared by the Xtream and M3U loaders, which both walk tens of thousands of entries.
     */
    yieldToMain() {
        return new Promise((resolve) => setTimeout(resolve, 0));
    }
};
