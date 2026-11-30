import { FeatureRuntime } from './activation';
import { FeatureRegistration } from './types';
import { MESSAGE } from '../shared/protocol';
import { codeVersion, reloadEnabled } from 'ext:version';

const RUNTIME_KEY = '__extFeatureRuntime';

async function refresh(runtime: FeatureRuntime) {
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGE.settings });
    if (response?.error) throw new Error(response.error);
    const states = await runtime.apply(response?.features);
    if (reloadEnabled && !runtime.scope.disposed) {
      // Lets `npm run build` report that this tab runs the new build. It confirms mounting, not appearance.
      await chrome.runtime.sendMessage({ type: MESSAGE.mounted, codeVersion, buildId: response?.buildId, states, url: location.href });
    }
  } catch (error) {
    // An invalidated context means the extension was reloaded or removed: this copy must clean up and stop.
    if (!chrome.runtime?.id) runtime.dispose();
    else { await runtime.apply(); console.warn('[ext] Feature settings unavailable', error); }
  }
}

/** Called by each generated content bundle with the features for its host scope. */
export function startFeatures(features: FeatureRegistration[]) {
  const globals = globalThis as any;
  let runtime: FeatureRuntime = globals[RUNTIME_KEY];
  if (!runtime || runtime.scope.disposed) {
    runtime = new FeatureRuntime();
    globals[RUNTIME_KEY] = runtime;
    runtime.scope.listen(window, 'pagehide', ((event: PageTransitionEvent) => { if (!event.persisted) runtime.dispose(); }) as EventListener);
    runtime.scope.listen(window, 'pageshow', () => { void refresh(runtime); });
    // SPA navigation: no polling and no extra permission.
    runtime.scope.listen(window, 'popstate', () => { void refresh(runtime); });
    runtime.scope.listen(window, 'hashchange', () => { void refresh(runtime); });
    const navigation = (window as any).navigation;
    if (navigation) runtime.scope.listen(navigation, 'currententrychange', () => { void refresh(runtime); });
    const listener = (message: any, _sender: unknown, respond: (value: any) => void) => {
      if (message?.type === MESSAGE.dispose) { runtime.dispose(); respond({ disposed: true }); }
      if (message?.type === MESSAGE.refresh) {
        refresh(runtime).then(() => respond({ states: runtime.snapshot() }));
        return true;
      }
      if (message?.type === MESSAGE.diagnostics) respond({ codeVersion, states: runtime.snapshot(), resources: runtime.resourceCount });
    };
    chrome.runtime.onMessage.addListener(listener);
    runtime.scope.own(() => chrome.runtime.onMessage.removeListener(listener));
  }
  // Before <body> exists only styles can mount; everything else follows at DOMContentLoaded.
  runtime.register(document.body ? features : features.filter(feature => feature.kind === 'style'));
  const mount = () => { if (!runtime.scope.disposed) void refresh(runtime); };
  mount();
  if (!document.body) runtime.scope.listen(document, 'DOMContentLoaded', () => { runtime.register(features); mount(); }, { once: true });
}
