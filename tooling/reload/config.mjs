import path from 'node:path';
import { createHash } from 'node:crypto';

export const PROTOCOL = 1;
export const PROJECT_ROOT = path.resolve(import.meta.dirname, '../..');

/**
 * The port is compiled into development builds, so build and extension always agree.
 * Its default is derived from the project path: several projects can run side by side.
 */
export function reloadPort(env = process.env) {
  if (env.RELOAD_PORT) {
    const port = Number(env.RELOAD_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`RELOAD_PORT must be a port number, got ${env.RELOAD_PORT}`);
    return port;
  }
  return 35730 + parseInt(createHash('sha256').update(PROJECT_ROOT).digest('hex').slice(0, 8), 16) % 2000;
}
