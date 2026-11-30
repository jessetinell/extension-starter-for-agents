import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createBuilder } from '../tooling/build.mjs';
import { discoverFeatures, featureGroups } from '../tooling/features.mjs';

const fixtures = path.join(import.meta.dirname, 'fixtures/features');

async function workspace(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ext-build-'));
  const features = path.join(directory, 'features');
  await fs.cp(fixtures, features, { recursive: true });
  const logs = [];
  const archive = path.join(directory, 'extension.zip');
  const builder = createBuilder({ outdir: path.join(directory, 'out'), featuresDir: features, archive, reload: false, log: line => logs.push(line), ...options });
  t.after(async () => { await builder.dispose(); await fs.rm(directory, { recursive: true, force: true }); });
  const read = file => fs.readFile(path.join(builder.outdir, file), 'utf8');
  return { builder, archive, features, logs, read };
}

test('features sharing a host scope share one bundle, named after the site', () => {
  const groups = featureGroups(discoverFeatures(fixtures));
  assert.deepEqual(groups.map(group => [group.name, group.features.map(feature => feature.id), group.runAt]), [
    ['content-global', ['everywhere'], 'document_idle'],
    ['content-one-test', ['alpha', 'beta'], 'document_start'],
    ['content-two-test', ['gamma'], 'document_idle'],
  ]);
});

test('the manifest is generated from feature metadata and site code stays out of other bundles', async t => {
  const { builder, read } = await workspace(t);
  const { manifest } = await builder.compile();
  assert.deepEqual(manifest.content_scripts, [
    { matches: ['http://*/*', 'https://*/*'], js: ['content-global.bundle.js'], run_at: 'document_idle' },
    { matches: ['https://*.one.test/*'], js: ['content-one-test.bundle.js'], run_at: 'document_start' },
    { matches: ['https://two.test/*'], js: ['content-two-test.bundle.js'], run_at: 'document_idle' },
  ]);
  assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*', 'https://*.one.test/*', 'https://two.test/*']);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert((await read('content-one-test.bundle.js')).includes('ONLY_ON_ONE_TEST'));
  assert(!(await read('content-global.bundle.js')).includes('ONLY_ON_ONE_TEST'));
  assert(!(await read('content-two-test.bundle.js')).includes('ONLY_ON_ONE_TEST'));
  // Pages are discovered from src/pages and get their bundle injected.
  assert((await read('popup.html')).includes('<script src="popup.bundle.js"></script>'));
  assert((await read('options.html')).includes('<link rel="stylesheet" href="options.bundle.css">'));
  assert.equal(JSON.parse(await read('features.json')).length, 4);
});

test('a config-only change keeps the code version and every bundle; a code change does not', async t => {
  const { builder, features, logs, read } = await workspace(t);
  const first = await builder.compile();
  const bundle = path.join(builder.outdir, 'content-one-test.bundle.js');
  const before = (await fs.stat(bundle)).mtimeMs;

  const definition = path.join(features, 'sites/one.test/alpha/feature.json');
  await fs.writeFile(definition, (await fs.readFile(definition, 'utf8')).replace('"first"', '"second"'));
  const second = await builder.compile();
  assert.equal(second.configOnly, true);
  assert.equal(second.artifact.codeVersion, first.artifact.codeVersion);
  assert.notEqual(second.artifact.buildId, first.artifact.buildId);
  assert.equal((await fs.stat(bundle)).mtimeMs, before);
  assert.equal(JSON.parse(await read('features.json')).find(feature => feature.id === 'alpha').config.label, 'second');
  assert.match(logs.at(-1), /^\[build\] Configuration /);

  const source = path.join(features, 'sites/one.test/alpha/feature.ts');
  await fs.writeFile(source, (await fs.readFile(source, 'utf8')).replace('ONLY_ON_ONE_TEST', 'CHANGED_CODE'));
  const third = await builder.compile();
  assert.equal(third.configOnly, false);
  assert.notEqual(third.artifact.codeVersion, first.artifact.codeVersion);
  assert((await read('content-one-test.bundle.js')).includes('CHANGED_CODE'));
});

test('a failed compile leaves the previous build untouched, and removed features leave no stale bundle', async t => {
  const { builder, features, read } = await workspace(t);
  await builder.compile();
  const source = path.join(features, 'sites/one.test/alpha/feature.ts');
  const working = await fs.readFile(source, 'utf8');
  await fs.writeFile(source, 'export default (;');
  await assert.rejects(builder.compile());
  assert((await read('content-one-test.bundle.js')).includes('ONLY_ON_ONE_TEST'));

  await fs.writeFile(source, working);
  await fs.rm(path.join(features, 'sites/two.test'), { recursive: true });
  const { manifest } = await builder.compile();
  assert.equal(manifest.content_scripts.length, 2);
  await assert.rejects(read('content-two-test.bundle.js'));
});

test('development builds carry the reload listener; release builds and their archive do not', async t => {
  const dev = await workspace(t, { reload: true, notify: false });
  const { manifest } = await dev.builder.compile();
  assert(manifest.host_permissions.includes('http://127.0.0.1/*'));
  assert((await dev.read('background.bundle.js')).includes('127.0.0.1'));

  const release = await workspace(t, { release: true });
  const built = await release.builder.compile();
  assert(!built.manifest.host_permissions.includes('http://127.0.0.1/*'));
  const background = await release.read('background.bundle.js');
  assert(!background.includes('127.0.0.1')); assert(!background.includes('dev-reload'));
  await assert.rejects(release.read('background.bundle.js.map'));

  // The archive is a valid zip of the release folder: read it back through its central directory.
  const zip = await fs.readFile(release.archive);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const entries = new Map();
  let cursor = zip.readUInt32LE(end + 16);
  for (let index = 0; index < zip.readUInt16LE(end + 10); index++) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50);
    const size = zip.readUInt32LE(cursor + 20), nameLength = zip.readUInt16LE(cursor + 28), offset = zip.readUInt32LE(cursor + 42);
    const name = zip.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
    entries.set(name, zlib.inflateRawSync(zip.subarray(start, start + size)));
    cursor += 46 + nameLength;
  }
  assert.equal(entries.get('manifest.json').toString(), await release.read('manifest.json'));
  assert(entries.has('icons/icon-128.png') && entries.has('content-one-test.bundle.js'));
  assert(!entries.has('build-meta.json'));
});
