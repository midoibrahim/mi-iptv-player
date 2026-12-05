# MI IPTV Player

A modern, high-performance Smart TV & Desktop IPTV player designed for **10-foot viewing experiences**. Built with clean architecture, zero-dependency 2D spatial navigation, and hardware-accelerated streaming pipelines across **LG webOS TVs**, **Samsung Tizen TVs**, and **Windows Desktop PCs**.

Supports **Xtream Codes API** and **M3U / M3U8 playlists**, Live TV with side-drawer channel browsing, Movies (VOD), Series with multi-season episode navigation & auto-advance, smartphone QR code credential setup, and offline desktop downloads.

---

## What changed in 1.1.2

Fixes artwork that never appeared on the TV: posters, channel logos and episode thumbnails
stayed blank while the rest of the app worked. Tests went from 53 to 55.

- **Artwork URLs get a ladder instead of a single try.** Provider artwork is not always usable
  as it arrives: a relative path, a protocol-relative path, a value padded with whitespace, or a
  plain `http` URL while the packaged app runs from a secure origin. `js/core/images.js` builds
  an ordered list for each reference - https first when the app itself is secure, then the URL
  exactly as the provider gave it, then the same path on the panel host (panels often hand out a
  CDN host the TV cannot reach while serving the same `/images` path themselves) - and the image
  walks it on error before giving up.
- **One delayed retry per image.** After the ladder is exhausted the first candidate is tried
  once more after 1.2s, so a hiccup on the first request does not cost the poster for the whole
  session.
- **A queued poster is never dropped.** The TV poster queue skipped any card that was not in the
  document at pump time and deleted it from the queue, which left posters permanently blank on
  slow grids. Every queued card is now assigned.
- **A card without artwork falls back to a named tile.** `replaceWith` is missing on some TV
  engines, where the old error handler threw and left a broken image in place; the fallback now
  uses `replaceChild` and hides the image when there is no parent.
- **The hero banner, the series poster, the episode thumbnails and the player banner logo use the
  same resolver**, so all artwork behaves the same way.

## What changed in 1.1.1

Fixes a regression from 1.1.0's request deadlines. Tests went from 46 to 53.

- **A slow provider no longer empties Movies and Series.** The 20s deadline added in 1.1.0 was applied to the whole-catalog lists (`get_live_streams`, `get_vod_streams`, `get_series`) and to `get_series_info`, which are the multi-megabyte responses, and a timeout was swallowed into an empty list. A panel that took longer than 20s to answer therefore lost Movies and Series, and the background refresh wrote that empty list into the catalog cache, taking their posters with it. Catalog lists now get a 180s deadline and one retry, `get_series_info` gets the same deadline, and a section that still fails is reported by name.
- **Deadlines are generous now.** A slow line or a slow provider is not a broken one: small API calls wait 60s, the whole-catalog lists and `get_series_info` wait 180s, a playlist download waits 180s, and a movie or episode gets 45s to deliver its first frame, extended twice more while bytes are still arriving. Live keeps a short 15s so channel surfing stays quick.
- **A catalog cache from an older build is ignored once.** `CatalogCache` now carries a version; a record written by 1.1.0 (which could cache an empty Movies and Series list) is skipped, so an upgrade is never stuck with it for the whole TTL.
- **A TV is never detected as less than before.** `Platform.isWebOS()` still excludes the desktop and Tizen builds, but on a TV it answers exactly as 1.0.0 did (any webOS global) plus the webOS user agent.
- **A slow stream is no longer thrown away mid-load.** Each playback candidate had one fixed start deadline (12s for VOD) and was abandoned the moment it expired, even when the provider was still sending: the candidate was retried from scratch and the movie usually failed. A candidate that has already produced metadata or buffered bytes now gets one more window before the engine moves on; a candidate that produced nothing is still dropped on the first deadline.
- **A failed refresh no longer replaces what is on screen.** `CatalogStore.mergeFailedSections` keeps the section already loaded, an incomplete catalog is not cached (so the next launch retries instead of serving an empty cache for its TTL), and the app says which section the provider did not answer for instead of showing it as empty.

## What changed in 1.1.0

Fixes from a full code review of 1.0.0. Tests went from 39 to 43.

