/* ============================================================
   IPTV Player — Home View Component
   Hero Banner & Curated Horizontal Rows
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.HomeView = {
    init(app) {
        this.app = app;
        this.rowsContainer = document.getElementById('home-rows');
        this.modal = document.getElementById('continue-watching-modal');
        this.selectedRecord = null;
        this.lastFocusedCard = null;

        const btnResume = document.getElementById('btn-cw-resume');
        if (btnResume) {
            btnResume.addEventListener('click', () => {
                if (this.selectedRecord) this.resumeItem(this.selectedRecord, true);
            });
        }

        const btnRestart = document.getElementById('btn-cw-restart');
        if (btnRestart) {
            btnRestart.addEventListener('click', () => {
                if (this.selectedRecord) this.resumeItem(this.selectedRecord, false);
            });
        }

        const btnCancel = document.getElementById('btn-cw-cancel');
        if (btnCancel) {
            btnCancel.addEventListener('click', () => this.closeResumeModal());
        }
    },

    showResumeModal(record, cardElement) {
        this.selectedRecord = record;
        this.lastFocusedCard = cardElement || document.activeElement;
        if (!this.modal) return;

        const titleEl = document.getElementById('cw-modal-title');
        const descEl = document.getElementById('cw-modal-desc');

        if (titleEl) {
            titleEl.textContent = record.name || 'Resume Playback';
        }

        if (descEl) {
            const posStr = this._fmtTime(record.position);
            const durStr = this._fmtTime(record.duration);
            const remaining = Math.max(0, (record.duration || 0) - (record.position || 0));
            const remStr = this._fmtRemaining(remaining);

            const tail = remStr ? ` (${remStr})` : '';
            if (record.type === 'series' && record.seasonNum && record.episodeNum) {
                const epInfo = `Season ${record.seasonNum}, Episode ${record.episodeNum}`;
                descEl.textContent = `${epInfo} — Resume at ${posStr} of ${durStr}${tail}`;
            } else {
                descEl.textContent = `Resume at ${posStr} of ${durStr}${tail}`;
            }
        }

        this.modal.classList.remove('hidden');

        setTimeout(() => {
            const btnResume = document.getElementById('btn-cw-resume');
            if (btnResume) {
                if (window.IPTV.SpatialNav) {
                    window.IPTV.SpatialNav.focusElement(btnResume);
                } else {
                    btnResume.focus();
                }
            }
        }, 50);
    },

    closeResumeModal() {
        if (this.modal) this.modal.classList.add('hidden');
        this.selectedRecord = null;
        if (this.lastFocusedCard && document.contains(this.lastFocusedCard)) {
            setTimeout(() => {
                try {
                    if (window.IPTV.SpatialNav) {
                        window.IPTV.SpatialNav.focusElement(this.lastFocusedCard);
                    } else {
                        this.lastFocusedCard.focus();
                    }
                } catch(e) {}
            }, 60);
        }
    },

    async resumeItem(record, isResume) {
        this.closeResumeModal();
        if (!record) return;

        const startPosition = isResume ? (record.position || 0) : 0;

        if (record.type === 'movie') {
            const movie = (window.IPTV.CatalogStore.getMovies() || []).find(m => String(m.id) === String(record.id));
            if (!movie) {
                if (window.IPTV.Storage && window.IPTV.CatalogStore.getConnection()) {
                    window.IPTV.Storage.removeWatchProgress(window.IPTV.CatalogStore.getConnection(), record.id);
                }
                this.render(window.IPTV.CatalogStore.getLive(), window.IPTV.CatalogStore.getMovies(), window.IPTV.CatalogStore.getSeries());
                window.IPTV.EventBus.toast('Movie is no longer available in the catalog');
                return;
            }
            this.app.playerService.play({
                ...movie,
                type: 'movie'
            }, { initialSeekTime: startPosition });
            return;
        }

        if (record.type === 'series') {
            const seriesId = record.seriesId || String(record.id).replace(/^series_/, '');
            const series = (window.IPTV.CatalogStore.getSeries() || []).find(s => String(s.id) === String(seriesId));
            if (!series) {
                if (window.IPTV.Storage && window.IPTV.CatalogStore.getConnection()) {
                    window.IPTV.Storage.removeWatchProgress(window.IPTV.CatalogStore.getConnection(), seriesId);
                }
                this.render(window.IPTV.CatalogStore.getLive(), window.IPTV.CatalogStore.getMovies(), window.IPTV.CatalogStore.getSeries());
                window.IPTV.EventBus.toast('Series is no longer available in the catalog');
                return;
            }

            this.app.showLoading('Resuming series episode...');
            try {
                const conn = window.IPTV.CatalogStore.getConnection();
                const { seriesInfo, seasonsData } = await window.IPTV.XtreamService.loadSeriesSeasons(conn, series);

                const seasonNum = String(record.seasonNum || Object.keys(seasonsData)[0] || '1');
                const episodes = seasonsData[seasonNum] || [];
                let epIndex = -1;
                if (record.episodeId) {
                    epIndex = episodes.findIndex(e => String(e.id) === String(record.episodeId));
                }
                if (epIndex === -1 && record.episodeNum) {
                    epIndex = episodes.findIndex(e => String(e.episode_num || e.episode) === String(record.episodeNum));
                }
                if (epIndex === -1 && episodes.length > 0) {
                    epIndex = 0;
                }

                if (epIndex === -1) {
                    this.app.hideLoading();
                    if (window.IPTV.Storage && conn) {
                        window.IPTV.Storage.removeWatchProgress(conn, record.id);
                    }
                    this.render(window.IPTV.CatalogStore.getLive(), window.IPTV.CatalogStore.getMovies(), window.IPTV.CatalogStore.getSeries());
                    window.IPTV.EventBus.toast('Episode is no longer available in the catalog');
                    return;
                }

                const playItem = (window.IPTV.XtreamService && typeof window.IPTV.XtreamService.buildEpisodePlayItem === 'function')
                    ? window.IPTV.XtreamService.buildEpisodePlayItem(conn, seriesInfo, seasonsData, seasonNum, epIndex)
                    : this.app.seriesDetailView.buildEpisodePlayItem(conn, seriesInfo, seasonsData, seasonNum, epIndex);
                this.app.hideLoading();

                if (!playItem) {
                    window.IPTV.EventBus.toast('No episode stream URL available');
                    return;
                }

                this.app.playerService.play(playItem, { initialSeekTime: startPosition });
            } catch(err) {
                this.app.hideLoading();
                window.IPTV.EventBus.toast('Failed to load series details');
                console.error('[HomeView] Resume series error:', err);
            }
        }
    },

    render(liveChannels, movies, series) {
        if (!this.rowsContainer) return;
        if (window.IPTV.Images && typeof window.IPTV.Images.cancelSubtree === 'function') {
            window.IPTV.Images.cancelSubtree(this.rowsContainer);
        }
        this.rowsContainer.innerHTML = '';

        // Hero Item
        const heroItem = movies[0] || liveChannels[0] || series[0];
        if (heroItem) {
            const banner = document.getElementById('hero-banner');
            const poster = heroItem.poster || heroItem.logo;
            if (banner && poster) {
                const bannerUrl = (window.IPTV.Images && window.IPTV.Images.backgroundUrl)
                    ? (window.IPTV.Images.backgroundUrl(poster) || poster)
                    : poster;
                const safeBannerUrl = String(bannerUrl).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                banner.style.backgroundImage = `url("${safeBannerUrl}")`;
                banner.style.backgroundSize = 'cover';
                banner.style.backgroundPosition = 'center';
            }
            const titleEl = document.getElementById('hero-title');
            if (titleEl) titleEl.textContent = heroItem.name || '';

            const descEl = document.getElementById('hero-desc');
            if (descEl) descEl.textContent = heroItem.plot || '';

            const metaEl = document.getElementById('hero-meta');
            if (metaEl) {
                const kind = (heroItem.type === 'series') ? 'Series' : (heroItem.type === 'live' ? 'Live TV' : 'Movies');
                metaEl.textContent = heroItem.category ? (kind + ' · ' + heroItem.category) : kind;
                metaEl.style.display = 'block';
            }

            // The catalog list has no plot, so the hero asks for this one title's record. A reply
            // is only used while the same title is still the hero.
            if (!heroItem.plot && heroItem.type !== 'live' && window.IPTV.XtreamService &&
                typeof window.IPTV.XtreamService.getMovieInfo === 'function') {
                const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
                const heroId = heroItem.stream_id || heroItem.series_id || heroItem.id;
                window.IPTV.XtreamService.getMovieInfo(conn, heroId).then((info) => {
                    if (!info || !info.plot) return;
                    if (this._heroItem !== heroItem) return;
                    if (descEl) descEl.textContent = info.plot;
                    if (metaEl) {
                        const kind = (heroItem.type === 'series') ? 'Series' : 'Movies';
                        const bits = [kind];
                        if (info.genre || heroItem.category) bits.push(info.genre || heroItem.category);
                        if (info.duration) bits.push(info.duration);
                        metaEl.textContent = bits.join(' · ');
                    }
                }).catch(() => {});
            }
            this._heroItem = heroItem;

            const playBtn = document.getElementById('hero-play');
            if (playBtn) playBtn.onclick = () => this.app.onItemClick(heroItem, heroItem.type || 'movie');

            const favBtn = document.getElementById('hero-fav');
            if (favBtn) {
                const updateHeroFav = () => {
                    const isFav = window.IPTV.CatalogStore.isFavorite(heroItem);
                    favBtn.classList.toggle('active', isFav);
                    const iconSpan = favBtn.querySelector('.btn-icon');
                    const label = isFav ? ' Favorited' : ' Add to Favorites';
                    if (iconSpan) {
                        while (iconSpan.nextSibling) {
                            favBtn.removeChild(iconSpan.nextSibling);
                        }
                        favBtn.appendChild(document.createTextNode(label));
                    } else {
                        favBtn.textContent = isFav ? '★ Favorited' : '☆ Add to Favorites';
                    }
                };
                updateHeroFav();
                favBtn.onclick = () => {
                    window.IPTV.CatalogStore.toggleFavorite(heroItem);
                    updateHeroFav();
                };
            }
        }

        // Continue Watching Row (Owner decision: top of Home, max 10 items, scoped per connection)
        const cwItems = (window.IPTV.Storage && window.IPTV.CatalogStore.getConnection())
            ? window.IPTV.Storage.getWatchProgress(window.IPTV.CatalogStore.getConnection())
            : [];
        if (cwItems && cwItems.length > 0) {
            this._addContinueWatchingRow(cwItems);
        }

        // Live TV Row (first 25 channels)
        if (liveChannels && liveChannels.length > 0) {
            this._addRow('Live Channels', liveChannels.slice(0, 25), 'live');
        }

        // Popular Movies Row (first 25 movies)
        if (movies && movies.length > 0) {
            this._addRow('Popular Movies', movies.slice(0, 25), 'movie');
        }

        // Trending Series Row (first 25 series)
        if (series && series.length > 0) {
            this._addRow('Trending Series', series.slice(0, 25), 'series');
        }
    },

    _fmtRemaining(sec) {
        if (!sec || sec <= 0 || isNaN(sec)) return '';
        const m = Math.round(sec / 60);
        // Rounding a few seconds down to "0m left" reads as a bug, so say what is true.
        if (m < 1) return 'Less than a minute left';
        if (m < 60) return `${m}m left`;
        const h = Math.floor(m / 60);
        const remM = m % 60;
        return remM > 0 ? `${h}h ${remM}m left` : `${h}h left`;
    },

    _fmtTime(sec) {
        if (window.IPTV.PlayerOsd && typeof window.IPTV.PlayerOsd.fmtTime === 'function') {
            return window.IPTV.PlayerOsd.fmtTime(sec);
        }
        if (isNaN(sec) || sec < 0) return '00:00';
        const total = Math.floor(sec);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        if (h > 0) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    },

    _addContinueWatchingRow(items) {
        const row = document.createElement('div');
        row.className = 'content-row continue-watching-row';

        const h = document.createElement('h3');
        h.textContent = 'Continue Watching';
        row.appendChild(h);

        const scroll = document.createElement('div');
        scroll.className = 'row-scroll';

        const frag = document.createDocumentFragment();
        items.forEach((record, idx) => {
            const remaining = Math.max(0, (record.duration || 0) - (record.position || 0));
            const remStr = this._fmtRemaining(remaining);
            let subText = remStr;
            if (record.type === 'series' && record.seasonNum && record.episodeNum) {
                if (record.position === 0) {
                    subText = `Next: S${record.seasonNum} E${record.episodeNum}`;
                } else {
                    subText = remStr ? `S${record.seasonNum} E${record.episodeNum} · ${remStr}` : `S${record.seasonNum} E${record.episodeNum}`;
                }
            }

            const card = window.IPTV.Card.create(record, record.type, {
                isFavorite: window.IPTV.CatalogStore.isFavorite(record),
                progress: { position: record.position, duration: record.duration },
                subtitle: subText,
                eager: idx < 6,
                onClick: (item, type) => this.showResumeModal(record, card)
            });
            frag.appendChild(card);
        });
        scroll.appendChild(frag);

        row.appendChild(scroll);
        this.rowsContainer.appendChild(row);
    },

    _addRow(title, items, type) {
        const row = document.createElement('div');
        row.className = 'content-row';

        const h = document.createElement('h3');
        h.textContent = title;
        row.appendChild(h);

        const scroll = document.createElement('div');
        scroll.className = 'row-scroll';

        const frag = document.createDocumentFragment();
        items.forEach((item, idx) => {
            const card = window.IPTV.Card.create(item, type, {
                isFavorite: window.IPTV.CatalogStore.isFavorite(item),
                eager: idx < 6,
                onClick: (selectedItem, itemType) => this.app.onItemClick(selectedItem, itemType)
            });
            frag.appendChild(card);
        });
        scroll.appendChild(frag);

        row.appendChild(scroll);
        this.rowsContainer.appendChild(row);
    }
};
