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

        const others = [];
        all.forEach((m) => {
            const ids = idsOf(m);
            if (!ids.length) return;
            if (ids.some((id) => seenIds[id])) return;
            const name = nameOf(m);
            if (name && seenNames[name]) return;
            ids.forEach((id) => { seenIds[id] = true; });
            if (name) seenNames[name] = true;
            others.push(m);
        });
        const sameCategory = item.category ? others.filter((m) => m.category === item.category) : [];
        const picks = sameCategory.length >= 4 ? sameCategory.slice(0, 12) : others.slice(0, 12);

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
        if (plot) plot.textContent = item.plot || 'Loading description…';

        this._setPoster(item.stream_icon || item.poster || '');
        this._renderChips([item.year, item.genre || item.category, item.rating]);
        this.updateFavoriteState();

        const source = document.getElementById('movie-source-pill');
        if (source) {
            const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
            source.textContent = (conn && (conn.name || conn.server)) ? (conn.name || conn.server) : '';
            source.style.display = source.textContent ? 'inline-flex' : 'none';
        }

        this._renderRelated(item);

        this.screen.classList.add('active');
        const playBtn = document.getElementById('movie-play-btn');
        if (playBtn) setTimeout(() => { try { playBtn.focus(); } catch (e) {} }, 60);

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
            if (!info) return;
            this.detail = info;
            const plot = document.getElementById('movie-plot');
            if (plot && info.plot) plot.textContent = info.plot;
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
