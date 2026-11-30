import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { root } from '../tooling/features.mjs';

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// Only the kit's own repository carries the changelog; projects made from it delete it.
test('the kit version matches the newest changelog entry', { skip: pkg.name !== 'extension-starter-for-agents' }, () => {
  const newest = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').match(/^## (\d+\.\d+\.\d+) \(\d{4}-\d{2}-\d{2}\)$/m);
  assert(newest, 'CHANGELOG.md needs a "## <version> (<date>)" heading');
  assert.equal(pkg.starterKit.version, newest[1]);
});
