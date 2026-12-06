#!/usr/bin/env node
/* One number, every manifest.
 *
 * Usage: node scripts/set-version.mjs 1.1.9
 *
 * Writes the version into the one place the app reads it (IPTVPlayer/js/core/version.js)
 * and into every manifest that has to carry it, so the About screen and the packages can
 * never drift apart again. The About row in index.html has no hardcoded number.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] || '').trim().replace(/^v/, '');

if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('Usage: node scripts/set-version.mjs <major.minor.patch>');
    process.exit(1);
}

const write = (rel, body) => {
    writeFileSync(join(root, rel), body);
    console.log('  ' + rel);
};

write('IPTVPlayer/js/core/version.js',
    "window.IPTV = window.IPTV || {};\nwindow.IPTV.VERSION = '" + version + "';\n");

const bumpJson = (rel) => {
    const p = join(root, rel);
    const data = JSON.parse(readFileSync(p, 'utf8'));
    data.version = version;
    write(rel, JSON.stringify(data, null, 2) + '\n');
};

bumpJson('package.json');
bumpJson('IPTVPlayer/appinfo.json');
bumpJson('windows/package.json');

const xmlPath = 'tizen-build/config.xml';
const xml = readFileSync(join(root, xmlPath), 'utf8')
    .replace(/version="\d+\.\d+\.\d+"/, 'version="' + version + '"');
write(xmlPath, xml);

console.log('Version set to ' + version);
