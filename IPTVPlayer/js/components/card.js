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
    _io: null,
    _lazyQueue: [],
    _lazyTimer: null,
    _immediateQuota: 16,
    _quotaResetTimer: null,
    _eagerQuota: 12,
    _eagerResetTimer: null,

    _ensureObserver() {
        if (this._io || typeof window.IntersectionObserver !== 'function') return this._io;
        this._io = new window.IntersectionObserver((entries) => {
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                if (entry.isIntersecting || entry.intersectionRatio > 0) {
                    const target = entry.target;
                    try { this._io.unobserve(target); } catch (e) {}
                    if (!target || target.isConnected === false) continue;
                    if (target.dataset && target.dataset.src) {
                        const nextSrc = target.dataset.src;
                        delete target.dataset.src;
                        this._assignPoster(target, nextSrc);
                    }
                }
            }
        }, { rootMargin: '260px' });
        return this._io;
    },

    unobserveSubtree(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        const imgs = container.querySelectorAll('img[data-src]');
        for (let i = 0; i < imgs.length; i++) {
            const img = imgs[i];
            if (this._io) {
                try { this._io.unobserve(img); } catch (e) {}
            }
            if (img.dataset && img.dataset.src) {
                delete img.dataset.src;
            }
        }
    },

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
                Img.direct(img, src, null, img._posterFail);
                return;
            }
            if (Img && typeof Img.attach === 'function') {
                Img.attach(img, src, null, img._posterFail);
                return;
            }
        } catch (e) {
            // A failure anywhere in the artwork path must still leave a working <img> behind.
        }
        img.onload = function () {
            img.onload = null;
            try { img.style.display = ''; } catch (e) {}
            try { if (img.classList && img.classList.add) img.classList.add('is-loaded'); } catch (e) {}
        };
        try { img.src = src; } catch (e) {}
        try {
            if (img.complete && img.naturalWidth > 0 && typeof img.onload === 'function') {
                img.onload();
            }
        } catch (e) {}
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
            const evicted = this._posterPool[old];
            if (evicted && evicted.__diskUrl) {
                try { URL.revokeObjectURL(evicted.__diskUrl); } catch (e) {}
                evicted.__diskUrl = null;
            }
            delete this._posterPool[old];
        }
        return true;
    },

    /** Drops the pool: called when the grid switches section or category. */
    clearPosterPool() {
        for (let i = 0; i < this._poolKeys.length; i++) {
            const img = this._posterPool[this._poolKeys[i]];
            if (img && img.__diskUrl) {
                try { URL.revokeObjectURL(img.__diskUrl); } catch (e) {}
                img.__diskUrl = null;
            }
        }
        this._posterPool = {};
        this._poolKeys.length = 0;
    },

    _scheduleLazyImg(img, src, eagerOpt) {
        if (!img || !src) return;

        let loadNow = false;
        if (eagerOpt === true) {
            loadNow = true;
        } else if (eagerOpt !== false) {
            if (!this._isTv()) {
                if (this._eagerQuota > 0) {
                    this._eagerQuota--;
                    clearTimeout(this._eagerResetTimer);
                    this._eagerResetTimer = setTimeout(() => { this._eagerQuota = 12; }, 180);
                    loadNow = true;
                }
            } else {
                if (this._immediateQuota > 0) {
                    this._immediateQuota--;
                    clearTimeout(this._quotaResetTimer);
                    this._quotaResetTimer = setTimeout(() => { this._immediateQuota = 16; }, 180);
                    loadNow = true;
                }
            }
        }

        if (loadNow) {
            try { img.loading = 'eager'; } catch (e) {}
            this._assignPoster(img, src);
            return;
        }

        if (!this._isTv() && typeof window.IntersectionObserver === 'function') {
            img.dataset.src = src;
            this._ensureObserver().observe(img);
            return;
        }

        // Legacy fallback when IntersectionObserver is unavailable
        if (!this._isTv()) {
            try { img.loading = 'lazy'; } catch (e) {}
            this._assignPoster(img, src);
            return;
        }

        // Remaining TV cards queue for a poster slot, oldest first: the artwork queue in
        // js/core/images.js then prefers whatever is actually on screen.
        try { img.loading = 'lazy'; } catch (e) {}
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
                        if (nextImg.isConnected === false) {
                            delete nextImg.dataset.src;
                            continue;
                        }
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
            if (this._io) {
                try { this._io.unobserve(img); } catch (e) {}
            }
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

        const createFallback = (nameOnly) => {
            const fallback = document.createElement('div');
            // An item with no artwork at all gets the name as the tile: an empty square with a
            // small icon says nothing on a TV. The name is drawn large, centred, three lines at
            // most, inside the same fixed-height tile, so the grid does not move.
            // Every tile that has no picture shows the item's name, at a size that reads across a
            // room. A small icon above a small name told the viewer nothing on a TV.
            fallback.className = 'card-poster-fallback' + (nameOnly ? ' is-name-only' : '');
            const nameSpan = document.createElement('span');
            nameSpan.className = 'fallback-name';
            nameSpan.textContent = item.name || 'Untitled';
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
                this._scheduleLazyImg(img, posterSrc, options.eager);
            }
        } else {
            card.appendChild(createFallback(true));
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
