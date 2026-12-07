/* Fallback build identity, used when the app runs straight from source
   (no packaging step). Every build overwrites this file in its staged copy
   with the real version, commit and target; see scripts/stampBuildInfo.js. */
window.IPTV_BUILD = window.IPTV_BUILD || { version: 'dev', commit: 'dev', target: 'web' };
