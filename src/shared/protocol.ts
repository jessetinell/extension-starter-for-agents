/** Messages between content scripts, pages and the background worker. */
export const MESSAGE = {
  /** Page or content script → background: feature definitions merged with stored overrides. */
  settings: 'ext:feature-settings',
  /** Background → content script: settings changed, apply them without reloading the page. */
  refresh: 'ext:refresh-features',
  /** Background → content script: tear everything down before the extension reloads. */
  dispose: 'ext:dispose',
  /** Anyone → content script: code version, feature states and live resource count. */
  diagnostics: 'ext:diagnostics',
  /** Content script → background, development only: features mounted for this build. */
  mounted: 'ext:features-mounted',
} as const;

/** chrome.storage.local key holding `{ [featureId]: { enabled?, config? } }` overrides. */
export const FEATURE_SETTINGS_KEY = 'ext:feature-settings';
/** Development only: tabs to restore after the extension reloads itself. */
export const PENDING_RELOAD_KEY = 'ext:dev-pending-reload';
