// Development only. Long-polls the localhost bridge started by `npm run build`, applies each
// build to the running extension and reports back what actually happened in the browser.
import { matchesSite } from '../runtime/matching';
import type { FeatureState } from '../runtime/types';
import { MESSAGE, PENDING_RELOAD_KEY } from '../shared/protocol';
import { featureSettings } from './feature-settings';
import { codeVersion } from 'ext:version';

type Build = { buildId: string; codeVersion: string | null; requestId?: string };

const RETRY_DELAY_MS = 2000;
const WEB_TABS = ['http://*/*', 'https://*/*'];

export function startDevReload() {
  const endpoint = `http://127.0.0.1:${__DEV_RELOAD_PORT__}`;
  const lastMounted = new Map<number, Map<string, FeatureState>>();
  let currentBuildId: string | undefined;
  let currentRequestId: string | undefined;
  let switching = false;

  async function request(path: string, body?: unknown) {
    const response = await fetch(`${endpoint}${path}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error(`Reload bridge: HTTP ${response.status}`);
    return response.json();
  }

  const scriptsFor = (url: string) => (chrome.runtime.getManifest().content_scripts || [])
    .filter(entry => (entry.matches || []).some(pattern => matchesSite(pattern, new URL(url))));

  /**
   * `eligible`: open tabs some feature runs on. `targets`: the tabs a build waits for.
   * That is the focused tab when a feature runs there, otherwise every eligible tab.
   */
  async function openTabs() {
    if (__DEV_RELOAD_TABS__ === 'off') return { eligible: [], targets: [] };
    const eligible = (await chrome.tabs.query({ url: WEB_TABS }))
      .filter(tab => tab.id && !tab.discarded && tab.url && scriptsFor(tab.url).length);
    if (__DEV_RELOAD_TABS__ === 'all') return { eligible, targets: eligible };
    const active = new Set((await chrome.tabs.query({ active: true, lastFocusedWindow: true })).map(tab => tab.id));
    const focused = eligible.filter(tab => active.has(tab.id));
    return { eligible, targets: focused.length ? focused : eligible };
  }

  /** Runs this build's content scripts in a tab that is already open, without reloading the page. */
  async function inject(tabId: number) {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || !/^https?:/.test(tab.url)) return;
    for (const script of scriptsFor(tab.url)) {
      if (script.js?.length) await chrome.scripting.executeScript({ target: { tabId }, files: script.js, injectImmediately: true });
      if (script.css?.length) await chrome.scripting.insertCSS({ target: { tabId }, files: script.css });
    }
  }

  async function applyBuild(build: Build) {
    if (switching) return;
    switching = true;
    currentRequestId = build.requestId || build.buildId;
    const { eligible, targets } = await openTabs();
    if (build.codeVersion !== codeVersion) {
      // Code changed. Clean up every live runtime first, so no tab keeps orphaned observers,
      // then reload the extension. The new worker restores the tabs listed here.
      const open = __DEV_RELOAD_TABS__ === 'off' ? [] : await chrome.tabs.query({ url: WEB_TABS });
      const live = await Promise.all(open.filter(tab => !tab.discarded && tab.id).map(async tab => {
        try { return (await chrome.tabs.sendMessage(tab.id!, { type: MESSAGE.diagnostics })) ? tab.id! : null; }
        catch { return null; }
      }));
      const tabIds = [...new Set([...targets.map(tab => tab.id!), ...live.filter((id): id is number => id !== null)])];
      await chrome.storage.local.set({ [PENDING_RELOAD_KEY]: { buildId: build.buildId, requestId: currentRequestId, tabIds, at: Date.now() } });
      await Promise.all(tabIds.map(id => chrome.tabs.sendMessage(id, { type: MESSAGE.dispose }).catch(() => {})));
      console.log('[dev-reload] Reloading extension for code change', build.buildId);
      chrome.runtime.reload();
      return;
    }
    // Only configuration changed: running features pick it up in place. A tab that has no
    // runtime yet, because it was open before the extension was installed, gets one.
    currentBuildId = build.buildId;
    lastMounted.clear();
    await Promise.all(eligible.map(async tab => {
      try { await chrome.tabs.sendMessage(tab.id!, { type: MESSAGE.refresh }); }
      catch { await inject(tab.id!).catch(() => {}); }
    }));
    await request('/applied', { buildId: build.buildId, requestId: currentRequestId, stage: 'ready', tabIds: targets.map(tab => tab.id), codeVersion });
    switching = false;
  }

  // Forward each tab's mount report once every feature expected on that page has reported.
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== MESSAGE.mounted || message.codeVersion !== codeVersion || !sender.tab?.id) return;
    const tabId = sender.tab.id;
    const known = lastMounted.get(tabId) || new Map<string, FeatureState>();
    (message.states || []).forEach((state: FeatureState) => known.set(state.id, state));
    lastMounted.set(tabId, known);
    void (async () => {
      const features = await featureSettings();
      const url = new URL(message.url);
      const expected = features.filter(feature => feature.matches.some(pattern => matchesSite(pattern, url)));
      if (!expected.every(feature => known.has(feature.id))) return;
      await request('/applied', { buildId: currentBuildId || message.buildId, requestId: currentRequestId, codeVersion,
        stage: 'mounted', tabId, states: [...known.values()], url: message.url });
    })().catch(() => {});
  });

  void (async () => {
    // First run after a self-reload: put the new code into the tabs that were running the old one.
    const pending = (await chrome.storage.local.get(PENDING_RELOAD_KEY))[PENDING_RELOAD_KEY] as
      { buildId: string; requestId?: string; tabIds: number[]; at: number } | undefined;
    if (pending) {
      await chrome.storage.local.remove(PENDING_RELOAD_KEY);
      if (Date.now() - pending.at < 60000) {
        currentBuildId = pending.buildId;
        currentRequestId = pending.requestId;
        for (const tabId of pending.tabIds) {
          try { await inject(tabId); }
          catch (error) { console.warn('[dev-reload] Re-injection failed', tabId, error); }
        }
        await request('/applied', { buildId: pending.buildId, requestId: currentRequestId, stage: 'ready', tabIds: pending.tabIds, codeVersion }).catch(() => {});
      }
    }
    let lastHeartbeat = 0;
    for (;;) {
      try {
        // MV3 suspends an idle worker. An extension API call every 20 seconds keeps development
        // builds listening, also while the bridge is stopped.
        if (Date.now() - lastHeartbeat >= 20000) {
          await chrome.runtime.getPlatformInfo();
          lastHeartbeat = Date.now();
        }
        const build: Build = await request(currentRequestId ? `/wait?since=${encodeURIComponent(currentRequestId)}` : '/build-id');
        if (build.codeVersion && (build.codeVersion !== codeVersion || build.buildId !== currentBuildId || (build.requestId || build.buildId) !== currentRequestId)) {
          await applyBuild(build);
          if (build.codeVersion !== codeVersion) return;
        } else currentBuildId = build.buildId;
      } catch {
        switching = false;
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  })().catch(error => console.error('[dev-reload]', error));
}
