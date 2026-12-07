/* ============================================================
   IPTV Player — Xtream Codes API Service
   Authentication, Categories, Live/VOD Streams, Series Info
   Optimized with O(1) Category Map for Instant 50,000+ Stream Parsing
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.XtreamService = {
    _firstImageUrl(val) {
        if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i++) {
                const s = val[i] != null ? String(val[i]).trim() : '';
                if (s) return s;
            }
            return '';
        }
        return val != null ? String(val).trim() : '';
    },

    _yieldToMain() {
        return window.IPTV.Http.yieldToMain();
    },

    streamUrl(conn, kind, streamId, ext) {
        if (!conn || conn.type !== 'xtream' || !conn.server || streamId === undefined || streamId === null) {
            return '';
        }
        const base = conn.server.replace(/\/+$/, '');
        if (kind === 'raw') {
            return `${base}/${conn.user}/${conn.pass}/${streamId}`;
        }
        const defaultExt = kind === 'live' ? 'ts' : 'mp4';
        const cleanExt = ext || defaultExt;
        return `${base}/${kind}/${conn.user}/${conn.pass}/${streamId}.${cleanExt}`;
    },

    resolveEpisodeUrl(conn, ep) {
        if (!ep) return '';
        if (ep.url) return ep.url;
        return this.streamUrl(conn, 'series', ep.id, ep.container_extension || 'mp4');
    },

    /**
     * Requests go through the shared client in js/core/net.js. These two stay as delegates so
     * the rest of this service (and anything else on window.IPTV.XtreamService) is unchanged.
     */
    fetchWithTimeout(url, timeoutMs) {
        return window.IPTV.Http.fetchWithTimeout(url, timeoutMs);
    },

    fetchJson(url, timeoutMs) {
        return window.IPTV.Http.fetchJson(url, timeoutMs);
    },

    /**
     * One catalog list (Live, Movies or Series). These are the big responses, so they get the
     * catalog deadline and one retry instead of the small-call deadline. Resolves with
     * { ok, data, error } rather than throwing, so the caller can say which section failed
     * instead of silently showing it as empty.
     */
    async fetchCatalogList(url, label) {
        const timeout = window.IPTV.Http.CATALOG_TIMEOUT_MS;
        try {
            return { ok: true, data: await this.fetchJson(url, timeout) };
        } catch (firstErr) {
            console.warn(`[XtreamService] ${label} list failed (${firstErr.message}); retrying once`);
        }
        try {
            return { ok: true, data: await this.fetchJson(url, timeout) };
        } catch (secondErr) {
            console.warn(`[XtreamService] ${label} list failed again (${secondErr.message})`);
            return { ok: false, data: [], error: secondErr.message || 'request failed' };
        }
    },

    buildCatMap(cats) {
        const map = {};
        if (Array.isArray(cats)) {
            for (let i = 0; i < cats.length; i++) {
                const c = cats[i];
                if (c && c.category_id !== undefined) {
                    map[String(c.category_id)] = c.category_name || 'Uncategorized';
                }
            }
        }
        return map;
    },

    async loadAll(conn, onProgress) {
        const base = conn.server.replace(/\/+$/, '');
        const auth = `username=${encodeURIComponent(conn.user)}&password=${encodeURIComponent(conn.pass)}`;

        // 1. Authenticate
        if (onProgress) onProgress('Authenticating credentials...');
        const authResp = await this.fetchJson(`${base}/player_api.php?${auth}`);
        if (!authResp || !authResp.user_info) throw new Error('Authentication failed');

        // 2. Categories
        if (onProgress) onProgress('Loading categories...');
        const [liveCats, vodCats, serCats] = await Promise.all([
            this.fetchJson(`${base}/player_api.php?${auth}&action=get_live_categories`).catch(() => []),
            this.fetchJson(`${base}/player_api.php?${auth}&action=get_vod_categories`).catch(() => []),
            this.fetchJson(`${base}/player_api.php?${auth}&action=get_series_categories`).catch(() => [])
        ]);

        const categories = {
            live: Array.isArray(liveCats) ? liveCats : [],
            movies: Array.isArray(vodCats) ? vodCats : [],
            series: Array.isArray(serCats) ? serCats : []
        };

        // Pre-build O(1) category lookup maps
        const liveCatMap = this.buildCatMap(categories.live);
        const movieCatMap = this.buildCatMap(categories.movies);
        const seriesCatMap = this.buildCatMap(categories.series);

        // 3. Streams (fetch & normalize sequentially so raw server JSON arrays are released before the next section)
        // A section that fails keeps its name in failedSections: the caller must not treat it as
        // an empty catalog, or a timeout would wipe the section it already has.
        const failedSections = [];

        // v1.0.0 asked for all three lists at once. Waiting for them one after another tripled
        // the time before a grid could appear on a slow panel, so they run together again.
        if (onProgress) onProgress('Loading live channels...');
        const [liveList, vodList, serList] = await Promise.all([
            this.fetchCatalogList(`${base}/player_api.php?${auth}&action=get_live_streams`, 'Live'),
            this.fetchCatalogList(`${base}/player_api.php?${auth}&action=get_vod_streams`, 'Movies'),
            this.fetchCatalogList(`${base}/player_api.php?${auth}&action=get_series`, 'Series')
        ]);
        if (!liveList.ok) failedSections.push('live');
        let rawLive = liveList.data;
        const liveArr = Array.isArray(rawLive) ? rawLive : [];
        if (onProgress && liveArr.length > 0) onProgress(`Indexing ${liveArr.length} live channels...`);
        await this._yieldToMain();
        const liveChannels = new Array(liveArr.length);
        for (let i = 0; i < liveArr.length; i++) {
            if (i > 0 && (i & 8191) === 0) await this._yieldToMain();
            const ch = liveArr[i];
            const sid = ch.stream_id;
            const cid = String(ch.category_id);
            const name = ch.name || 'Unknown';
            const catName = liveCatMap[cid] || 'Uncategorized';
            liveChannels[i] = {
                id: String(sid),
                name: name,
                type: 'live',
                _idx: i,
                logo: this._firstImageUrl(ch.stream_icon || ch.logo),
                category: catName,
                categoryId: ch.category_id,
                url: this.streamUrl(conn, 'live', sid, 'ts'),
                hlsUrl: this.streamUrl(conn, 'live', sid, 'm3u8'),
                fallbackUrl: this.streamUrl(conn, 'raw', sid),
                hd: /hd|fhd|uhd|4k/i.test(name)
            };
        }
        rawLive = null;

        // Map movies (VOD)
        if (onProgress) onProgress('Loading movies...');
        if (!vodList.ok) failedSections.push('movies');
        let rawVod = vodList.data;
        const vodArr = Array.isArray(rawVod) ? rawVod : [];
        if (onProgress && vodArr.length > 0) onProgress(`Indexing ${vodArr.length} movies...`);
        await this._yieldToMain();
        const movies = new Array(vodArr.length);
        for (let i = 0; i < vodArr.length; i++) {
            if (i > 0 && (i & 8191) === 0) await this._yieldToMain();
            const m = vodArr[i];
            const sid = m.stream_id;
            const cid = String(m.category_id);
            const name = m.name || 'Unknown';
            const catName = movieCatMap[cid] || 'Uncategorized';
            movies[i] = {
                id: String(sid),
                name: name,
                type: 'movie',
                poster: this._firstImageUrl(m.stream_icon || m.cover || m.movie_image),
                category: catName,
                categoryId: m.category_id,
                url: this.streamUrl(conn, 'movie', sid, m.container_extension || 'mp4'),
                plot: m.plot || '',
                rating: m.rating || '',
                year: m.year || ''
            };
        }
        rawVod = null;

        // Map series
        if (onProgress) onProgress('Loading series...');
        if (!serList.ok) failedSections.push('series');
        let rawSer = serList.data;
        const serArr = Array.isArray(rawSer) ? rawSer : [];
        if (onProgress && serArr.length > 0) onProgress(`Indexing ${serArr.length} series...`);
        await this._yieldToMain();
        const series = new Array(serArr.length);
        for (let i = 0; i < serArr.length; i++) {
            if (i > 0 && (i & 8191) === 0) await this._yieldToMain();
            const s = serArr[i];
            const cid = String(s.category_id);
            const name = s.name || 'Unknown';
            const catName = seriesCatMap[cid] || 'Uncategorized';
            series[i] = {
                id: String(s.series_id),
                name: name,
                type: 'series',
                poster: this._firstImageUrl(s.cover || s.stream_icon || s.backdrop_path),
                category: catName,
                categoryId: s.category_id,
                plot: s.plot || '',
                rating: s.rating || '',
                year: s.year || ''
            };
        }
        rawSer = null;

        return {
            userInfo: authResp.user_info,
            categories,
            liveChannels,
            movies,
            series,
            failedSections
        };
    },

    async getSeriesInfo(conn, seriesId) {
        const base = conn.server.replace(/\/+$/, '');
        const auth = `username=${encodeURIComponent(conn.user)}&password=${encodeURIComponent(conn.pass)}`;
        // A long series returns its whole episode tree here, the same size class as a catalog
        // list, so it gets the catalog deadline instead of the small-call one.
        return this.fetchJson(
            `${base}/player_api.php?${auth}&action=get_series_info&series_id=${seriesId}`,
            window.IPTV.Http.CATALOG_TIMEOUT_MS
        );
    },

    /**
     * One movie's detail record. The catalog list carries only name, poster, rating and
     * category, so the plot, genre, runtime and year live here. Resolves with a normalized
     * object, or null when the panel does not answer this call.
     */
    async getMovieInfo(conn, movieId) {
        if (!conn || !conn.server || !movieId) return null;
        const base = conn.server.replace(/\/+$/, '');
        const auth = `username=${encodeURIComponent(conn.user)}&password=${encodeURIComponent(conn.pass)}`;
        const raw = await this.fetchJson(`${base}/player_api.php?${auth}&action=get_vod_info&vod_id=${encodeURIComponent(movieId)}`);
        const info = (raw && raw.info) || {};
        const movieData = (raw && raw.movie_data) || {};
        const releaseDate = info.releasedate || info.release_date || '';
        return {
            plot: info.plot || info.description || '',
            cast: info.cast || info.actors || '',
            director: info.director || '',
            genre: info.genre || '',
            duration: info.duration || '',
            year: releaseDate ? String(releaseDate).slice(0, 4) : '',
            rating: info.rating || movieData.rating || '',
            poster: this._firstImageUrl(info.movie_image || info.cover_big || movieData.stream_icon),
            backdrop: this._firstImageUrl(info.backdrop_path) || this._firstImageUrl(info.movie_image || movieData.stream_icon)
        };
    },

    formatEpisodeTitle(rawTitle, seriesName, seasonNum, epNum) {
        const fallback = `Episode ${epNum || ''}`.trim();
        if (!rawTitle) return fallback;
        let t = String(rawTitle).trim();

        // Strip leading series name if prefixed (e.g., "Lupin - S04E01" or "Lupin: S04E01 - Pilot")
        if (seriesName) {
            const baseSeries = String(seriesName).replace(/\s*\(.*?\)\s*$/, '').trim();
            if (baseSeries && t.toLowerCase().indexOf(baseSeries.toLowerCase()) === 0) {
                t = t.slice(baseSeries.length).replace(/^[\s\-_:|.]+/, '').trim();
            }
        }

        // If title starts with SxxExx followed by a separator and a real episode name, keep the real name
        const prefixMatch = t.match(/^S0*\d+\s*[._\-]?\s*E0*\d+\s*[\-_:|\s]+(.+)$/i);
        if (prefixMatch && prefixMatch[1]) {
            t = prefixMatch[1].trim();
        }

        // If the remaining title is just a raw season/episode code (e.g. "S04E01", "S4 E1", "E01"), use clean "Episode X"
        if (!t || /^S0*\d+\s*[._\-]?\s*E0*\d+$/i.test(t) || /^E0*\d+$/i.test(t) || /^Episode\s*0*\d+$/i.test(t)) {
            return fallback;
        }
        return t;
    },

    buildEpisodePlayItem(connection, seriesInfo, seasonsData, seasonNum, epIndex) {
        const seasonStr = String(seasonNum);
        const episodes = (seasonsData && seasonsData[seasonStr]) ? seasonsData[seasonStr] : null;
        if (!episodes || !episodes[epIndex] || !seriesInfo) return null;
        const ep = episodes[epIndex];

        const streamUrl = this.resolveEpisodeUrl(connection, ep);
        if (!streamUrl) return null;

        const epNum = ep.episode_num || ep.episode || (epIndex + 1);
        const epTitle = this.formatEpisodeTitle(ep.title, seriesInfo.name, seasonNum, epNum);
        const epNumStr = `S${seasonNum} E${epNum}`;
        const thumb = (ep.info && ep.info.movie_image) || (ep.info && ep.info.cover) || seriesInfo.poster || '';

        return {
            id: `series_${seriesInfo.id || ''}_${ep.id || ''}`,
            name: `${seriesInfo.name} - ${epNumStr}: ${epTitle}`,
            type: 'series',
            url: streamUrl,
            logo: thumb || seriesInfo.poster,
            category: seriesInfo.name,
            seriesContext: {
                seriesId: seriesInfo.id,
                seriesName: seriesInfo.name,
                poster: seriesInfo.poster,
                plot: seriesInfo.plot,
                seasonsData: seasonsData,
                currentSeason: seasonStr,
                currentEpisodeIndex: epIndex,
                currentEpisodeId: ep.id,
                currentEpisodeNum: epNum,
                currentEpisodeTitle: epTitle
            }
        };
    },

    async loadSeriesSeasons(connection, item) {
        let seasonsData = {};
        const seriesInfo = { ...item };

        if (connection && connection.type === 'xtream') {
            const resp = await this.getSeriesInfo(connection, item.id);
            if (resp) {
                if (resp.info) {
                    seriesInfo.name = resp.info.name || item.name;
                    seriesInfo.poster = this._firstImageUrl(resp.info.cover || resp.info.movie_image || resp.info.backdrop_path) || item.poster;
                    seriesInfo.plot = resp.info.plot || item.plot;
                    seriesInfo.rating = resp.info.rating || item.rating;
                    seriesInfo.year = resp.info.releaseDate || resp.info.year || item.year;
                    seriesInfo.category = resp.info.genre || item.category;
                }
                if (resp.episodes && typeof resp.episodes === 'object') {
                    seasonsData = resp.episodes;
                }
            }
        }

        // Fallback if no episodes data from API (e.g. M3U playlist)
        if (Object.keys(seasonsData).length === 0 && item && item.url) {
            seasonsData['1'] = [{
                id: item.id,
                episode_num: 1,
                title: item.name,
                url: item.url,
                info: { movie_image: item.poster, plot: item.plot }
            }];
        }

        return { seriesInfo, seasonsData };
    }
};
