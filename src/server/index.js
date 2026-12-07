// Entry point: node server/index.js   (PORT env, default 8787; binds to 127.0.0.1 only)
// A normal start: real accounts only. It has no developer sign-in and no sample accounts, and no setting can add them.
import { requireNode } from './lib/nodecheck.js';
requireNode('LyrianVTT');
const { start } = await import('./start.js');
await start();
