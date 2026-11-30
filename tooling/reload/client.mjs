import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROTOCOL, PROJECT_ROOT, reloadPort } from './config.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const baseUrl = () => `http://127.0.0.1:${reloadPort()}`;

async function health() {
  try {
    const response = await fetch(`${baseUrl()}/health`, { signal: AbortSignal.timeout(500) });
    if (!response.ok) return false;
    const result = await response.json();
    if (result.protocol !== PROTOCOL || result.projectRoot !== PROJECT_ROOT) throw new Error(`Port ${reloadPort()} is occupied by another reload service; stop it or set RELOAD_PORT`);
    return true;
  } catch (error) {
    if (error.message.includes('occupied')) throw error;
    return false;
  }
}

export async function ensureDaemonRunning() {
  if (await health()) return true;
  const child = spawn(process.execPath, [path.join(import.meta.dirname, 'daemon.mjs')], { detached: true, stdio: 'ignore' });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.unref();
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    await sleep(40);
    if (await health()) return true;
  }
  throw new Error('Cannot start the localhost reload bridge (a sandbox may block listening); run the build with localhost permission');
}

/**
 * Tells the browser about the build on disk and waits for it to acknowledge.
 * Returns the bridge status once confirmed, or null. A missing acknowledgement is a warning, never a success.
 */
export async function notifyReload() {
  try {
    await ensureDaemonRunning();
    const response = await fetch(`${baseUrl()}/notify`, { method: 'POST', signal: AbortSignal.timeout(1000) });
    if (!response.ok) throw new Error(`Notify returned HTTP ${response.status}`);
    const build = await response.json();
    const started = Date.now();
    const deadline = started + Number(process.env.RELOAD_ACK_TIMEOUT_MS || 4000);
    while (Date.now() < deadline) {
      const status = await fetch(`${baseUrl()}/status`, { signal: AbortSignal.timeout(1000) }).then(result => result.json());
      if (status.buildId !== build.buildId) throw new Error('A newer build replaced this reload request');
      if (status.requestId !== build.requestId) throw new Error('A newer reload request replaced this one');
      const tabIds = status.ready?.tabIds || [];
      const complete = status.ready && tabIds.every(id => status.mounted.some(mount => mount.tabId === id));
      if (complete) {
        const failures = status.mounted.flatMap(mount => mount.states || []).filter(state => state.status === 'error');
        if (failures.length) {
          // The browser ran the build and a feature threw: that is a failed change, not a missing acknowledgement.
          console.error(`[reload] Feature mount failed in the browser: ${failures.map(state => `${state.id}: ${state.error}`).join(', ')}`);
          process.exitCode = 1;
          return status;
        }
        console.log(tabIds.length
          ? `[reload] Browser confirmed ${build.buildId} mounted in ${tabIds.length} tab(s), ${Date.now() - started}ms`
          : `[reload] Extension confirmed ${build.buildId}; no eligible target tab`);
        return status;
      }
      await sleep(50);
    }
    console.warn(`[reload] Build ${build.buildId} is ready, but the browser has not confirmed it. Check the extension is enabled and loaded from this project's build/ folder.`);
  } catch (error) {
    console.warn('[reload]', error.message);
  }
  if (process.env.REQUIRE_RELOAD === '1') process.exitCode = 1;
  return null;
}
