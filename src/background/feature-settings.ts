import type { FeatureDefinition } from '../runtime/types';
import { FEATURE_SETTINGS_KEY, MESSAGE } from '../shared/protocol';

export function readArtifact(): Promise<{ buildId: string; codeVersion: string }> {
  return fetch(chrome.runtime.getURL('build-artifact.json'), { cache: 'no-store' }).then(response => {
    if (!response.ok) throw new Error('Cannot read build artifact');
    return response.json();
  });
}

/** Definitions from the build merged with the user's stored overrides. Read fresh on every call. */
export async function featureSettings(): Promise<FeatureDefinition[]> {
  const response = await fetch(chrome.runtime.getURL('features.json'), { cache: 'no-store' });
  if (!response.ok) throw new Error('Cannot read feature registry');
  const features: FeatureDefinition[] = await response.json();
  const stored = await chrome.storage.local.get(FEATURE_SETTINGS_KEY);
  const overrides = (stored[FEATURE_SETTINGS_KEY] || {}) as Record<string, Partial<FeatureDefinition> | undefined>;
  return features.map(feature => ({ ...feature, enabled: overrides[feature.id]?.enabled ?? feature.enabled,
    config: { ...feature.config, ...overrides[feature.id]?.config } }));
}

export function initFeatureSettings() {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== MESSAGE.settings) return;
    Promise.all([featureSettings(), readArtifact()])
      .then(([features, artifact]) => respond({ features, buildId: artifact.buildId }))
      .catch(error => respond({ error: String(error) }));
    return true;
  });

  // A changed override reaches every open page at once.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[FEATURE_SETTINGS_KEY]) return;
    void chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).then(tabs => {
      tabs.forEach(tab => {
        if (tab.id) chrome.tabs.sendMessage(tab.id, { type: MESSAGE.refresh }).catch(() => {});
      });
    });
  });
}
