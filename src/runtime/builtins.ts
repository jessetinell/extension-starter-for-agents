import { FeatureMount } from './types';
import { shadowUi } from './ui';

/** `kind: "button"`: a fixed button configured entirely in feature.json. */
export const mountButton: FeatureMount = ({ id, config, scope, log }) => {
  const hostId = config.hostId || `ext-feature-${id}`;
  // A button left behind by an earlier copy of this extension is replaced; other extensions' nodes are not.
  const owner = globalThis.chrome?.runtime?.id ?? '';
  const stale = document.getElementById(hostId);
  if (stale?.dataset.extOwner === owner) stale.remove();
  const { host, root } = shadowUi(scope, hostId);
  host.dataset.extOwner = owner;
  host.style.setProperty('position', 'fixed', 'important');
  host.style.setProperty('bottom', '16px', 'important');
  host.style.setProperty(config.position === 'bottom-left' ? 'left' : 'right', '16px', 'important');
  host.style.setProperty('z-index', '2147483647', 'important');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = config.text || id;
  button.style.cssText = 'all: initial; display: block; appearance: none; padding: 10px 20px; border: none; border-radius: 6px; color: white; font: 600 14px/20px system-ui, sans-serif; cursor: pointer; box-shadow: 0 2px 8px #0003;';
  button.style.backgroundColor = config.color || '#4f46e5';
  scope.listen(button, 'click', () => log('Button clicked'));
  root.appendChild(button);
};

/** `kind: "style"`: CSS from `config.css`, removed when the feature is. */
export const mountStyle: FeatureMount = ({ config, scope }) => {
  const style = scope.node(document.createElement('style'));
  style.textContent = config.css || '';
  document.documentElement.appendChild(style);
};
