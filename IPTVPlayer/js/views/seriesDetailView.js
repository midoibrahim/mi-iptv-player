/* ============================================================
   IPTV Player — Series Detail View Component
   Shows poster, metadata, season selector tabs & episodes
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.SeriesDetailView = {
    init(app) {
        this.app = app;
        this.screen = document.getElementById('series-detail-screen');
        const backBtn = document.getElementById('series-back-btn');
        if (backBtn) {
            backBtn.addEventListener('click', () => this.close());
        }
        const favBtn = document.getElementById('series-fav-btn');
        if (favBtn) {
            favBtn.addEventListener('click', () => {
                if (this.currentSeries) {
                    window.IPTV.CatalogStore.toggleFavorite(this.currentSeries);
                    this.updateFavoriteState();
                }
            });
        }

        this._ensureDownloadAllButton();
    },

    /**
     * Creates (once) and wires the "Download Series" button that desktop builds show in the
     * header. The handler is assigned, not added, so init and every later update cannot both
     * fire the download.
     */
    _ensureDownloadAllButton() {
        if (!window.IPTV.DownloadManager || !window.IPTV.DownloadManager.isDesktop) return null;
        const header = this.screen ? this.screen.querySelector('.series-detail-header') : null;
        let dlAllBtn = document.getElementById('series-download-all-btn');
        if (!dlAllBtn) {
            if (!header) return null;
            dlAllBtn = document.createElement('button');
            dlAllBtn.id = 'series-download-all-btn';
            dlAllBtn.className = 'btn-ghost';
            dlAllBtn.tabIndex = 0;
            dlAllBtn.title = 'Download All Episodes in this Series';
            const dlIcon = window.IPTV.Icons ? window.IPTV.Icons.get('download') : '⬇';
            dlAllBtn.innerHTML = '<span class="btn-icon">' + dlIcon + '</span> <span>Download Series</span>';
            header.appendChild(dlAllBtn);
        }
        dlAllBtn.onclick = (e) => {
            e.stopPropagation();
            if (this.currentSeries && this.seasonsData) {
                window.IPTV.DownloadManager.downloadEntireSeries(this.currentSeries, this.seasonsData);
            }
        };
        return dlAllBtn;
    },

    updateFavoriteState() {
        const favBtn = document.getElementById('series-fav-btn');
        const favText = document.getElementById('series-fav-text');
        if (!favBtn || !this.currentSeries) return;
        const isFav = window.IPTV.CatalogStore.isFavorite(this.currentSeries);
        favBtn.classList.toggle('active', isFav);
        if (favText) {
            favText.textContent = isFav ? 'Remove from Favorites' : 'Add to Favorites';
        }
    },

    async open(item) {
        this.lastFocusedElement = document.activeElement;
        this.app.showLoading('Loading series details...');
        try {
            const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
            const { seriesInfo, seasonsData } = await window.IPTV.XtreamService.loadSeriesSeasons(conn, item);

            this.currentSeries = seriesInfo;
            this.app.hideLoading();
            this.renderScreen(seriesInfo, seasonsData);
        } catch(err) {
            this.app.hideLoading();
            window.IPTV.EventBus.toast('Failed to load series details');
            console.error('Series detail error:', err);
        }
    },

    renderScreen(seriesInfo, seasonsData) {
        this.currentSeries = seriesInfo;
        this.seasonsData = seasonsData;
        document.getElementById('series-title').textContent = seriesInfo.name;
        this.updateFavoriteState();
        
        const posterEl = document.getElementById('series-poster');
        if (window.IPTV.Images && typeof window.IPTV.Images.cancel === 'function') {
            window.IPTV.Images.cancel(posterEl);
        }
        posterEl.style.display = seriesInfo.poster ? 'block' : 'none';
        if (seriesInfo.poster && window.IPTV.Images) {
            if (typeof window.IPTV.Images.direct === 'function') {
                window.IPTV.Images.direct(posterEl, seriesInfo.poster, null, function() { posterEl.style.display = 'none'; });
            } else {
                window.IPTV.Images.attach(posterEl, seriesInfo.poster, null, function() { posterEl.style.display = 'none'; });
            }
        } else {
            posterEl.src = seriesInfo.poster || '';
            posterEl.onerror = function() { this.style.display = 'none'; };
        }

        const yearEl = document.getElementById('series-year');
        yearEl.textContent = seriesInfo.year ? `Year: ${seriesInfo.year}` : '';
        yearEl.style.display = seriesInfo.year ? 'inline-flex' : 'none';

        const ratingEl = document.getElementById('series-rating');
        if (seriesInfo.rating) {
            const starIcon = window.IPTV.Icons ? window.IPTV.Icons.get('star', 'badge-star-svg') : '';
            ratingEl.innerHTML = starIcon + '<span>' + String(seriesInfo.rating) + '</span>';
            ratingEl.style.display = 'inline-flex';
        } else {
            ratingEl.innerHTML = '';
            ratingEl.style.display = 'none';
        }

        const catEl = document.getElementById('series-category');
        catEl.textContent = seriesInfo.category || '';
        catEl.style.display = seriesInfo.category ? 'inline-flex' : 'none';

        document.getElementById('series-plot').textContent = seriesInfo.plot || 'No description available.';

        // Series Download All button: created on first open, after that only its visibility moves.
        const dlAllBtn = this._ensureDownloadAllButton();
        if (dlAllBtn) {
            const hasEpisodes = seasonsData && Object.keys(seasonsData).some(k => Array.isArray(seasonsData[k]) && seasonsData[k].length > 0);
            dlAllBtn.style.display = hasEpisodes ? 'inline-flex' : 'none';
        }

        // Seasons tabs
        const tabsContainer = document.getElementById('series-seasons-tabs');
        const episodesGrid = document.getElementById('series-episodes-list');
        tabsContainer.innerHTML = '';
        episodesGrid.innerHTML = '';

        const seasonKeys = Object.keys(seasonsData).sort((a, b) => Number(a) - Number(b));

        if (seasonKeys.length === 0) {
            episodesGrid.innerHTML = '<p class="empty-state">No episodes available for this series.</p>';
        } else {
            seasonKeys.forEach((seasonNum, index) => {
                const btn = document.createElement('button');
                btn.className = `season-tab-btn ${index === 0 ? 'active' : ''}`;
                btn.textContent = `Season ${seasonNum}`;
                btn.tabIndex = 0;
                btn.addEventListener('click', () => {
                    tabsContainer.querySelectorAll('.season-tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    this.renderEpisodesList(seriesInfo, seasonsData[seasonNum], seasonNum);
                });
                tabsContainer.appendChild(btn);
            });

            // Render first season by default
            this.renderEpisodesList(seriesInfo, seasonsData[seasonKeys[0]], seasonKeys[0]);
        }

        // Show series detail screen
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        this.screen.classList.add('active');
        this.screen.scrollTop = 0;

        setTimeout(() => {
            const firstTarget = this.screen.querySelector('.season-tab-btn.active, .episode-card, #series-fav-btn, #series-back-btn');
            if (firstTarget && window.IPTV.SpatialNav) {
                window.IPTV.SpatialNav.focusElement(firstTarget);
            } else if (firstTarget) {
                firstTarget.focus();
            }
            this.screen.scrollTop = 0;
        }, 60);
    },

    _formatEpisodeTitle(rawTitle, seriesName, seasonNum, epNum) {
        return window.IPTV.XtreamService.formatEpisodeTitle(rawTitle, seriesName, seasonNum, epNum);
    },

    buildEpisodePlayItem(connection, seriesInfo, seasonsData, seasonNum, epIndex) {
        return window.IPTV.XtreamService.buildEpisodePlayItem(connection, seriesInfo, seasonsData, seasonNum, epIndex);
    },

    renderEpisodesList(seriesInfo, episodes, seasonNum) {
        this.currentSeasonNum = String(seasonNum);
        const grid = document.getElementById('series-episodes-list');
        if (window.IPTV.Images && typeof window.IPTV.Images.cancelSubtree === 'function') {
            window.IPTV.Images.cancelSubtree(grid);
        }
        grid.innerHTML = '';

        if (window.IPTV.DownloadManager && window.IPTV.DownloadManager.isDesktop) {
            const epContainer = grid ? grid.parentElement : null;
            if (epContainer) {
                let seasonHeader = epContainer.querySelector('.episodes-header-row');
                let h3 = epContainer.querySelector('h3');
                if (!seasonHeader && h3) {
                    seasonHeader = document.createElement('div');
                    seasonHeader.className = 'episodes-header-row';
                    h3.parentNode.insertBefore(seasonHeader, h3);
                    seasonHeader.appendChild(h3);
                }
                if (seasonHeader) {
                    let sDlBtn = document.getElementById('season-download-btn');
                    if (!sDlBtn) {
                        sDlBtn = document.createElement('button');
                        sDlBtn.id = 'season-download-btn';
                        sDlBtn.className = 'btn-ghost';
                        sDlBtn.tabIndex = 0;
                        seasonHeader.appendChild(sDlBtn);
                    }
                    const dlIcon = window.IPTV.Icons ? window.IPTV.Icons.get('download') : '⬇';
                    sDlBtn.innerHTML = '<span class="btn-icon">' + dlIcon + '</span> <span>Download Season ' + seasonNum + '</span>';
                    sDlBtn.onclick = (e) => {
                        e.stopPropagation();
                        window.IPTV.DownloadManager.downloadSeason(seriesInfo, seasonNum, episodes);
                    };
                    sDlBtn.style.display = (episodes && episodes.length > 0) ? 'inline-flex' : 'none';
                }
            }
        }

        if (!episodes || !Array.isArray(episodes) || episodes.length === 0) {
            grid.innerHTML = '<p class="empty-state">No episodes in this season.</p>';
            return;
        }

        const frag = document.createDocumentFragment();
        const playIconHtml = window.IPTV.Icons ? window.IPTV.Icons.get('play', 'ep-play-svg') : '▶';

        episodes.forEach((ep, epIndex) => {
            const card = document.createElement('div');
            card.className = 'episode-card';
            card.tabIndex = 0;
            card.dataset.episodeId = String(ep.id || '');
            const epRecId = `ep_${seriesInfo.id}_${ep.id}`;
            card.dataset.episodeRecordId = epRecId;

            const epNum = ep.episode_num || ep.episode || (epIndex + 1);
            const thumb = (ep.info && ep.info.movie_image) || (ep.info && ep.info.cover) || seriesInfo.poster || '';
            const epTitle = this._formatEpisodeTitle(ep.title, seriesInfo.name, seasonNum, epNum);
            const epNumStr = `S${seasonNum} E${epNum}`;

            const thumbContainer = document.createElement('div');
            thumbContainer.className = 'episode-thumb-container';
            if (thumb) {
                const img = document.createElement('img');
                img.className = 'episode-thumb';
                img.alt = '';
                img.decoding = 'async';
                img.loading = 'lazy';
                const hideThumb = function() { img.style.display = 'none'; };
                if (window.IPTV.Images && typeof window.IPTV.Images.direct === 'function') {
                    window.IPTV.Images.direct(img, thumb, null, hideThumb);
                } else if (window.IPTV.Images) {
                    window.IPTV.Images.attach(img, thumb, null, hideThumb);
                } else {
                    img.onerror = hideThumb;
                    img.src = thumb;
                }
                thumbContainer.appendChild(img);
            }
            const playIcon = document.createElement('div');
            playIcon.className = 'episode-play-icon';
            playIcon.innerHTML = playIconHtml;
            thumbContainer.appendChild(playIcon);

            // Watch progress on the episode card itself (it used to show only in Continue Watching).
            const watchedPct = this._getEpisodeProgressPercent(seriesInfo, seasonNum, ep, epNum);
            if (watchedPct > 0) {
                const progressBar = document.createElement('div');
                progressBar.className = 'episode-progress';
                progressBar.title = `${watchedPct}% watched`;
                const fill = document.createElement('span');
                fill.style.width = `${watchedPct}%`;
                progressBar.appendChild(fill);
                thumbContainer.appendChild(progressBar);
            }

            if (window.IPTV.DownloadManager && window.IPTV.DownloadManager.isDesktop) {
                const epDlBtn = document.createElement('button');
                epDlBtn.className = 'ep-download-btn';
                epDlBtn.tabIndex = 0;
                epDlBtn.title = 'Download Episode to PC';
                epDlBtn.innerHTML = window.IPTV.Icons ? window.IPTV.Icons.get('download') : '⬇';

                const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
                const epStreamUrl = window.IPTV.XtreamService
                    ? window.IPTV.XtreamService.resolveEpisodeUrl(conn, ep)
                    : (ep.url || '');
                card.dataset.episodeUrl = epStreamUrl || '';
                const epLookup = { id: epRecId, url: epStreamUrl, seriesName: seriesInfo.name, season: seasonNum, episode: epNum };
                if (window.IPTV.DownloadManager.isCompleted(epLookup) || window.IPTV.DownloadManager.isCompleted(epRecId) || window.IPTV.DownloadManager.isCompleted(String(ep.id))) {
                    epDlBtn.classList.add('downloaded');
                    epDlBtn.title = 'Downloaded to PC';
                    epDlBtn.innerHTML = window.IPTV.Icons ? window.IPTV.Icons.get('check') : '✓';
                } else if (window.IPTV.DownloadManager.isDownloading(epStreamUrl) || window.IPTV.DownloadManager.isDownloading(epRecId)) {
                    epDlBtn.classList.add('downloading');
                    epDlBtn.title = 'Downloading...';
                }

                epDlBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    window.IPTV.DownloadManager.downloadEpisode(seriesInfo, ep, seasonNum, epIndex);
                });
                thumbContainer.appendChild(epDlBtn);
            }

            const infoDiv = document.createElement('div');
            infoDiv.className = 'episode-info';
            const numSpan = document.createElement('span');
            numSpan.className = 'episode-number';
            numSpan.textContent = epNumStr;
            const titleH4 = document.createElement('h4');
            titleH4.className = 'episode-title';
            titleH4.textContent = epTitle;
            infoDiv.appendChild(numSpan);
            infoDiv.appendChild(titleH4);

            if (ep.info && ep.info.plot) {
                const plotP = document.createElement('p');
                plotP.className = 'episode-plot';
                plotP.textContent = ep.info.plot;
                infoDiv.appendChild(plotP);
            }

            card.appendChild(thumbContainer);
            card.appendChild(infoDiv);

            card.addEventListener('click', () => {
                const playItem = this.buildEpisodePlayItem(
                    window.IPTV.CatalogStore.getConnection(),
                    seriesInfo,
                    this.seasonsData,
                    seasonNum,
                    epIndex
                );
                if (!playItem) {
                    window.IPTV.EventBus.toast('No episode stream URL available');
                    return;
                }
                this.app.playerService.play(playItem);
            });

            frag.appendChild(card);
        });
        grid.appendChild(frag);
    },

    _getEpisodeProgressPercent(seriesInfo, seasonNum, ep, epNum) {
        try {
            const conn = window.IPTV.CatalogStore ? window.IPTV.CatalogStore.getConnection() : null;
            if (!conn || !window.IPTV.Storage || typeof window.IPTV.Storage.getWatchProgress !== 'function') return 0;
            const list = window.IPTV.Storage.getWatchProgress(conn) || [];
            const seriesId = seriesInfo ? String(seriesInfo.id) : '';
            for (let i = 0; i < list.length; i++) {
                const rec = list[i];
                if (!rec || String(rec.seriesId) !== seriesId) continue;
                if (String(rec.seasonNum) !== String(seasonNum)) continue;
                const sameEpisode = (ep && ep.id && String(rec.episodeId) === String(ep.id)) ||
                    String(rec.episodeNum) === String(epNum);
                if (!sameEpisode || !rec.duration) continue;
                const pct = Math.round((rec.position / rec.duration) * 100);
                return Math.max(0, Math.min(100, pct));
            }
        } catch (e) {}
        return 0;
    },

    focusEpisodeCard(seasonNum, episodeId) {
        if (!this.screen || !this.screen.classList.contains('active')) return;

        // If the active season tab differs from the requested season, switch tabs
        if (seasonNum && this.currentSeasonNum !== String(seasonNum)) {
            const tabsContainer = document.getElementById('series-seasons-tabs');
            if (tabsContainer) {
                const tabs = Array.from(tabsContainer.querySelectorAll('.season-tab-btn'));
                const targetTab = tabs.find(t => t.textContent.trim() === `Season ${seasonNum}`);
                if (targetTab) {
                    tabs.forEach(b => b.classList.remove('active'));
                    targetTab.classList.add('active');
                    if (this.currentSeries && this.seasonsData && this.seasonsData[String(seasonNum)]) {
                        this.renderEpisodesList(this.currentSeries, this.seasonsData[String(seasonNum)], seasonNum);
                    }
                }
            }
        }

        // Focus the specific episode card
        if (episodeId) {
            const card = this.screen.querySelector(`.episode-card[data-episode-id="${String(episodeId)}"]`);
            if (card) {
                if (window.IPTV.SpatialNav) {
                    window.IPTV.SpatialNav.focusElement(card);
                } else {
                    card.focus();
                }
                try { card.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch(e) {}
                return;
            }
        }

        // Fallback to last focused element
        if (this.lastFocusedElement && document.contains(this.lastFocusedElement)) {
            setTimeout(() => {
                try { this.lastFocusedElement.focus(); } catch(e) {}
            }, 60);
        }
    },

    close(restoreFocus = true) {
        if (this.screen) this.screen.classList.remove('active');
        if (window.IPTV.Card && typeof window.IPTV.Card.clearLazyQueue === 'function') {
            window.IPTV.Card.clearLazyQueue();
        }
        const tabsContainer = document.getElementById('series-seasons-tabs');
        if (tabsContainer) tabsContainer.innerHTML = '';
        const episodesGrid = document.getElementById('series-episodes-list');
        if (episodesGrid) {
            if (window.IPTV.Images && typeof window.IPTV.Images.cancelSubtree === 'function') {
                window.IPTV.Images.cancelSubtree(episodesGrid);
            }
            episodesGrid.innerHTML = '';
        }
        const posterEl = document.getElementById('series-poster');
        if (posterEl) {
            if (window.IPTV.Images && typeof window.IPTV.Images.cancel === 'function') {
                window.IPTV.Images.cancel(posterEl);
            }
            if (typeof posterEl.removeAttribute === 'function') posterEl.removeAttribute('src');
            posterEl.style.display = 'none';
        }
        this.currentSeries = null;
        this.seasonsData = null;

        const mainShell = document.getElementById('main-shell');
        if (mainShell) mainShell.classList.add('active');

        if (restoreFocus && this.lastFocusedElement && document.contains(this.lastFocusedElement)) {
            setTimeout(() => {
                try { this.lastFocusedElement.focus(); } catch(e) {}
            }, 60);
        }
    }
};
