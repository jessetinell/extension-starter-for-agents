import '../../shared/page.css';
import './options.css';
import { h } from '../../shared/h';
import { FEATURE_SETTINGS_KEY, MESSAGE } from '../../shared/protocol';
import type { FeatureDefinition } from '../../runtime/types';

type Override = { enabled?: boolean; config?: Record<string, any> };

const alert = h('p', { role: 'alert' });
let saves = Promise.resolve();

// Overrides are stored per feature. The background worker pushes each change to open pages.
function save(feature: FeatureDefinition, patch: Override) {
  saves = saves.then(async () => {
    try {
      const stored = await chrome.storage.local.get(FEATURE_SETTINGS_KEY);
      const overrides = (stored[FEATURE_SETTINGS_KEY] || {}) as Record<string, Override | undefined>;
      const previous = overrides[feature.id];
      await chrome.storage.local.set({ [FEATURE_SETTINGS_KEY]: { ...overrides,
        [feature.id]: { ...previous, ...patch, config: { ...previous?.config, ...patch.config } } } });
      alert.textContent = '';
    } catch (error) { alert.textContent = `Could not save: ${String(error)}`; }
  });
}

function row(feature: FeatureDefinition) {
  const enabled = h('input', { type: 'checkbox', checked: feature.enabled !== false });
  enabled.addEventListener('change', () => save(feature, { enabled: enabled.checked }));
  const item = h('li', null,
    h('label', null, enabled, h('strong', null, feature.id.replace(/-/g, ' '))),
    h('div', { className: 'matches muted' }, [...feature.matches, ...(feature.paths || [])].join(', ')));
  // Built-in buttons are fully described by their config, so they can be edited here.
  if (feature.kind === 'button') {
    const text = h('input', { type: 'text', value: feature.config?.text || '', ariaLabel: `${feature.id} label` });
    text.addEventListener('input', () => save(feature, { config: { text: text.value } }));
    const color = h('input', { type: 'color', value: feature.config?.color || '#4f46e5', ariaLabel: `${feature.id} color` });
    color.addEventListener('input', () => save(feature, { config: { color: color.value } }));
    item.append(h('div', { className: 'controls' }, h('label', null, 'Label', text), h('label', null, 'Color', color)));
  }
  return item;
}

async function render() {
  const app = document.getElementById('app')!;
  app.replaceChildren(h('h1', null, chrome.runtime.getManifest().name),
    h('p', { className: 'muted' }, 'Changes apply to open pages immediately.'), alert);
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGE.settings });
    if (response?.error) throw new Error(response.error);
    app.append(h('ul', { className: 'list' }, ...(response.features as FeatureDefinition[]).map(row)));
  } catch (error) { alert.textContent = String(error); }
}

void render();
