import fs from 'node:fs';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');
export const featuresDir = path.join(root, 'src/features');

const ID = /^[a-z][a-z0-9-]*$/;
// Hosts carry no port: Chromium match patterns without one cover every port.
const MATCH = /^(https?|\*):\/\/(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)\/[^\s]*$/i;

function filesIn(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(entry => entry.isDirectory() ? filesIn(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
}

/** Every feature.json below `directory`, validated. This is the only feature registry. */
export function discoverFeatures(directory = featuresDir) {
  if (!fs.existsSync(directory)) return [];
  const ids = new Set();
  return filesIn(directory).filter(file => path.basename(file) === 'feature.json').map(file => {
    const fail = message => { throw new Error(`${path.relative(root, file)}: ${message}`); };
    let feature;
    try { feature = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { fail(`invalid JSON (${error.message})`); }
    if (typeof feature.id !== 'string' || !ID.test(feature.id)) fail('id must use lowercase letters, numbers and hyphens');
    if (ids.has(feature.id)) fail(`duplicate feature id ${feature.id}`);
    ids.add(feature.id);
    if (!Array.isArray(feature.matches) || !feature.matches.length || feature.matches.some(value => typeof value !== 'string' || !MATCH.test(value))) {
      fail('matches must contain HTTP(S) match patterns such as https://*.example.com/*');
    }
    if (!['module', 'button', 'style'].includes(feature.kind)) fail('kind must be module, button or style');
    if (feature.paths && (!Array.isArray(feature.paths) || feature.paths.some(value => typeof value !== 'string' || !value.startsWith('/')))) fail('paths must contain path globs beginning with /');
    if (feature.runAt && !['document_start', 'document_end', 'document_idle'].includes(feature.runAt)) fail('runAt must be document_start, document_end or document_idle');
    if (feature.enabled !== undefined && typeof feature.enabled !== 'boolean') fail('enabled must be boolean');
    if (feature.config && (Array.isArray(feature.config) || typeof feature.config !== 'object')) fail('config must be an object');
    if (feature.kind === 'button' && feature.config?.color && !/^#[a-f0-9]{3,8}$/i.test(feature.config.color)) fail('button color must be a hex color');
    const folder = path.dirname(file);
    const entry = feature.entry && path.resolve(folder, feature.entry);
    if (feature.kind === 'module' && (!entry || !entry.startsWith(folder + path.sep) || !fs.existsSync(entry))) fail('module entry must exist inside its feature folder');
    if (feature.kind !== 'module' && feature.entry) fail('built-in features do not have an entry');
    return { ...feature, file, entryPath: entry };
  });
}

/** What the browser receives: everything in feature.json. */
export function publicDefinition({ file, entryPath, ...feature }) { return feature; }

/** What is compiled into bundles. `config` and `enabled` stay out, so changing them needs no recompile. */
export function codeDefinition(feature) {
  const { config, enabled, ...definition } = publicDefinition(feature);
  return definition;
}

const isGlobal = matches => matches.some(pattern => /^(https?|\*):\/\/\*\//.test(pattern));
const slug = pattern => pattern.replace(/^[^/]*:\/\/(\*\.)?/, '').replace(/\/.*$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

/** One content bundle per distinct host scope, so a site only loads the code written for it. */
export function featureGroups(features) {
  const groups = new Map();
  for (const feature of features) {
    // Group by host scope only. `paths` are applied at runtime, after SPA navigation.
    const matches = [...feature.matches].sort();
    const key = JSON.stringify(matches);
    if (!groups.has(key)) groups.set(key, { matches, features: [] });
    groups.get(key).features.push(feature);
  }
  const names = new Set();
  return [...groups.values()].map(group => {
    const base = `content-${isGlobal(group.matches) ? 'global' : slug(group.matches[0])}`;
    let name = base;
    for (let count = 2; names.has(name); count++) name = `${base}-${count}`;
    names.add(name);
    return { ...group, name,
      runAt: group.features.some(feature => feature.runAt === 'document_start') ? 'document_start' : 'document_idle' };
  });
}
