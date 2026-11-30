import { Scope } from './lifecycle';

/**
 * An isolated place for UI the feature adds: page styles do not leak in, feature styles do not leak out.
 * The host is removed with the scope.
 */
export function shadowUi(scope: Scope, id: string, css?: string) {
  const host = scope.node(document.createElement('div'));
  host.id = id;
  host.style.cssText = 'all: initial !important; display: block !important; visibility: visible !important; opacity: 1 !important; color-scheme: light !important;';
  const root = host.attachShadow({ mode: 'open' });
  if (css) root.appendChild(document.createElement('style')).textContent = css;
  document.body.appendChild(host);
  return { host, root };
}
