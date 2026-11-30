import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discoverFeatures, featureGroups, publicDefinition, codeDefinition, root, featuresDir as defaultFeaturesDir } from './features.mjs';
import { notifyReload } from './reload/client.mjs';
import { reloadPort } from './reload/config.mjs';
import { writeZip } from './zip.mjs';

const hash = content => createHash('sha256').update(content).digest('hex').slice(0, 16);
const src = path.join(root, 'src');

async function filesIn(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  return (await Promise.all(entries.sort((a, b) => a.name.localeCompare(b.name)).map(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : [file];
  }))).flat();
}

/** Every folder in src/pages with an index.html and an index entry becomes <name>.html. */
function discoverPages() {
  const directory = path.join(src, 'pages');
  if (!fsSync.existsSync(directory)) return [];
  return fsSync.readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(({ name }) => {
    const folder = path.join(directory, name);
    const entry = ['index.tsx', 'index.ts', 'index.jsx', 'index.js'].map(file => path.join(folder, file)).find(file => fsSync.existsSync(file));
    const html = path.join(folder, 'index.html');
    if (!/^[a-z][a-z0-9-]*$/.test(name) || name === 'background' || name.startsWith('content-')) throw new Error(`src/pages/${name}: use a lowercase name other than background or content-*`);
    if (!entry || !fsSync.existsSync(html)) throw new Error(`src/pages/${name}: needs index.html and index.ts`);
    return { name, entry, html };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A builder keeps one warm esbuild context, so repeated compiles in a dev session are incremental.
 * Options exist for tests; the CLI uses the defaults.
 */
export function createBuilder(options = {}) {
  const release = options.release ?? false;
  const reload = !release && (options.reload ?? process.env.SKIP_RELOAD !== '1');
  const outdir = options.outdir ?? path.join(root, release ? 'dist' : 'build');
  const featuresDir = options.featuresDir ?? defaultFeaturesDir;
  const log = options.log ?? console.log;
  const port = reloadPort();
  const tabs = process.env.DEV_RELOAD_TABS === '1' ? 'all' : process.env.DEV_RELOAD_TABS === '0' ? 'off' : 'focused';
  const define = {
    'process.env.NODE_ENV': JSON.stringify(release ? 'production' : 'development'),
    __DEV_RELOAD_ENABLED__: JSON.stringify(reload),
    __DEV_RELOAD_PORT__: JSON.stringify(port),
    __DEV_RELOAD_TABS__: JSON.stringify(tabs),
  };
  const state = { codeVersion: '', groups: new Map() };
  const plugins = [{ name: 'extension-entrypoints', setup(build) {
    // `ext:version` identifies the compiled code; the extension reloads itself when it differs.
    build.onResolve({ filter: /^ext:version$/ }, () => ({ path: 'version', namespace: 'ext-version' }));
    build.onLoad({ filter: /.*/, namespace: 'ext-version' }, () => ({ contents: `export const codeVersion = ${JSON.stringify(state.codeVersion)}; export const reloadEnabled = ${reload};` }));
    // One generated entry per host scope. Nothing imports site code by hand.
    build.onResolve({ filter: /^ext-group:/ }, args => ({ path: args.path, namespace: 'ext-features' }));
    build.onLoad({ filter: /.*/, namespace: 'ext-features' }, args => {
      const group = state.groups.get(args.path);
      const imports = ["import { startFeatures } from './src/runtime/bootstrap';", "import { mountButton, mountStyle } from './src/runtime/builtins';"];
      group.features.forEach((feature, index) => { if (feature.entryPath) imports.push(`import mount${index} from ${JSON.stringify(feature.entryPath)};`); });
      const registrations = group.features.map((feature, index) => `Object.assign(${JSON.stringify(codeDefinition(feature))}, { mount: ${feature.kind === 'module' ? `mount${index}` : feature.kind === 'button' ? 'mountButton' : 'mountStyle'} })`);
      return { contents: `${imports.join('\n')}\nstartFeatures([${registrations.join(',\n')}]);`, resolveDir: root, loader: 'ts' };
    });
  } }];
  let context;
  let contextSignature;
  let previousVersion;

  async function dispose() {
    await context?.dispose();
    context = undefined;
  }

  async function compile() {
    const started = performance.now();
    const features = discoverFeatures(featuresDir);
    const groups = featureGroups(features);
    const pages = discoverPages();
    const sources = [...await filesIn(src), ...(featuresDir.startsWith(src + path.sep) ? [] : await filesIn(featuresDir)), ...await filesIn(path.join(root, 'tooling'))]
      .filter(file => path.basename(file) !== 'feature.json' && !/\.test\./.test(file));
    const inputs = await Promise.all(sources.map(async file => `${path.relative(root, file)}:${hash(await fs.readFile(file))}`));
    inputs.push(await fs.readFile(path.join(root, 'package-lock.json'), 'utf8').catch(() => ''));
    const codeVersion = hash(JSON.stringify([inputs, features.map(codeDefinition), define]));
    const definitions = features.map(publicDefinition);
    const buildId = hash(codeVersion + JSON.stringify(definitions));
    if (!previousVersion) {
      try { previousVersion = JSON.parse(await fs.readFile(path.join(outdir, 'build-artifact.json'), 'utf8')).codeVersion; } catch {}
    }
    // Only feature.json config changed: write metadata, keep every bundle, skip the extension reload.
    const configOnly = previousVersion === codeVersion && fsSync.existsSync(path.join(outdir, 'background.bundle.js'));
    state.codeVersion = codeVersion;
    state.groups = new Map(groups.map(group => [`ext-group:${group.name}`, group]));

    let result = null;
    if (!configOnly) {
      const entryPoints = {
        background: path.join(src, 'background/index.ts'),
        ...Object.fromEntries(pages.map(page => [page.name, page.entry])),
        ...Object.fromEntries(groups.map(group => [group.name, `ext-group:${group.name}`])),
      };
      const signature = JSON.stringify(entryPoints);
      if (signature !== contextSignature) {
        await dispose();
        context = await esbuild.context({
          entryPoints, plugins, define, outdir, absWorkingDir: root,
          bundle: true, format: 'iife', platform: 'browser', target: ['chrome120'],
          entryNames: '[name].bundle', assetNames: 'assets/[name]-[hash]',
          write: false, metafile: true, minify: release, sourcemap: release ? false : 'linked',
          jsx: 'automatic', loader: { '.svg': 'file', '.png': 'file', '.jpg': 'file', '.woff2': 'file' },
          logLevel: 'silent',
        });
        contextSignature = signature;
      }
      result = await context.rebuild();
    }

    const manifest = JSON.parse(await fs.readFile(path.join(src, 'manifest.json'), 'utf8'));
    const packageInfo = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
    manifest.version ||= packageInfo.version;
    if (!manifest.name || manifest.manifest_version !== 3 || !/^\d+(\.\d+){0,3}$/.test(manifest.version)) {
      throw new Error('Invalid extension manifest: name, MV3 and a numeric version are required');
    }
    // Content scripts and host access follow feature metadata; neither is listed by hand.
    manifest.content_scripts = [...(manifest.content_scripts || []),
      ...groups.map(group => ({ matches: group.matches, js: [`${group.name}.bundle.js`], run_at: group.runAt }))];
    manifest.host_permissions = [...new Set([...(manifest.host_permissions || []), ...groups.flatMap(group => group.matches),
      ...(reload ? ['http://127.0.0.1/*'] : [])])];

    const artifact = { protocol: 1, buildId, codeVersion, builtAt: new Date().toISOString(), features: definitions };
    const pending = new Map((result?.outputFiles || []).map(file => [file.path, file.contents]));
    pending.set(path.join(outdir, 'features.json'), JSON.stringify(definitions));
    pending.set(path.join(outdir, 'build-artifact.json'), JSON.stringify(artifact));
    pending.set(path.join(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    if (result) {
      if (!release) pending.set(path.join(outdir, 'build-meta.json'), JSON.stringify(result.metafile));
      for (const page of pages) {
        const styles = pending.has(path.join(outdir, `${page.name}.bundle.css`)) ? `<link rel="stylesheet" href="${page.name}.bundle.css">` : '';
        const html = (await fs.readFile(page.html, 'utf8'))
          .replace('</head>', `${styles}</head>`)
          .replace('</body>', `<script src="${page.name}.bundle.js"></script></body>`);
        pending.set(path.join(outdir, `${page.name}.html`), html);
      }
      const publicDir = path.join(src, 'public');
      for (const file of await filesIn(publicDir)) pending.set(path.join(outdir, path.relative(publicDir, file)), await fs.readFile(file));
    }

    // Nothing touches the working build until every entry has compiled. Unchanged files keep their timestamps.
    for (const [file, contents] of pending) {
      const bytes = Buffer.from(contents);
      if ((await fs.readFile(file).catch(() => null))?.equals(bytes)) continue;
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, bytes);
      await fs.rename(`${file}.tmp`, file);
    }
    if (result) {
      // A full build wrote everything the extension needs, so anything else in the folder is stale.
      for (const file of await filesIn(outdir)) if (!pending.has(file)) await fs.rm(file, { force: true });
    }
    previousVersion = codeVersion;
    const compileMs = performance.now() - started;
    log(`[build] ${configOnly ? 'Configuration' : 'Extension'} ${buildId}: ${features.length} features, ${groups.length} content bundles, ${pages.length} pages in ${Math.round(compileMs)}ms`);

    let reloaded = null;
    if (release) {
      const archive = options.archive ?? path.join(root, 'zip', `${packageInfo.name}-${manifest.version}.zip`);
      const count = await writeZip(archive, outdir);
      log(`[release] ${path.relative(root, archive)}: ${count} files, development reload excluded`);
    } else if (reload && options.notify !== false) {
      reloaded = await notifyReload();
    }
    return { artifact, manifest, compileMs, configOnly, reloaded };
  }

  return { compile, dispose, outdir };
}

if (process.argv[1] === import.meta.filename) {
  const watch = process.argv.includes('--watch');
  const builder = createBuilder({ release: process.argv.includes('--release') });
  try {
    await builder.compile();
    if (watch) {
      console.log('[dev] Watching src/. Ctrl+C stops the watcher; the reload bridge exits when idle.');
      let running = false;
      let queued = false;
      let timer;
      const run = async () => {
        if (running) { queued = true; return; }
        running = true;
        try { await builder.compile(); } catch (error) { console.error('[build] Failed; keeping the last working build.', error.message); }
        finally { running = false; if (queued) { queued = false; void run(); } }
      };
      const watcher = fsSync.watch(src, { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(run, 75); });
      const stop = async () => { clearTimeout(timer); watcher.close(); await builder.dispose(); process.exit(0); };
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    } else {
      await builder.dispose();
    }
  } catch (error) {
    console.error('[build] Failed; keeping the last working build.', error.errors ? error.message : error);
    await builder.dispose();
    process.exitCode = 1;
  }
}
