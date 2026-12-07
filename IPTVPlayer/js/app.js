/* ============================================================
   IPTV Player — Main Application Controller (Mediator)
   Orchestrates core engines, services, reusable components & views
   Target: LG webOS TV / Modern CTV
   ============================================================ */

window.IPTV = window.IPTV || {};

class IPTVApp {
    constructor() {
        this.store = window.IPTV.CatalogStore;
        this.currentSection = 'home';
        this.currentChannelIndex = -1;

        // Subsystems & Views
        this.playerService = window.IPTV.PlayerService;
        this.loginView = window.IPTV.LoginView;
        this.homeView = window.IPTV.HomeView;
        this.seriesDetailView = window.IPTV.SeriesDetailView;
        this.movieDetailView = window.IPTV.MovieDetailView;
        this.searchView = window.IPTV.SearchView;
        this.settingsView = window.IPTV.SettingsView;

        // Reusable Browse Views & Section Lifecycle Hooks
        this.browseViews = {};
        this.sectionHooks = {};

        this._init();
    }

    _init() {
        this._initTvShell();
        if (window.IPTV.EventBus) {
            window.IPTV.EventBus.on('ui:toast', ({ message, duration }) => this.toast(message, duration));
        }
        if (window.IPTV.EventBus) {
            window.IPTV.EventBus.on('session:disconnect', () => this.disconnect());
        }
        // 1. Initialize Platform, Theme & Settings
        if (window.IPTV.Platform) {
            window.IPTV.Platform.init();
        }
        window.IPTV.ThemeManager.init();
        if (this.store) {
            this.store.init();
        }

        // Initialize Desktop Download Manager early so isDesktop is true for all views
        if (window.IPTV.DownloadManager) {
            window.IPTV.DownloadManager.init(this);
        }

        // 2. Initialize Subsystems
        this.playerService.init(this);
        this.seriesDetailView.init(this);
        if (this.movieDetailView) this.movieDetailView.init(this);
        this.searchView.init(this);
        this.settingsView.init(this);
        this.homeView.init(this);

        // 3. Initialize Reusable Browse Views (Live TV, Movies, Series)
        this.browseViews.live = new window.IPTV.BrowseView('live', {
            title: 'Live TV',
            cardType: 'live',
            unitName: 'channels',
            app: this
        });

        this.browseViews.movies = new window.IPTV.BrowseView('movies', {
            title: 'Movies',
            cardType: 'movie',
            unitName: 'movies',
            app: this
        });

        this.browseViews.series = new window.IPTV.BrowseView('series', {
            title: 'Series',
            cardType: 'series',
            unitName: 'series',
            app: this
        });

        // Register section lifecycle hooks (OCP)
        ['live', 'movies', 'series'].forEach(sec => {
            this.registerSectionHook(sec, () => {
                if (this.browseViews[sec]) this.browseViews[sec].ensureRendered();
            });
        });
        this.registerSectionHook('favorites', () => this.renderFavorites());
        this.registerSectionHook('downloads', () => {
            if (window.IPTV.DownloadManager) window.IPTV.DownloadManager._refreshData();
        });

        // 4. Initialize Navigation, BackStack & Remote Controls
        this._bindNavigation();
        this._registerBackGuards();
        window.IPTV.KeyHandler.init(this);

        // 5. Initialize Login/Profiles View
        if (window.IPTV.TvServer) {
            window.IPTV.TvServer.stop();
        }
        this.loginView.init(this);
    }

