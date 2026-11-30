import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Scope } from '../src/runtime/lifecycle.ts';
import { FeatureRuntime } from '../src/runtime/activation.ts';
import { DomService } from '../src/runtime/dom.ts';
import { matchesSite } from '../src/runtime/matching.ts';
import { mountButton, mountStyle } from '../src/runtime/builtins.ts';

let page;
beforeEach(t => {
  t.mock.method(console, 'log', () => {});
  page = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://www.example.test/feed/' });
  for (const key of ['window', 'document', 'location', 'MutationObserver', 'Node', 'Element', 'Event']) globalThis[key] = page.window[key];
  globalThis.getComputedStyle = page.window.getComputedStyle.bind(page.window);
});
afterEach(() => page.window.close());
const tick = () => new Promise(resolve => setImmediate(resolve));
const definition = { id: 'example', kind: 'module', matches: ['https://*.example.test/*'] };

test('scope aborts children, clears timers, removes nodes and listeners exactly once', async () => {
  const scope = new Scope();
  const child = scope.child();
  let calls = 0;
  let cleanups = 0;
  scope.listen(document, 'click', () => calls++);
  scope.timeout(() => calls++, 5);
  scope.own(() => cleanups++);
  const node = scope.node(document.createElement('div'));
  document.body.append(node);
  scope.dispose(); scope.dispose();
  document.dispatchEvent(new Event('click'));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls, 0); assert.equal(cleanups, 1); assert.equal(child.disposed, true);
  assert.equal(node.isConnected, false); assert.equal(scope.resourceCount, 0);
});

test('child disposal releases parent bookkeeping instead of accumulating scopes', () => {
  const scope = new Scope();
  for (let i = 0; i < 1000; i++) scope.child().dispose();
  assert.equal(scope.resourceCount, 0);
  scope.dispose();
});

test('site matching handles apex, subdomains and rejects lookalike hosts', () => {
  assert(matchesSite('https://*.example.test/*', new URL('https://example.test/in/a')));
  assert(matchesSite('https://*.example.test/*', new URL('https://www.example.test/in/a')));
  assert(!matchesSite('https://*.example.test/*', new URL('https://evil-example.test/in/a')));
  assert(!matchesSite('https://*.example.test/*', new URL('https://example.test.evil.test/in/a')));
  assert(!matchesSite('https://*.example.test/*', new URL('http://example.test/in/a')));
  assert(matchesSite('http://localhost/*', new URL('http://localhost:3000/app')));
});

test('1000 unrelated features perform no mounts on this site', async () => {
  const runtime = new FeatureRuntime();
  let calls = 0;
  runtime.register(Array.from({ length: 1000 }, (_, index) => ({ ...definition, id: `feature-${index}`, matches: [`https://site${index}.test/*`], mount: () => { calls++; } })));
  await runtime.apply();
  assert.equal(calls, 0); assert.equal(runtime.resourceCount, 0);
  runtime.dispose();
});

test('configuration replaces one feature, identical refresh is idempotent and disable cleans up', async () => {
  const runtime = new FeatureRuntime();
  runtime.register([{ ...definition, kind: 'button', mount: mountButton }]);
  await runtime.apply([{ ...definition, config: { text: 'First', color: '#ff0000' } }]);
  await runtime.apply([{ ...definition, config: { text: 'First', color: '#ff0000' } }]);
  assert.equal(document.querySelectorAll('#ext-feature-example').length, 1);
  const first = document.getElementById('ext-feature-example');
  assert.equal(getComputedStyle(first.shadowRoot.querySelector('button')).backgroundColor, 'rgb(255, 0, 0)');
  await runtime.apply([{ ...definition, config: { text: 'Second', color: '#008000' } }]);
  assert.equal(first.isConnected, false);
  assert.equal(document.getElementById('ext-feature-example').shadowRoot.querySelector('button').textContent, 'Second');
  await runtime.apply([{ ...definition, enabled: false }]);
  assert.equal(document.querySelectorAll('#ext-feature-example').length, 0);
  assert.equal(runtime.snapshot()[0].status, 'disabled');
  runtime.dispose();
});

test('a built-in button replaces its own leftover but never another extension\'s node', async () => {
  const foreign = document.body.appendChild(document.createElement('div'));
  foreign.id = 'ext-feature-example'; foreign.dataset.extOwner = 'another-extension';
  const scope = new Scope();
  mountButton({ id: 'example', config: {}, scope, log() {} });
  assert.equal(foreign.isConnected, true);
  assert.equal(document.querySelectorAll('#ext-feature-example').length, 2);
  scope.dispose();
  assert.equal(document.querySelectorAll('#ext-feature-example').length, 1);
});

