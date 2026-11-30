import { dom, shadowUi, type FeatureMount } from '@/runtime';

const CSS = `
  .badge {
    position: fixed; top: 16px; right: 16px; z-index: 2147483647;
    padding: 6px 12px; border-radius: 999px;
    font: 500 13px/18px system-ui, sans-serif; color: #fff; background: #111827;
  }
`;

const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

// A reference feature: it adds isolated UI, follows the page as it changes and leaves nothing behind.
const mount: FeatureMount = ({ scope, config }) => {
  const { root } = shadowUi(scope, 'ext-reading-time', CSS);
  const badge = root.appendChild(document.createElement('div'));
  badge.className = 'badge';

  const paragraphs = new Set<Element>();
  const render = () => {
    if (scope.disposed) return;
    const words = [...paragraphs].reduce((total, paragraph) => total + countWords(paragraph.textContent || ''), 0);
    const minutes = Math.max(1, Math.round(words / (Number(config.wordsPerMinute) || 220)));
    badge.textContent = `${words} words · ${minutes} min read`;
  };

  // dom.watch reports paragraphs present now and added later. Each one gets its own scope,
  // disposed when the paragraph leaves the page.
  dom.watch(scope, document, 'p', (paragraph, paragraphScope) => {
    paragraphs.add(paragraph);
    paragraphScope.own(() => { paragraphs.delete(paragraph); render(); });
    render();
  });
  render();
};

export default mount;
