import fs from 'node:fs/promises';
import path from 'node:path';
import { featuresDir, discoverFeatures } from './features.mjs';

const [id, host, kind = 'module'] = process.argv.slice(2);
if (!id || !/^[a-z][a-z0-9-]*$/.test(id) || !host || (host !== 'global' && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) || !['module', 'button', 'style'].includes(kind)) {
  console.error('Usage: npm run feature:new -- <feature-id> <hostname|global> [module|button|style]');
  process.exit(1);
}
if (discoverFeatures().some(feature => feature.id === id)) {
  console.error(`Feature ${id} already exists`);
  process.exit(1);
}
const folder = path.join(featuresDir, host === 'global' ? 'global' : `sites/${host.toLowerCase()}`, id);
await fs.mkdir(folder, { recursive: true });
const definition = {
  id,
  matches: host === 'global' ? ['http://*/*', 'https://*/*'] : [`https://*.${host.toLowerCase()}/*`],
  kind,
  ...(kind === 'module' ? { entry: './feature.ts' } : {}),
  config: kind === 'button' ? { text: id, color: '#4f46e5', position: 'bottom-right' } : kind === 'style' ? { css: '' } : {},
};
await fs.writeFile(path.join(folder, 'feature.json'), JSON.stringify(definition, null, 2) + '\n', { flag: 'wx' });
if (kind === 'module') {
  await fs.writeFile(path.join(folder, 'feature.ts'), `import type { FeatureMount } from '@/runtime';

const mount: FeatureMount = ({ scope, config, log }) => {
  log('Mounted', config);
  // Own every resource through the scope: scope.listen, scope.timeout, scope.observe, scope.node.
  // For page elements that come and go, use dom.watch. For added UI, use shadowUi.
};

export default mount;
`, { flag: 'wx' });
}
console.log(`Created ${path.relative(process.cwd(), folder)}. Edit it, then run npm run build.`);
