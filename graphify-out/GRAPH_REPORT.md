# Graph Report - IPTV  (2026-12-07)

## Corpus Check
- 65 files · ~105,968 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 20 file(s) not represented in the graph (top: .css 9, .bat 8, (none) 1)

## Summary
- 1221 nodes · 2367 edges · 71 communities (53 shown, 18 thin omitted)
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 206 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8001babf`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- HLS.js MSE Streaming Engine (Part 0)
- Downloader
- webOS Build & ES5 Transpilation Pipeline
- HLS.js MSE Streaming Engine (Part 3)
- tizen-build/build.mjs
- HLS.js MSE Streaming Engine (Part 5)
- Electron Background Downloader
- Spatial Navigation & Key Handling
- HLS.js MSE Streaming Engine (Part 8)
- Storage & Profile Persistence
- Download UI & Task Management
- Browse View & Playlist Virtualization
- HLS.js MSE Streaming Engine (Part 12)
- downloader.js
- card.js
- browseView.js
- webOS Background Luna Service
- build.js
- T
- webOS Platform SDK Bridge
- HLS.js MSE Streaming Engine (Part 20)
- main.js & { app, BrowserWindow, ...
- E
- T
- webOS Background Luna Service
- build.js
- Home View & Content Rows
- Series Detail & Episode Browser
- Settings & Preferences View
- images.js
- Package Configuration & Dependencies (30)
- diagnostics.js
- DownloadPersistence
- rt
- HLS.js MSE Streaming Engine (Part 34)
- E
- main.js
- ve
- Search Engine & Filter View
- .startDownload
- ve
- service.js
- HLS.js MSE Streaming Engine (Part 42)
- HLS.js MSE Streaming Engine (Part 43)
- HLS.js MSE Streaming Engine (Part 44)
- HLS.js MSE Streaming Engine (Part 45)
- HLS.js MSE Streaming Engine (Part 46)
- HLS.js MSE Streaming Engine (Part 47)
- HLS.js MSE Streaming Engine (Part 48)
- HLS.js MSE Streaming Engine (Part 49)
- HLS.js MSE Streaming Engine (Part 50)
- Legacy JavaScript Polyfills
- Legacy JavaScript Polyfills
- eventBus.js
- Legacy JavaScript Polyfills
- LG webOS CLI Installation Guide
- Ml
- LG webOS CLI Installation Guide
- fn
- movieDetailView.js
- posterCache.js
- net.js

## God Nodes (most connected - your core abstractions)
1. `Downloader` - 45 edges
2. `IPTVApp` - 29 edges
3. `T()` - 27 edges
4. `e()` - 24 edges
5. `E()` - 23 edges
6. `i()` - 23 edges
7. `dt()` - 22 edges
8. `r()` - 22 edges
9. `n()` - 21 edges
10. `a()` - 20 edges

## Surprising Connections (you probably didn't know these)
- `10-Foot TV User Interface Architecture` --implements--> `IPTVApp`  [INFERRED]
  README.md → IPTVPlayer/js/app.js
- `addEventListener()` --indirect_call--> `fn()`  [INFERRED]
  tests/characterization.test.js → IPTVPlayer/js/hls.min.js
- `removeEventListener()` --indirect_call--> `fn()`  [INFERRED]
  tests/characterization.test.js → IPTVPlayer/js/hls.min.js
- `rt()` --indirect_call--> `C()`  [INFERRED]
  IPTVPlayer/js/hls.min.js → IPTVPlayer/webOSTVjs-1.2.13/webOSTV-dev.js
- `dt()` --indirect_call--> `w()`  [INFERRED]
  IPTVPlayer/js/hls.min.js → IPTVPlayer/js/mpegts.js

## Import Cycles
- None detected.

## Communities (71 total, 18 thin omitted)

### Community 0 - "HLS.js MSE Streaming Engine (Part 0)"
Cohesion: 0.03
Nodes (33): Ai(), Ar(), cn(), dr(), Eo(), Fl(), gn(), ht() (+25 more)

### Community 2 - "webOS Build & ES5 Transpilation Pipeline"
Cohesion: 0.08
Nodes (46): autoHideOSD(), _bindEvents(), _buildCandidateUrls(), canSeek(), _checkPendingInitialSeek(), _clearCandidateWatchdog(), close(), closeChannelDrawer() (+38 more)

### Community 3 - "HLS.js MSE Streaming Engine (Part 3)"
Cohesion: 0.04
Nodes (6): assert, fs, path, ROOT, test, vm

### Community 4 - "tizen-build/build.mjs"
Cohesion: 0.06
Nodes (34): buildLegacyApp(), collectThemeTokens(), createLegacyCssPlugin(), DESKTOP_DOWNLOAD_FILES, loadBuildTools(), resolveVarsWithMap(), stripDesktopDownloadHtmlTags(), verifyEs5Files() (+26 more)

### Community 5 - "HLS.js MSE Streaming Engine (Part 5)"
Cohesion: 0.10
Nodes (39): m(), a(), v(), a(), f(), u(), wu(), n() (+31 more)

### Community 6 - "Electron Background Downloader"
Cohesion: 0.11
Nodes (42): a(), ae(), assetPlayers(), at(), bufferedEnd(), currentTime(), dn(), duration() (+34 more)

### Community 7 - "Spatial Navigation & Key Handling"
Cohesion: 0.14
Nodes (33): _addCandidateListener(), _candidateHasAnyData(), _candidateIsFetching(), canSeek(), _clearVideoListeners(), clearWatchdog(), clearZeroByteCheck(), _createSession() (+25 more)

### Community 8 - "HLS.js MSE Streaming Engine (Part 8)"
Cohesion: 0.15
Nodes (22): _bindEvents(), _bindUIControls(), _createActiveCard(), _createCompletedCard(), downloadEpisode(), downloadMovie(), _esc(), getDownloadedItem() (+14 more)

### Community 9 - "Storage & Profile Persistence"
Cohesion: 0.14
Nodes (24): clearConnection(), createProfile(), _deduplicateWatchProgress(), deleteProfile(), _favoritesKey(), get(), getConnection(), getConnectionKey() (+16 more)

### Community 10 - "Download UI & Task Management"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 12 - "HLS.js MSE Streaming Engine (Part 12)"
Cohesion: 0.11
Nodes (23): acorn, autoprefixer, @babel/core, @babel/preset-env, core-js, esbuild, postcss, regenerator-runtime (+15 more)

### Community 13 - "downloader.js"
Cohesion: 0.10
Nodes (16): { app, dialog, shell, powerSaveBlocker }, fs, path, fs, path, ensureDir(), formatBytes(), fs (+8 more)

### Community 14 - "card.js"
Cohesion: 0.18
Nodes (23): _appendNextGridBatch(), _bindControls(), _buildRow(), _buildShowAllRowsButton(), _createCategoryLi(), _createGridCard(), ensureRendered(), _flushRemainingCategories() (+15 more)

### Community 15 - "browseView.js"
Cohesion: 0.14
Nodes (14): 2D Cartesian Spatial Navigation & Focus Memory, getDirection(), handleKeyDown(), init(), isBackKey(), isChannelDown(), isChannelUp(), isDesktopSearchShortcut() (+6 more)

### Community 16 - "webOS Background Luna Service"
Cohesion: 0.12
Nodes (19): b(), ct(), dt(), ee(), et(), He(), J(), je() (+11 more)

### Community 17 - "build.js"
Cohesion: 0.05
Nodes (39): author, description, keywords, license, name, private, scripts, build:all (+31 more)

### Community 18 - "T"
Cohesion: 0.12
Nodes (16): electron, @electron/packager, author, description, devDependencies, electron@^33.2.1, @electron/packager@^18.3.6, keywords (+8 more)

### Community 19 - "webOS Platform SDK Bridge"
Cohesion: 0.10
Nodes (19): Ba(), fa(), ga(), hu(), ju(), ku(), Ll(), ma() (+11 more)

### Community 20 - "HLS.js MSE Streaming Engine (Part 20)"
Cohesion: 0.31
Nodes (16): _bindUI(), clearFormError(), closeDeleteModal(), _getApiBase(), handleRemoteCredentials(), init(), initRemoteSetup(), isQrScreenActive() (+8 more)

### Community 21 - "main.js & { app, BrowserWindow, ..."
Cohesion: 0.17
Nodes (17): 10-Foot TV User Interface Architecture, Universal Cross-Platform Architecture (webOS + Electron), QR Code Phone Setup & Background Server, Multi-Stage Playback & Stream Pipeline, 10-Foot TV Application Shell & Screens, _candidateBases(), ensureStarted(), _fallbackBase() (+9 more)

### Community 22 - "E"
Cohesion: 0.16
Nodes (4): fmtTime(), osdEls(), updateProgress(), updateProgressUI()

### Community 23 - "T"
Cohesion: 0.08
Nodes (27): an(), be(), bt(), Ci(), ft(), Gi(), Ii(), In() (+19 more)

### Community 24 - "webOS Background Luna Service"
Cohesion: 0.20
Nodes (6): Windows Desktop Offline Download System, { app, BrowserWindow, Menu, ipcMain, powerMonitor }, companionCore, fs, http, path

### Community 25 - "build.js"
Cohesion: 0.28
Nodes (19): _activeNavItem(), _ensureSideNavBinding(), ensureVisible(), _findFirstFocusable(), focusElement(), getActiveRoot(), isFocusable(), _navCartesian2D() (+11 more)

### Community 26 - "Home View & Content Rows"
Cohesion: 0.20
Nodes (16): Xtream Codes & M3U Playlist Protocol Engine, load(), parseExtinf(), buildCatMap(), buildEpisodePlayItem(), fetchCatalogList(), fetchJson(), _firstImageUrl() (+8 more)

### Community 27 - "Series Detail & Episode Browser"
Cohesion: 0.19
Nodes (11): favKey(), getFavoriteItems(), getLive(), getMovies(), getSeries(), init(), isFavorite(), mergeFailedSections() (+3 more)

### Community 28 - "Settings & Preferences View"
Cohesion: 0.22
Nodes (8): init(), _initDesktopViewportAndFullscreen(), isDesktop(), isFullScreen(), isTizen(), isWebOS(), setFullScreen(), toggleFullScreen()

### Community 29 - "images.js"
Cohesion: 0.12
Nodes (35): _advance(), attach(), _attachList(), backgroundUrl(), _cachedFor(), cancel(), cancelSubtree(), candidates() (+27 more)

### Community 30 - "Package Configuration & Dependencies (30)"
Cohesion: 0.24
Nodes (13): b(), C(), h(), i(), m(), n(), o(), p() (+5 more)

### Community 31 - "diagnostics.js"
Cohesion: 0.27
Nodes (8): _build(), _cardsNow(), _catalogInfo(), _firstCardUrl(), render(), sample(), startProbe(), toggle()

### Community 33 - "rt"
Cohesion: 0.25
Nodes (9): avplayApi(), destroy(), isAvailable(), load(), pause(), play(), restore(), seekTo() (+1 more)

### Community 34 - "HLS.js MSE Streaming Engine (Part 34)"
Cohesion: 0.27
Nodes (12): Bs(), Fs(), Gs(), Hs(), js(), Ks(), ls(), Ns() (+4 more)

### Community 35 - "E"
Cohesion: 0.16
Nodes (20): c(), d(), Dd(), E(), r(), ei(), g(), gl() (+12 more)

### Community 36 - "main.js"
Cohesion: 0.24
Nodes (11): createCompanionHandler(), handle(), isLoopback(), requestToken(), toBuffer(), tokenMatches(), getLanIp(), guessProxyContentType() (+3 more)

### Community 38 - "Search Engine & Filter View"
Cohesion: 0.42
Nodes (8): appendChunk(), close(), focusItem(), handleKey(), open(), renderCategories(), renderChannels(), toggle()

### Community 40 - "ve"
Cohesion: 0.40
Nodes (5): ce(), De(), fe(), ke(), ve()

### Community 41 - "service.js"
Cohesion: 0.40
Nodes (9): applySnapshot(), buildEpisodePayload(), collectPendingEpisodes(), _ensureHistoryIndex(), getDownloadedItem(), isCompleted(), isDesktop(), isDownloading() (+1 more)

### Community 42 - "HLS.js MSE Streaming Engine (Part 42)"
Cohesion: 0.42
Nodes (9): _addContinueWatchingRow(), _addRow(), closeResumeModal(), _fmtRemaining(), _fmtTime(), init(), render(), resumeItem() (+1 more)

### Community 43 - "HLS.js MSE Streaming Engine (Part 43)"
Cohesion: 0.33
Nodes (11): buildEpisodePlayItem(), close(), _ensureDownloadAllButton(), focusEpisodeCard(), _formatEpisodeTitle(), _getEpisodeProgressPercent(), init(), open() (+3 more)

### Community 44 - "HLS.js MSE Streaming Engine (Part 44)"
Cohesion: 0.23
Nodes (10): High-FPS Large Playlist Virtualization Engine, _appendIcon(), _assignPoster(), create(), eagerLoad(), _ensureObserver(), _getIcon(), _isTv() (+2 more)

### Community 45 - "HLS.js MSE Streaming Engine (Part 45)"
Cohesion: 0.25
Nodes (8): Co(), jo(), Lo(), Mo(), wo(), Ws(), xo(), Yo()

### Community 46 - "HLS.js MSE Streaming Engine (Part 46)"
Cohesion: 0.43
Nodes (6): createSession(), decrypt(), deleteSession(), _generateKey(), pollSession(), stop()

### Community 47 - "HLS.js MSE Streaming Engine (Part 47)"
Cohesion: 0.50
Nodes (6): _collectPoolMatches(), _collectPoolMatchesAsync(), init(), _isTv(), _matchesItem(), search()

### Community 48 - "HLS.js MSE Streaming Engine (Part 48)"
Cohesion: 0.38
Nodes (8): _bindUI(), init(), _loadSettings(), _makeInfoRowsFocusable(), _renderAbout(), _saveSettings(), _setupDownloadSettings(), _setupThemeSelector()

### Community 49 - "HLS.js MSE Streaming Engine (Part 49)"
Cohesion: 0.22
Nodes (6): abortTaskSockets(), executeHttpTransfer(), fs, http, https, { URL }

### Community 50 - "HLS.js MSE Streaming Engine (Part 50)"
Cohesion: 0.39
Nodes (4): ensureServer(), keepAlive(), log(), shutdownServer()

### Community 53 - "Legacy JavaScript Polyfills"
Cohesion: 0.52
Nodes (5): applyTheme(), getSavedTheme(), init(), migratePreviousDefault(), _resolveThemeId()

### Community 54 - "eventBus.js"
Cohesion: 0.60
Nodes (4): emit(), off(), on(), toast()

### Community 55 - "Legacy JavaScript Polyfills"
Cohesion: 0.40
Nodes (4): description, main, name, version

### Community 66 - "fn"
Cohesion: 0.67
Nodes (3): fn(), addEventListener(), removeEventListener()

### Community 67 - "movieDetailView.js"
Cohesion: 0.42
Nodes (9): close(), init(), _loadDetails(), open(), _renderChips(), _renderRelated(), _savedPosition(), _setPoster() (+1 more)

### Community 69 - "posterCache.js"
Cohesion: 0.52
Nodes (5): get(), _open(), put(), _store(), _trim()

### Community 71 - "net.js"
Cohesion: 0.60
Nodes (3): fetchJson(), fetchText(), fetchWithTimeout()

## Knowledge Gaps
- **5 isolated node(s):** `LG webOS CLI Installation Guide`, `LG webOS Compatibility Matrix (webOS 3.x - 25+)`, `High-FPS Large Playlist Virtualization Engine`, `10-Foot TV Application Shell & Screens`, `Companion Phone Web Setup Interface`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 360 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `fn()` connect `fn` to `HLS.js MSE Streaming Engine (Part 0)`, `Electron Background Downloader`?**
  _High betweenness centrality (0.149) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `T()` (e.g. with `a()` and `l()`) actually correct?**
  _`T()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **What connects `LG webOS CLI Installation Guide`, `LG webOS Compatibility Matrix (webOS 3.x - 25+)`, `High-FPS Large Playlist Virtualization Engine` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `HLS.js MSE Streaming Engine (Part 0)` be split into smaller, more focused modules?**
  _Cohesion score 0.02553191489361702 - nodes in this community are weakly interconnected._
- **Why does `addEventListener()` connect `fn` to `HLS.js MSE Streaming Engine (Part 3)`?**
  _High betweenness centrality (0.074) - this node is a cross-community bridge._
- **Are the 16 inferred relationships involving `e()` (e.g. with `hls.min.js` and `a()`) actually correct?**
  _`e()` has 16 INFERRED edges - model-reasoned connections that need verification._
- **Should `webOS Build & ES5 Transpilation Pipeline` be split into smaller, more focused modules?**
  _Cohesion score 0.08469449485783424 - nodes in this community are weakly interconnected._