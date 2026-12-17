/**
 * orca-bridge.mjs — Orca ⇄ dsh-wallpaper-engine browser-half adapter.
 *
 * Provides the small host surface the upstream client expects
 * (`ctx.effect / ctx.on / ctx.slots / ctx.get("theme"|"locale"|"shortcuts")`),
 * mounts the full settings UI in a "Studio" modal, maps Orca's DOM onto the
 * semantic anchors used by the engine and subpackages.
 */

import icon from './orca.svg';

const SUBPACKAGES = [
  'dsh-plugin-wallpaper-engine-media-bridge',
  'dsh-plugin-wallpaper-engine-seasonal',
  'dsh-plugin-wallpaper-engine-composer-mascots',
  'dsh-plugin-wallpaper-engine-fx',
  'dsh-plugin-wallpaper-engine-parallax',
  'dsh-plugin-wallpaper-engine-fonts',
  'dsh-plugin-wallpaper-engine-glass',
];
const LANG_KEY = 'orca-we:lang';
const FAB_KEY = 'orca-we:hide-fab';
const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent || '');
const IS_WIN = /Win/i.test(navigator.platform || navigator.userAgent || '');

export function boot({ React, ReactDOM, ReactDOMClient, css }) {
  const cfg = window.__ORCA_WE_CONFIG__ || {};
  const disposers = [];
  const onDispose = (fn) => { if (typeof fn === 'function') disposers.push(fn); };
  const loader = window.__ModuleLoader__;
  loader.restore();
  const dark = document.body.getAttribute('data-ds-dark-theme');
  onDispose(() => {
    if (dark === null) document.body.removeAttribute('data-ds-dark-theme');
    else document.body.setAttribute('data-ds-dark-theme', dark);
    delete globalThis.__ORCA_WE_ORIGIN__;
  });

  globalThis.__ORCA_WE_ORIGIN__ = cfg.apiBase || '';
  loader.provide('react', React);
  loader.provide('react-dom', ReactDOM);
  loader.provide('react-dom/client', ReactDOMClient);

  // ── CSS ────────────────────────────────────────────────────────────────
  const style = document.createElement('style');
  style.id = 'orca-we-style';
  style.textContent = css;
  document.head.appendChild(style);
  onDispose(() => style.remove());

  // ── Event bus (ctx.on) ────────────────────────────────────────────────
  const bus = new Map();
  const on = (name, cb) => {
    if (!bus.has(name)) bus.set(name, new Set());
    bus.get(name).add(cb);
    return () => bus.get(name)?.delete(cb);
  };
  const fire = (name, payload) => {
    for (const cb of bus.get(name) || []) { try { cb(payload); } catch (e) { console.warn('[orca-we]', name, e); } }
  };

  // ── theme service ─────────────────────────────────────────────────────
  // Orca owns light/dark (html.dark / html.light); custom ids (the engine's glass
  // themes) are tracked here and only change the engine-side colour scheme.
  const html = document.documentElement;
  const orcaScheme = () => (html.classList.contains('dark') ? 'dark' : 'light');
  const customs = new Map();
  let preference = 'system';
  let activeCustom = '';
  const themeSnapshot = () => {
    if (activeCustom && customs.has(activeCustom)) {
      const d = customs.get(activeCustom);
      return { preference: activeCustom, active: { id: activeCustom, colorScheme: d.colorScheme || orcaScheme(), tokens: d.tokens || {} } };
    }
    const s = ['dark', 'light'].includes(preference) ? preference : orcaScheme();
    return { preference, active: { id: s, colorScheme: s, tokens: {} } };
  };
  const paintTheme = () => {
    const snap = themeSnapshot();
    document.body.toggleAttribute('data-ds-dark-theme', snap.active.colorScheme === 'dark');
    html.toggleAttribute('data-orca-we-glass', Boolean(activeCustom));
    return snap;
  };
  const publishTheme = () => fire('theme/change', paintTheme());
  const theme = {
    getTheme: themeSnapshot,
    register(def) {
      if (!def || !def.id) throw new Error('theme id required');
      if (customs.has(def.id)) throw new Error('theme already registered: ' + def.id);
      customs.set(def.id, def);
      publishTheme();
      return () => { customs.delete(def.id); if (activeCustom === def.id) activeCustom = ''; publishTheme(); };
    },
    setTheme(id) {
      if (customs.has(id)) activeCustom = id;
      else { activeCustom = ''; preference = id; }
      publishTheme();
    },
  };
  const themeObserver = new MutationObserver(() => {
    if (activeCustom) paintTheme(); else publishTheme();
  });
  themeObserver.observe(html, { attributes: true, attributeFilter: ['class'] });
  onDispose(() => themeObserver.disconnect());
  paintTheme();

  // ── locale service (zh / en, live switch) ─────────────────────────────
  const detectLang = () => {
    try { const v = localStorage.getItem(LANG_KEY); if (v === 'zh' || v === 'en') return v; } catch { /* ignore */ }
    return /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
  };
  let lang = detectLang();
  const localeSubs = new Set();
  const locale = {
    getSnapshot: () => ({ active: lang, languages: ['zh', 'en'] }),
    register: () => () => {},
    subscribe(fn) { localeSubs.add(fn); return () => localeSubs.delete(fn); },
    setLanguage(next) {
      lang = next === 'en' ? 'en' : 'zh';
      try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ }
      for (const fn of localeSubs) { try { fn(); } catch { /* ignore */ } }
      renderStudioHead();
    },
  };

  // ── shortcuts service ────────────────────────────────────────────────
  const shortcutDefs = new Set();
  const matches = (ev, b) => {
    if (!b || ev.code !== b.code) return false;
    const mods = new Set(b.modifiers || []);
    const primary = IS_MAC ? ev.metaKey : ev.ctrlKey;
    return primary === mods.has('primary') && ev.altKey === mods.has('alt') && ev.shiftKey === mods.has('shift');
  };
  const platformKey = IS_MAC ? 'desktop:macos' : IS_WIN ? 'desktop:windows' : 'desktop:linux';
  const onKey = (ev) => {
    if (ev.key === 'Escape' && studioOpen) {
      if (studio.querySelector('.we-picker__modal')) return;
      ev.preventDefault(); ev.stopPropagation(); closeStudio(); return;
    }
    if (['KeyS', 'KeyW'].includes(ev.code) && matches(ev, { code: ev.code, modifiers: ['primary', 'alt'] })) {
      if (ev.repeat) return;
      ev.preventDefault(); ev.stopPropagation();
      studioOpen ? closeStudio() : openStudio('');
      return;
    }
    for (const def of shortcutDefs) {
      const binding = def.defaults && def.defaults[platformKey];
      if (!matches(ev, binding)) continue;
      let r;
      try { r = def.resolve ? def.resolve() : null; } catch { r = null; }
      if (r && r.status === 'handled') {
        ev.preventDefault(); ev.stopPropagation();
        try { r.run(); } catch (e) { console.warn('[orca-we] shortcut', e); }
        return;
      }
    }
  };
  window.addEventListener('keydown', onKey, true);
  onDispose(() => window.removeEventListener('keydown', onKey, true));
  const shortcuts = {
    register(def) { shortcutDefs.add(def); return () => shortcutDefs.delete(def); },
  };

  // ── slots: only the settings section is hosted (Studio modal) ─────────
  const sections = new Map();
  const slots = {
    inject(name, cb) {
      if (name !== 'settings.section') return () => {};
      const off = cb();
      return typeof off === 'function' ? off : () => {};
    },
    register(meta, render) {
      if (!meta || meta.name !== 'settings.section') return () => {};
      sections.set(meta.id || 'default', { meta, render });
      renderStudioBody();
      return () => { sections.delete(meta.id || 'default'); renderStudioBody(); };
    },
  };

  const services = { theme, locale, shortcuts };
  const ctx = {
    slots,
    get: (name) => services[name] || null,
    on,
    effect(fn) {
      try { onDispose(fn()); } catch (e) { console.warn('[orca-we] effect failed', e); }
    },
  };

  // ── Studio modal ───────────────────────────────────────────────────────
  let studioOpen = false;
  let restoreFocus = null;
  const studio = document.createElement('div');
  studio.id = 'orca-we-studio';
  studio.innerHTML = '<div class="orca-we-studio__panel" role="complementary" aria-labelledby="orca-we-title">'
    + '<div class="orca-we-studio__head">' + icon + '<span id="orca-we-title" class="orca-we-studio__title"></span>'
    + '<button class="orca-we-studio__btn" data-act="lang"></button>'
    + '<button class="orca-we-studio__btn" data-act="close" aria-label="Close">✕</button></div>'
    + '<div class="orca-we-studio__body"></div></div>';
  document.body.appendChild(studio);
  const studioBody = studio.querySelector('.orca-we-studio__body');
  const studioRoot = ReactDOMClient.createRoot(studioBody);
  studio.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && studioOpen) { ev.stopPropagation(); closeStudio(); } });
  studio.addEventListener('click', (ev) => {
    const act = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-act');
    if (act === 'close') closeStudio();
    if (act === 'lang') locale.setLanguage(lang === 'zh' ? 'en' : 'zh');
  });
  function renderStudioHead() {
    studio.querySelector('.orca-we-studio__title').textContent = lang === 'zh' ? 'Orca 壁纸引擎' : 'Orca Wallpaper Engine';
    studio.querySelector('[data-act="lang"]').textContent = lang === 'zh' ? 'EN' : '中';
  }
  function renderStudioBody() {
    if (!studioOpen) return;
    const items = [...sections.values()].sort((a, b) => (a.meta.order || 0) - (b.meta.order || 0));
    studioRoot.render(React.createElement(React.Fragment, null, ...items.map((s) =>
      React.createElement(React.Fragment, { key: s.meta.id }, s.render()))));
  }
  function openStudio(tab = '') {
    if (!studioOpen) restoreFocus = document.activeElement;
    sections.get('wallpaper-engine')?.meta.open?.(tab);
    studioOpen = true;
    studioBody.scrollTop = 0;
    studio.setAttribute('data-open', '');
    renderStudioHead();
    renderStudioBody();
    studio.querySelector('[data-act="close"]').focus();
  }
  function closeStudio() {
    sections.get('wallpaper-engine')?.meta.close?.();
    studioOpen = false;
    studio.removeAttribute('data-open');
    studioRoot.render(null);
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }
  globalThis.__ORCA_WE_OPEN_STUDIO__ = openStudio;
  onDispose(() => {
    try { studioRoot.unmount(); } catch { /* ignore */ }
    studio.remove();
    if (globalThis.__ORCA_WE_OPEN_STUDIO__ === openStudio) delete globalThis.__ORCA_WE_OPEN_STUDIO__;
  });
  renderStudioHead();

  // Small corner entry (hide with localStorage 'orca-we:hide-fab' = '1').
  let hideFab = false;
  try { hideFab = localStorage.getItem(FAB_KEY) === '1'; } catch { /* ignore */ }
  if (!hideFab) {
    const fab = document.createElement('button');
    fab.id = 'orca-we-fab';
    const describe = () => {
      fab.title = lang === 'zh' ? '壁纸库 · 左右拖动或用 ← → 微调 · Home 复位' : 'Wallpapers · Drag horizontally or use ← → · Home resets';
      fab.setAttribute('aria-label', fab.title);
    };
    describe();
    onDispose(locale.subscribe(describe));
    fab.type = 'button';
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.innerHTML = icon.replaceAll('owe-', 'owe-fab-');
    document.body.appendChild(fab);
    const xKey = 'orca-we:fab-x';
    let x = null, drag = null, suppressClick = false;
    try { x = parseInt(localStorage.getItem(xKey), 10); } catch { /* session only */ }
    fab.style.top = '0px';
    const place = value => {
      const max = Math.max(0, window.innerWidth - (fab.offsetWidth || 44) - 148);
      const min = Math.min(max, /Mac/.test(navigator.platform) ? 84 : 0);
      fab.style.left = Math.round(Math.max(min, Math.min(max, value))) + 'px';
    };
    const restore = () => place(Number.isFinite(x) ? x : window.innerWidth * 0.82 - 22);
    const save = () => {
      x = parseInt(fab.style.left, 10);
      try { localStorage.setItem(xKey, String(x)); } catch { /* session only */ }
    };
    restore();
    window.addEventListener('resize', restore);
    onDispose(() => window.removeEventListener('resize', restore));
    fab.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (drag || e.button !== 0 || e.isPrimary === false) return;
      suppressClick = false;
      drag = { id: e.pointerId, start: e.clientX, y: e.clientY, left: parseInt(fab.style.left, 10) };
      fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.start;
      if (!suppressClick && Math.hypot(dx, e.clientY - drag.y) < 5) return;
      suppressClick = true;
      fab.setAttribute('data-dragging', '');
      place(drag.left + dx);
    });
    const finish = e => {
      if (!drag || drag.id !== e.pointerId) return;
      if (e.type === 'pointerup' && suppressClick) save(); else restore();
      drag = null;
      fab.removeAttribute('data-dragging');
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) fab.addEventListener(type, finish);
    fab.addEventListener('keydown', e => {
      if (!['Home', 'ArrowLeft', 'ArrowRight'].includes(e.key) || drag) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Home') {
        x = null;
        try { localStorage.removeItem(xKey); } catch { /* session only */ }
        return restore();
      }
      place(parseInt(fab.style.left, 10) + (e.key === 'ArrowLeft' ? -8 : 8));
      save();
    });
    fab.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if (suppressClick && e.detail !== 0) return;
      if (studioOpen) closeStudio(); else openStudio();
    });
    onDispose(() => fab.remove());
  }

  // ── Semantic DOM tagger + Orca native integrations ────────────────────
  const TAGS = [
    ['.native-chat-composer-card:not([data-composer-card])', 'data-composer-card', ''],
    ['[data-native-chat-composer-scope]:not([data-composer-seat])', 'data-composer-seat', ''],
    // Orca owns the left column. A DSH sidebar slot paints its parent solid.
    ['[data-right-sidebar-panel-column]:not([data-sidebar-right-panel])', 'data-sidebar-right-panel', ''],
    ['[data-native-chat-root]:not([data-slot="conversation.view"])', 'data-slot', 'conversation.view'],
    ['[data-native-chat-scroll]:not([data-conversation-region])', 'data-conversation-region', ''],
    ['.titlebar:not([data-we-titlebar-anchor])', 'data-we-titlebar-anchor', ''],
  ];
  let lastWallpaper = null;
  const syncTitlebarOverlay = (active) => {
    if (cfg.apiBase) fetch(`${cfg.apiBase}/orca-we/titlebar?active=${active ? 1 : 0}`, { method: 'POST' }).catch(() => {});
  };
  const tagDom = () => {
    for (const [sel, attr, value] of TAGS) {
      for (const el of document.querySelectorAll(sel)) el.setAttribute(attr, value);
    }
    for (const el of document.querySelectorAll('[data-native-chat-root] :is([data-message-role], [data-role]):not([data-chat-flow-kind])')) {
      const role = el.getAttribute('data-message-role') || el.getAttribute('data-role');
      const kind = role === 'user' ? 'user' : role === 'assistant' ? 'assistant-step' : '';
      if (kind) el.setAttribute('data-chat-flow-kind', kind);
    }
    const hasWallpaper = Boolean(document.querySelector('.we-layer .we-media, .we-layer iframe, .we-layer video, .we-layer img, .we-layer canvas'));
    if (hasWallpaper !== lastWallpaper) {
      lastWallpaper = hasWallpaper;
      html.toggleAttribute('data-orca-we-wallpaper', hasWallpaper);
      syncTitlebarOverlay(hasWallpaper);
    }
  };
  let tagTimer = 0;
  const scheduleTag = (mutations) => {
    if (tagTimer) return;
    if (mutations && !mutations.some((m) => {
      for (const n of m.addedNodes) if (n.nodeType === 1) return true;
      for (const n of m.removedNodes) if (n.nodeType === 1 && n.classList?.contains('we-layer')) return true;
      return false;
    })) return;
    tagTimer = setTimeout(() => { tagTimer = 0; try { tagDom(); } catch (e) { console.warn('[orca-we] tag', e); } }, 120);
  };
  const domObserver = new MutationObserver(scheduleTag);
  domObserver.observe(document.body, { childList: true, subtree: true });
  onDispose(() => { domObserver.disconnect(); clearTimeout(tagTimer); syncTitlebarOverlay(false); });
  onDispose(() => {
    html.removeAttribute('data-orca-we-wallpaper');
    html.removeAttribute('data-orca-we-glass');
  });
  tagDom();

  // ── Mount the engine ───────────────────────────────────────────────────
  const mounted = [];
  const mount = (id) => {
    try {
      const mod = loader.require(id);
      if (mod && typeof mod.apply === 'function') onDispose(mod.apply(ctx));
      mounted.push(id);
    } catch (e) {
      console.error('[orca-we] failed to mount', id, e);
    }
  };
  mount('dsh-plugin-wallpaper-engine');
  for (const id of SUBPACKAGES) if (loader.has(id)) mount(id);

  window.__ORCA_WE__ = {
    version: cfg.version || '1.0.0',
    apiBase: cfg.apiBase,
    mounted,
    openStudio,
    closeStudio,
    setLanguage: (l) => locale.setLanguage(l),
    dispose() {
      for (let i = disposers.length - 1; i >= 0; i -= 1) { try { disposers[i](); } catch { /* ignore */ } }
      disposers.length = 0;
      if (window.__ORCA_WE__ && window.__ORCA_WE__.dispose === this.dispose) delete window.__ORCA_WE__;
    },
  };
  console.info('[orca-we] mounted', mounted.join(', '));
}
