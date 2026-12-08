/**
 * Generates the standalone, self-contained, conflict-free embeddable JavaScript
 * served at `/countdown-widget.js` across Cloudflare Workers, Cloudflare Pages,
 * and Express.
 *
 * Strictly zero external dependencies and isolated inside Shadow DOM (with unique
 * prefixed CSS fallback) so host site CSS/JS can never interfere.
 */

export function buildCountdownWidgetScript(): string {
  return `(function () {
  'use strict';

  var WIDGET_VERSION = '2026.12.08';
  var REFRESH_INTERVAL_MS = 45000;
  var STORAGE_PREFIX = 'tgscw_cache_v1_';

  var PRESET_THEMES = {
    royal_aurora: {
      stops: ['#2563eb', '#7c3aed', '#ec4899', '#f97316'],
      dark: { bg1: '#0f172a', bg2: '#1e1b4b', accent1: '#3b82f6', accent2: '#ec4899', text: '#f8fafc', card: 'rgba(15, 23, 42, 0.74)' },
      light: { bg1: '#f8fafc', bg2: '#eef2ff', accent1: '#2563eb', accent2: '#db2777', text: '#0f172a', card: 'rgba(255, 255, 255, 0.90)' }
    },
    sunset_gold: {
      stops: ['#7c3aed', '#db2777', '#f97316', '#eab308'],
      dark: { bg1: '#181024', bg2: '#2d142c', accent1: '#f97316', accent2: '#facc15', text: '#fffbeb', card: 'rgba(24, 16, 36, 0.76)' },
      light: { bg1: '#fffbeb', bg2: '#fff7ed', accent1: '#ea580c', accent2: '#ca8a04', text: '#1e1b4b', card: 'rgba(255, 255, 255, 0.92)' }
    },
    crimson_violet: {
      stops: ['#6d28d9', '#be185d', '#f43f5e', '#f59e0b'],
      dark: { bg1: '#1a0b1c', bg2: '#31102f', accent1: '#ec4899', accent2: '#f59e0b', text: '#fdf2f8', card: 'rgba(26, 11, 28, 0.76)' },
      light: { bg1: '#fdf2f8', bg2: '#faf5ff', accent1: '#be185d', accent2: '#d97706', text: '#1f1235', card: 'rgba(255, 255, 255, 0.92)' }
    },
    electric_ocean: {
      stops: ['#1d4ed8', '#4f46e5', '#a855f7', '#fb923c'],
      dark: { bg1: '#0b132b', bg2: '#1c2541', accent1: '#38bdf8', accent2: '#fb923c', text: '#f0f9ff', card: 'rgba(11, 19, 43, 0.76)' },
      light: { bg1: '#f0f9ff', bg2: '#eef2ff', accent1: '#1d4ed8', accent2: '#ea580c', text: '#0f172a', card: 'rgba(255, 255, 255, 0.92)' }
    },
    festive_ember: {
      stops: ['#eab308', '#f97316', '#ec4899', '#3b82f6'],
      dark: { bg1: '#12131f', bg2: '#24172b', accent1: '#f59e0b', accent2: '#ec4899', text: '#ffffff', card: 'rgba(18, 19, 31, 0.78)' },
      light: { bg1: '#ffffff', bg2: '#fefce8', accent1: '#d97706', accent2: '#2563eb', text: '#0f172a', card: 'rgba(255, 255, 255, 0.94)' }
    },
    custom: {
      stops: ['#2563eb', '#9333ea', '#ec4899', '#f59e0b'],
      dark: { bg1: '#0f172a', bg2: '#1e293b', accent1: '#3b82f6', accent2: '#f59e0b', text: '#f8fafc', card: 'rgba(15, 23, 42, 0.78)' },
      light: { bg1: '#f8fafc', bg2: '#f1f5f9', accent1: '#2563eb', accent2: '#f59e0b', text: '#0f172a', card: 'rgba(255, 255, 255, 0.92)' }
    }
  };

  var CATEGORY_NAMES = {
    christmas: 'Christmas',
    new_year: 'New Year',
    easter: 'Easter',
    birthday: 'Birthday',
    anniversary: 'Anniversary',
    church: 'Church Programme',
    conference: 'Conference',
    product_launch: 'Product Launch',
    examination: 'School Examination',
    special: 'Special Occasion',
    custom: 'Featured Event'
  };

  function safeStr(v) {
    return v === null || v === undefined ? '' : String(v);
  }

  function safeUrl(raw) {
    var s = safeStr(raw).trim();
    if (!s) return '';
    if (/^https?:\\/\\//i.test(s) || s.charAt(0) === '/') return s;
    return '';
  }

  function pad2(n) {
    var x = Math.max(0, Math.floor(n));
    return x < 10 ? '0' + x : String(x);
  }

  function detectApiOrigin(scriptEl) {
    try {
      if (scriptEl && scriptEl.getAttribute('data-api-base')) {
        return scriptEl.getAttribute('data-api-base').replace(/\\/+$/, '');
      }
      if (scriptEl && scriptEl.src) {
        return new URL(scriptEl.src, window.location.href).origin;
      }
    } catch (e) {}
    return window.location.origin;
  }

  function buildStyles(uid, palette, themeMode, layoutStyle, bgImageUrl) {
    var isLight = themeMode === 'light';
    var mutedText = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.78)';
    var tileBorder = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
    var outerBorder = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.14)';
    var gradientCss = 'linear-gradient(125deg, ' + palette.stops.join(', ') + ')';
    var isCompact = layoutStyle === 'compact_bar';

    return [
      ':host, #' + uid + ' { display: block; width: 100%; max-width: 100%; box-sizing: border-box; font-family: "Plus Jakarta Sans", "Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.4; color: ' + palette.text + '; overflow-x: hidden; }',
      '.tgscw-wrap, .tgscw-wrap * { box-sizing: border-box; margin: 0; padding: 0; }',
      '.tgscw-wrap { position: relative; width: 100%; max-width: 100%; border-radius: 20px; overflow: hidden; border: 1px solid ' + outerBorder + '; background: linear-gradient(135deg, ' + palette.bg1 + ' 0%, ' + palette.bg2 + ' 100%); box-shadow: 0 20px 50px -18px rgba(15, 23, 42, 0.35); color: ' + palette.text + '; container-type: inline-size; }',
      '.tgscw-gradient-aura { position: absolute; inset: 0; background: ' + gradientCss + '; background-size: 260% 260%; opacity: ' + (bgImageUrl ? (isLight ? '0.26' : '0.32') : (isLight ? '0.16' : '0.28')) + '; animation: tgscwFlow 14s ease infinite; pointer-events: none; z-index: 0; }',
      bgImageUrl ? '.tgscw-bg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; opacity: ' + (isLight ? '0.32' : '0.45') + '; pointer-events: none; }' : '',
      bgImageUrl ? '.tgscw-scrim { position: absolute; inset: 0; background: ' + (isLight ? 'linear-gradient(180deg, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.88) 100%)' : 'linear-gradient(180deg, rgba(10,15,30,0.68) 0%, rgba(10,15,30,0.86) 100%)') + '; z-index: 0; pointer-events: none; }' : '',
      '.tgscw-accent-bar { position: relative; z-index: 2; height: 4px; width: 100%; background: ' + gradientCss + '; background-size: 220% 220%; animation: tgscwFlow 9s ease infinite; }',
      '.tgscw-inner { position: relative; z-index: 2; padding: ' + (isCompact ? '18px 20px' : '28px 24px') + '; display: flex; flex-direction: column; gap: ' + (isCompact ? '14px' : '20px') + '; }',
      '.tgscw-top-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }',
      '.tgscw-meta { font-size: 12px; font-weight: 600; color: ' + mutedText + '; letter-spacing: 0.01em; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }',
      '.tgscw-dot { opacity: 0.5; }',
      '.tgscw-cat { color: ' + palette.accent1 + '; font-weight: 700; }',
      '.tgscw-head { display: flex; flex-direction: column; gap: 8px; max-width: 72ch; }',
      '.tgscw-title { font-size: clamp(1.35rem, 3vw, 2.25rem); font-weight: 800; line-height: 1.18; letter-spacing: -0.02em; color: ' + palette.text + '; text-wrap: balance; word-break: break-word; }',
      '.tgscw-desc { font-size: clamp(0.875rem, 1.5vw, 1rem); line-height: 1.55; color: ' + mutedText + '; word-break: break-word; }',
      '.tgscw-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(8px, 2vw, 16px); width: 100%; }',
      '.tgscw-tile { position: relative; border-radius: 14px; padding: clamp(12px, 2.5vw, 20px) 8px; background: ' + palette.card + '; border: 1px solid ' + tileBorder + '; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-width: 0; overflow: hidden; }',
      '.tgscw-tile::after { content: ""; position: absolute; left: 16%; right: 16%; bottom: 0; height: 2px; background: ' + gradientCss + '; opacity: 0.85; border-radius: 2px; }',
      '.tgscw-num { font-family: ui-monospace, "JetBrains Mono", "SFMono-Regular", Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; font-size: clamp(1.65rem, 4.4vw, 3.1rem); font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; color: ' + palette.text + '; display: inline-block; will-change: transform, opacity; }',
      '.tgscw-num-tick { animation: tgscwPop 260ms cubic-bezier(0.16, 1, 0.3, 1); }',
      '.tgscw-label { font-size: clamp(0.68rem, 1.2vw, 0.78rem); font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ' + mutedText + '; }',
      '.tgscw-complete { padding: 22px 20px; border-radius: 14px; background: ' + palette.card + '; border: 1px solid ' + tileBorder + '; backdrop-filter: blur(12px); text-align: center; }',
      '.tgscw-complete-msg { font-size: clamp(1.1rem, 2.5vw, 1.55rem); font-weight: 800; line-height: 1.35; color: ' + palette.text + '; }',
      '.tgscw-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding-top: 10px; border-top: 1px solid ' + outerBorder + '; font-size: 12px; color: ' + mutedText + '; }',
      '.tgscw-brand { color: ' + palette.text + '; text-decoration: none; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; transition: opacity 150ms ease; }',
      '.tgscw-brand:hover { opacity: 0.8; text-decoration: underline; }',
      '.tgscw-brand-mark { width: 18px; height: 18px; border-radius: 5px; background: ' + gradientCss + '; display: inline-flex; align-items: center; justify-content: center; color: #ffffff; font-size: 10px; font-weight: 900; flex-shrink: 0; }',
      '.tgscw-skel { height: 180px; border-radius: 20px; background: linear-gradient(90deg, rgba(148,163,184,0.16) 25%, rgba(148,163,184,0.28) 50%, rgba(148,163,184,0.16) 75%); background-size: 200% 100%; animation: tgscwShimmer 1.4s infinite; }',
      '.tgscw-empty { padding: 14px 18px; border-radius: 12px; border: 1px solid ' + outerBorder + '; font-size: 13px; color: ' + mutedText + '; background: ' + palette.card + '; }',
      '@keyframes tgscwFlow { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }',
      '@keyframes tgscwPop { 0% { transform: translateY(-4px) scale(0.96); opacity: 0.55; } 100% { transform: translateY(0) scale(1); opacity: 1; } }',
      '@keyframes tgscwShimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }',
      '@media (max-width: 480px) { .tgscw-inner { padding: 18px 14px; } .tgscw-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } }',
      '@container (max-width: 440px) { .tgscw-inner { padding: 18px 14px; } .tgscw-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } }',
      '@media (prefers-reduced-motion: reduce) { .tgscw-gradient-aura, .tgscw-accent-bar, .tgscw-num-tick, .tgscw-skel { animation: none !important; } }'
    ].join('\\n');
  }

  function resolvePalette(ev, overrideTheme) {
    var theme = overrideTheme === 'light' || overrideTheme === 'dark' ? overrideTheme : (ev.theme === 'light' ? 'light' : 'dark');
    var preset = PRESET_THEMES[ev.colorPreset] || PRESET_THEMES.royal_aurora;
    var base = theme === 'light' ? preset.light : preset.dark;
    var custom = ev.customColors || {};
    var p = {
      stops: preset.stops.slice(),
      bg1: safeStr(custom.backgroundPrimary).trim() || base.bg1,
      bg2: safeStr(custom.backgroundSecondary).trim() || base.bg2,
      accent1: safeStr(custom.accentPrimary).trim() || base.accent1,
      accent2: safeStr(custom.accentSecondary).trim() || base.accent2,
      text: safeStr(custom.textColor).trim() || base.text,
      card: safeStr(custom.cardBgColor).trim() || base.card
    };
    if (custom.accentPrimary || custom.accentSecondary) {
      p.stops = [p.accent1, '#7c3aed', '#ec4899', p.accent2];
    }
    return { theme: theme, palette: p };
  }

  function formatEventDate(iso, timezone) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      var opts = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
      if (timezone && timezone !== 'local') {
        try {
          return new Intl.DateTimeFormat(undefined, Object.assign({}, opts, { timeZone: timezone, timeZoneName: 'short' })).format(d);
        } catch (e) {}
      }
      return new Intl.DateTimeFormat(undefined, opts).format(d);
    } catch (e) {
      return '';
    }
  }

  function mountWidget(containerEl, scriptEl) {
    if (!containerEl || containerEl.__tgscwMounted) return;
    containerEl.__tgscwMounted = true;

    var instanceId = 'tgscw_' + Math.random().toString(36).slice(2, 9);
    var eventId = safeStr(containerEl.getAttribute('data-event-id') || (scriptEl && scriptEl.getAttribute('data-event-id')) || 'default').trim() || 'default';
    var overrideTheme = safeStr(containerEl.getAttribute('data-theme') || (scriptEl && scriptEl.getAttribute('data-theme'))).trim().toLowerCase();
    var apiBase = detectApiOrigin(scriptEl);
    var cacheKey = STORAGE_PREFIX + eventId + '_' + (window.location.hostname || 'local');

    var shadow = null;
    try {
      shadow = containerEl.shadowRoot || containerEl.attachShadow({ mode: 'open' });
    } catch (e) {
      shadow = null;
    }
    var root = shadow || containerEl;
    if (!shadow) {
      containerEl.id = containerEl.id || instanceId;
    }

    var state = {
      event: null,
      clockOffsetMs: 0,
      lastVersion: '',
      lastValues: { d: '', h: '', m: '', s: '' },
      tickTimer: null,
      pollTimer: null,
      status: 'loading',
      errorMessage: ''
    };

    var domRefs = { days: null, hours: null, minutes: null, seconds: null };

    function clearTimers() {
      if (state.tickTimer) {
        clearInterval(state.tickTimer);
        state.tickTimer = null;
      }
    }

    function computeRemaining(targetIso) {
      var targetMs = Date.parse(targetIso);
      if (isNaN(targetMs)) return { expired: true, d: 0, h: 0, m: 0, s: 0 };
      var nowMs = Date.now() + state.clockOffsetMs;
      var diff = targetMs - nowMs;
      if (diff <= 0) {
        return { expired: true, d: 0, h: 0, m: 0, s: 0 };
      }
      var totalSec = Math.floor(diff / 1000);
      var d = Math.floor(totalSec / 86400);
      var h = Math.floor((totalSec % 86400) / 3600);
      var m = Math.floor((totalSec % 3600) / 60);
      var s = totalSec % 60;
      return { expired: false, d: d, h: h, m: m, s: s };
    }

    function triggerPop(el) {
      if (!el) return;
      el.classList.remove('tgscw-num-tick');
      void el.offsetWidth;
      el.classList.add('tgscw-num-tick');
    }

    function updateTicks() {
      if (!state.event) return;
      var rem = computeRemaining(state.event.targetDate);
      if (rem.expired) {
        clearTimers();
        renderEvent(state.event);
        return;
      }
      var nextD = rem.d > 99 ? String(rem.d) : pad2(rem.d);
      var nextH = pad2(rem.h);
      var nextM = pad2(rem.m);
      var nextS = pad2(rem.s);

      if (domRefs.days && state.lastValues.d !== nextD) {
        domRefs.days.textContent = nextD;
        if (state.lastValues.d) triggerPop(domRefs.days);
        state.lastValues.d = nextD;
      }
      if (domRefs.hours && state.lastValues.h !== nextH) {
        domRefs.hours.textContent = nextH;
        if (state.lastValues.h) triggerPop(domRefs.hours);
        state.lastValues.h = nextH;
      }
      if (domRefs.minutes && state.lastValues.m !== nextM) {
        domRefs.minutes.textContent = nextM;
        if (state.lastValues.m) triggerPop(domRefs.minutes);
        state.lastValues.m = nextM;
      }
      if (domRefs.seconds && state.lastValues.s !== nextS) {
        domRefs.seconds.textContent = nextS;
        if (state.lastValues.s) triggerPop(domRefs.seconds);
        state.lastValues.s = nextS;
      }
    }

    function renderLoading() {
      root.textContent = '';
      var style = document.createElement('style');
      var fallback = resolvePalette({ colorPreset: 'royal_aurora', theme: overrideTheme || 'dark' }, overrideTheme);
      style.textContent = buildStyles(instanceId, fallback.palette, fallback.theme, 'hero_banner', '');
      var wrap = document.createElement('div');
      wrap.className = 'tgscw-wrap';
      var skel = document.createElement('div');
      skel.className = 'tgscw-skel';
      wrap.appendChild(skel);
      root.appendChild(style);
      root.appendChild(wrap);
    }

    function renderUnavailable(msg) {
      clearTimers();
      root.textContent = '';
      if (!msg) return;
      var style = document.createElement('style');
      var fallback = resolvePalette({ colorPreset: 'royal_aurora', theme: overrideTheme || 'light' }, overrideTheme);
      style.textContent = buildStyles(instanceId, fallback.palette, fallback.theme, 'compact_bar', '');
      var box = document.createElement('div');
      box.className = 'tgscw-empty';
      box.textContent = msg;
      root.appendChild(style);
      root.appendChild(box);
    }

    function renderEvent(ev) {
      clearTimers();
      state.event = ev;
      state.lastValues = { d: '', h: '', m: '', s: '' };
      domRefs = { days: null, hours: null, minutes: null, seconds: null };

      var resolved = resolvePalette(ev, overrideTheme);
      var bgImg = safeUrl(ev.backgroundImageUrl);
      if (bgImg && bgImg.charAt(0) === '/') {
        bgImg = apiBase + bgImg;
      }

      root.textContent = '';
      var style = document.createElement('style');
      style.textContent = buildStyles(instanceId, resolved.palette, resolved.theme, ev.layoutStyle || 'hero_banner', bgImg);
      root.appendChild(style);

      var wrap = document.createElement('div');
      wrap.className = 'tgscw-wrap';
      wrap.setAttribute('data-tgscw-version', WIDGET_VERSION);

      if (bgImg) {
        var img = document.createElement('img');
        img.className = 'tgscw-bg-img';
        img.src = bgImg;
        img.alt = safeStr(ev.title);
        img.setAttribute('referrerpolicy', 'no-referrer');
        img.onerror = function () { img.style.display = 'none'; };
        wrap.appendChild(img);
        var scrim = document.createElement('div');
        scrim.className = 'tgscw-scrim';
        wrap.appendChild(scrim);
      }

      var aura = document.createElement('div');
      aura.className = 'tgscw-gradient-aura';
      wrap.appendChild(aura);

      var bar = document.createElement('div');
      bar.className = 'tgscw-accent-bar';
      wrap.appendChild(bar);

      var inner = document.createElement('div');
      inner.className = 'tgscw-inner';

      var topRow = document.createElement('div');
      topRow.className = 'tgscw-top-row';
      var meta = document.createElement('div');
      meta.className = 'tgscw-meta';

      var catSpan = document.createElement('span');
      catSpan.className = 'tgscw-cat';
      catSpan.textContent = CATEGORY_NAMES[ev.category] || 'Special Event';
      meta.appendChild(catSpan);

      var dateText = formatEventDate(ev.targetDate, ev.timezone);
      if (dateText) {
        var sep = document.createElement('span');
        sep.className = 'tgscw-dot';
        sep.textContent = '·';
        meta.appendChild(sep);

        var dateSpan = document.createElement('span');
        dateSpan.textContent = dateText;
        meta.appendChild(dateSpan);
      }
      topRow.appendChild(meta);
      inner.appendChild(topRow);

      var head = document.createElement('div');
      head.className = 'tgscw-head';
      var titleEl = document.createElement('h2');
      titleEl.className = 'tgscw-title';
      titleEl.textContent = safeStr(ev.title || 'Upcoming Event');
      head.appendChild(titleEl);

      if (ev.description) {
        var descEl = document.createElement('p');
        descEl.className = 'tgscw-desc';
        descEl.textContent = safeStr(ev.description);
        head.appendChild(descEl);
      }
      inner.appendChild(head);

      var rem = computeRemaining(ev.targetDate);
      if (rem.expired) {
        var compBox = document.createElement('div');
        compBox.className = 'tgscw-complete';
        var compText = document.createElement('p');
        compText.className = 'tgscw-complete-msg';
        compText.textContent = safeStr(ev.completionMessage || 'The countdown is complete! The event is now live.');
        compBox.appendChild(compText);
        inner.appendChild(compBox);
      } else {
        var grid = document.createElement('div');
        grid.className = 'tgscw-grid';
        var units = [
          { key: 'days', label: 'Days', val: rem.d > 99 ? String(rem.d) : pad2(rem.d) },
          { key: 'hours', label: 'Hours', val: pad2(rem.h) },
          { key: 'minutes', label: 'Minutes', val: pad2(rem.m) },
          { key: 'seconds', label: 'Seconds', val: pad2(rem.s) }
        ];
        for (var i = 0; i < units.length; i++) {
          var u = units[i];
          var tile = document.createElement('div');
          tile.className = 'tgscw-tile';
          var num = document.createElement('span');
          num.className = 'tgscw-num';
          num.textContent = u.val;
          var lbl = document.createElement('span');
          lbl.className = 'tgscw-label';
          lbl.textContent = u.label;
          tile.appendChild(num);
          tile.appendChild(lbl);
          grid.appendChild(tile);
          domRefs[u.key] = num;
          state.lastValues[u.key.charAt(0)] = u.val;
        }
        inner.appendChild(grid);
        state.tickTimer = setInterval(updateTicks, 1000);
      }

      if (ev.showBranding !== false) {
        var footer = document.createElement('div');
        footer.className = 'tgscw-footer';
        var brandLink = document.createElement('a');
        brandLink.className = 'tgscw-brand';
        brandLink.href = safeUrl(ev.brandingUrl) || 'https://sth.tonygists.name.ng';
        brandLink.target = '_blank';
        brandLink.rel = 'noopener noreferrer';

        var mark = document.createElement('span');
        mark.className = 'tgscw-brand-mark';
        mark.textContent = 'T';
        brandLink.appendChild(mark);

        var brandTxt = document.createElement('span');
        brandTxt.textContent = safeStr(ev.brandingText || 'Powered by Tonygists');
        brandLink.appendChild(brandTxt);

        footer.appendChild(brandLink);
        inner.appendChild(footer);
      }

      wrap.appendChild(inner);
      root.appendChild(wrap);
    }

    function applyConfigPayload(payload) {
      if (!payload || !payload.success || !payload.event) {
        renderUnavailable('');
        return;
      }
      if (payload.serverTime) {
        var serverMs = Date.parse(payload.serverTime);
        if (!isNaN(serverMs)) {
          state.clockOffsetMs = serverMs - Date.now();
        }
      }
      var versionSig = JSON.stringify(payload.event);
      if (versionSig !== state.lastVersion) {
        state.lastVersion = versionSig;
        renderEvent(payload.event);
      }
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ event: payload.event, savedAt: Date.now() }));
      } catch (e) {}
    }

    function fetchLiveConfig(isInitial) {
      var hostParam = encodeURIComponent(window.location.hostname || '');
      var endpoint = apiBase + '/api/public/countdown?id=' + encodeURIComponent(eventId) + '&host=' + hostParam + '&_t=' + Date.now();
      fetch(endpoint, { method: 'GET', mode: 'cors', credentials: 'omit' })
        .then(function (res) {
          if (!res.ok) {
            if (res.status === 404 || res.status === 403) {
              try { localStorage.removeItem(cacheKey); } catch (e) {}
              renderUnavailable('');
              return null;
            }
            throw new Error('HTTP ' + res.status);
          }
          return res.json();
        })
        .then(function (data) {
          if (data) applyConfigPayload(data);
        })
        .catch(function () {
          if (isInitial && !state.event) {
            renderUnavailable('Unable to load countdown right now.');
          }
        });
    }

    // Hydrate from localStorage cache immediately for instant paint if available
    var hadCache = false;
    try {
      var cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) {
        var parsedCache = JSON.parse(cachedRaw);
        if (parsedCache && parsedCache.event && parsedCache.event.targetDate) {
          hadCache = true;
          state.lastVersion = JSON.stringify(parsedCache.event);
          renderEvent(parsedCache.event);
        }
      }
    } catch (e) {}

    if (!hadCache) {
      renderLoading();
    }

    fetchLiveConfig(true);
    state.pollTimer = setInterval(function () {
      if (document.visibilityState !== 'hidden') {
        fetchLiveConfig(false);
      }
    }, REFRESH_INTERVAL_MS);
  }

  function discoverAndMountAll(capturedScript) {
    var scripts = document.querySelectorAll('script[src*="countdown-widget.js"]');
    var primaryScript = capturedScript || (scripts.length ? scripts[scripts.length - 1] : null);

    var explicitTargets = document.querySelectorAll('[data-tonygists-countdown], #tonygists-countdown, .tonygists-countdown');
    for (var i = 0; i < explicitTargets.length; i++) {
      var el = explicitTargets[i];
      if (!el.__tgscwMounted) {
        var pairedScript = primaryScript;
        if (!el.getAttribute('data-event-id')) {
          var nextEl = el.nextElementSibling;
          if (nextEl && nextEl.tagName === 'SCRIPT' && (nextEl.getAttribute('src') || '').indexOf('countdown-widget.js') !== -1) {
            pairedScript = nextEl;
          }
        }
        mountWidget(el, pairedScript);
      }
    }

    // Support multiple script embeds paired with sibling or custom target IDs
    for (var j = 0; j < scripts.length; j++) {
      var s = scripts[j];
      var targetSel = s.getAttribute('data-target');
      if (targetSel) {
        var customTarget = document.querySelector(targetSel);
        if (customTarget && !customTarget.__tgscwMounted) {
          mountWidget(customTarget, s);
        }
      }
    }
  }

  var currentScriptRef = document.currentScript || null;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      discoverAndMountAll(currentScriptRef);
    });
  } else {
    discoverAndMountAll(currentScriptRef);
  }

  // Expose safe read-only manual mount helper for dynamic SPA host sites
  if (!window.TonygistsCountdown) {
    window.TonygistsCountdown = {
      version: WIDGET_VERSION,
      mount: function (elOrSelector) {
        var el = typeof elOrSelector === 'string' ? document.querySelector(elOrSelector) : elOrSelector;
        if (el) mountWidget(el, currentScriptRef);
      }
    };
  }
})();
`;
}
