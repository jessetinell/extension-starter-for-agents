// Prints one JSON document: the build on disk and what the browser last acknowledged.
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, reloadPort } from './reload/config.mjs';

const port = reloadPort();
let build = null;
try {
  const artifact = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'build/build-artifact.json'), 'utf8'));
  build = { buildId: artifact.buildId, codeVersion: artifact.codeVersion, builtAt: artifact.builtAt, features: artifact.features.map(feature => feature.id) };
} catch {}
let bridge = null;
try { bridge = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(1000) }).then(response => response.json()); } catch {}
console.log(JSON.stringify({ port, build, bridge }, null, 2));
if (!build) console.error('No build yet. Run `npm run build`.');
else if (!bridge) console.error('The reload bridge is stopped. It starts on the next `npm run build`.');
