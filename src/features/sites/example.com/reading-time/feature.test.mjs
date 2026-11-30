// Feature tests sit next to the feature and run in jsdom: no browser needed.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Scope } from '../../../../runtime/lifecycle.ts';
import mount from './feature.ts';

let page;
function open(body) {
  page = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { url: 'https://example.com/' });
  for (const key of ['window', 'document', 'location', 'MutationObserver', 'Node', 'Element']) globalThis[key] = page.window[key];
}
afterEach(() => page.window.close());
const settle = () => new Promise(resolve => setImmediate(resolve));
const badge = () => document.getElementById('ext-reading-time')?.shadowRoot.querySelector('.badge').textContent;

test('counts the words on the page and follows paragraphs as they come and go', async () => {
  open('<p>one two three</p><p>four five</p>');
  const scope = new Scope();
  mount({ id: 'reading-time', scope, config: { wordsPerMinute: 2 }, log() {} });
  assert.equal(badge(), '5 words · 3 min read');
  const added = document.body.appendChild(document.createElement('p'));
  added.textContent = 'six seven eight';
  await settle();
  assert.equal(badge(), '8 words · 4 min read');
  added.remove();
  await settle();
  assert.equal(badge(), '5 words · 3 min read');
  scope.dispose();
});

test('leaves nothing on the page after disposal', () => {
  open('<p>hello</p>');
  const scope = new Scope();
  mount({ id: 'reading-time', scope, config: {}, log() {} });
  assert.equal(badge(), '1 words · 1 min read');
  scope.dispose();
  assert.equal(document.getElementById('ext-reading-time'), null);
  assert.equal(scope.resourceCount, 0);
});
