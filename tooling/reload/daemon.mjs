// Started by local builds when needed; exits after two minutes without a build.
// Long-poll connections do not keep it alive. Release builds never start it.
import { createReloadServer } from './server.mjs';
import { reloadPort } from './config.mjs';

const server = createReloadServer(reloadPort());
server.listening.catch(error => { console.error('[reload]', error.message); process.exitCode = 1; });
process.on('SIGTERM', () => server.close());
process.on('SIGINT', () => server.close());
