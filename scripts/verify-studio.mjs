import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM, VirtualConsole } from 'jsdom';

// Exercise Orca's own stylesheet independently of the large upstream UI bundle.
function testSurfaces() {
  const css = readFileSync(new URL('../runtime/orca-glass.css', import.meta.url), 'utf8');
  const { window } = new JSDOM(`<style>.app-shell-frame { background-color: white } .bg-worktree-sidebar { background-color: rgb(13, 21, 36) } .workspace-sidebar-seam { border-left: 1px solid rgb(50, 60, 70) } [data-right-sidebar-open] > :first-child { border-left: 1px solid rgb(200, 200, 200) } .terminal-pane-root { background-color: white } .strip-icon { color: rgb(20, 20, 20) }</style><style>${css}</style>
    <main id="root"><div class="app-shell-frame"><div class="titlebar"><button class="titlebar-icon-button" type="button"></button></div><div data-tab-group-strip-id="g1"><button class="strip-action" type="button"><svg class="strip-icon"></svg></button></div><div class="terminal-pane-root"></div><div data-app-left-column><div class="titlebar-left titlebar-left-floating"><button type="button">...</button></div><div data-left-column-list><div class="scrollbar-sleek-parent"><div data-sidebar-content-shell class="bg-worktree-sidebar"><div data-sidebar-content-viewport></div></div></div></div></div><div class="workspace-sidebar-seam"></div><div data-right-sidebar-open><div data-right-sidebar-panel-column></div></div>
    <div data-native-chat-root style="--chat-foreground:black"><div class="native-chat-composer-card"></div></div></div></main>`);
  try {
    const html = window.document.documentElement;
    const style = selector => window.getComputedStyle(window.document.querySelector(selector));
    html.setAttribute('data-orca-we-wallpaper', '');
    assert.equal(style('.app-shell-frame').backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('[data-sidebar-content-shell]').backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('[data-app-left-column]').zIndex, '30');
    assert.equal(style('.titlebar-left-floating').backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('.workspace-sidebar-seam').borderLeftColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('[data-right-sidebar-open] > :first-child').borderLeftColor, 'rgba(255, 255, 255, 0.07)');
    assert.equal(style('[data-right-sidebar-panel-column]').backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('.titlebar-icon-button').color, 'rgb(238, 245, 253)');
    assert.equal(style('.strip-action').color, 'rgb(238, 245, 253)');
    assert.equal(style('.strip-icon').color, 'rgb(238, 245, 253)');
    assert.equal(style('.terminal-pane-root').backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(style('[data-native-chat-root]').getPropertyValue('--foreground').trim(), '#f3f7fc');
    assert.equal(style('.native-chat-composer-card').isolation, 'isolate');
    html.removeAttribute('data-orca-we-wallpaper');
    assert.equal(style('.app-shell-frame').backgroundColor, 'rgb(255, 255, 255)');
    assert.equal(style('[data-sidebar-content-shell]').backgroundColor, 'rgb(13, 21, 36)');
    assert.equal(style('[data-right-sidebar-open] > :first-child').borderLeftColor, 'rgb(200, 200, 200)');
    console.log('PASS  Orca canvas transparency and theme restoration');
  } finally { window.close(); }
}

testSurfaces();

// DOM integration only. Image decoding is simulated after fetching the actual local media.
export async function testStudio(apiBase, wallpapers, ids) {
  const errors = [];
  const consoleEvents = new VirtualConsole();
  consoleEvents.on('jsdomError', e => { if (!/parse CSS|Not implemented/.test(e.message)) errors.push(e.detail || e); });
  consoleEvents.on('error', (...a) => errors.push(a.map(v => v?.stack || v).join(' ')));
  const { window: w } = new JSDOM('<main id="root"><div data-app-left-column><div data-left-column-list><div class="scrollbar-sleek-parent"><div data-sidebar-content-shell class="bg-worktree-sidebar"><div data-sidebar-content-viewport></div></div></div></div></div></main>', {
    url: 'https://orca.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: consoleEvents,
  });
  const el = s => w.document.querySelector(s);
  const wait = async (fn, label) => {
    for (let i = 0; i < 160; i++) {
      if (errors.length) throw new Error(String(errors[0]).slice(0, 900));
      if (fn()) return;
      await delay(40);
    }
    throw new Error(label + ' ' + w.document.body.textContent.slice(0, 300));
  };
  try {
    w.localStorage.setItem('orca-we:lang', 'zh');
    w.localStorage.setItem('weRotationTestSec', '1');
    w.__ORCA_WE_CONFIG__ = { apiBase };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.fetch = (url, init) => {
      if (!String(url).startsWith(apiBase + '/')) throw new Error('Unexpected non-host request');
      return fetch(url, { ...init, headers: { ...init?.headers, Origin: 'null' } });
    };
    const src = Object.getOwnPropertyDescriptor(w.HTMLImageElement.prototype, 'src');
    Object.defineProperty(w.HTMLImageElement.prototype, 'src', { ...src, set(value) {
      src.set.call(this, value);
      if (String(value).startsWith(apiBase + '/')) w.fetch(value).then(async r => {
        await r.arrayBuffer();
        if (!w.closed) this.dispatchEvent(new w.Event(r.ok ? 'load' : 'error'));
      }).catch(e => errors.push(e));
    }});
    // No layout engine in jsdom. Exclude CSS selector matching for the full gallery.
    const append = w.Node.prototype.appendChild;
    w.Node.prototype.appendChild = function(node) {
      if (node.tagName === 'STYLE') node.type = 'text/plain';
      return append.call(this, node);
    };
    w.eval(readFileSync(new URL('../runtime/renderer.bundle.js', import.meta.url), 'utf8'));
    assert.equal(w.__ORCA_WE__.mounted.length, 8);
    await delay(50);
    assert.equal(el('[data-sidebar-content-shell]').hasAttribute('data-slot'), false);
    console.log('Testing gallery with', wallpapers.length, 'items');
    const fab = el('#orca-we-fab');
    assert.equal(fab.style.top, '0px');
    fab.setPointerCapture = () => {};
    const initial = parseInt(fab.style.left, 10);
    const pointer = (type, clientX, clientY = 10) => fab.dispatchEvent(Object.assign(new w.MouseEvent(type, { clientX, clientY, detail: 1 }), { pointerId: 3 }));
    pointer('pointerdown', initial);
    pointer('pointermove', 413, 240);
    pointer('pointerup', 413, 240);
    pointer('click', 413);
    assert.equal(fab.style.top, '0px');
    assert.equal(w.localStorage.getItem('orca-we:fab-x'), '413');
    assert.equal(el('#orca-we-studio').hasAttribute('data-open'), false);
    const width = w.innerWidth;
    w.innerWidth = 480;
    w.dispatchEvent(new w.Event('resize'));
    assert.equal(fab.style.left, '288px');
    w.innerWidth = width;
    w.dispatchEvent(new w.Event('resize'));
    assert.equal(fab.style.left, '413px');
    fab.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    assert.equal(fab.style.left, '405px');
    fab.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home' }));
    assert.equal(fab.style.left, initial + 'px');
    assert.equal(w.localStorage.getItem('orca-we:fab-x'), null);
    assert.equal(fab.style.top, '0px');
    pointer('pointerdown', 10);
    pointer('pointerup', 10);
    pointer('click', 10);
    await wait(() => el('.we-picker__card img'), 'Gallery not mounted');
    assert.doesNotMatch(w.document.body.textContent, /GitHub|点亮 Star|DSH|DeepSeek ·/);
    if (!ids) {
      const thumbs = [...w.document.querySelectorAll('.we-picker__card img')];
      assert.ok(thumbs.some(img => wallpapers.some(item => item.title === img.alt)));
      const started = Date.now();
      const preview = await w.fetch(thumbs[0].src, { signal: AbortSignal.timeout(5000) });
      assert.ok(preview.ok && (await preview.arrayBuffer()).byteLength > 0);
      console.log(`PASS  Studio: ${thumbs.length} local thumbnails in initial window, first preview in ${Date.now() - started} ms`);
      return;
    }
    assert.equal(w.document.querySelectorAll('.we-picker__card img').length, wallpapers.length);
    w.__ORCA_WE__.setLanguage('en');
    await wait(() => /Upload/.test(el('.we-tabs').textContent), 'English navigation missing');
    w.__ORCA_WE__.setLanguage('zh');
    await wait(() => /上传/.test(el('.we-tabs').textContent), 'Chinese navigation missing');
    const tabs = w.document.querySelectorAll('#orca-we-studio [role=tab]');
    tabs[1].click();
    await wait(() => el('.we-picker input[type=file]') && !el('.we-picker__modal'), 'Upload controls missing');
    assert.match(el('.we-picker').textContent, /自动轮播/);
    el('[data-act=close]').click();
    for (const code of ['KeyW','KeyS']) {
      w.dispatchEvent(new w.KeyboardEvent('keydown', { ctrlKey: true, altKey: true, code }));
      await wait(() => el('.we-picker__card img'), 'Shortcut failed');
      el('[data-act=close]').click();
      await wait(() => !el('.we-picker'), 'Studio did not close');
    }
    console.log('PASS  Studio: orca click, gallery cards, upload controls, shortcuts, no promo');
    const media = ids.map(id => wallpapers.find(item => item.id === id).media);
    for (const path of media) await wait(() => [...w.document.querySelectorAll('.we-layer img')].some(img => img.src.includes(path)), 'Rotation image missing');
    console.log('PASS  renderer: timed image rotation with simulated decoding');
    await wait(() => el('html[data-orca-we-wallpaper]'), 'Missing wallpaper state');
    w.__ORCA_WE__.dispose();
    assert.equal(el('html[data-orca-we-wallpaper], #orca-we-fab, #orca-we-style'), null);
    console.log('PASS  horizontal drag, click suppression, resize, Home and disposal');
  } finally {
    w.__ORCA_WE__?.dispose();
    w.close();
  }
}
