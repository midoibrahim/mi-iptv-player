/* ============================================================
   IPTV Player â€” Cross-Platform Runtime Adapter
   Centralizes capability detection (webOS, Electron Desktop,
   Tizen, Browser), native lifecycle bridges, and desktop
   viewport/fullscreen controls.
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.Platform = {
    SVG_EXPAND: '<svg class="osd-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>',
    SVG_COMPRESS: '<svg class="osd-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6m0 0v6m0-6L3 21m17-7h-6m0 0v6m0-6 7 7M10 10V4m0 6H4m6 0L3 3m10 7h6m-6 0V4m0 6 7-7"></path></svg>',

    isDesktop() {
        return !!(window.electronDesktop);
    },

    hasDownloads() {
        return !!(window.electronDesktop && window.electronDesktop.downloads);
    },

    isWebOS() {
        // The bundled webOSTV.js library loads on every platform and defines window.webOS,
        // so the global alone proves nothing: it made the Windows build take the TV code paths.
        // Exclude the desktop build explicitly, then answer exactly as 1.0.0 did on a TV (any of
        // the webOS globals) plus the webOS user agent. A real TV must never be detected as less
        // than it was before, or it loses its buffer profile and its poster queue.
        if (this.isDesktop() || this.isTizen()) return false;
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
        if (/Web0S|webOS[.]TV|NetCast|LG Browser/i.test(ua)) return true;
        return !!(window.webOS || window.PalmSystem || window.webOSSystem);
    },

    isTizen() {
        return !!(window.tizen && window.tizen.application);
    },

    setKeepScreenOn(enabled) {
        try {
            if (window.webapis && window.webapis.appcommon && typeof window.webapis.appcommon.setScreenSaver === 'function') {
                const state = enabled
                    ? window.webapis.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF
                    : window.webapis.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON;
                window.webapis.appcommon.setScreenSaver(state, () => {}, () => {});
            }
        } catch (err) {
            // Ignore screensaver lock errors on unsupported platforms
        }
    },

    get downloads() {
        return (window.electronDesktop && window.electronDesktop.downloads) || null;
    },

    toggleFullScreen() {
        if (window.electronDesktop && typeof window.electronDesktop.toggleFullScreen === 'function') {
            window.electronDesktop.toggleFullScreen();
        }
    },

    setFullScreen(flag) {
        if (window.electronDesktop && typeof window.electronDesktop.setFullScreen === 'function') {
            window.electronDesktop.setFullScreen(Boolean(flag));
        }
    },

    isFullScreen() {
        if (window.electronDesktop && typeof window.electronDesktop.isFullScreen === 'function') {
            return window.electronDesktop.isFullScreen();
        }
        return Promise.resolve(false);
    },

    exitApp() {
        try {
            if (window.webOS && typeof window.webOS.platformBack === 'function') {
                window.webOS.platformBack();
                return;
            }
            if (window.PalmSystem && typeof window.PalmSystem.platformBack === 'function') {
                window.PalmSystem.platformBack();
                return;
            }
            if (window.webOSSystem && typeof window.webOSSystem.close === 'function') {
                window.webOSSystem.close();
                return;
            }
            if (window.tizen && window.tizen.application) {
                window.tizen.application.getCurrentApplication().exit();
                return;
            }
            window.close();
        } catch (err) {
            console.warn('[Platform] Exit app fallback:', err);
        }
    },

    bindTvInput(input, options = {}) {
        if (!input) return;
        input.readOnly = true;

        const activate = () => {
            if (input.readOnly) {
                input.readOnly = false;
                input.focus();
                try { if (typeof input.select === 'function') input.select(); } catch (err) {}
            }
        };

        const deactivate = () => {
            input.readOnly = true;
        };

        input.addEventListener('click', activate);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.keyCode === 13) {
                if (input.readOnly) {
                    e.preventDefault();
                    e.stopPropagation();
                    activate();
                } else if (typeof options.onEnter === 'function') {
                    options.onEnter(e, deactivate);
                }
            } else if (e.key === 'Escape' || e.keyCode === 27) {
                deactivate();
                if (typeof input.blur === 'function') input.blur();
                if (typeof options.onEscape === 'function') {
                    options.onEscape(e);
                }
            }
        });
        input.addEventListener('blur', deactivate);
    },

    init() {
        if (!this.isDesktop()) return;
        this._initDesktopViewportAndFullscreen();
    },

    _initDesktopViewportAndFullscreen() {
        const fitWindow = () => {
            const app = document.getElementById('app');
            if (!app) return;
            // One scale for both axes. Scaling width and height separately stretched the whole
            // interface on any window that is not exactly 16:9 (1920x1200 came out ~11% too tall).
            // Letterbox and centre instead.
            const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
            const offsetX = Math.max(0, (window.innerWidth - 1920 * scale) / 2);
            const offsetY = Math.max(0, (window.innerHeight - 1080 * scale) / 2);
            app.style.transformOrigin = '0 0';
            app.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
        };

        window.addEventListener('resize', fitWindow);
        fitWindow();
        setTimeout(fitWindow, 50);
        setTimeout(fitWindow, 250);

        const injectPlayerFullscreenBtn = () => {
            const osdTop = document.querySelector('.osd-top');
            const osdClock = document.getElementById('osd-clock');
            if (!osdTop || document.getElementById('osd-fullscreen-btn')) return;

            const btn = document.createElement('button');
            btn.id = 'osd-fullscreen-btn';
            btn.className = 'osd-btn';
            btn.tabIndex = 0;
            btn.title = 'Full Screen (F11 / Double-Click / F)';
            btn.innerHTML = this.SVG_EXPAND;

            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleFullScreen();
            });

            if (osdClock) {
                osdTop.insertBefore(btn, osdClock);
            } else {
                osdTop.appendChild(btn);
            }
        };

        const injectDesktopFullscreenBtn = () => {
            if (!document.body || document.getElementById('desktop-fullscreen-btn')) return;
            const btn = document.createElement('button');
            btn.id = 'desktop-fullscreen-btn';
            btn.className = 'desktop-fs-btn';
            btn.tabIndex = 0;
            btn.title = 'Toggle Full Screen (F11 / F)';
            btn.innerHTML = this.SVG_EXPAND;

            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleFullScreen();
            });

            document.body.appendChild(btn);
        };

        const playerScreen = document.getElementById('player-screen');
        if (playerScreen) {
            playerScreen.addEventListener('dblclick', (e) => {
                if (e.target && typeof e.target.closest === 'function' &&
                    e.target.closest('button, input, .progress-bar, #player-channel-drawer, .drawer-header, .drawer-channel-list')) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                this.toggleFullScreen();
            });
        }

        window.addEventListener('keydown', (e) => {
            const tag = (document.activeElement && document.activeElement.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;

            if (e.key === 'f' || e.key === 'F') {
                e.preventDefault();
                this.toggleFullScreen();
            } else if (e.key === 'Escape') {
                this.isFullScreen().then((isFs) => {
                    if (isFs) this.setFullScreen(false);
                });
            }
        }, true);

        if (window.electronDesktop && typeof window.electronDesktop.onFullScreenChange === 'function') {
            window.electronDesktop.onFullScreenChange((isFs) => {
                const osdBtn = document.getElementById('osd-fullscreen-btn');
                const deskBtn = document.getElementById('desktop-fullscreen-btn');
                const icon = isFs ? this.SVG_COMPRESS : this.SVG_EXPAND;
                const title = isFs ? 'Exit Full Screen (F11 / Esc / F)' : 'Full Screen (F11 / Double-Click / F)';
                if (osdBtn) {
                    osdBtn.innerHTML = icon;
                    osdBtn.title = title;
                }
                if (deskBtn) {
                    deskBtn.innerHTML = icon;
                    deskBtn.title = title;
                }
                fitWindow();
            });
        }

        injectPlayerFullscreenBtn();
        injectDesktopFullscreenBtn();
    }
};

