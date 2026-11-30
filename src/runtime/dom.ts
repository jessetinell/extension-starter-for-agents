import { Scope } from './lifecycle';

type Subscription = { scan: () => void; selector: string; attributes: string[] };
type RootEntry = { scope: Scope; subscribers: Set<Subscription>; observer?: MutationObserver; pending: Set<Subscription>; queued: boolean };

/** One observer per root; only relevant mutations schedule a subscription scan. */
export class DomService {
  private roots = new Map<ParentNode & Node, RootEntry>();

  private handle(entry: RootEntry, records: MutationRecord[]) {
    for (const subscription of entry.subscribers) {
      const touchesSelector = (node: Node) => node instanceof Element &&
        (node.matches(subscription.selector) || !!node.querySelector(subscription.selector));
      const relevant = records.some(record => {
        // A watched attribute can make an element stop matching as well as start, so it always rescans.
        if (record.type === 'attributes') return subscription.attributes.includes(record.attributeName!);
        return [...record.addedNodes, ...record.removedNodes].some(touchesSelector);
      });
      if (relevant) entry.pending.add(subscription);
    }
    if (entry.queued || !entry.pending.size) return;
    entry.queued = true;
    queueMicrotask(() => {
      entry.queued = false;
      const pending = [...entry.pending];
      entry.pending.clear();
      if (!entry.scope.disposed) pending.forEach(subscription => {
        if (entry.subscribers.has(subscription)) subscription.scan();
      });
    });
  }

  private observe(root: ParentNode & Node, entry: RootEntry) {
    const attributeFilter = [...new Set([...entry.subscribers].flatMap(subscriber => subscriber.attributes))];
    if (!entry.observer) {
      const observer = new MutationObserver(records => { if (!entry.scope.disposed) this.handle(entry, records); });
      entry.observer = observer;
      entry.scope.own(() => observer.disconnect());
    }
    // Re-observing the same target replaces its options without discarding queued records, so
    // adding or removing one subscriber never drops mutations another subscriber still needs.
    entry.observer.observe(root, { childList: true, subtree: true,
      ...(attributeFilter.length ? { attributes: true, attributeFilter } : {}) });
  }

  /**
   * Calls `callback` for every element matching `selector` under `root`, now and as the page changes.
   * Each element gets its own scope, disposed when the element leaves or stops matching.
   * List `attributes` whose changes can make an element start or stop matching.
   */
  watch(scope: Scope, root: ParentNode & Node, selector: string,
    callback: (element: Element, elementScope: Scope) => void, attributes: string[] = []) {
    if (scope.disposed) return () => {};
    let entry = this.roots.get(root);
    if (!entry) {
      entry = { scope: new Scope(), subscribers: new Set(), pending: new Set(), queued: false };
      this.roots.set(root, entry);
    }
    const elements = new Map<Element, Scope>();
    const scan = () => {
      if (scope.disposed) return;
      for (const [element, child] of elements) {
        if (!root.contains(element) || !element.matches(selector)) { child.dispose(); elements.delete(element); }
      }
      root.querySelectorAll(selector).forEach(element => {
        if (elements.has(element) || scope.disposed) return;
        const child = scope.child();
        elements.set(element, child);
        try { callback(element, child); }
        catch (error) { child.dispose(); elements.delete(element); console.error('[ext] DOM subscription failed', error); }
      });
    };
    const subscription = { scan, selector, attributes };
    entry.subscribers.add(subscription);
    const current = entry;
    this.observe(root, current);
    scope.own(() => {
      current.subscribers.delete(subscription);
      current.pending.delete(subscription);
      elements.forEach(child => child.dispose());
      elements.clear();
      if (!current.subscribers.size) { current.scope.dispose(); this.roots.delete(root); }
      else this.observe(root, current);
    });
    scan();
    return scan;
  }

  get observerCount() { return this.roots.size; }
}

export const dom = new DomService();
