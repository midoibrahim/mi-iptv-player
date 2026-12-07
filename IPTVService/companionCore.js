/*
 * MI IPTV Player - Shared Companion HTTP Server Core
 *
 * Shared between:
 *   - IPTVService/service.js (webOS background JS service, Node 0.12+)
 *   - windows/main.js        (Windows Electron main process)
 *
 * Endpoints handled:
 *   GET  /setup.html        -> phone setup page (QR code target)
 *   GET  /api/info          -> { ip, port, setupUrl, host }
 *   GET  /api/credentials   -> poll & consume-once credentials submitted by phone
 *   POST /api/credentials   -> receive credentials JSON from phone
 *   GET  /api/proxy?url=... -> stream & HLS (.m3u8) manifest proxy
 *
 * IMPORTANT: webOS 3.x ships Node 0.12 -> this file must remain strict ES5
 * (no let/const, arrow functions, template literals, classes, destructuring).
 */
'use strict';

var http = require('http');
var https = require('https');
var crypto = require('crypto');
var fs = require('fs');
var os = require('os');
var path = require('path');
var urlLib = require('url');

var MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.json': 'application/json'
};

function guessProxyContentType(targetUrl, isM3u8) {
    if (isM3u8) return 'application/vnd.apple.mpegurl';
    var cleanPath = '';
    try {
        cleanPath = String(urlLib.parse(targetUrl).pathname || '').toLowerCase();
    } catch (e) {
        cleanPath = String(targetUrl || '').split('?')[0].toLowerCase();
    }
    var ext = path.extname(cleanPath);
    if (ext && MIME[ext] && MIME[ext].indexOf('image/') === 0) {
        return MIME[ext];
    }
    return 'video/mp2t';
}

var DEFAULT_PREFERRED_IFACES = [
    'wlan0',
    'eth0',
    'Wi-Fi',
    'Ethernet',
    'wlan',
    'eth',
    'Local Area Connection'
];

var _lanIpCache = { key: null, ip: null, ts: 0 };
var LAN_IP_CACHE_TTL_MS = 10000;

function getLanIp(preferred) {
    var prefs = preferred || DEFAULT_PREFERRED_IFACES;
    var cacheKey = prefs.join(',');
    var now = Date.now();
    if (_lanIpCache.key === cacheKey && _lanIpCache.ip && (now - _lanIpCache.ts) < LAN_IP_CACHE_TTL_MS) {
        return _lanIpCache.ip;
    }

    var ifaces = os.networkInterfaces();
    var candidates = [];

    Object.keys(ifaces).forEach(function (name) {
        (ifaces[name] || []).forEach(function (addr) {
            if (addr.family === 'IPv4' && !addr.internal) {
                candidates.push({ name: name, address: addr.address });
            }
        });
    });

    var result = null;
    var i, j, prefLower;
    // 1. Exact interface name match first (e.g. wlan0, eth0 on webOS)
    for (i = 0; i < prefs.length && !result; i++) {
        for (j = 0; j < candidates.length; j++) {
            if (candidates[j].name === prefs[i]) {
                result = candidates[j].address;
                break;
            }
        }
    }
    // 2. Case-insensitive substring match (e.g. "Wi-Fi", "Ethernet 2" on Windows)
    for (i = 0; i < prefs.length && !result; i++) {
        prefLower = String(prefs[i]).toLowerCase();
        for (j = 0; j < candidates.length; j++) {
            if (candidates[j].name.toLowerCase().indexOf(prefLower) >= 0) {
                result = candidates[j].address;
                break;
            }
        }
    }

    if (!result) {
        result = candidates.length ? candidates[0].address : '127.0.0.1';
    }
    _lanIpCache.key = cacheKey;
    _lanIpCache.ip = result;
    _lanIpCache.ts = now;
    return result;
}

