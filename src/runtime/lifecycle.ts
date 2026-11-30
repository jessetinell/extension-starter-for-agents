/** Every resource belongs to a scope. Disposing twice is safe. */
export class Scope {
  readonly controller = new AbortController();
  private cleanups = new Set<() => void>();

  /** Aborts when the scope is disposed. Pass it to fetch and other abortable work. */
  get signal() { return this.controller.signal; }
  get disposed() { return this.signal.aborted; }
  get resourceCount() { return this.cleanups.size; }

  /** Registers a cleanup. Returns a function that releases it early. */
  own(cleanup: () => void): () => void {
    if (this.disposed) { cleanup(); return () => {}; }
    let active = true;
    const release = () => {
      if (!active) return;
      active = false;
      this.cleanups.delete(release);
      cleanup();
    };
    this.cleanups.add(release);
    return release;
  }

  /** A nested lifetime: disposed with its parent, or earlier on its own. */
  child(): Scope {
    const child = new Scope();
    const release = this.own(() => child.dispose());
    child.signal.addEventListener('abort', release, { once: true });
    return child;
  }

  listen(target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions | boolean) {
    if (this.disposed) return () => {};
    target.addEventListener(type, listener, options);
    return this.own(() => target.removeEventListener(type, listener, options));
  }

  timeout(callback: () => void, ms: number) {
    if (this.disposed) return () => {};
    const timer = setTimeout(() => { release(); if (!this.disposed) callback(); }, ms);
    const release = this.own(() => clearTimeout(timer));
    return release;
  }

  observe(target: Node, options: MutationObserverInit, callback: MutationCallback) {
    if (this.disposed) return () => {};
    const observer = new MutationObserver((records, instance) => {
      if (!this.disposed) callback(records, instance);
    });
    observer.observe(target, options);
    return this.own(() => observer.disconnect());
  }

  /** Removes the node from the page when the scope is disposed. */
  node<T extends Node>(node: T): T {
    this.own(() => node.parentNode?.removeChild(node));
    return node;
  }

  dispose() {
    if (this.disposed) return;
    this.controller.abort();
    for (const release of [...this.cleanups].reverse()) {
      try { release(); } catch (error) { console.error('[ext] Cleanup failed', error); }
    }
  }
}
