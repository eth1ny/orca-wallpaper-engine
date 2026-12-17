import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { MessageChannel } from 'node:worker_threads';


// Exercise the bundled parent and the actual served player with an inaccessible child DOM.
export async function verifyPlayer(base, renderer) {
  const bundle = readFileSync(new URL('../runtime/renderer.bundle.js', import.meta.url), 'utf8');
  function section(source, start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0, 'missing start ' + start);
    assert.ok(to > from, 'missing end ' + end);
    return source.slice(from, to);
  }
  let now = 5000, port;
  const fits = [];
  const events = {};
  const inst = { stats: { running: true, fps: 0 }, canvas: { toBlob: cb => cb(new Blob(['png'])) } };
  const window = { parent: {}, addEventListener: (name, fn) => { events[name] = fn; },
    __wp: { getState: () => ({ type: 'scene' }), setFit: value => fits.push(value), capture: async w => 'image-' + w } };
  vm.runInNewContext(section(renderer, 'let orcaPort;', 'document.addEventListener("contextmenu"'),
    { window, inst, antiAliasingStatus: () => ({ requested: 'off' }) });
  const parent = { __ORCA_WE_ORIGIN__: base, URL, MessageChannel, Date: { now: () => now }, liveApplied: {}, setTimeout, clearTimeout };
  vm.runInNewContext(section(bundle, 'const orcaPlayers =', 'function liveInventoryEntry') +
    section(bundle, 'function liveHeartbeatAlive(', 'const liveHeartbeatReady'), parent);

  const frame = new EventTarget();
  frame.contentWindow = {
    get __wpStats() { throw new Error('cross-origin'); }, get __wp() { throw new Error('cross-origin'); },
    postMessage(data, origin, ports) {
      assert.equal(origin, new URL(base).origin);
      port = ports[0];
      events.message({ source: window.parent, origin: 'https://example.org', data, ports });
      assert.equal(port.onmessage, null);
      events.message({ source: window.parent, origin: 'file://', data, ports });
    }
  };
  parent.bindOrcaPlayer(frame);
  frame.src = base + '/other';
  frame.dispatchEvent(new Event('load'));
  assert.equal(parent.liveStats(frame), null);
  assert.equal(port, undefined);
  frame.src = base + '/wallpaper-engine/scene-live/index.html?type=scene&fit=contain';
  frame.dispatchEvent(new Event('load'));
  try {
    const api = parent.livePlayer(frame);
    const alive = () => parent.liveHeartbeatAlive(frame, parent.liveStats(frame), null, false);
    assert.equal(await api.capture(200), 'image-200');
    assert.equal(parent.liveStats(frame).fps, 0);
    assert.equal(alive(), false);
    inst.stats.fps = 30;
    api.setFit('contain');
    api.setFit('cover');
    api.setFit('cover');
    now += 200;
    parent.liveStats(frame);
    assert.equal(await (await api.capture(0, 'png')).text(), 'png');
    assert.deepEqual(fits, ['cover']);
    assert.equal(alive(), true);
    assert.equal(api.getState().type, 'scene');
    now += 4000;
    assert.equal(api.getState(), undefined);
    assert.equal(alive(), false);
  } finally {
    events.pagehide();
    frame.src = 'about:blank';
    frame.dispatchEvent(new Event('load'));
  }
}