- **Windows no longer runs the TV code paths.** The bundled `webOSTV.js` defines `window.webOS` on every platform, so the Windows build was detected as webOS and used TV buffer sizes, the TV poster queue and a Luna call that cannot work. Detection now uses the webOS TV user agent or a webOS-only runtime global.
- **Requests have deadlines.** No Xtream or M3U request had a timeout, so a provider that accepted the connection and then stalled left "Connecting..." on screen until the app was restarted. Every request now fails after 20s (45s for a playlist download).
- **`F` is one key, one action.** On Windows it toggled full screen and a favorite on the same press. It is full screen on desktop, favorite on a TV.
- **The desktop window no longer stretches.** Width and height were scaled separately, so a 1920x1200 window stretched the interface about 11% vertically. It now scales uniformly and letterboxes.
- **Quality and Buffer in Settings work.** The engine reads both on every load: Buffer scales the HLS/mpegts buffer sizes, Quality caps the HLS rendition height (480p / 720p / 1080p).
- **Row view no longer hides the catalog.** It rendered the first 15 categories with 24 items each and said nothing about the rest. Each long row now ends with a "+N more" card that opens that category in grid view, and a trailing button appends the remaining categories.
- **Every movie and series keeps its plot.** Only the first 15 of each kept their description.
- **Episode cards show watch progress**, not just the Continue Watching row.
- **Next-episode labels use the episode number**, not the list index, so they are right when a season is not numbered 1 to N.
- **Samsung AVPlay failures recover.** A failed AVPlay attempt stopped playback with a toast. It now retries the software pipeline once, and containers the browser engine cannot decode (MKV, AVI, HEVC/AC-3 by name) go to the hardware decoder first instead of after every software candidate times out.
- **The setup server on port 8089 needs a token.** Any device on the Wi-Fi could post a provider to the TV or use the server as an open proxy. The QR setup link now carries a random token; requests from other devices without it are refused, and the app on the device itself is trusted.
- **The static file check compares relative paths**, so a sibling folder whose name starts the same way can no longer be served.
- **TLS is verified by default** on the stream proxy, with a single retry without verification when a provider's certificate is broken.
- **Provider text is escaped** on the downloads screen instead of being inserted as HTML.
- **ffmpeg is detected up front.** When it is missing, Universal TV Compatibility is disabled and labelled, instead of failing after a finished download.
- **Favorites are per profile.** One global key meant favorites added in one profile showed in every profile. They now follow the connection, and the old list is moved into the active profile once.
- **README and AGENTS.md corrected** to match the tree and the test count.

### Security notes

- The setup token protects the companion server from other devices on the network. It is not a substitute for a trusted network.
- Provider credentials are still stored in the app's `localStorage` as plain text. On a TV that storage is sandboxed to the app, and on Windows it sits in the Electron user profile, but anyone who can read that profile can read the password. Encrypting it needs the startup path to become asynchronous; that is not in this release.
- The desktop build runs with web security off so provider streams work. That makes escaping provider text (done in 1.1.0) load-bearing.

---

## Supported Platforms

| Platform | Target OS / Runtime | Output Package | Guide |
|---|---|---|---|
| **LG Smart TVs** | webOS 3.0 – 25+ (Chromium 38 – 108+) | `dist/com.miiptv.player_1.1.2_all.ipk` | [LG webOS Guide](docs/WEBOS.md) |
| **Samsung Smart TVs** | Tizen 2.4 – 8.0+ (Firmware v1510+) | `dist/MIIPTVPlayer.wgt` & USB `userwidget/` | [Samsung Tizen Guide](docs/TIZEN.md) |
| **Windows Desktop** | Windows 10 & 11 x64 (Electron) | `dist/windows/MI IPTV Player-win32-x64/` | [Windows Desktop Guide](docs/WINDOWS.md) |

---

## App Screenshots

| Saved Playlists & Profiles | Phone QR Code & Xtream / M3U Setup |
| :---: | :---: |
| ![Saved Playlists & Profiles](docs/screenshots/01-profiles.png) | ![Phone QR Code & Xtream Setup](docs/screenshots/02-qr-setup.png) |

| 10-Foot Home Screen & Live / VOD Rows | Fullscreen Live TV & VOD Player OSD |
| :---: | :---: |
| ![Home Screen & Content Rows](docs/screenshots/03-home-browse.png) | ![Fullscreen Video Player OSD](docs/screenshots/04-live-player.png) |

