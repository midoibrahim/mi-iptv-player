/* ============================================================
   IPTV Player — Movie Detail View
   Poster, metadata chips, plot and the two actions, in the
   IPTVnator TV edition layout. Details come from the list row
   first (instant), then from get_vod_info when the panel has it.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.MovieDetailView = {
    init(app) {
        this.app = app;
        this.screen = document.getElementById('movie-detail-screen');
        const backBtn = document.getElementById('movie-back-btn');
        if (backBtn) backBtn.addEventListener('click', () => this.close());
        const playBtn = document.getElementById('movie-play-btn');
        if (playBtn) {
            playBtn.addEventListener('click', () => {
                if (!this.currentMovie) return;
                const item = this.currentMovie;
                const resumeAt = this._savedPosition(item);
                this.close(false);
                // Resume from the saved position, the same way the Continue Watching row does:
                // the detail screen must not cost the user their place in the film.
                this.app.playerService.play(item, resumeAt > 0 ? { initialSeekTime: resumeAt } : undefined);
            });
        }
        const favBtn = document.getElementById('movie-fav-btn');
        if (favBtn) {
            favBtn.addEventListener('click', () => {
                if (!this.currentMovie) return;
                window.IPTV.CatalogStore.toggleFavorite(this.currentMovie);
                this.updateFavoriteState();
            });
        }
    },

    /**
     * "More like this" from the catalog already on the device: same category first, then any
     * other title when the category is thin. No request, so it cannot delay the screen.
     */
    _renderRelated(item) {
        const wrap = document.getElementById('movie-related');
        const row = document.getElementById('movie-related-row');
        if (!wrap || !row) return;
        const store = window.IPTV.CatalogStore;
        const card = window.IPTV.Card;
        if (!store || !card || typeof store.getMovies !== 'function') {
            wrap.classList.remove('visible');
            return;
        }
        const all = store.getMovies() || [];
        // A title can arrive with stream_id, id, or both, and a panel can list the same film
        // twice. Key on every id it carries and on its normalized name, so the film being
        // viewed never appears in its own row and no title shows twice.
        const idsOf = (m) => [m.stream_id, m.id]
            .filter((v) => v !== undefined && v !== null && v !== '')
            .map(String);
        const nameOf = (m) => String(m.name || '').trim().toLowerCase();
        const seenIds = {};
        const seenNames = {};
        idsOf(item).forEach((id) => { seenIds[id] = true; });
        const currentName = nameOf(item);
        if (currentName) seenNames[currentName] = true;

        // A related row is twelve cards. Scanning a 26,000 title catalog to build it made the
        // detail screen take seconds to open on a real provider, so the scan is bounded and the
        // twelve picks are taken in catalog order.
        const SCAN_LIMIT = 800;
        const others = [];
        const sameCategory = [];
        const scanned = Math.min(all.length, SCAN_LIMIT);
        for (let i = 0; i < scanned && (others.length < 12 || sameCategory.length < 12); i++) {
            const m = all[i];
            if (!m) continue;
            const ids = idsOf(m);
            if (!ids.length) continue;
            if (ids.some((id) => seenIds[id])) continue;
            const name = nameOf(m);
            if (name && seenNames[name]) continue;
            ids.forEach((id) => { seenIds[id] = true; });
            if (name) seenNames[name] = true;
            if (item.category && m.category === item.category) {
                if (sameCategory.length < 12) sameCategory.push(m);
            } else if (others.length < 12) {
                others.push(m);
            }
        }
        const picks = sameCategory.length >= 4 ? sameCategory.slice(0, 12) : (sameCategory.concat(others)).slice(0, 12);

        row.innerHTML = '';
        if (!picks.length) {
            wrap.classList.remove('visible');
            return;
        }
        picks.forEach((movie) => {
            const el = card.create(movie, 'movie', {
                isFavorite: store.isFavorite(movie),
                onClick: (picked) => this.open(picked)
            });
            row.appendChild(el);
        });
        row.scrollLeft = 0;
        wrap.classList.add('visible');
    },

    _savedPosition(item) {
        try {
            const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
            const list = (window.IPTV.Storage && window.IPTV.Storage.getWatchProgress)
                ? (window.IPTV.Storage.getWatchProgress(conn) || [])
                : [];
            const id = String(item.stream_id || item.id || '');
            for (let i = 0; i < list.length; i++) {
                const rec = list[i];
                if (!rec) continue;
                if (String(rec.id) === id && rec.position > 0 && rec.duration > 0) return rec.position;
            }
        } catch (e) {}
        return 0;
    },

    updateFavoriteState() {
        const favBtn = document.getElementById('movie-fav-btn');
        const favText = document.getElementById('movie-fav-text');
        if (!favBtn || !this.currentMovie) return;
        const isFav = window.IPTV.CatalogStore.isFavorite(this.currentMovie);
        favBtn.classList.toggle('active', isFav);
        if (favText) favText.textContent = isFav ? 'Remove from Favorites' : 'Add to Favorites';
    },

    _setPoster(url, backdropUrl) {
        const poster = document.getElementById('movie-poster');
        const backdrop = document.getElementById('movie-detail-backdrop');
        const bgUrl = backdropUrl || url || '';
        const Img = window.IPTV && window.IPTV.Images;
        if (poster) {
            if (Img && typeof Img.cancel === 'function') Img.cancel(poster);
            poster.style.display = url ? 'block' : 'none';
            if (url && Img && typeof Img.direct === 'function') {
                Img.direct(poster, url, null, () => { poster.style.display = 'none'; });
            } else if (url && Img) {
                Img.attach(poster, url, null, () => { poster.style.display = 'none'; });
            } else if (url) {
                poster.src = url;
                poster.onerror = function () { this.style.display = 'none'; };
            }
        }
        if (backdrop) {
            if (Img && typeof Img.cancel === 'function') Img.cancel(backdrop);
            backdrop.style.display = bgUrl ? '' : 'none';
            if (bgUrl && Img && typeof Img.direct === 'function') {
                Img.direct(backdrop, bgUrl, null, () => { backdrop.style.display = 'none'; });
            } else if (bgUrl && Img) {
                Img.attach(backdrop, bgUrl, null, () => { backdrop.style.display = 'none'; });
            } else if (bgUrl) {
                backdrop.src = bgUrl;
            }
        }
    },

    _renderChips(fields) {
        const chips = document.getElementById('movie-chips');
        if (!chips) return;
        const parts = [];
        fields.forEach((value) => {
            if (value === undefined || value === null) return;
            const text = String(value).trim();
            if (!text) return;
            parts.push('<span class="md-chip">' + text.replace(/[<>&]/g, '') + '</span>');
        });
        chips.innerHTML = parts.join('');
        chips.style.display = parts.length ? 'flex' : 'none';
    },

    open(item) {
        if (!item || !this.screen) return;
        this.lastFocusedElement = document.activeElement;
        this.currentMovie = item;
        this.detail = null;

        const title = document.getElementById('movie-title');
        if (title) title.textContent = item.name || 'Untitled';
        const plot = document.getElementById('movie-plot');
        if (plot) {
            plot.style.display = '';
            plot.textContent = item.plot || 'Loading description…';
        }
        // A panel that never answers must not leave the placeholder on screen for good: after a
        // few seconds the line is dropped and the metadata the list already gave us stands alone.
        if (this._plotTimer) clearTimeout(this._plotTimer);
        if (!item.plot) {
            this._plotTimer = setTimeout(() => {
                const p2 = document.getElementById('movie-plot');
                if (p2 && !this.detail) { p2.textContent = ''; p2.style.display = 'none'; }
            }, 4000);
        }

        this._setPoster(item.stream_icon || item.poster || '');
        this._renderChips([item.year, item.genre || item.category, item.rating]);
        this.updateFavoriteState();

        const source = document.getElementById('movie-source-pill');
        if (source) {
            const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
            source.textContent = (conn && (conn.name || conn.server)) ? (conn.name || conn.server) : '';
            source.style.display = source.textContent ? 'inline-flex' : 'none';
        }

        this.screen.classList.add('active');
        // Focus first: the screen is already painted with the metadata the list gave us, so the
        // remote must work in this frame, whatever the artwork or the panel is doing.
        const playBtn = document.getElementById('movie-play-btn');
        const focusNow = () => { try { if (playBtn) playBtn.focus(); } catch (e) {} };
        focusNow();
        setTimeout(focusNow, 0);

        // The related row is decoration and used to walk the whole catalog before the screen
        // could open. It is built after the paint, on a bounded slice.
        setTimeout(() => {
            try { this._renderRelated(item); } catch (e) {}
        }, 0);

        this._loadDetails(item);
    },

    async _loadDetails(item) {
        const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
        const service = window.IPTV.XtreamService;
        if (!conn || !service || typeof service.getMovieInfo !== 'function') return;
        try {
            const info = await service.getMovieInfo(conn, item.stream_id || item.id);
            // A slow reply must not paint over a different movie the user opened since.
            if (!this.currentMovie || this.currentMovie !== item) return;
            if (this._plotTimer) { clearTimeout(this._plotTimer); this._plotTimer = null; }
            if (!info) return;
            this.detail = info;
            // A panel that answers with no plot leaves the placeholder behind if it is not
            // cleared here: the line is only ever shown when there is something to say.
            const plotText = info.plot || item.plot || '';
            const plot = document.getElementById('movie-plot');
            if (plot) {
                if (plotText) { plot.style.display = ''; plot.textContent = plotText; }
                else { plot.textContent = ''; plot.style.display = 'none'; }
            }
            if (info.poster || info.backdrop) {
                this._setPoster(info.poster || item.stream_icon || item.poster || '', info.backdrop || info.poster || '');
            }
            this._renderChips([
                info.year || item.year,
                info.genre || item.genre || item.category,
                info.duration,
                info.rating || item.rating
            ]);
        } catch (err) {
            // Keep the list metadata that is already on screen; a missing detail call is not an error state.
            if (this._plotTimer) { clearTimeout(this._plotTimer); this._plotTimer = null; }
            const plot = document.getElementById('movie-plot');
            if (plot && !item.plot) { plot.textContent = ''; plot.style.display = 'none'; }
            console.warn('[MovieDetail] detail unavailable:', err && err.message);
        }
    },

    close(restoreFocus = true) {
        if (this.screen) this.screen.classList.remove('active');
        this.currentMovie = null;
        this.detail = null;
        const poster = document.getElementById('movie-poster');
        const Img = window.IPTV && window.IPTV.Images;
        if (poster) {
            if (Img && typeof Img.cancel === 'function') Img.cancel(poster);
            if (typeof poster.removeAttribute === 'function') poster.removeAttribute('src');
            poster.style.display = 'none';
        }
        const backdrop = document.getElementById('movie-detail-backdrop');
        if (backdrop) {
            if (Img && typeof Img.cancel === 'function') Img.cancel(backdrop);
            if (typeof backdrop.removeAttribute === 'function') backdrop.removeAttribute('src');
        }
        const relatedRow = document.getElementById('movie-related-row');
        if (relatedRow) {
            if (Img && typeof Img.cancelSubtree === 'function') Img.cancelSubtree(relatedRow);
            relatedRow.innerHTML = '';
        }
        const mainShell = document.getElementById('main-shell');
        if (mainShell) mainShell.classList.add('active');
        if (restoreFocus && this.lastFocusedElement && document.contains(this.lastFocusedElement)) {
            setTimeout(() => { try { this.lastFocusedElement.focus(); } catch (e) {} }, 60);
        }
    }
};