    /**
     * TV shell: the nav is a top bar over full-bleed art instead of a permanent left rail, and
     * the poster you are on becomes a wash behind the page. Both are cheap: one class, one
     * layer, no per-frame work.
     */
    _initTvShell() {
        const P = window.IPTV.Platform;
        // A browser also reports webOS (the bundled library defines window.webOS everywhere),
        // so the shell needs a real TV: the webOS user agent or its native globals, or Tizen.
        // Desktop and the plain web build keep the rail, which is what a mouse wants.
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
        const isTv = Boolean(P && (
            (typeof P.isWebOS === 'function' && P.isWebOS() &&
                (/Web0S|webOS[.]TV|NetCast|LG Browser/i.test(ua) || window.webOSSystem || window.PalmSystem)) ||
            (typeof P.isTizen === 'function' && P.isTizen())
        ));
        if (!isTv) return;
        document.documentElement.classList.add('tv-shell');

        // The bar's height is a fact about this TV, not a constant: fonts, safe areas and the
        // platform's own chrome all move it. Every view's top padding is derived from this.
        const syncBarHeight = () => {
            const nav = document.getElementById('side-nav');
            if (!nav) return;
            const h = Math.round(nav.getBoundingClientRect().height || 0);
            if (h > 0) document.documentElement.style.setProperty('--tv-bar-h', h + 'px');
        };
        syncBarHeight();
        window.addEventListener('resize', syncBarHeight);
        setTimeout(syncBarHeight, 400);
        setTimeout(syncBarHeight, 1500);

        const shell = document.getElementById('main-shell');
        if (!shell) return;
        const spot = document.createElement('div');
        spot.className = 'spotlight';
        spot.setAttribute('aria-hidden', 'true');
        shell.insertBefore(spot, shell.firstChild);

        let last = '';
        document.addEventListener('focusin', (e) => {
            const t = e.target;
            const card = t && t.closest ? t.closest('.card') : null;
            if (!card) return;
            const img = card._img;
            const src = img && (img.__diskUrl || img.currentSrc || img.src);
            if (!src || src === last) return;
            last = src;
            const safeSrc = String(src).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            spot.style.backgroundImage = 'url("' + safeSrc + '")';
            spot.classList.add('is-on');
        }, true);
    }

    _bindNavigation() {
        // Side rail navigation items (focus transfer and side-nav collapse happen cleanly inside navigateTo)
        document.querySelectorAll('.nav-item[data-section]').forEach(item => {
            item.addEventListener('click', () => {
                this.navigateTo(item.dataset.section);
            });
        });
    }

    registerSectionHook(section, onActivate) {
        if (section && typeof onActivate === 'function') {
            this.sectionHooks[section] = onActivate;
        }
    }

