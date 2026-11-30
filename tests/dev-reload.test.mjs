// Runs the real background reload code against a scripted browser and bridge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from 'esbuild';
import { root } from '../tooling/features.mjs';

async function harness({ version = 'new-code', pending, tabs = [] } = {}) {
  const calls = [];
  let heartbeat = 0;
  let first = true;
  const ready = Promise.withResolvers();
  const result = await build({ stdin: { contents: "import { startDevReload } from './src/background/dev-reload.ts'; startDevReload();", resolveDir: root },
    bundle: true, format: 'iife', write: false, platform: 'browser', define: { __DEV_RELOAD_PORT__: '35730', __DEV_RELOAD_TABS__: '"focused"' },
    plugins: [{ name: 'version', setup(build) {
      build.onResolve({ filter: /^ext:version$/ }, () => ({ path: 'version', namespace: 'version' }));
      build.onLoad({ filter: /.*/, namespace: 'version' }, () => ({ contents: 'export const codeVersion = "new-code";' }));
    } }] });
  const chrome = {
    runtime: { onMessage: { addListener() {} }, getManifest: () => ({ content_scripts: [{ matches: ['https://*.example.com/*'], js: ['content-example-com.bundle.js'] }] }),
      reload: () => { calls.push('reload'); ready.resolve(); }, getPlatformInfo: async () => { heartbeat++; }, getURL: name => 'chrome-extension://test/' + name },
    storage: { local: { get: async () => pending ? { 'ext:dev-pending-reload': pending } : {}, set: async value => { calls.push(['persist', value]); }, remove: async () => { calls.push('remove-pending'); } } },
    tabs: { query: async filter => filter.active ? tabs.filter(tab => tab.active !== false) : tabs, get: async id => ({ id, url: 'https://example.com/' }), sendMessage: async (id, message) => { calls.push([message.type, id]); } },
    scripting: { executeScript: async args => { calls.push(['inject', args.target.tabId]); } },
  };
  const fetch = async (url, options) => {
    if (url.includes('/applied')) { calls.push(['ack', JSON.parse(options.body)]); ready.resolve(); return { ok: true, json: async () => ({}) }; }
    if (url.includes('/wait')) return new Promise(() => {});
    if (url.includes('/build-id') && first) { first = false; return { ok: true, json: async () => ({ buildId: 'build1', codeVersion: version }) }; }
    throw new Error('Unexpected fetch ' + url);
  };
  vm.runInNewContext(result.outputFiles[0].text, { chrome, fetch, console, URL, AbortSignal, Date, setTimeout, Map, Set, Promise });
  await ready.promise;
  return { calls, heartbeat };
}

test('a code change persists the target tabs, disposes their runtimes, then reloads the extension', async () => {
  const { calls } = await harness({ version: 'newer-code', tabs: [{ id: 7, url: 'https://example.com/' }] });
  const persist = calls.findIndex(call => call[0] === 'persist');
  const dispose = calls.findIndex(call => call[0] === 'ext:dispose');
  assert(persist >= 0 && dispose > persist);
  assert.equal(calls.at(-1), 'reload');
  assert(!calls.some(call => Array.isArray(call) && call[0] === 'inject'));
});

test('a configuration change refreshes running features in place and acknowledges ready', async () => {
  const { calls, heartbeat } = await harness({ tabs: [{ id: 7, url: 'https://example.com/' }] });
  assert(calls.some(call => call[0] === 'ext:refresh-features'));
  assert(!calls.includes('reload')); assert.equal(heartbeat, 1);
  assert.equal(calls.find(call => call[0] === 'ack')[1].stage, 'ready');
});

test('a build waits for the focused tab when a feature runs there, otherwise for every tab a feature runs on', async () => {
  const feature = { id: 7, url: 'https://example.com/', active: false };
  const other = { id: 8, url: 'https://unrelated.test/' };
  const background = await harness({ tabs: [feature, other] });
  assert.deepEqual(background.calls.find(call => call[0] === 'ack')[1].tabIds, [7]);
  assert(!background.calls.some(call => call[1] === 8));

  const focused = await harness({ tabs: [feature, { id: 9, url: 'https://www.example.com/docs' }] });
  assert.deepEqual(focused.calls.find(call => call[0] === 'ack')[1].tabIds, [9]);
  assert.deepEqual(focused.calls.filter(call => call[0] === 'ext:refresh-features').map(call => call[1]), [7, 9]);

  const none = await harness({ tabs: [other] });
  assert.deepEqual(none.calls.find(call => call[0] === 'ack')[1].tabIds, []);
});

test('after reloading, the new worker re-injects the persisted tabs and clears the pending state', async () => {
  const { calls } = await harness({ pending: { buildId: 'build1', tabIds: [7], at: Date.now() } });
  assert.equal(calls[0], 'remove-pending');
  assert.deepEqual(calls[1], ['inject', 7]);
  assert.equal(calls[2][0], 'ack');
});
