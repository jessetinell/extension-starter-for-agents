import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PROTOCOL, PROJECT_ROOT } from './config.mjs';

const WAIT_TIMEOUT_MS = 20000;

/**
 * The localhost bridge between `npm run build` and the extension.
 *   build      POST /notify   a new build is on disk
 *   extension  GET  /wait     long-poll, answered on the next notify
 *   extension  POST /applied  "ready" once the build is live, "mounted" per tab
 *   build      GET  /status   polled until the browser has acknowledged
 */
export function createReloadServer(port, options = {}) {
  const buildFile = options.buildFile || path.join(PROJECT_ROOT, 'build/build-artifact.json');
  const waiters = new Set();
  const mounted = new Map();
  let ready = null;
  let idleTimer;
  let build = { ...readBuild(), requestId: randomUUID() };

  function readBuild() {
    try { return JSON.parse(fs.readFileSync(buildFile, 'utf8')); }
    catch { return { buildId: randomUUID(), codeVersion: null }; }
  }
  function resetIdle() {
    clearTimeout(idleTimer);
    const idleMs = options.idleMs ?? Number(process.env.RELOAD_IDLE_MS || 120000);
    if (idleMs > 0) idleTimer = setTimeout(() => close(), idleMs);
  }
  function respond(res, status, body) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function notify() {
    build = { ...readBuild(), requestId: randomUUID() };
    ready = null;
    mounted.clear();
    for (const waiter of waiters) { clearTimeout(waiter.timer); respond(waiter.res, 200, build); }
    waiters.clear();
    resetIdle();
    return build;
  }
  function close() {
    clearTimeout(idleTimer);
    for (const waiter of waiters) { clearTimeout(waiter.timer); waiter.res.end(); }
    waiters.clear();
    server.close();
    server.closeAllConnections();
  }
  async function jsonBody(req) {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 256 * 1024) throw new Error('Request too large');
    }
    return body ? JSON.parse(body) : {};
  }
  const server = http.createServer(async (req, res) => {
    // Websites may not drive this development-only control channel.
    const origin = req.headers.origin;
    if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return respond(res, 403, { error: 'Extension origin required' });
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return respond(res, 200, {});
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (url.pathname === '/health') return respond(res, 200, { protocol: PROTOCOL, projectRoot: PROJECT_ROOT, pid: process.pid });
      if (url.pathname === '/notify' && req.method === 'POST') return respond(res, 200, notify());
      if (url.pathname === '/applied' && req.method === 'POST') {
        const acknowledgement = await jsonBody(req);
        if (acknowledgement.buildId !== build.buildId || acknowledgement.codeVersion !== build.codeVersion || acknowledgement.requestId !== build.requestId) {
          return respond(res, 409, { error: 'Stale build acknowledgement' });
        }
        if (acknowledgement.stage === 'mounted') mounted.set(acknowledgement.tabId, acknowledgement);
        if (acknowledgement.stage === 'ready') ready = acknowledgement;
        return respond(res, 200, { ok: true });
      }
      if (url.pathname === '/status') {
        return respond(res, 200, { protocol: PROTOCOL, buildId: build.buildId, requestId: build.requestId, ready, mounted: [...mounted.values()], clients: waiters.size });
      }
      if (url.pathname === '/build-id' || url.pathname === '/') return respond(res, 200, build);
      if (url.pathname === '/wait') {
        if (url.searchParams.get('since') !== build.requestId) return respond(res, 200, build);
        const waiter = { res, timer: setTimeout(() => { waiters.delete(waiter); respond(res, 200, build); }, WAIT_TIMEOUT_MS) };
        waiters.add(waiter);
        res.on('close', () => { clearTimeout(waiter.timer); waiters.delete(waiter); });
        return;
      }
      respond(res, 404, { error: 'Unknown reload endpoint' });
    } catch (error) { respond(res, 400, { error: error.message }); }
  });
  const listening = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { resetIdle(); resolve(server.address().port); });
  });
  return { port, listening, notify, close };
}
