/* ============================================================
   IPTV Player — Unified Media Card Component
   Renders cards for Live Channels, Movies, Series, and Episodes
   Optimized for High-Speed Batch Creation on Smart TVs
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Card = {
    _iconCache: {},
    _iconNodeCache: {},
    // Posters that have already loaded, kept as the decoded <img> itself. A card that comes back
    // after a scroll re-uses the element instead of asking the panel again: the browser has the
    // bytes and the decode, so it paints immediately even when the server sends no cache headers.
    _posterPool: {},
    _poolKeys: [],
    POSTER_POOL_LIMIT: 400,
    _lazyQueue: [],
    _lazyTimer: null,
    _immediateQuota: 16,
    _quotaResetTimer: null,

    _isTv() {
        const P = window.IPTV && window.IPTV.Platform;
        return Boolean(P && ((typeof P.isWebOS === 'function' && P.isWebOS()) || (typeof P.isTizen === 'function' && P.isTizen())));
    },

    _getIcon(key, cls) {
        const cacheKey = key + ':' + cls;
        if (!this._iconCache[cacheKey]) {
            this._iconCache[cacheKey] = window.IPTV.Icons ? window.IPTV.Icons.get(key, cls) : '★';
        }
        return this._iconCache[cacheKey];
    },

    _appendIcon(container, key, cls) {
        const cacheKey = key + ':' + cls;
        let tpl = this._iconNodeCache[cacheKey];
        if (tpl === undefined) {
            const html = this._getIcon(key, cls);
            try {
                const holder = document.createElement('div');
                holder.innerHTML = html;
                tpl = (holder.firstElementChild && typeof holder.firstElementChild.cloneNode === 'function')
                    ? holder.firstElementChild
                    : null;
            } catch (e) {
                tpl = null;
            }
            this._iconNodeCache[cacheKey] = tpl;
        }
        if (tpl && typeof container.appendChild === 'function') {
            container.appendChild(tpl.cloneNode(true));
        } else {
            container.innerHTML = this._getIcon(key, cls);
        }
    },

    /**
     * Sets one poster through the artwork ladder in js/core/images.js: a provider URL that is
     * relative, plain http or on a host the TV cannot reach still gets its chance before the
     * card falls back to a tile with the item's name.
     */
    _assignPoster(img, src) {
        if (!img || !src) return;
        const Img = window.IPTV && window.IPTV.Images;
        try {
            if (Img && typeof Img.direct === 'function') {
                // v1.0.0: the panel's URL goes straight to the browser. The ladder is a fallback
                // for a poster whose first load fails, not the path every poster walks.
                Img.direct(img, src, null, img._posterFail);
                this._schedulePlainRetry(img, src);
                return;
            }
            if (Img && typeof Img.attach === 'function') {
                Img.attach(img, src, null, img._posterFail);
                this._schedulePlainRetry(img, src);
                return;
            }
        } catch (e) {
            // A failure anywhere in the artwork path must still leave a working <img> behind.
            try { img.src = src; return; } catch (e2) {}
        }
        img.src = src;
    },

    /**
     * The artwork path on a TV can fail for reasons this app cannot see: a panel that refuses a
     * request with no referer, a poisoned image cache, an engine that drops the clever path.
     * Before a card settles on its named tile it gets two plain requests - the second with a
     * cache-buster - because a plain <img src> is the one thing every webOS and Tizen build does.
     */
    _schedulePlainRetry(img, src) {
        const attempt = (delay, bust, onlyIfFailed) => setTimeout(function () {
            try {
                if (!img || !img.parentNode) return;
                if (img.naturalWidth > 0 || img.__painted) return;
                const d = img.__diag || {};
                // A poster still inside its first deadline is left alone unless it already failed.
                if (onlyIfFailed && d.phase !== 'error' && d.phase !== 'fetch blocked') return;
                if (d.phase === 'requesting' || d.phase === 'queued') return;
                const Img = window.IPTV && window.IPTV.Images;
                if (Img && typeof Img.plain === 'function') Img.plain(img, src, bust);
            } catch (e) {}
        }, delay);
        attempt(4000, false, true);
        attempt(9000, false, false);
        attempt(16000, false, false);
        // After the first-attempt deadline (25s on TV) a card that is still a tile gets a fresh
        // URL, which is also what clears a bad entry the TV cached for this poster.
        attempt(30000, true, false);
    },

    /** An already-loaded poster element for this URL, if we still have it. */
    _takePooled(url) {
        const hit = this._posterPool[url];
        if (!hit) return null;
        delete this._posterPool[url];
        const at = this._poolKeys.indexOf(url);
        if (at !== -1) this._poolKeys.splice(at, 1);
        return hit;
    },

    /** Keeps a loaded poster for the next time this card is built. */
    _parkPoster(img, url) {
        if (!img || !url) return false;
        if (!(img.naturalWidth > 0)) return false;
        try { img.onload = null; img.onerror = null; } catch (e) {}
        if (!this._posterPool[url]) this._poolKeys.push(url);
        this._posterPool[url] = img;
        while (this._poolKeys.length > this.POSTER_POOL_LIMIT) {
            const old = this._poolKeys.shift();
            delete this._posterPool[old];
        }
        return true;
    },

    /** Drops the pool: called when the grid switches section or category. */
    clearPosterPool() {
        this._posterPool = {};
        this._poolKeys.length = 0;
    },

    _scheduleLazyImg(img, src) {
        if (!img || !src) return;

        // Desktop: assign immediately (windowed grid already caps mounted cards to ~45)
        if (!this._isTv()) {
            this._assignPoster(img, src);
            return;
        }

        // Smart TVs: first 16 cards in any render burst load immediately (above-the-fold)
        if (this._immediateQuota > 0) {
            this._immediateQuota--;
            clearTimeout(this._quotaResetTimer);
            this._quotaResetTimer = setTimeout(() => { this._immediateQuota = 16; }, 180);
            this._assignPoster(img, src);
            return;
        }

        // Remaining TV cards queue for a poster slot, oldest first: the artwork queue in
        // js/core/images.js then prefers whatever is actually on screen.
        img.dataset.src = src;
        this._lazyQueue.push(img);
        if (!this._lazyTimer) {
            const pump = () => {
                this._lazyTimer = null;
                let loaded = 0;
                try {
                    while (this._lazyQueue.length > 0 && loaded < 8) {
                        const nextImg = this._lazyQueue.shift();
                        if (!nextImg || !nextImg.dataset || !nextImg.dataset.src) continue;
                        const nextSrc = nextImg.dataset.src;
                        delete nextImg.dataset.src;
                        loaded++;
                        try { this._assignPoster(nextImg, nextSrc); } catch (e) {}
                    }
                } catch (e) {}
                // Always re-arm: one bad card used to stop every card behind it for good.
                if (this._lazyQueue.length > 0) {
                    this._lazyTimer = setTimeout(pump, 35);
                } else {
                    this._lazyTimer = null;
                }
            };
            this._lazyTimer = setTimeout(pump, 35);
        }
    },

    eagerLoad(cardEl) {
        if (!cardEl) return;
        const img = cardEl._img || (cardEl.querySelector && cardEl.querySelector('img[data-src]'));
        if (img && img.dataset && img.dataset.src) {
            const src = img.dataset.src;
            delete img.dataset.src;
            this._assignPoster(img, src);
        }
    },

    clearLazyQueue() {
        this._lazyQueue.length = 0;
        if (this._lazyTimer) {
            clearTimeout(this._lazyTimer);
            this._lazyTimer = null;
        }
    },

    create(item, type, options = {}) {
        const { isFavorite = false, onClick = null } = options;

        const card = document.createElement('div');
        card.className = (type === 'live' ? 'card card-live' : 'card') + (isFavorite ? ' is-favorited' : '');
        card.tabIndex = 0;

        const posterSrc = item.poster || item.logo || '';
        const iconKey = type === 'live' ? 'live' : (type === 'series' ? 'series' : 'movies');
        const fallbackSvg = this._getIcon(iconKey, 'card-fallback-svg');

        const createFallback = () => {
            const fallback = document.createElement('div');
            fallback.className = 'card-poster-fallback';
            const iconSpan = document.createElement('span');
            iconSpan.className = 'fallback-icon';
            iconSpan.innerHTML = fallbackSvg;
            const nameSpan = document.createElement('span');
            nameSpan.className = 'fallback-name';
            nameSpan.textContent = item.name || 'Untitled';
            fallback.appendChild(iconSpan);
            fallback.appendChild(nameSpan);
            return fallback;
        };

        if (posterSrc) {
            const pooled = this._takePooled(posterSrc);
            // The named tile is drawn underneath every poster, so a card is never an empty
            // rectangle while its poster is queued or slow.
            card.appendChild(createFallback());
            if (pooled) {
                // Already downloaded and decoded: put it straight back, no request at all.
                pooled.style.display = '';
                pooled.className = 'card-poster is-loaded';
                card.appendChild(pooled);
                card._img = pooled;
            } else {
                const img = document.createElement('img');
                img.className = 'card-poster';
                img.alt = '';
                img.decoding = 'async';
                img._posterFail = function() {
                    try { img.style.display = 'none'; } catch (e) {}
                };
                img.onerror = img._posterFail;
                card.appendChild(img);
                card._img = img;
                this._scheduleLazyImg(img, posterSrc);
            }
        } else {
            card.appendChild(createFallback());
        }

        // Badges
        if (type === 'live') {
            const liveBadge = document.createElement('span');
            liveBadge.className = 'card-live-badge';
            liveBadge.textContent = 'LIVE';
            card.appendChild(liveBadge);
        }

        if (item.hd) {
            const hdBadge = document.createElement('span');
            hdBadge.className = 'card-hd-badge';
            hdBadge.textContent = 'HD';
            card.appendChild(hdBadge);
        }

        // Progress Bar on Card (Continue Watching)
        const progressData = options.progress || (item.position && item.duration ? { position: item.position, duration: item.duration } : null);
        if (progressData && progressData.duration > 0) {
            const pct = Math.max(0, Math.min(100, Math.round((progressData.position / progressData.duration) * 100)));
            const barContainer = document.createElement('div');
            barContainer.className = 'card-progress-bar';
            const fill = document.createElement('div');
            fill.className = 'card-progress-fill';
            fill.style.width = `${pct}%`;
            barContainer.appendChild(fill);
            card.appendChild(barContainer);
        }

        // Interactive Favorite Button
        const favBtn = document.createElement('button');
        favBtn.className = isFavorite ? 'card-fav-btn active' : 'card-fav-btn';
        favBtn.tabIndex = -1;
        this._appendIcon(favBtn, 'favorites', 'card-fav-svg');
        favBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const store = window.IPTV.CatalogStore;
            store.toggleFavorite(item);
            const nowFav = store.isFavorite(item);
            favBtn.classList.toggle('active', nowFav);
            card.classList.toggle('is-favorited', nowFav);
        });
        card.appendChild(favBtn);

        // Desktop Download Button for Movies & Series
        if (type !== 'live' && window.IPTV.DownloadManager && window.IPTV.DownloadManager.isDesktop) {
            const dlBtn = document.createElement('button');
            dlBtn.className = 'card-download-btn';
            dlBtn.tabIndex = -1;
            let dlIconKey = 'download';
            dlBtn.title = type === 'series' ? 'Browse Episodes to Download' : 'Download to PC';

            if (type === 'movie' && window.IPTV.DownloadManager) {
                if (window.IPTV.DownloadManager.isCompleted(item)) {
                    dlBtn.classList.add('downloaded');
                    dlBtn.title = 'Downloaded to PC';
                    dlIconKey = 'check';
                } else if (window.IPTV.DownloadManager.isDownloading(item.url || item.id)) {
                    dlBtn.classList.add('downloading');
                    dlBtn.title = 'Downloading...';
                }
            }
            this._appendIcon(dlBtn, dlIconKey, 'card-dl-svg');
            dlBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (type === 'series') {
                    if (onClick) onClick(item, type);
                } else {
                    window.IPTV.DownloadManager.downloadMovie(item);
                }
            });
            card.appendChild(dlBtn);
            card._dlBtn = dlBtn;
        }
        card._item = item;
        card._type = type;
        card._favBtn = favBtn;

        // Info container
        const info = document.createElement('div');
        info.className = 'card-info';

        const titleEl = document.createElement('div');
        titleEl.className = 'card-title';
        titleEl.textContent = item.name || 'Unknown';
        info.appendChild(titleEl);

        const subText = options.subtitle || (item.year ? (item.category ? `${item.year} · ${item.category}` : String(item.year)) : item.category);
        if (subText) {
            const sub = document.createElement('div');
            sub.className = 'card-sub';
            sub.textContent = subText;
            info.appendChild(sub);
        }

        card.appendChild(info);

        if (onClick) {
            card.addEventListener('click', () => onClick(item, type));
        }

        return card;
    }
};