---

## Key Features Across All Platforms

- **Unified 10-Foot TV User Interface (`1920x1080` Canvas)**
  - Designed specifically for TV viewing distances with zero CSS `zoom` distortion, smooth focus rings, and responsive grid layouts.
  - **4 Built-in TV Themes**: *Midnight Signal (Default)*, *Graphite Amber*, *OLED Mint*, and *Daylight Slate*.
- **Multi-Stage Playback Pipeline with Automatic Fallbacks**
  - **LG webOS**: Native GStreamer hardware HLS/TS → `Hls.js` MSE → `mpegts.js` MSE → local proxy.
  - **Samsung Tizen**: Native HTML5 `<video>` + MSE → Samsung Hardware `webapis.avplay` (HEVC 4K, Dolby AC-3/E-AC-3 audio, raw MKV/TS).
  - **Windows Desktop**: GPU-accelerated Chromium media engine + offline local file playback (`file:///...`).
- **Fast Mobile Setup via QR Code**
  - Instant pairing: scan the on-screen QR code from your phone to input server URL, username, and password without typing via a TV remote.
- **Hardware Remote Control Protocol**
  - Seamless support for standard IR remotes, LG Magic Remote (cursor + scroll wheel), and Samsung Smart Remote.
  - LIFO Back button management: dismisses modals, channel drawers, and player overlays sequentially before exiting the app.
  - Dedicated `CH+ / CH-` buttons for rapid live channel switching and `+10s / -10s` seeking for movies/series.
- **Series Episode Management & 95% Auto-Advance**
  - Multi-season episode browser with watched episode tracking, adjacent episode calculation, and automatic next episode playback upon 95% completion.
- **Windows Offline Background Downloader**
  - Queue individual movies, series episodes, full seasons, or complete series to disk for offline viewing.
  - Supports pause, resume, parallel downloads, and automatic remuxing to universal MP4 (AAC 48kHz).

---

## Prerequisites & One-Click Setup

### Requirements
- **Node.js**: v18.0.0 or later (Node 20+ / 24+ recommended)
- **npm**: v9.0.0 or later
- **Python**: v3.10 or later *(optional, for local `server.py` and Graphify knowledge graph)*

### One-Click Setup Script
Run the automated setup script to install all Python dependencies from `requirements.txt`, install Node.js modules across all platform workspaces (`webos-build` and `windows`), and run the 43 characterization tests:

```cmd
install-dependencies.bat
```

Alternatively, install components manually:
```bash
# 1. Python dependencies
pip install -r requirements.txt

# 2. webOS & Tizen build tools (Babel, PostCSS, esbuild)
cd webos-build && npm install && cd ..

# 3. Windows Desktop Electron dependencies
cd windows && npm install && cd ..

# 4. Verify characterization tests
node --test tests/characterization.test.js
```

---

## Quick Start & Packaging Commands

### 1. LG webOS TV (`.ipk`)
Detailed instructions: [docs/WEBOS.md](docs/WEBOS.md)
```cmd
# Build the IPK package
package-webos.bat

# Install onto your LG TV over LAN
install-webos.bat <TV_IP_ADDRESS>
```

### 2. Samsung Tizen TV (`.wgt`)
Detailed instructions: [docs/TIZEN.md](docs/TIZEN.md) · certificate and signing: [docs/SIGNING.md](docs/SIGNING.md)
```cmd
# Build the wgt (unsigned)
package-tizen.bat

# Sign it with your Samsung certificate, then install and launch on the TV
sign-tizen.bat <profile name> <TV_IP_ADDRESS>

# Or install a package that is already signed
install-tizen.bat <TV_IP_ADDRESS>
```
A `.wgt` cannot be installed from a USB stick; Samsung only allows that with a `.tmg` package and
licence from the Seller Portal.

### 3. Windows Desktop (`.exe`)
Detailed instructions: [docs/WINDOWS.md](docs/WINDOWS.md)
```cmd
# Package the portable Windows executable
package-windows.bat

# Launch the player
start "" "dist\windows\MI IPTV Player-win32-x64\MI IPTV Player.exe"
```

---

## Repository Structure