function sendJson(res, code, obj) {
    var body = JSON.stringify(obj);
    res.writeHead(code, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(body);
}

function serveStatic(res, staticDir, pathname) {
    var target = pathname;
    if (target === '/' || target === '/setup' || target === '/setup/') {
        target = '/setup.html';
    }
    var resolvedRoot = path.normalize(staticDir);
    var file = path.normalize(path.join(resolvedRoot, target));
    // A prefix test let a sibling folder whose name merely starts the same way through
    // (/srv/www2 when the root is /srv/www). Compare the relative path instead.
    var relTarget = path.relative(resolvedRoot, file);
    if (relTarget.indexOf('..') === 0 || path.isAbsolute(relTarget)) {
        res.writeHead(403);
        res.end();
        return;
    }
    fs.readFile(file, function (err, data) {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
        }
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': data.length,
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(data);
    });
}

function proxyStream(req, res, target, port, agents, redirects, allowInsecure) {
    var hopCount = redirects || 0;
    var insecure = Boolean(allowInsecure);
    var parsed;
    try { parsed = urlLib.parse(target); } catch (e) { parsed = null; }
    if (!parsed || !/^https?:$/.test(parsed.protocol || '')) {
        sendJson(res, 400, { error: 'Invalid url parameter' });
        return;
    }
    var headers = { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18', 'Accept': '*/*' };
    if (req.headers && req.headers.range) headers.Range = req.headers.range;

    var isHttps = parsed.protocol === 'https:';
    var lib = isHttps ? https : http;
    var agent = agents ? (isHttps ? agents.httpsAgent : agents.httpAgent) : undefined;

    var upstream = lib.request({
        method: 'GET',
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.path,
        headers: headers,
        agent: agent,
        // Verify by default. A provider with a broken certificate is retried once below.
        rejectUnauthorized: !insecure
    }, function (up) {
        if (up.statusCode >= 300 && up.statusCode < 400 && up.headers.location && hopCount < 5) {
            up.resume();
            proxyStream(req, res, urlLib.resolve(target, up.headers.location), port, agents, hopCount + 1, insecure);
            return;
        }
        var ctype = (up.headers['content-type'] || '').toLowerCase();
        var isM3u8 = target.toLowerCase().indexOf('.m3u8') >= 0 ||
            ctype.indexOf('mpegurl') >= 0 ||
            ctype.indexOf('x-mpegurl') >= 0;

        var out = {
            'Content-Type': up.headers['content-type'] || guessProxyContentType(target, isM3u8),
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': '*'
        };

        // If this is an HLS playlist (.m3u8), buffer & rewrite relative segment/variant URLs
        // so that all child requests also route through /api/proxy with the final redirected base URL.
        if (isM3u8 && up.statusCode >= 200 && up.statusCode < 300) {
            var MAX_M3U8_BYTES = 2 * 1024 * 1024;
            var chunks = [];
            var totalBytes = 0;
            var abortedOverflow = false;
            up.on('data', function (chunk) {
                if (abortedOverflow) return;
                totalBytes += chunk.length;
                if (totalBytes > MAX_M3U8_BYTES) {
                    abortedOverflow = true;
                    chunks = [];
                    if (typeof upstream.abort === 'function') upstream.abort();
                    if (typeof up.destroy === 'function') up.destroy();
                    if (!res.headersSent) {
                        sendJson(res, 502, { error: 'Playlist exceeded maximum size limit' });
                    } else {
                        res.end();
                    }
                    return;
                }
                chunks.push(chunk);
            });
            up.on('end', function () {
                if (abortedOverflow) return;
                try {
                    var text = Buffer.concat(chunks).toString('utf8');
                    var hostHeader = (req.headers && req.headers.host) ? req.headers.host : ('127.0.0.1:' + port);
                    var proxyOrigin = 'http://' + hostHeader;
                    // Keep the setup token on every rewritten child URL, so segments fetched by
                    // the phone's browser are still authorised.
                    var incomingToken = '';
                    try {
                        var inQuery = urlLib.parse(req.url || '', true).query;
                        incomingToken = (inQuery && (inQuery.t || inQuery.token)) || '';
                    } catch (inErr) { incomingToken = ''; }
                    var tokenSuffix = incomingToken ? ('&t=' + encodeURIComponent(String(incomingToken))) : '';
                    var rewritten = text.split(/\r?\n/).map(function (line) {
                        var trimmed = line.trim();
                        if (!trimmed) return line;
                        if (trimmed.charAt(0) === '#') {
                            return line.replace(/URI="([^"]+)"/g, function (m, uriVal) {
                                var absUri = urlLib.resolve(target, uriVal);
                                return 'URI="' + proxyOrigin + '/api/proxy?url=' + encodeURIComponent(absUri) + tokenSuffix + '"';
                            });
                        }
                        var absUrl = urlLib.resolve(target, trimmed);
                        return proxyOrigin + '/api/proxy?url=' + encodeURIComponent(absUrl) + tokenSuffix;
                    }).join('\n');
                    var buf = typeof Buffer.from === 'function' ? Buffer.from(rewritten, 'utf8') : new Buffer(rewritten, 'utf8');
                    out['Content-Type'] = 'application/vnd.apple.mpegurl';
                    out['Content-Length'] = buf.length;
                    res.writeHead(up.statusCode, out);
                    res.end(buf);
                } catch (e) {
                    res.writeHead(500);
                    res.end();
                }
            });
            return;
        }

        ['content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified', 'expires'].forEach(function (h) {
            if (up.headers[h]) out[h] = up.headers[h];
        });
        res.writeHead(up.statusCode, out);
        if (res.socket && typeof res.socket.setNoDelay === 'function') {
            res.socket.setNoDelay(true);
        }
        up.pipe(res);
    });

    // Set connect/response-header timeout only, NOT an idle stream timeout on live video
    upstream.on('socket', function (socket) {
        if (typeof socket.setNoDelay === 'function') socket.setNoDelay(true);
        socket.setTimeout(15000);
        socket.once('timeout', function () { upstream.abort(); });
    });
    upstream.on('response', function () {
        if (upstream.socket) upstream.socket.setTimeout(0);
    });
    upstream.on('error', function (e) {
        var code = (e && e.code) || '';
        var certIssue = code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
            code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
            code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
            code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' ||
            code === 'CERT_HAS_EXPIRED' ||
            code === 'ERR_TLS_CERT_ALTNAME_INVALID';
        if (certIssue && !insecure) {
            console.warn('[Companion] Certificate check failed for ' + parsed.hostname + ' (' + code + '); retrying once without verification');
            proxyStream(req, res, target, port, agents, hopCount, true);
            return;
        }
        if (!res.headersSent) sendJson(res, 502, { error: 'Streaming proxy error: ' + e.message });
        else res.end();
    });
    res.on('close', function () {
        if (!res.finished && !res.writableEnded) upstream.abort();
    });
    upstream.end();
}

function createCompanionHandler(options) {
    var opts = options || {};
    var port = opts.port || 8089;
    var hostLabel = opts.host || 'tv';
    var staticDir = opts.staticDir || path.join(__dirname, 'www');
    var preferredIfaces = opts.preferredIfaces || DEFAULT_PREFERRED_IFACES;
    var onPoll = typeof opts.onPoll === 'function' ? opts.onPoll : null;
    var onCredentialsReceived = typeof opts.onCredentialsReceived === 'function' ? opts.onCredentialsReceived : null;

    var pendingCredentials = null;
    // The setup port used to accept anything on the LAN: any device could post a provider or
    // use it as an open proxy. A random token, carried only in the QR setup link, is now
    // required from every device that is not this machine.
    var accessToken = opts.token || crypto.randomBytes(12).toString('hex');

    function toBuffer(str) {
        return typeof Buffer.from === 'function' ? Buffer.from(str, 'utf8') : new Buffer(str, 'utf8');
    }

    function isLoopback(req) {
        var addr = (req.socket && req.socket.remoteAddress) || '';
        return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    }

    function tokenMatches(supplied) {
        if (!accessToken || !supplied) return false;
        var a = toBuffer(String(supplied));
        var b = toBuffer(accessToken);
        if (a.length !== b.length) return false;
        var diff = 0;
        for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff === 0;
    }

    function requestToken(parsed) {
        if (parsed && parsed.query && (parsed.query.t || parsed.query.token)) {
            return parsed.query.t || parsed.query.token;
        }
        return '';
    }

    var agents = {
        httpAgent: new http.Agent({ keepAlive: true, maxSockets: 16 }),
        httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 16 })
    };

    function handle(req, res) {
        var parsed = urlLib.parse(req.url || '/', true);
        var p = parsed.pathname;
        var loopback = isLoopback(req);
        var authorized = loopback || tokenMatches(requestToken(parsed));

        if (req.method === 'OPTIONS') {
            sendJson(res, 200, {});
            return;
        }

        if (p === '/api/info' && req.method === 'GET') {
            // Only the app running on this machine may ask: the reply carries the setup token.
            if (!loopback) {
                sendJson(res, 403, { error: 'Setup token required' });
                return;
            }
            if (onPoll) onPoll();
            var ip = getLanIp(preferredIfaces);
            sendJson(res, 200, {
                ip: ip,
                port: port,
                setupUrl: 'http://' + ip + ':' + port + '/setup.html?t=' + accessToken,
                token: accessToken,
                host: hostLabel
            });
            return;
        }

        if (p === '/api/credentials') {
            if (req.method === 'GET') {
                // The TV polls this endpoint; a phone on the LAN must not be able to read it.
                if (!loopback) {
                    sendJson(res, 403, { error: 'Setup token required' });
                    return;
                }
                if (onPoll) onPoll();
                if (pendingCredentials) {
                    var creds = pendingCredentials;
                    pendingCredentials = null; // consume once
                    sendJson(res, 200, { status: 'available', credentials: creds });
                } else {
                    sendJson(res, 200, { status: 'waiting' });
                }
                return;
            }
            if (req.method === 'POST') {
                if (!authorized) {
                    sendJson(res, 403, { status: 'error', message: 'Setup link expired. Scan the QR code on your TV again.' });
                    return;
                }
                var raw = '';
                if (typeof req.setEncoding === 'function') req.setEncoding('utf8');
                req.on('data', function (c) {
                    raw += c;
                    if (raw.length > 64 * 1024 && typeof req.destroy === 'function') req.destroy();
                });
                req.on('end', function () {
                    try {
                        pendingCredentials = JSON.parse(raw);
                        if (onCredentialsReceived) onCredentialsReceived(pendingCredentials);
                        sendJson(res, 200, { status: 'ok', message: 'Credentials sent to TV successfully!' });
                    } catch (e) {
                        sendJson(res, 400, { status: 'error', message: String(e.message || e) });
                    }
                });
                return;
            }
        }

        if (p === '/api/proxy' && req.method === 'GET') {
            if (!authorized) {
                sendJson(res, 403, { error: 'Setup token required' });
                return;
            }
            if (!parsed.query || !parsed.query.url) {
                sendJson(res, 400, { error: 'Missing url parameter' });
                return;
            }
            proxyStream(req, res, String(parsed.query.url), port, agents, 0);
            return;
        }

        if (req.method === 'GET') {
            if (!authorized && (p === '/' || p === '/setup' || p === '/setup/' || p === '/setup.html')) {
                res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Open the setup link shown on your TV (scan its QR code).');
                return;
            }
            serveStatic(res, staticDir, p);
            return;
        }

        sendJson(res, 404, { error: 'Endpoint not found' });
    }

    handle.resetCredentials = function () {
        pendingCredentials = null;
    };

    handle.getSetupToken = function () {
        return accessToken;
    };

    handle.getLanIp = function () {
        return getLanIp(preferredIfaces);
    };

    return handle;
}

module.exports = {
    getLanIp: getLanIp,
    sendJson: sendJson,
    serveStatic: serveStatic,
    proxyStream: proxyStream,
    createCompanionHandler: createCompanionHandler
};

