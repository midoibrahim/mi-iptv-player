/* ============================================================
   IPTV Player — Theme Manager
   Centralized Theme Engine & Palette Swapper
   Supports: TV Edition (Default), Midnight Signal, Graphite Amber, OLED Mint, Daylight Slate
   ============================================================ */

window.IPTV = window.IPTV || {};

window.IPTV.ThemeManager = {
    DEFAULT_THEME: 'tv-edition',

    // The 1.1.x default palette. Installs that still carry it are moved to the TV edition look
    // once, so the restyle lands on upgrade without touching a theme the user picked by hand.
    PREVIOUS_DEFAULT: 'midnight-signal',

    LEGACY_MAP: {
        'midnight': 'midnight-signal',
        'oled': 'oled-mint',
        'emerald': 'oled-mint',
        'crimson': 'midnight-signal'
    },

    THEMES: [
        {
            id: 'tv-edition',
            name: 'TV Edition',
            subtitle: 'Default · Near-Black & Mint',
            bg: '#0A0A0A',
            surface: '#121212',
            card: '#141414',
            accent: '#2EE59D',
            focus: '#2EE59D',
            text: '#F1F4F2'
        },
        {
            id: 'midnight-signal',
            name: 'Midnight Signal',
            subtitle: 'Default · Deep Navy & Blue',
            bg: '#0B1220',
            surface: '#131C2E',
            card: '#1C2942',
            accent: '#4F8CFF',
            focus: '#8BB4FF',
            text: '#F2F6FF'
        },
        {
            id: 'graphite-amber',
            name: 'Graphite Amber',
            subtitle: 'Cinema Charcoal & Warm Gold',
            bg: '#121214',
            surface: '#1C1C1F',
            card: '#28282D',
            accent: '#FFB020',
            focus: '#FFC85C',
            text: '#F7F4EE'
        },
        {
            id: 'oled-mint',
            name: 'OLED Mint',
            subtitle: 'True Black & Emerald Mint',
            bg: '#000000',
            surface: '#0D1512',
            card: '#152019',
            accent: '#2EE6A8',
            focus: '#63F0C4',
            text: '#EDFFF7'
        },
        {
            id: 'daylight-slate',
            name: 'Daylight Slate',
            subtitle: 'Bright Room · High-Contrast Light',
            bg: '#E9EEF5',
            surface: '#FFFFFF',
            card: '#E3E9F2',
            accent: '#3D5AFE',
            focus: '#637BFF',
            text: '#161B26'
        }
    ],

    init() {
        this.migratePreviousDefault();
        const savedTheme = this.getSavedTheme();
        this.applyTheme(savedTheme);
    },

    // One-time move off the old default palette onto the TV edition. A deliberate pick of
    // another theme is left alone: only the previous default is migrated.
    migratePreviousDefault() {
        try {
            const key = (window.IPTV.Storage && window.IPTV.Storage.KEYS && window.IPTV.Storage.KEYS.THEME) || 'iptv_theme';
            const flagKey = key + '_tv_edition_migrated';
            if (localStorage.getItem(flagKey)) return;
            if (localStorage.getItem(key) === this.PREVIOUS_DEFAULT) {
                localStorage.setItem(key, this.DEFAULT_THEME);
            }
            localStorage.setItem(flagKey, '1');
        } catch (e) {}
    },

    _resolveThemeId(rawId) {
        if (!rawId) return this.DEFAULT_THEME;
        const mapped = this.LEGACY_MAP[rawId] || rawId;
        const valid = this.THEMES.some(t => t.id === mapped);
        return valid ? mapped : this.DEFAULT_THEME;
    },

    getSavedTheme() {
        try {
            const key = (window.IPTV.Storage && window.IPTV.Storage.KEYS && window.IPTV.Storage.KEYS.THEME) || 'iptv_theme';
            const raw = localStorage.getItem(key);
            return this._resolveThemeId(raw);
        } catch (e) {
            return this.DEFAULT_THEME;
        }
    },

    applyTheme(themeId) {
        const activeTheme = this._resolveThemeId(themeId);

        document.documentElement.setAttribute('data-theme', activeTheme);
        if (document.body) {
            document.body.setAttribute('data-theme', activeTheme);
        }
        try {
            const key = (window.IPTV.Storage && window.IPTV.Storage.KEYS && window.IPTV.Storage.KEYS.THEME) || 'iptv_theme';
            localStorage.setItem(key, activeTheme);
        } catch (e) {}
        return activeTheme;
    },

    getThemes() {
        return this.THEMES;
    }
};
