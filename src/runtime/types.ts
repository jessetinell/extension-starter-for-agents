import type { Scope } from './lifecycle';

/** The contents of a feature.json. */
export interface FeatureDefinition {
  id: string;
  /** Host scope as extension match patterns. Decides which content bundle carries the feature. */
  matches: string[];
  /** Optional path globs, re-evaluated on every SPA navigation. */
  paths?: string[];
  kind: 'module' | 'button' | 'style';
  entry?: string;
  runAt?: 'document_start' | 'document_end' | 'document_idle';
  enabled?: boolean;
  /** Free-form settings. Changing them updates the running feature without a reload. */
  config?: Record<string, any>;
}

export interface FeatureContext {
  id: string;
  config: Record<string, any>;
  /** Owns everything the feature creates. Disposed on disable, route exit, config change and reload. */
  scope: Scope;
  log: (...args: unknown[]) => void;
}

export type FeatureMount = (context: FeatureContext) => void | (() => void) | Promise<void | (() => void)>;
export type FeatureRegistration = FeatureDefinition & { mount: FeatureMount };

export interface FeatureState {
  id: string;
  status: 'mounted' | 'disabled' | 'inactive' | 'error';
  durationMs?: number;
  error?: string;
}