    navigateTo(section, pushHistory = true) {
        const contentArea = document.getElementById('content-area');
        const prevSectionName = this.currentSection;
        const prevSec = prevSectionName ? document.getElementById(`section-${prevSectionName}`) : null;
        if (prevSec && contentArea) {
            prevSec._savedScrollTop = contentArea.scrollTop;
        }

        // On Smart TVs, release inactive BrowseView poster grids to keep RAM low
        const P = window.IPTV && window.IPTV.Platform;
        const isTv = Boolean(P && ((typeof P.isWebOS === 'function' && P.isWebOS()) || (typeof P.isTizen === 'function' && P.isTizen())));
        if (isTv && prevSectionName && prevSectionName !== section && this.browseViews && this.browseViews[prevSectionName] && typeof this.browseViews[prevSectionName].releaseContentDom === 'function') {
            this.browseViews[prevSectionName].releaseContentDom();
        }

        this.currentSection = section;

        // Collapse side navigation immediately for snappy section transition
        const sideNav = document.getElementById('side-nav');
        if (sideNav) sideNav.classList.remove('expanded');

        // Update nav items
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const navItem = document.querySelector(`.nav-item[data-section="${section}"]`);
        if (navItem) navItem.classList.add('active');

        // Update active section
        document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
        const sec = document.getElementById(`section-${section}`);
        if (sec) {
            sec.classList.add('active');

            if (typeof this.sectionHooks[section] === 'function') {
                this.sectionHooks[section]();
            }

            if (window.IPTV.Images && typeof window.IPTV.Images.reprioritize === 'function') {
                window.IPTV.Images.reprioritize();
            }

            // Restore section scroll position (or default to top)
            if (contentArea) {
                contentArea.scrollTop = typeof sec._savedScrollTop === 'number' ? sec._savedScrollTop : 0;
            }

            // Focus section on next animation frame (snappy 16ms instead of 60ms+80ms double timers)
            const focusSectionTarget = () => {
                if (!sec.classList.contains('active')) return;
                const curActive = document.activeElement;
                if (curActive && sec.contains(curActive) &&
                    (curActive.tagName === 'INPUT' || curActive.tagName === 'TEXTAREA') && !curActive.readOnly) {
                    return;
                }
                const activeRoot = window.IPTV.SpatialNav ? window.IPTV.SpatialNav.getActiveRoot() : document.body;
                let target = null;
                if (sec._lastFocusedEl && document.contains(sec._lastFocusedEl) && sec._lastFocusedEl.tagName !== 'INPUT' &&
                    (!window.IPTV.SpatialNav || window.IPTV.SpatialNav.isFocusable(sec._lastFocusedEl, activeRoot))) {
                    target = sec._lastFocusedEl;
                }
                // A failed section has only its Retry panel to act on, so the D-pad lands there
                // instead of on an empty category list.
                if (!target) {
                    target = sec.querySelector('.browse-content .error-state-retry');
                }
                if (!target) {
                    target = sec.querySelector('.category-item.active, .category-item, .card, .theme-swatch-card.active, .btn-primary, button:not([disabled])')
                        || Array.from(sec.querySelectorAll('[tabindex="0"], button, select')).find(el => el.tagName !== 'INPUT');
                }
                if (target) {
                    if (window.IPTV.SpatialNav) {
                        window.IPTV.SpatialNav.focusElement(target);
                    } else {
                        target.focus();
                    }
                }
            };
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(focusSectionTarget);
            } else {
                setTimeout(focusSectionTarget, 16);
            }
        }
    }

    _registerBackGuards() {
        const bs = window.IPTV.BackStack;
        if (!bs) return;

        bs.register({
            id: 'continue-watching-modal',
            priority: 60,
            isActive: () => {
                const m = document.getElementById('continue-watching-modal');
                return Boolean(m && !m.classList.contains('hidden'));
            },
            onBack: () => {
                if (this.homeView && typeof this.homeView.closeResumeModal === 'function') {
                    this.homeView.closeResumeModal();
                } else {
                    const m = document.getElementById('continue-watching-modal');
                    if (m) m.classList.add('hidden');
                }
            }
        });

        bs.register({
            id: 'profile-delete-modal',
            priority: 50,
            isActive: () => {
                const m = document.getElementById('profile-delete-modal');
                return Boolean(m && !m.classList.contains('hidden'));
            },
            onBack: () => {
                if (this.loginView && typeof this.loginView.closeDeleteModal === 'function') {
                    this.loginView.closeDeleteModal();
                } else {
                    const m = document.getElementById('profile-delete-modal');
                    if (m) m.classList.add('hidden');
                }
            }
        });

        bs.register({
            id: 'player-screen',
            priority: 40,
            isActive: () => {
                const playerScreen = document.getElementById('player-screen');
                return Boolean(
                    (this.playerService && this.playerService.isVisible()) ||
                    (playerScreen && playerScreen.classList.contains('active')) ||
                    document.body.classList.contains('player-active')
                );
            },
            onBack: () => {
                if (this.playerService && this.playerService.isChannelDrawerOpen) {
                    this.playerService.closeChannelDrawer();
                    return;
                }
                if (this.playerService) {
                    this.playerService.close();
                } else {
                    const playerScreen = document.getElementById('player-screen');
                    if (playerScreen) playerScreen.classList.remove('active');
                    document.body.classList.remove('player-active');
                }
            }
        });

        bs.register({
            id: 'movie-detail-screen',
            priority: 35,
            isActive: () => {
                const s = document.getElementById('movie-detail-screen');
                return Boolean(s && s.classList.contains('active'));
            },
            onBack: () => {
                this.movieDetailView.close();
            }
        });

        bs.register({
            id: 'series-detail-screen',
            priority: 30,
            isActive: () => {
                const s = document.getElementById('series-detail-screen');
                return Boolean(s && s.classList.contains('active'));
            },
            onBack: () => {
                this.seriesDetailView.close();
            }
        });

        bs.register({
            id: 'login-form-page',
            priority: 20,
            isActive: () => {
                const f = document.getElementById('login-form-page');
                return Boolean(f && f.classList.contains('active'));
            },
            onBack: () => {
                this.loginView.showProfilesPage();
            }
        });

        bs.register({
            id: 'main-shell',
            priority: 10,
            isActive: () => {
                const m = document.getElementById('main-shell');
                return Boolean(m && m.classList.contains('active'));
            },
            onBack: () => this._backFromMainShell()
        });

        // TV shell only: Back is the shortcut to the top bar. From anywhere in the content it
        // moves focus to the menu without changing section; a second Back then does what Back
        // always did (Home, then the profile picker). Priority sits above main-shell and below
        // the player, the detail screens, the modals and the login page, so every existing Back
        // meaning keeps working.
        if (document.documentElement.classList.contains('tv-shell')) {
            bs.register({
                id: 'tv-topbar-back',
                priority: 15,
                isActive: () => {
                    const m = document.getElementById('main-shell');
                    return Boolean(m && m.classList.contains('active'));
                },
                onBack: () => {
                    const nav = document.getElementById('side-nav');
                    if (nav && nav.contains(document.activeElement)) {
                        this._backFromMainShell();
                        return;
                    }
                    const item = nav && (nav.querySelector('.nav-item.active') || nav.querySelector('.nav-item'));
                    if (item && window.IPTV.SpatialNav) {
                        window.IPTV.SpatialNav.focusElement(item);
                    }
                }
            });
        }
    }

    /** Back with the main shell showing: Home from any section, then back to the profiles. */
    _backFromMainShell() {
        if (this.currentSection !== 'home') {
            this.navigateTo('home', false);
            return;
        }
        if (this.loginView) {
            this.loginView.showProfilesPage();
        }
        const mainShell = document.getElementById('main-shell');
        if (mainShell) mainShell.classList.remove('active');
        const loginScreen = document.getElementById('login-screen');
        if (loginScreen) {
            loginScreen.classList.add('active');
            setTimeout(() => {
                const first = loginScreen.querySelector('.profile-card, .add-profile-card, button');
                if (first) first.focus();
            }, 100);
        }
    }

    goBack() {
        if (window.IPTV.BackStack && window.IPTV.BackStack.handleBack()) {
            return true;
        }
        window.IPTV.KeyHandler.exitApp();
        return false;
    }

    disconnect() {
        window.IPTV.Storage.clearConnection();
        this.store.clear();
        if (window.IPTV.Card && typeof window.IPTV.Card.clearLazyQueue === 'function') {
            window.IPTV.Card.clearLazyQueue();
        }
        ['live', 'movies', 'series'].forEach(key => {
            if (this.browseViews[key] && typeof this.browseViews[key].clear === 'function') {
                this.browseViews[key].clear();
            }
        });
        ['home-rows', 'search-results', 'favorites-content'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '';
        });
        if (this.seriesDetailView && typeof this.seriesDetailView.close === 'function') {
            this.seriesDetailView.close(false);
        }
        if (this.movieDetailView && typeof this.movieDetailView.close === 'function') {
            this.movieDetailView.close(false);
        }
        const mainShell = document.getElementById('main-shell');
        const loginScreen = document.getElementById('login-screen');
        if (mainShell) mainShell.classList.remove('active');
        if (loginScreen) loginScreen.classList.add('active');
        if (this.loginView) this.loginView.renderProfiles();
        this.toast('Disconnected from server');
    }

    _applyCatalogData(conn, data, navigateHome = true) {
        this.store.setCatalog(conn, data);

        const navUser = document.getElementById('nav-user-info');
        if (navUser) {
            navUser.textContent = (data.userInfo && data.userInfo.username) ? data.userInfo.username : (conn.name || '');
        }

        // Switch to main shell
        document.getElementById('login-screen').classList.remove('active');
        document.getElementById('main-shell').classList.add('active');

        // Populate Sub-views
        this.homeView.render(this.store.getLive(), this.store.getMovies(), this.store.getSeries());
        this._refreshBrowseViews();
        this.settingsView.updateInfo(conn);

        if (navigateHome) {
            this.navigateTo('home');
        }
    }

    _refreshBrowseViews(preserveState = false) {
        const cats = this.store.getCategories();
        const opts = preserveState ? { preserveState: true } : undefined;
        this.browseViews.live.setData(this.store.getLive(), cats.live, opts);
        this.browseViews.movies.setData(this.store.getMovies(), cats.movies, opts);
        this.browseViews.series.setData(this.store.getSeries(), cats.series, opts);
    }

    /**
     * Silent stale-cache revalidation. Large playlist download + parse + IndexedDB write +
     * browse re-bucketing all run on the renderer main thread, which is the same thread that
     * feeds MSE (Hls.js / mpegts.js run without workers). Doing it during playback causes
     * visible rebuffering, so both the fetch and the apply step wait until the player is closed.
     */
    _scheduleBackgroundRefresh(conn) {
        const isPlaying = () => Boolean(this.playerService && typeof this.playerService.isVisible === 'function' && this.playerService.isVisible());
        const run = () => {
            if (this.store.getConnection() !== conn) return;
            if (isPlaying()) {
                this._bgRefreshTimer = setTimeout(run, 30000);
                return;
            }
            this._fetchCatalogFromNetwork(conn, null).then((freshData) => {
                if (this.store.getConnection() !== conn || !freshData) return;
                const apply = () => {
                    if (this.store.getConnection() !== conn) return;
                    if (isPlaying()) {
                        this._bgRefreshTimer = setTimeout(apply, 15000);
                        return;
                    }
                    const nextCatalog = this.store.mergeFailedSections(freshData);
                    if (window.IPTV.CatalogCache) {
                        window.IPTV.CatalogCache.set(conn, nextCatalog);
                    }
                    this.store.setCatalog(conn, nextCatalog);
                    this._refreshBrowseViews(true);
                };
                apply();
            }).catch((bgErr) => {
                console.warn('Background catalog refresh skipped:', bgErr);
            });
        };
        clearTimeout(this._bgRefreshTimer);
        this._bgRefreshTimer = setTimeout(run, 20000);
    }

    async _fetchCatalogFromNetwork(conn, onProgress) {
        if (conn.type === 'xtream') {
            return window.IPTV.XtreamService.loadAll(conn, onProgress);
        }
        return window.IPTV.M3UParser.load(conn.url, onProgress);
    }

    /**
     * Says which catalog sections the provider did not answer for. The old behaviour was silence:
     * a timed-out list looked exactly like a provider with no movies.
     */
    _sectionLabel(section) {
        return section === 'live' ? 'Live TV' : (section === 'movies' ? 'Movies' : 'Series');
    }

    _warnFailedSections(failed) {
        if (!failed || !failed.length) return;
        const names = failed.map((s) => this._sectionLabel(s));
        console.warn('[App] Catalog sections did not load:', failed.join(', '));
        this.toast(names.join(' and ') + ' did not load from the provider.', 6000);
        // A toast is easy to miss and impossible to act on. Each failed section also gets an
        // in-place panel with a Retry that re-fetches without leaving the screen.
        failed.forEach((section) => {
            const view = this.browseViews && this.browseViews[section];
            if (view && typeof view.showError === 'function') {
                view.showError(this._sectionLabel(section) + ' did not load', () => this._retrySection(section));
            }
        });
    }

    async _retrySection(section) {
        const conn = this.store.getConnection();
        if (!conn) return;
        this.showLoading('Retrying ' + this._sectionLabel(section) + '…');
        try {
            const data = await this._fetchCatalogFromNetwork(conn, (msg) => this.setLoadingText(msg));
            this.hideLoading();
            const failed = (data && Array.isArray(data.failedSections)) ? data.failedSections : [];
            if (failed.indexOf(section) !== -1) {
                this._warnFailedSections([section]);
                this.toast(this._sectionLabel(section) + ' still did not load.', 5000);
                return;
            }
            this._applyCatalogData(conn, data, false);
            this.toast(this._sectionLabel(section) + ' loaded.', 3000);
        } catch (err) {
            this.hideLoading();
            this._warnFailedSections([section]);
            this.toast('Retry failed: ' + (err && err.message ? err.message : 'unknown error'), 5000);
        }
    }

    async connect(conn) {
        // Leaving the QR setup screen: stop remote polling and terminate the local setup server
        if (this.loginView && typeof this.loginView.stopRemotePolling === 'function') {
            this.loginView.stopRemotePolling();
        }
        this.store.setConnection(conn);
        this.showLoading('Connecting...');

        try {
            // 1. Check IndexedDB CatalogCache for instant (< 300ms) startup on repeat launches
            const cached = window.IPTV.CatalogCache ? await window.IPTV.CatalogCache.get(conn) : null;
            const hasCachedStreams = cached && (
                (cached.liveChannels && cached.liveChannels.length > 0) ||
                (cached.movies && cached.movies.length > 0) ||
                (cached.series && cached.series.length > 0)
            );

            if (hasCachedStreams) {
                window.IPTV.Storage.saveConnection(conn);
                this.hideLoading();
                this._applyCatalogData(conn, cached, true);

                const isCacheFresh = window.IPTV.CatalogCache &&
                    typeof window.IPTV.CatalogCache.isFresh === 'function' &&
                    window.IPTV.CatalogCache.isFresh(cached);
                if (!isCacheFresh) {
                    this._scheduleBackgroundRefresh(conn);
                }
                return;
            }

            // 2. Cold connect: fetch from network and populate cache
            const data = await this._fetchCatalogFromNetwork(conn, (msg) => this.setLoadingText(msg));
            window.IPTV.Storage.saveConnection(conn);
            const failed = (data && Array.isArray(data.failedSections)) ? data.failedSections : [];
            // Do not cache an incomplete catalog: a cache hit would skip the retry for its whole TTL.
            if (window.IPTV.CatalogCache && !failed.length) {
                window.IPTV.CatalogCache.set(conn, data);
            }
            this.hideLoading();
            this._applyCatalogData(conn, data, true);
            this._warnFailedSections(failed);
        } catch(err) {
            this.hideLoading();
            this.toast('Connection failed: ' + (err.message || 'Unknown error'));
            console.error('Connection error:', err);
        }
    }

    onItemClick(item, type) {
        if (!item) return;
        const resolvedType = type || item.type || (item.series_id ? 'series' : 'live');

        // 1. Series check (O(1))
        if (resolvedType === 'series') {
            item.type = 'series';
            this.seriesDetailView.open(item);
            return;
        }

        // 2. Movie check (O(1))
        if (resolvedType === 'movies' || resolvedType === 'movie') {
            item.type = 'movie';
            // Detail first, matching the IPTVnator TV build: the poster, chips and plot come
            // from the list row at once, and "Watch now" starts playback.
            if (this.movieDetailView && typeof this.movieDetailView.open === 'function') {
                this.movieDetailView.open(item);
            } else {
                this.playerService.play(item);
            }
            return;
        }

        // 3. Live channel check (O(1) index via item._idx)
        item.type = 'live';
        if (typeof item._idx === 'number') {
            this.currentChannelIndex = item._idx;
        } else {
            const idx = this.store.getLive().findIndex(c => c === item || c.id === item.id);
            if (idx >= 0) this.currentChannelIndex = idx;
        }
        this.playerService.play(item);
    }

    _stepChannel(delta) {
        const channels = this.store.getLive();
        if (channels.length === 0) return;
        // Do NOT switch live channels if playing a movie or series
        if (this.playerService && this.playerService.currentItem && this.playerService.currentItem.type !== 'live') {
            return;
        }
        if (this.currentChannelIndex < 0 && this.playerService && this.playerService.currentItem) {
            const cur = this.playerService.currentItem;
            this.currentChannelIndex = (typeof cur._idx === 'number')
                ? cur._idx
                : channels.findIndex(c => c === cur || (c.type === 'live' && c.id === cur.id));
        }
        const len = channels.length;
        if (delta < 0) {
            this.currentChannelIndex = this.currentChannelIndex <= 0 ? len - 1 : this.currentChannelIndex - 1;
        } else {
            this.currentChannelIndex = (this.currentChannelIndex < 0 || this.currentChannelIndex >= len - 1) ? 0 : this.currentChannelIndex + 1;
        }
        const item = channels[this.currentChannelIndex];
        if (item && this.playerService) this.playerService.play(item);
    }

    prevChannel() {
        this._stepChannel(-1);
    }

    nextChannel() {
        this._stepChannel(1);
    }


    // ---- Favorites ----
    renderFavorites() {
        const container = document.getElementById('favorites-content');
        if (!container) return;

        const favItems = this.store.getFavoriteItems();

        container.innerHTML = '';
        if (favItems.length === 0) {
            container.innerHTML = '<p class="empty-state">No favorites saved yet.</p>';
            return;
        }

        const frag = document.createDocumentFragment();
        favItems.forEach(item => {
            const type = item.type || 'live';
            const card = window.IPTV.Card.create(item, type, {
                isFavorite: true,
                onClick: (selectedItem, itemType) => this.onItemClick(selectedItem, itemType)
            });
            frag.appendChild(card);
        });
        container.appendChild(frag);
    }

    // ---- UI Helpers ----
    showLoading(text) {
        const el = document.getElementById('loading-text');
        if (el) el.textContent = text || 'Loading...';
        const overlay = document.getElementById('loading-overlay');
        if (overlay) overlay.classList.add('visible');
    }

    hideLoading() {
        const overlay = document.getElementById('loading-overlay');
        if (overlay) overlay.classList.remove('visible');
    }

    setLoadingText(text) {
        const el = document.getElementById('loading-text');
        if (el) el.textContent = text;
    }

    toast(msg, duration = 2500) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(this._toastTimeout);
        this._toastTimeout = setTimeout(() => el.classList.remove('show'), duration);
    }
}

// Bootstrap
document.addEventListener('DOMContentLoaded', () => {
    window.app = new IPTVApp();
});