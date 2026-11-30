import '../../shared/page.css';
import './popup.css';
import { h } from '../../shared/h';
import { MESSAGE } from '../../shared/protocol';
import type { FeatureState } from '../../runtime/types';

// Shows what the extension is doing on the current tab. Replace it with your own popup.
async function render() {
  const manifest = chrome.runtime.getManifest();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let states: FeatureState[] = [];
  let resources = 0;
  try {
    const diagnostics = tab?.id ? await chrome.tabs.sendMessage(tab.id, { type: MESSAGE.diagnostics }) : null;
    states = (diagnostics?.states || []).filter((state: FeatureState) => state.status !== 'inactive');
    resources = diagnostics?.resources || 0;
  } catch { /* No content script here: no feature targets this page. */ }

  const row = (state: FeatureState) => {
    const status = h('span', { className: 'status', title: state.durationMs ? `Mounted in ${state.durationMs.toFixed(1)}ms` : '' }, state.status);
    status.dataset.status = state.status;
    return h('li', null, h('div', null, state.id, state.error ? h('div', { className: 'error' }, state.error) : null), status);
  };
  const options = h('button', { type: 'button' }, 'Options');
  options.addEventListener('click', () => void chrome.runtime.openOptionsPage());
  document.getElementById('app')!.replaceChildren(
    h('h1', null, manifest.name),
    states.length
      ? h('ul', { className: 'list' }, ...states.map(row))
      : h('p', { className: 'muted' }, 'No features run on this page.'),
    h('footer', null,
      h('span', { className: 'muted' }, `v${manifest.version}${states.length ? ` · ${resources} live resources` : ''}`),
      options),
  );
}

void render();
