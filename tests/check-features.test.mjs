import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../tooling/check-features.mjs';

test('flags timers, observers and listeners that no scope owns', () => {
  const problems = scan(`
    setTimeout(() => {}, 10);
    window.setInterval(tick, 1000);
    const observer = new MutationObserver(() => {});
    button.addEventListener('click', () => {});
  `);
  assert.deepEqual(problems.map(problem => problem.line), [2, 3, 4, 5]);
  assert.match(problems[0].message, /scope\.timeout/);
  assert.match(problems[3].message, /scope\.listen/);
});

test('accepts scope-owned resources, abortable listeners, comments and strings', () => {
  assert.deepEqual(scan(`
    // setTimeout(() => {}, 10) would leak here
    /* new MutationObserver() */
    const text = "call setInterval(fn) and el.addEventListener('x', y)";
    const template = \`new MutationObserver\`;
    scope.timeout(() => {}, 10);
    scope.listen(button, 'click', () => {});
    button.addEventListener('click', () => { run(1, (2)); }, { signal: scope.signal });
  `), []);
});
