// Validates feature metadata and flags page resources that no scope owns.
import fs from 'node:fs';
import path from 'node:path';
import { discoverFeatures, root } from './features.mjs';

/** Replaces comments and string contents with spaces, keeping offsets and line breaks. */
export function blank(source) {
  let out = '';
  let index = 0;
  const skip = end => {
    const stop = end === '\n' ? source.indexOf('\n', index) : source.indexOf(end, index + 2);
    const next = stop < 0 ? source.length : end === '\n' ? stop : stop + end.length;
    out += source.slice(index, next).replace(/[^\n]/g, ' ');
    index = next;
  };
  while (index < source.length) {
    const char = source[index];
    if (char === '/' && source[index + 1] === '/') skip('\n');
    else if (char === '/' && source[index + 1] === '*') skip('*/');
    else if (char === '"' || char === "'" || char === '`') {
      let end = index + 1;
      while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1;
      out += char + source.slice(index + 1, end).replace(/[^\n]/g, ' ') + (source[end] || '');
      index = end + 1;
    } else { out += char; index++; }
  }
  return out;
}

/** Returns `{ line, message }` for each unowned timer, observer or listener in a source file. */
export function scan(source) {
  const code = blank(source);
  const problems = [];
  const report = (offset, message) => problems.push({ line: code.slice(0, offset).split('\n').length, message });
  for (const match of code.matchAll(/\b(setTimeout|setInterval)\s*\(/g)) report(match.index, `use scope.timeout instead of ${match[1]}`);
  for (const match of code.matchAll(/\bnew\s+MutationObserver\b/g)) report(match.index, 'use scope.observe or dom.watch instead of new MutationObserver');
  for (const match of code.matchAll(/\.addEventListener\s*\(/g)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < code.length; end++) {
      if (code[end] === '(') depth++;
      else if (code[end] === ')' && --depth === 0) break;
    }
    if (!/\bsignal\b/.test(code.slice(match.index, end))) report(match.index, 'use scope.listen, or pass { signal: scope.signal } to addEventListener');
  }
  return problems.sort((a, b) => a.line - b.line);
}

if (process.argv[1] === import.meta.filename) {
  try {
    const features = discoverFeatures();
    const errors = [];
    for (const feature of features.filter(feature => feature.entryPath)) {
      const files = fs.readdirSync(path.dirname(feature.file), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && /\.[jt]sx?$/.test(entry.name) && !/\.test\./.test(entry.name))
        .map(entry => path.join(entry.parentPath, entry.name));
      for (const file of files) {
        for (const problem of scan(fs.readFileSync(file, 'utf8'))) errors.push(`${path.relative(root, file)}:${problem.line} ${feature.id}: ${problem.message}`);
      }
    }
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
    else console.log(`[features] ${features.length} valid features; no unowned timers, observers or listeners`);
  } catch (error) { console.error(`[features] ${error.message}`); process.exitCode = 1; }
}
