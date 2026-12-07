#!/usr/bin/env node
/* ============================================================
   Stamp the app version onto every local stylesheet and script tag.

   A TV keeps the previous install's files in its HTTP cache, and it keys that cache on
   the URL. Without a version on the URL, an upgraded build can run last version's JS
   against this version's HTML, which looks exactly like a bug in the app.

   IPTVPlayer/appinfo.json is the single source of the version string. Bump it, then run
   this script, and every css and js URL changes with it.

   Usage:
     node scripts/stamp-asset-version.mjs           rewrite the tags in place
     node scripts/stamp-asset-version.mjs --check   exit 1 if any tag is missing or stale
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const appinfoPath = path.join(root, 'IPTVPlayer', 'appinfo.json');
const appinfo = JSON.parse(fs.readFileSync(appinfoPath, 'utf8'));
const version = String(appinfo.version || '').trim();

if (!version) {
    console.error('stamp-asset-version: appinfo.json has no version');
    process.exit(1);
}

// Only the app's own css and js files are stamped. Vendor bundles (webOSTVjs/) and
// anything loaded from a remote origin keep their own URLs.
const targets = ['IPTVPlayer/index.html', 'IPTVPlayer/setup.html'].filter((rel) =>
    fs.existsSync(path.join(root, rel))
);
const tagPattern = /(src|href)="((?:css|js)\/[^"?#]+)(\?v=[^"]*)?"/g;
const check = process.argv.includes('--check');
let problems = 0;

for (const rel of targets) {
    const file = path.join(root, rel);
    const before = fs.readFileSync(file, 'utf8');
    const after = before.replace(tagPattern, (match, attr, url) => `${attr}="${url}?v=${version}"`);
    if (check) {
        if (before !== after) {
            const stale = [...before.matchAll(tagPattern)]
                .filter((m) => m[3] !== `?v=${version}`)
                .map((m) => m[2]);
            problems += stale.length || 1;
            console.error(`${rel}: ${stale.length || 1} asset tag(s) not at ?v=${version}${stale.length ? ': ' + stale.join(', ') : ''}`);
        }
        continue;
    }
    if (before !== after) {
        fs.writeFileSync(file, after);
        const count = [...before.matchAll(tagPattern)].length;
        console.log(`${rel}: stamped ${count} asset tag(s) at ?v=${version}`);
    } else {
        console.log(`${rel}: already at ?v=${version}`);
    }
}

if (check && problems > 0) {
    console.error(`Run: node scripts/stamp-asset-version.mjs (appinfo version ${version})`);
    process.exit(1);
}
if (check) console.log(`All asset tags at ?v=${version}`);
