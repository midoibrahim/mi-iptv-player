/* ============================================================
   Build identity stamp for the About card.

   Each packaging step copies the app into a staging folder; this
   writes js/buildInfo.js into that copy with the version, the short
   git commit and the target, and points the script tag at the commit
   so a cached copy from an older build can never be served.

   The committed IPTVPlayer/js/buildInfo.js is the fallback used when
   the app runs straight from source.
   ============================================================ */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// What actually ships in every target. Restricting the dirty check to these
// keeps build outputs (dist/, build/) from marking a clean build as dirty.
const SOURCE_PATHS = ['IPTVPlayer', 'IPTVService', 'package.json'];

function readBuildInfo(version, target) {
    let commit = 'unknown';
    let dirty = false;
    try {
        commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim() || 'unknown';
        const changes = execSync(
            `git status --porcelain --untracked-files=no -- ${SOURCE_PATHS.join(' ')}`,
            { cwd: ROOT, encoding: 'utf8' }
        ).trim();
        dirty = changes.length > 0;
    } catch (e) {
        // Not a git checkout (a downloaded zip): the build cannot name its commit.
    }
    return {
        version: version ? String(version) : 'dev',
        commit: dirty ? commit + '-dirty' : commit,
        target: target,
    };
}

function stamp(appDir, version, target) {
    const info = readBuildInfo(version, target);
    const jsDir = path.join(appDir, 'js');
    if (!fs.existsSync(jsDir)) return info;
    fs.writeFileSync(
        path.join(jsDir, 'buildInfo.js'),
        'window.IPTV_BUILD = ' + JSON.stringify(info) + ';\n'
    );
    const indexPath = path.join(appDir, 'index.html');
    if (fs.existsSync(indexPath)) {
        const html = fs.readFileSync(indexPath, 'utf8');
        // Every asset tag carries the commit, not just the build-info file: a TV caches by URL,
        // so a new build has to change the URLs or the old CSS and JS keep running.
        const stamped = html.replace(/\?v=[^"']*/g, '?v=' + info.commit);
        if (stamped !== html) fs.writeFileSync(indexPath, stamped);
    }
    return info;
}

module.exports = { stamp, readBuildInfo };