```text
├── IPTVPlayer/                  # Shared 10-foot UI Application Shell
│   ├── appinfo.json             # LG webOS application manifest
│   ├── index.html               # Main application DOM & screen layouts
│   ├── setup.html               # Mobile companion setup web page
│   ├── icon.png / largeicon.png # Application icons
│   ├── css/                     # Modular 10-foot stylesheets
│   │   ├── theme.css            # Central design tokens & theme definitions
│   │   ├── base.css             # 1080p canvas, focus states & reset
│   │   ├── navigation.css       # Collapsible side navigation rail
│   │   ├── components.css       # Cards, modals, buttons & forms
│   │   ├── browse.css           # Category lists & virtualized grid layout
│   │   ├── series.css           # Series detail view & episode lists
│   │   ├── player.css           # Video player OSD, channel banner & HUD
│   │   └── downloads.css        # Desktop download manager UI
│   └── js/
│   │   ├── app.js               # Application coordinator & routing
│   │   ├── core/                # SpatialNav, KeyHandler, BackStack, Storage, Theme, Platform
│   │   ├── services/            # PlaybackEngine, PlayerService, StreamResolver, Xtream, M3U
│   │   ├── components/          # Card, BrowseView, ChannelDrawer, PlayerOsd, DownloadManager
│   │   └── views/               # HomeView, SeriesDetailView, SearchView, SettingsView, LoginView
│
├── IPTVService/                 # LG webOS Node.js Companion Background Service
│   ├── service.js               # HTTP setup server on port 8089 & Luna bus handler
│   └── companionCore.js         # Shared ES5 companion server implementation
│
├── webos-build/                 # LG webOS Build Pipeline
│   └── build.mjs                # Babel ES5 transpiler & PostCSS fallback compiler
│
├── tizen-build/                 # Samsung Tizen Build Pipeline
│   ├── config.xml               # Samsung Tizen W3C widget manifest
│   └── build.mjs                # Tizen ES5 build & dual-target WGT packager (LAN + USB)
│
├── windows/                     # Windows Desktop Electron Engine
│   ├── main.js                  # Electron main process & IPC coordinator
│   ├── preload.js               # Secure context bridge API
│   ├── downloader.js            # Background HTTP streaming & queue manager
│   ├── downloadUtils.js         # Path resolver, sanitizer & MP4 remuxer
│   └── build.js                 # Electron packager & distribution builder
│
├── docs/                        # Platform Documentation
│   ├── WEBOS.md                 # LG webOS installation, pairing & debugging guide
│   ├── TIZEN.md                 # Samsung Tizen USB & LAN deployment guide
│   ├── WINDOWS.md               # Windows desktop setup, shortcuts & downloader guide
│   └── screenshots/             # Application UI screenshots
│
├── tests/                       # Automated Characterization & Unit Test Suite
│   └── characterization.test.js # 43 node:test platform & service assertions
│
├── dist/                        # Built Distribution Artifacts
│   ├── com.miiptv.player_1.1.2_all.ipk            # LG webOS TV package
│   ├── MIIPTVPlayer.wgt                           # Samsung Tizen LAN package
│   ├── tizen-usb/userwidget/MIIPTVPlayer.wgt      # Samsung Tizen USB flash drive package
│   └── windows/MI IPTV Player-win32-x64/          # Windows Desktop portable application
│
├── package.json                 # Workspace coordinator & npm build/test scripts
├── requirements.txt             # Python requirements (graphifyy, requests)
├── server.py                    # Standalone Python HTTP test server with CORS
├── install-dependencies.bat     # One-click installer for Python & Node dependencies
├── package-webos.bat            # Build & package LG webOS .ipk
├── install-webos.bat            # Install .ipk onto LG TV over LAN
├── package-tizen.bat            # Build & package Samsung Tizen .wgt (LAN + USB)
├── install-tizen.bat            # Install .wgt onto Samsung TV over LAN
├── install-tizen-emulator.bat   # Auto-sign and deploy to running Tizen Emulator
└── package-windows.bat          # Build & package Windows x64 .exe
```

---

## Running Characterization Tests

To run the built-in 43-test characterization suite covering all parsers, stream resolver strategies, watch progress, platform adapters, the companion server, and the downloader:

```bash
node --test tests/characterization.test.js
```

---

## License

This project is licensed under the Apache 2.0 License.
