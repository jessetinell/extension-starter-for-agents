import { Scope } from './lifecycle';
import { globMatches, matchesSite } from './matching';
import { FeatureDefinition, FeatureRegistration, FeatureState } from './types';

/** Decides which features run on the current URL and replaces them when URL or settings change. */
export class FeatureRuntime {
  readonly scope = new Scope();
  private registrations = new Map<string, FeatureRegistration>();
  private mounted = new Map<string, { scope: Scope; key: string }>();
  private settings = new Map<string, FeatureDefinition>();
  private states = new Map<string, FeatureState>();
  private getUrl: () => string;

  constructor(getUrl = () => location.href) { this.getUrl = getUrl; }

  register(features: FeatureRegistration[]) {
    features.forEach(feature => {
      // Re-injection replaces the previous instance rather than accumulating resources.
      this.mounted.get(feature.id)?.scope.dispose();
      this.mounted.delete(feature.id);
      this.registrations.set(feature.id, feature);
    });
  }

  async apply(definitions?: FeatureDefinition[]) {
    if (this.scope.disposed) return;
    if (definitions) this.settings = new Map(definitions.map(feature => [feature.id, feature]));
    const url = new URL(this.getUrl());
    await Promise.all([...this.registrations.values()].map(async registration => {
      const definition = this.settings.get(registration.id) || registration;
      const active = definition.enabled !== false && registration.matches.some(pattern => matchesSite(pattern, url)) &&
        (!registration.paths || registration.paths.some(path => globMatches(path, url.pathname)));
      // Same config on the same route keeps the running instance: applying twice is a no-op.
      const key = JSON.stringify([definition.config || {}, registration.paths ? url.pathname : '']);
      const previous = this.mounted.get(registration.id);
      if (active && previous?.key === key) return;
      previous?.scope.dispose();
      this.mounted.delete(registration.id);
      if (!active) {
        this.states.set(registration.id, { id: registration.id, status: definition.enabled === false ? 'disabled' : 'inactive' });
        return;
      }
      const scope = this.scope.child();
      this.mounted.set(registration.id, { scope, key });
      const started = performance.now();
      try {
        const cleanup = await registration.mount({ id: registration.id, config: definition.config || {}, scope,
          log: (...args) => console.log(`[ext:${registration.id}]`, ...args) });
        if (cleanup) scope.own(cleanup);
        if (!scope.disposed && this.mounted.get(registration.id)?.scope === scope) {
          this.states.set(registration.id, { id: registration.id, status: 'mounted', durationMs: performance.now() - started });
        }
      } catch (error) {
        scope.dispose();
        if (this.mounted.get(registration.id)?.scope === scope) this.mounted.delete(registration.id);
        this.states.set(registration.id, { id: registration.id, status: 'error', error: String(error) });
        console.error(`[ext:${registration.id}] Mount failed`, error);
      }
    }));
    return this.snapshot();
  }

  snapshot() { return [...this.states.values()]; }
  get resourceCount() { return [...this.mounted.values()].reduce((count, value) => count + value.scope.resourceCount, 0); }
  dispose() { this.scope.dispose(); this.mounted.clear(); }
}