test('style features add their CSS and remove it on disposal', () => {
  const scope = new Scope();
  mountStyle({ id: 'style', config: { css: 'body { color: red; }' }, scope, log() {} });
  assert.equal(document.querySelector('style').textContent, 'body { color: red; }');
  scope.dispose();
  assert.equal(document.querySelector('style'), null);
});

test('SPA path changes dispose the old instance before mounting the next; query changes keep it', async () => {
  let url = 'https://www.example.test/in/first/';
  let mounted = 0, disposed = 0;
  const runtime = new FeatureRuntime(() => url);
  runtime.register([{ ...definition, paths: ['/in/*'], mount: ({ scope }) => { mounted++; scope.own(() => disposed++); } }]);
  await runtime.apply();
  url += '?query=test'; await runtime.apply(); assert.equal(mounted, 1);
  url = 'https://www.example.test/in/second/'; await runtime.apply(); assert.equal(mounted, 2); assert.equal(disposed, 1);
  url = 'https://www.example.test/feed/'; await runtime.apply(); assert.equal(disposed, 2);
  assert.equal(runtime.snapshot()[0].status, 'inactive'); runtime.dispose();
});

test('late asynchronous cleanup runs after the feature was already disabled', async () => {
  let resolveMount, cleanups = 0;
  const runtime = new FeatureRuntime();
  runtime.register([{ ...definition, mount: () => new Promise(resolve => { resolveMount = resolve; }) }]);
  const pending = runtime.apply();
  await runtime.apply([{ ...definition, enabled: false }]);
  resolveMount(() => cleanups++); await pending;
  assert.equal(cleanups, 1); assert.equal(runtime.snapshot()[0].status, 'disabled'); runtime.dispose();
});

test('one failing feature does not prevent another mounting', async t => {
  t.mock.method(console, 'error', () => {});
  const runtime = new FeatureRuntime(); let healthy = false;
  runtime.register([{ ...definition, id: 'broken', mount: () => { throw new Error('fixture failure'); } },
    { ...definition, id: 'healthy', mount: () => { healthy = true; } }]);
  await runtime.apply(); assert(healthy);
  assert.equal(runtime.snapshot().find(state => state.id === 'broken').status, 'error'); runtime.dispose();
});

test('DOM subscriptions share observers and dispose detached element resources', async () => {
  const service = new DomService(); const a = new Scope(); const b = new Scope();
  let mounts = 0, removals = 0;
  service.watch(a, document, '.target', (_element, scope) => { mounts++; scope.own(() => removals++); });
  service.watch(b, document, '.other', () => {});
  assert.equal(service.observerCount, 1);
  const target = document.createElement('div'); target.className = 'target'; document.body.append(target);
  await tick(); assert.equal(mounts, 1);
  target.remove(); await tick(); assert.equal(removals, 1);
  a.dispose(); assert.equal(service.observerCount, 1); b.dispose(); assert.equal(service.observerCount, 0);
});

test('DOM subscriptions follow attribute changes that make an element start or stop matching', async () => {
  const service = new DomService(); const scope = new Scope(); let mounts = 0, removals = 0;
  const button = document.body.appendChild(document.createElement('button'));
  service.watch(scope, document, 'button[aria-pressed="true"]', (_element, elementScope) => { mounts++; elementScope.own(() => removals++); }, ['aria-pressed']);
  button.setAttribute('aria-pressed', 'true'); await tick(); assert.equal(mounts, 1);
  button.setAttribute('aria-pressed', 'false'); await tick(); assert.equal(removals, 1);
  scope.dispose();
});

test('DOM subscriptions keep queued mutations when another subscriber leaves the same root', async () => {
  const service = new DomService(); const a = new Scope(); const b = new Scope(); let mounts = 0;
  service.watch(a, document, '.target', () => { mounts++; });
  service.watch(b, document, '.other', () => {});
  const target = document.createElement('div'); target.className = 'target'; document.body.append(target);
  b.dispose(); // Re-observes the root before the pending mutation record is delivered.
  await tick(); assert.equal(mounts, 1); a.dispose();
});

test('100 repeated mount/dispose cycles leave no feature UI or resources', async () => {
  const runtime = new FeatureRuntime();
  runtime.register([{ ...definition, kind: 'button', mount: mountButton }]);
  for (let i = 0; i < 100; i++) {
    await runtime.apply([{ ...definition, config: { text: 'Button' } }]);
    await runtime.apply([{ ...definition, enabled: false }]);
    assert.equal(runtime.resourceCount, 0);
  }
  assert.equal(document.body.childElementCount, 0); runtime.dispose();
});
