export function globMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

/** Extension match pattern semantics: `*.example.com` covers the apex and every subdomain. */
export function matchesSite(pattern: string, url: URL): boolean {
  if (pattern === '<all_urls>') return /^(https?|file):$/.test(url.protocol);
  const match = pattern.match(/^(\*|https?|file):\/\/([^/]*)(\/.*)$/);
  if (!match) return false;
  const [, protocol, host, path] = match;
  const hostMatches = host === '*' || host === url.hostname ||
    (host.startsWith('*.') && (url.hostname === host.slice(2) || url.hostname.endsWith(`.${host.slice(2)}`)));
  return (protocol === '*' ? /^https?:$/.test(url.protocol) : url.protocol === `${protocol}:`) &&
    hostMatches && globMatches(path, url.pathname + url.search);
}
