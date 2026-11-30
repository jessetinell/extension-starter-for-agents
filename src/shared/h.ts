type Child = Node | string | false | null | undefined;

/** Tiny DOM builder for extension pages. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element, props);
  element.append(...children.filter((child): child is Node | string => child !== false && child != null));
  return element;
}
