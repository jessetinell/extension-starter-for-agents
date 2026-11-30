import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createReloadServer } from '../tooling/reload/server.mjs';
import { reloadPort } from '../tooling/reload/config.mjs';

test('reload bridge reports versions, wakes waiters, rejects stale acknowledgements and confirms mounts', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ext-reload-'));
  const buildFile = path.join(directory, 'artifact.json');
  await fs.writeFile(buildFile, JSON.stringify({ buildId: 'first', codeVersion: 'code1' }));
  const server = createReloadServer(0, { buildFile, idleMs: 0 });
  t.after(() => server.close()); t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const port = await server.listening;
  const base = `http://127.0.0.1:${port}`;
  const get = endpoint => fetch(base + endpoint).then(response => response.json());
  const post = (endpoint, body) => fetch(base + endpoint, { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await get('/health')).protocol, 1);
  const initial = await get('/build-id');
  const waiting = get('/wait?since=' + initial.requestId);
  await fs.writeFile(buildFile, JSON.stringify({ buildId: 'second', codeVersion: 'code2' }));
  await post('/notify', {});
  const notified = await waiting;
  assert.equal(notified.buildId, 'second');
  assert.equal((await post('/applied', { buildId: 'first', codeVersion: 'code1' })).status, 409);
  await post('/applied', { buildId: 'second', requestId: notified.requestId, codeVersion: 'code2', stage: 'ready', tabIds: [7] });
  await post('/applied', { buildId: 'second', requestId: notified.requestId, codeVersion: 'code2', stage: 'mounted', tabId: 7, states: [{ id: 'feature', status: 'mounted' }] });
  const status = await get('/status');
  assert.deepEqual(status.ready.tabIds, [7]); assert.equal(status.mounted[0].tabId, 7);
  // A repeated build of the same code is still a new request the browser must acknowledge.
  const unchangedWaiter = get('/wait?since=' + notified.requestId);
  await post('/notify', {});
  const unchanged = await unchangedWaiter;
  assert.equal(unchanged.buildId, 'second');
  assert.notEqual(unchanged.requestId, notified.requestId);
  assert.equal((await post('/applied', { buildId: 'second', codeVersion: 'code2', requestId: notified.requestId })).status, 409);
});

test('websites cannot drive the bridge; extension origins can', async t => {
  const server = createReloadServer(0, { idleMs: 0, buildFile: '/does-not-exist' });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${await server.listening}`;
  assert.equal((await fetch(base + '/notify', { method: 'POST', headers: { Origin: 'https://evil.test' } })).status, 403);
  const extension = 'chrome-extension://' + 'a'.repeat(32);
  const allowed = await fetch(base + '/build-id', { headers: { Origin: extension } });
  assert.equal(allowed.status, 200); assert.equal(allowed.headers.get('access-control-allow-origin'), extension);
});

test('idle bridge closes even while a browser is long-polling', async t => {
  const server = createReloadServer(0, { idleMs: 60, buildFile: '/does-not-exist' });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${await server.listening}`;
  const build = await fetch(base + '/build-id').then(response => response.json());
  const wait = fetch(base + '/wait?since=' + build.requestId).catch(() => null);
  await new Promise(resolve => setTimeout(resolve, 100)); await wait;
  await assert.rejects(fetch(base + '/health'));
});

test('the default port is stable for a project and RELOAD_PORT overrides it', () => {
  const port = reloadPort({});
  assert(port >= 35730 && port < 37730); assert.equal(reloadPort({}), port);
  assert.equal(reloadPort({ RELOAD_PORT: '4100' }), 4100);
  assert.throws(() => reloadPort({ RELOAD_PORT: 'nope' }));
});
